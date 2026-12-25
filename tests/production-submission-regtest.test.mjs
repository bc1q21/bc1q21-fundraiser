import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,mkdir,rm,readFile,chmod,symlink} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer} from 'node:http';
import {createSubmissionInterlock} from '../server/submission-interlock.mjs';
import {createProductionSubmissionRegtest,createRoleSeparatedRegtest} from '../server/production-submission-regtest.mjs';
import {createDedicatedRegtestRpc,CORE_READ_METHODS,CORE_SUBMISSION_METHODS} from '../server/restricted-core-rpc.mjs';
const hash='11'.repeat(32),fresh=Math.floor(Date.now()/1000),id=x=>x.repeat(64);
const payload=(x='a')=>({hex:x.repeat(2),txid:id(x),feeSats:200});
const approved=p=>({...p,approved:true});
async function fixture(t,extra={}){
  const directory=await mkdtemp(join(tmpdir(),'fundraiser-submit-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const interlock=createSubmissionInterlock(directory);
  let now=1000,tip=hash,enabled=true,write=true,lost=false,deny=false,hold,started;
  const calls=[],sent=[];
  const writer=async(method,...args)=>{
    calls.push([method,...args]);
    if(method==='getblockchaininfo')return {chain:'regtest',blocks:100,headers:100,initialblockdownload:false,mediantime:fresh,bestblockhash:tip};
    if(method==='getchainstates')return {headers:100,chainstates:[{blocks:100,validated:true,bestblockhash:tip}]};
    if(method==='decoderawtransaction'){if(hold){started();await hold;}return {txid:id(args[0][0]),vsize:100};}
    if(method==='testmempoolaccept'){assert.equal(args[1],0.01);return [{txid:id(args[0][0][0]),allowed:!deny,vsize:100,fees:{base:0.000002}}];}
    if(method==='sendrawtransaction'){
      assert.deepEqual(args.slice(1),[0.01,0]);
      assert.equal(interlock.available(),false);
      assert.equal((await readFile(join(directory,'submission-pending'))).length,0);
      sent.push(args[0]);if(lost)throw Error('simulated lost response');
      return id(args[0][0]);
    }
    throw Error('Unexpected RPC');
  };
  const options={network:'regtest',operatorApproved:true,read:{execute:async()=>({status:200,body:{readOnly:true}})},writer,interlock,
    enabled:()=>enabled,writesEnabled:()=>write,now:()=>now,...extra};
  return {service:createProductionSubmissionRegtest(options),options,directory,interlock,calls,sent,
    advance:n=>now+=n,tip:()=>tip='22'.repeat(32),stop:()=>enabled=false,disableWrite:()=>write=false,enableWrite:()=>write=true,
    lose:()=>lost=true,deny:()=>deny=true,hold:()=>{let release;hold=new Promise(r=>release=r);const waiting=new Promise(r=>started=r);return {waiting,release};}};
}
test('independent persistent safety bit: exclusive begin, no data, crash reload locked, only owner of successful attempt clears',async t=>{
  const f=await fixture(t),p=join(f.directory,'submission-pending');
  assert.equal(f.interlock.available(),true);
  f.interlock.begin();assert.equal((await readFile(p)).length,0);
  const restarted=createSubmissionInterlock(f.directory);
  assert.equal(restarted.available(),false);assert.throws(()=>restarted.begin());assert.throws(()=>restarted.accepted());
  f.interlock.accepted();assert.equal(restarted.available(),true);
  await symlink('/does-not-exist',p);assert.equal(restarted.available(),false);
  await rm(p);await chmod(f.directory,0o755);assert.equal(restarted.available(),false);
  await chmod(f.directory,0o700);await rm(f.directory,{recursive:true});assert.equal(restarted.available(),false);
});
test('bounded independent approvals, shared slot, no raw retention, exact two-call fee caps and one-time submission',async t=>{
  const f=await fixture(t,{maxTickets:2}),s=f.service,a=payload(),b=payload('b'),c=payload('c');
  assert.throws(()=>createProductionSubmissionRegtest({...f.options,network:'mainnet'}));
  assert.equal((await s.execute('broadcast',approved(a))).status,503);
  assert.equal((await s.execute('preflight',a)).status,200);
  assert.equal((await s.execute('preflight',b)).status,200);
  assert.equal((await s.execute('preflight',c)).status,429);
  assert.equal((await s.execute('broadcast',approved(c))).status,503);
  assert.equal((await s.execute('broadcast',approved(a))).status,200);
  assert.equal((await s.execute('broadcast',approved(b))).status,200);
  assert.equal((await s.execute('broadcast',approved(a))).status,503);
  assert.deepEqual(f.sent,['aa','bb']);
  assert.equal(f.interlock.available(),true);
  assert.equal((await s.execute('preflight',c)).status,200);
  assert.equal((await s.execute('getwalletinfo',{})).status,404);
  assert.equal((await s.execute('receipt',{txid:id('a'),words:'SECRET'})).status,400);
});
test('expires, changes tip or fee, stop and denial never submit; read available when only writes disabled',async t=>{
  for(const mode of ['ttl','tip','fee','stop','disable','deny']){
    const f=await fixture(t,{ttlMs:1000}),s=f.service,a=payload();
    assert.equal((await s.execute('preflight',a)).status,200);
    if(mode==='ttl')f.advance(1000);
    if(mode==='tip')f.tip();
    if(mode==='stop')f.stop();
    if(mode==='disable')f.disableWrite();
    if(mode==='deny')f.deny();
    assert.equal((await s.execute('broadcast',approved(mode==='fee'?{...a,feeSats:201}:a))).status,503);
    assert.equal(f.sent.length,0);
    if(mode==='disable'){assert.equal((await s.execute('tip',{})).status,200);f.enableWrite();assert.equal((await s.execute('broadcast',approved(a))).status,503);}
  }
});
test('lost response persists safety bit across restart, readers remain and no public retry/reset',async t=>{
  const f=await fixture(t),a=payload(),s=f.service;
  await s.execute('preflight',a);f.lose();
  assert.equal((await s.execute('broadcast',approved(a))).body.outcome,'uncertain');
  assert.deepEqual(f.sent,['aa']);
  const restarted=createProductionSubmissionRegtest({...f.options,interlock:createSubmissionInterlock(f.directory)});
  assert.equal((await restarted.execute('preflight',a)).body.outcome,'uncertain');
  assert.equal((await restarted.execute('broadcast',approved(a))).body.outcome,'uncertain');
  assert.equal((await restarted.execute('receipt',{txid:a.txid})).status,200);
  assert.equal((await restarted.execute('reset',{})).status,404);
  assert.deepEqual(f.sent,['aa']);
});
test('busy held until actual operation settles; no queue; quota counted and rolling',async t=>{
  const f=await fixture(t,{maxWrites:2,intervalMs:1000}),s=f.service,a=payload(),b=payload('b');
  const h=f.hold(),running=s.execute('preflight',a);await h.waiting;
  assert.equal((await s.execute('tip',{})).status,429);
  assert.equal((await s.execute('preflight',b)).status,429);
  h.release();assert.equal((await running).status,200);
  assert.equal((await s.execute('preflight',b)).status,200);
  assert.equal((await s.execute('broadcast',approved(a))).status,429);
  f.advance(1001);assert.equal((await s.execute('broadcast',approved(a))).status,200);
});
test('dedicated roles reject wrong creds, network, RPC methods and unsafe parameters; startup probes Core deny',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'fundraiser-roles-'));
  const secret='c'.repeat(64),users={reader:'bc1q21fundraiser-reader-test',submitter:'bc1q21fundraiser-submitter-test'},calls=[];
  let wrongDeny=false;
  const http=createServer(async(req,res)=>{
    let raw='';for await(const c of req)raw+=c;const q=JSON.parse(raw);
    const role=Object.keys(users).find(r=>req.headers.authorization==='Basic '+Buffer.from(users[r]+':'+secret).toString('base64'));
    assert.ok(role);calls.push([role,q.method,q.params]);
    if(!(role==='reader'?CORE_READ_METHODS:CORE_SUBMISSION_METHODS).includes(q.method)&&!wrongDeny){res.writeHead(403);res.end();return;}
    const result=q.method==='getblockchaininfo'?{chain:'regtest',blocks:10,headers:10,initialblockdownload:false,mediantime:fresh,bestblockhash:hash}:
      q.method==='getchainstates'?{headers:10,chainstates:[{blocks:10,bestblockhash:hash,validated:true}]}:null;
    res.end(JSON.stringify({jsonrpc:'2.0',id:q.id,result}));
  });
  await new Promise(r=>http.listen(0,'127.0.0.1',r));
  t.after(async()=>{http.closeAllConnections();await new Promise(r=>http.close(r));await rm(dir,{recursive:true,force:true});});
  const opt={network:'regtest',operatorApproved:true,port:http.address().port};
  for(const [r,u] of Object.entries(users))await writeFile(join(dir,r),u+':'+secret,{mode:0o600});
  const reader=await createDedicatedRegtestRpc({...opt,role:'reader',credentialFile:join(dir,'reader')});
  const writer=await createDedicatedRegtestRpc({...opt,role:'submitter',credentialFile:join(dir,'submitter')});
  const before=calls.length;
  await assert.rejects(()=>reader('sendrawtransaction','00',0.01,0));
  await assert.rejects(()=>writer('gettxout',hash,0,true));
  await assert.rejects(()=>writer('testmempoolaccept',['00']));
  await assert.rejects(()=>writer('testmempoolaccept',['00'],0));
  await assert.rejects(()=>writer('sendrawtransaction','00',0.01,0.01));
  await assert.rejects(()=>writer('scantxoutset','start',[]));
  await assert.rejects(()=>createDedicatedRegtestRpc({...opt,network:'mainnet',role:'submitter',credentialFile:join(dir,'submitter')}));
  await assert.rejects(()=>createDedicatedRegtestRpc({...opt,role:'submitter',credentialFile:join(dir,'reader')}));
  await assert.rejects(()=>createRoleSeparatedRegtest({...opt,network:'mainnet'}));
  assert.equal(calls.length,before);
  await writer('testmempoolaccept',['00'],0.01);await writer('sendrawtransaction','00',0.01,0);
  assert.deepEqual(calls.slice(-2).map(c=>c.slice(1)),[['testmempoolaccept',[['00'],0.01]],['sendrawtransaction',['00',0.01,0]]]);
  wrongDeny=true;
  await assert.rejects(()=>createDedicatedRegtestRpc({...opt,role:'reader',credentialFile:join(dir,'reader')}));
});
