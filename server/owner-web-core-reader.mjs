// New private owner-web reader. The prior one-shot unit, credential and
// state paths are untouched. No wallet, scan, preflight or send method.
import {spawnSync} from 'node:child_process';
import {open,lstat,constants} from 'node:fs/promises';
import {credentialAclIsPrivate} from './systemd-reader-credential.mjs';
import {verifyRestrictedCoreReadiness,CORE_READ_METHODS} from './restricted-core-rpc.mjs';
import {RegtestRpcRejected} from './regtest-rpc.mjs';
const DIR='/run/credentials/bc1q21-fundraiser-web-reader.service';
const WRITE_DIR='/run/credentials/bc1q21-fundraiser-web-writer.service';
const ROLE='bc1q21fundraiser';
const fail=()=>{throw Error('Owner website reader unavailable');};
const ID=/^[0-9a-f]{64}$/,HEX=/^(?:[0-9a-f]{2})+$/,ADDRESS=/^[0-9A-Za-z]{14,90}$/;
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
export function ownerReadParams(method,p,allowPendingFunding=false){
  if(!CORE_READ_METHODS.includes(method)||!Array.isArray(p))return false;
  switch(method){
    case 'getblockchaininfo':case 'getchainstates':return p.length===0;
    case 'validateaddress':return p.length===1&&typeof p[0]==='string'&&ADDRESS.test(p[0]);
    case 'getblockhash':return p.length===1&&int(p[0],0,0xffffffff);
    case 'gettxout':return p.length===3&&typeof p[0]==='string'&&ID.test(p[0])&&int(p[1],0,0xfffffffe)&&p[2]===true;
    case 'getrawtransaction':return typeof p[0]==='string'&&ID.test(p[0])&&p[1]===0&&((p.length===3&&typeof p[2]==='string'&&ID.test(p[2]))||(allowPendingFunding===true&&p.length===2));
    case 'decoderawtransaction':return p.length===1&&typeof p[0]==='string'&&p[0].length<=2000000&&HEX.test(p[0]);
    default:return false;
  }
}
const ACL_PROBE=String.raw`import os,stat,sys
fd=3
s=os.fstat(fd)
if not stat.S_ISREG(s.st_mode) or s.st_uid!=0 or stat.S_IMODE(s.st_mode)!=0o440 or not os.fstatvfs(fd).f_flag & os.ST_RDONLY:
    sys.exit(1)
sys.stdout.write(os.getxattr(fd,'system.posix_acl_access').hex())`;
export async function getOwnerWebCredential(name,writerContext=false){
  const directory=writerContext===true?WRITE_DIR:DIR;
  if(!(writerContext===true?['core-reader','core-submitter']:['core-reader','owner-web-token-digest']).includes(name)||process.env.CREDENTIALS_DIRECTORY!==directory||!process.getuid?.())fail();
  const dir=await lstat(directory);
  if(!dir.isDirectory()||dir.uid!==0||(dir.mode&0o027))fail();
  const f=await open(directory+'/'+name,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const a=await f.stat();
    if(!a.isFile()||a.uid!==0||(a.mode&0o7777)!==0o440||a.size<64||a.size>128)fail();
    const p=spawnSync('/usr/bin/python3',['-I','-B','-c',ACL_PROBE],{
      stdio:['ignore','pipe','ignore',f.fd],encoding:'ascii',timeout:5000,maxBuffer:256,
      env:{PATH:'/usr/bin:/bin',LANG:'C',LC_ALL:'C'}
    });
    if(p.status!==0||p.error||!/^([0-9a-f]{2}){44}$/.test(p.stdout||'')||
      !credentialAclIsPrivate(Buffer.from(p.stdout,'hex'),process.getuid()))fail();
    const data=await f.readFile('utf8'),b=await f.stat();
    if(a.ino!==b.ino||a.dev!==b.dev||a.size!==b.size||a.mtimeMs!==b.mtimeMs||a.ctimeMs!==b.ctimeMs)fail();
    return data;
  }finally{await f.close();}
}
export async function ownerWebTokenDigest(){
  const data=await getOwnerWebCredential('owner-web-token-digest');
  if(!/^[0-9a-f]{64}\n$/.test(data))fail();
  return data.trim();
}
export async function createOwnerWebCoreReader({operatorApproved=false,enabled,writerContext=false,allowPendingFunding=false}={}){
  if(operatorApproved!==true||typeof enabled!=='function'||enabled()!==true)fail();
  const value=await getOwnerWebCredential('core-reader',writerContext);
  if(!new RegExp('^'+ROLE+':[0-9a-f]{64}\\n$').test(value))fail();
  const auth=Buffer.from(value.trim(),'ascii').toString('base64');
  let id=0,active=false;
  async function wire(method,params,denial=false){
    if(active||enabled()!==true)fail();active=true;
    let response,reader;
    try{
      const seq=++id;
      response=await fetch('http://127.0.0.1:8332/',{method:'POST',cache:'no-store',redirect:'error',
        headers:{'content-type':'application/json','authorization':'Basic '+auth},
        signal:AbortSignal.timeout(5000),body:JSON.stringify({jsonrpc:'2.0',id:seq,method,params})});
      if(denial){const ok=response.status===403;await response.body?.cancel();if(!ok)fail();return;}
      if(!response.body)fail();
      reader=response.body.getReader();const chunks=[];let size=0;
      for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>4000000)fail();chunks.push(value);}
      const result=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,size)));
      if(result?.id!==seq)fail();
      if(result.error&&Number.isSafeInteger(result.error.code))throw new RegtestRpcRejected(result.error.code);
      if(!response.ok||result.error||!Object.hasOwn(result,'result')||enabled()!==true)fail();
      return result.result;
    }catch(e){
      try{await (reader?reader.cancel():response?.body?.cancel());}catch{}
      if(e instanceof RegtestRpcRejected)throw e;fail();
    }finally{reader?.releaseLock();active=false;}
  }
  const rpc=async(method,...params)=>{if(!ownerReadParams(method,params,allowPendingFunding))fail();return wire(method,params);};
  await verifyRestrictedCoreReadiness(rpc,'mainnet');
  // Fixed harmless disallowed methods only; never probe a real transaction.
  await wire('getnetworkinfo',[],true);
  await wire('testmempoolaccept',[['00'],0.01],true);
  if(enabled()!==true)fail();
  return rpc;
}
