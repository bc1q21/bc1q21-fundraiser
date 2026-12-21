// Test-only composition. The only RPC/index implementation is the fabricated
// mainnet-shaped fixture. No live socket path or external URL is accepted.
import {mkdtemp,chmod,lstat,open,rm,mkdir} from 'node:fs/promises';
import {constants} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {request} from 'node:http';
import {createMainnetSimulationFixture} from './mainnet-simulation-fixture.mjs';
import {createMainnetReadOnlyCandidate} from '../server/mainnet-readonly-candidate.mjs';
import {createProductionSubmissionMainnet} from '../server/production-submission-regtest.mjs';
import {createSubmissionInterlock} from '../server/submission-interlock.mjs';
import {createOwnerSocketServer} from '../server/private-pilot-transport.mjs';
import {parsePilotApproval} from '../server/mainnet-pilot-approval.mjs';
import {createAnchoredPilotWriter} from '../server/restricted-core-rpc.mjs';
import {createPrivateOperatorRehearsal} from '../server/owner-private-operator-rehearsal.mjs';

const fail=()=>{throw Error('Disposable fixture unavailable');};
const safe=(s,kind)=>s[kind]()&&s.uid===process.getuid()&&s.gid===process.getgid()&&
  (s.mode&0o7777)===(kind==='isDirectory'?0o700:0o600)&&(kind!=='isFile'||s.nlink===1);
// File transfer simulates a manual copy of public packets. A new private
// directory for each exchange prevents overwrite and is cleaned by the test.
export async function fixtureSpool(t){
  const dir=await mkdtemp(join(tmpdir(),'bc1q21-operator-spool-'));await chmod(dir,0o700);
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=kind=>{if(!['read-request','read-response','signed-request'].includes(kind))fail();return join(dir,kind+'.json');};
  async function directory(){if(!safe(await lstat(dir),'isDirectory'))fail();}
  return {
    path,
    async put(kind,raw){
      await directory();if(typeof raw!=='string'||Buffer.byteLength(raw)>18000000)fail();
      const f=await open(path(kind),constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
      try{if(!safe(await f.stat(),'isFile'))fail();await f.writeFile(raw,'utf8');}finally{await f.close();}
    },
    async take(kind,max=18000000){
      if(!Number.isSafeInteger(max)||max<1||max>18000000)fail();
      await directory();const f=await open(path(kind),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
      try{
        const a=await f.stat();if(!safe(a,'isFile')||a.size<1||a.size>max)fail();
        // Read no more than the allowed size even if a file grows after stat.
        const buf=Buffer.alloc(a.size+1);let n=0;
        while(n<buf.length){const r=await f.read(buf,n,buf.length-n,null);if(r.bytesRead===0)break;n+=r.bytesRead;}
        const b=await f.stat();
        if(n!==a.size||b.size!==a.size||b.mtimeMs!==a.mtimeMs||b.ctimeMs!==a.ctimeMs||!safe(b,'isFile'))fail();
        return new TextDecoder('utf-8',{fatal:true}).decode(buf.subarray(0,n));
      }finally{await f.close();}
    }
  };
}
export async function operatorFixture(t,{fixture=createMainnetSimulationFixture(),requireUnix=process.env.BC1Q21_REQUIRE_FIXTURE_UNIX==='1'}={}){
  const dir=await mkdtemp(join(tmpdir(),'bc1q21-os-')),socket=join(dir,'owner.sock'),state=join(dir,'state');
  await chmod(dir,0o700);await mkdir(state,{mode:0o700});
  let allowed=true,write=false,mockApproval=null,clockOffset=0,forceLost=false,forceTipMismatch=false;
  const now=()=>fixture.wallClock()+clockOffset,enabled=()=>allowed&&fixture.enabled(),writesEnabled=()=>enabled()&&write;
  const reader=createMainnetReadOnlyCandidate({network:'mainnet',operatorApproved:true,rpc:fixture.rpc,fetcher:fixture.fetcher,
    enabled,wallClock:now,maxLookups:10,maxOther:40});
  // Simulated raw Core transport only; the *same* exact guard used by
  // the actual private writer, not a separate synthetic anchor shortcut.
  const raw=async(method,...args)=>{
    let x=await fixture.rpc(method,...args);
    if(method==='getblockchaininfo'&&forceTipMismatch)x={...x,bestblockhash:'dd'.repeat(32)};
    if(method==='getchainstates'&&forceTipMismatch)x={...x,chainstates:x.chainstates.map(v=>({...v,bestblockhash:'dd'.repeat(32)}))};
    if(method==='sendrawtransaction'&&forceLost)fail();
    return x;
  };
  const writer=createAnchoredPilotWriter({approval:{allows:p=>mockApproval?.allows(p)===true,
    permitsHex:x=>mockApproval?.permitsHex(x)===true,permitsAnchor:a=>mockApproval?.permitsAnchor(a)===true},
    rpc:raw,enabled,writesEnabled,wallClock:now});
  const interlock=createSubmissionInterlock(state);
  const candidate=createProductionSubmissionMainnet({network:'mainnet',operatorApproved:true,read:reader,writer:writer.rpc,interlock,
    enabled,writesEnabled,pilotAllows:writer.allows,pilotAllowsAnchor:writer.allowsAnchor,pilotSubmit:writer.submit,wallClock:now,maxTickets:1});
  const server=createOwnerSocketServer({candidate,control:{enabled,writesEnabled},pilot:true});
  let unix=true,listening=false;
  t.after(async()=>{if(listening)await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});});
  try{
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(socket,()=>{server.removeListener('error',reject);resolve();});});
    listening=true;await chmod(socket,0o600);
    if(!safe(await lstat(dir),'isDirectory')||!safe(await lstat(socket),'isSocket'))fail();
  }catch(e){
    if(requireUnix||!['EPERM','EACCES'].includes(e.code))throw e;
    // Local sandbox may deny socket creation. No TCP fallback. Exercise the
    // exact candidate in-process, and require a real Unix socket in CI.
    unix=false;t.diagnostic('Unix sockets unavailable locally; in-process fixture only; CI requires Unix');
  }
  const requests=[];
  const exchange=async(op,body)=>{
    requests.push({op,body:JSON.parse(JSON.stringify(body))});
    if(!unix)return candidate.execute(op,body);
    if(!safe(await lstat(dir),'isDirectory')||!safe(await lstat(socket),'isSocket'))fail();
    const raw=JSON.stringify(body);
    if(Buffer.byteLength(raw)>201000)fail();
    return new Promise((resolve,reject)=>{
      let done=false;
      const finish=(fn,value)=>{if(done)return;done=true;clearTimeout(timer);fn(value);};
      const q=request({socketPath:socket,path:'/'+op,method:'POST',agent:false,
        headers:{Host:'localhost','Content-Type':'application/json','Content-Length':Buffer.byteLength(raw)}},res=>{
        const chunks=[];let n=0;
        res.on('error',()=>finish(reject,Error('Fixture transport failed')));
        res.on('data',c=>{n+=c.length;if(n>18000000){q.destroy();finish(reject,Error('Fixture response too large'));}else chunks.push(c);});
        res.on('end',()=>{try{
          if(res.headers['content-type']!=='application/json; charset=utf-8')fail();
          finish(resolve,{status:res.statusCode,body:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)))});
        }catch{finish(reject,Error('Fixture transport rejected'));}});
      });
      const timer=setTimeout(()=>{q.destroy();finish(reject,Error('Fixture timeout'));},45000);
      q.on('error',()=>finish(reject,Error('Fixture transport failed')));q.end(raw);
    });
  };
  return {
    fixture,now,unix,requests,interlock,state,
    operator:createPrivateOperatorRehearsal({fixtureOnly:true,operatorApproved:true,exchange,now}),
    // No root approval file. This explicitly simulated test-only authority is
    // independent of the owner packet and the operator's decisions.
    mockAuthorize(summary,{expiresMs=Math.min(now()+60000,summary.reviewedMs+300000),digest=summary.digest}={}){
      mockApproval=parsePilotApproval({purpose:'bc1q21-mainnet-one-shot-v2',txid:summary.txid,digest,feeSats:summary.feeSats,
        reviewTip:summary.reviewTip,reviewHeight:summary.reviewHeight,reviewMedianTimePast:summary.reviewMedianTimePast,
        reviewedMs:summary.reviewedMs,expiresMs},now);write=true;
    },
    stopWrite:()=>write=false,stop:()=>allowed=false,advance:ms=>clockOffset+=ms,
    loseResponse:()=>forceLost=true,internalTipMismatch:()=>forceTipMismatch=true
  };
}
