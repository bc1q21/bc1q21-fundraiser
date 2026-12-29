// Review-only. Run from the verified immutable release as root, AFTER
// revoking the private writer permit and stopping the writer. No broadcast.
import {lstatSync,openSync,fstatSync,readFileSync,writeFileSync,closeSync,fsyncSync,unlinkSync,constants} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {APPROVAL_DIR,JOURNAL_DIR} from '../server/owner-web-approval.mjs';
import {verifyOwnerConfirmedPayment,validateOwnerPaymentProof} from '../server/owner-web-reconciliation.mjs';
import {createRestrictedCoreRpc} from '../server/restricted-core-rpc.mjs';
const ARCHIVE='/var/lib/bc1q21-fundraiser-web-reconciled',CREDENTIAL='/etc/bc1q21-fundraiser/core-reader';
const ENV={PATH:'/usr/sbin:/usr/bin:/sbin:/bin',LANG:'C',LC_ALL:'C'},UNIT='bc1q21-fundraiser-web-writer.service';
const fail=()=>{throw Error('Owner reconciliation stopped');};
const id=/^[0-9a-f]{64}$/;
const absent=p=>{try{lstatSync(p);return false;}catch(e){if(e.code==='ENOENT')return true;throw e;}};
const run=(p,...args)=>{
  const r=spawnSync(p,args,{env:ENV,encoding:'utf8',timeout:5000,maxBuffer:4096,stdio:['ignore','pipe','ignore']});
  if(r.status!==0||r.error)fail();return r.stdout.trim();
};
const dir=(p,uid,gid,mode)=>{const s=lstatSync(p);if(!s.isDirectory()||s.uid!==uid||s.gid!==gid||(s.mode&0o7777)!==mode)fail();return s;};
const sameStat=(a,b)=>['dev','ino','uid','gid','mode','size','nlink','mtimeMs','ctimeMs'].every(k=>a[k]===b[k]);
const read=(p,uid,gid,mode,max=8192)=>{
  const f=openSync(p,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{const s=fstatSync(f);if(!s.isFile()||s.uid!==uid||s.gid!==gid||s.nlink!==1||(s.mode&0o7777)!==mode||s.size<1||s.size>max)fail();
    const raw=readFileSync(f,'utf8');if(!sameStat(s,fstatSync(f)))fail();return {raw,stat:s};}
  finally{closeSync(f);}
};
const sync=p=>{const f=openSync(p,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(f);}finally{closeSync(f);}};
const durable=(p,data)=>{const f=openSync(p,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|constants.O_NOFOLLOW,0o600);try{writeFileSync(f,data);fsyncSync(f);}finally{closeSync(f);}};
const matches=(x,p)=>x.kind===p.kind&&x.txid===p.txid&&x.digest===p.digest&&Object.keys(x).length===3;
async function main(){
  if(process.getuid?.()!==0||!(/^[1-9][0-9]*$/).test(process.env.SUDO_UID||'')||
     process.argv.length!==4||!['--owner-confirmation-read-only','--owner-retire-confirmed-web-attempt'].includes(process.argv[2])||!id.test(process.argv[3]))fail();
  const txid=process.argv[3],retire=process.argv[2]==='--owner-retire-confirmed-web-attempt';
  process.umask(0o077);
  const u=run('/usr/bin/getent','passwd','bc1q21-fundraiser-web-write').split(':');
  const g=run('/usr/bin/getent','group','bc1q21-fundraiser-web').split(':');
  const uid=Number(u[2]),gid=Number(g[2]);
  if(u[0]!=='bc1q21-fundraiser-web-write'||g[0]!=='bc1q21-fundraiser-web'||!Number.isSafeInteger(uid)||uid<=0||!Number.isSafeInteger(gid)||gid<=0||Number(u[3])!==gid||u[5]!=='/nonexistent'||u[6]!=='/usr/sbin/nologin')fail();
  const rootProof=join(ARCHIVE,txid+'.authorization.json'),global=join(JOURNAL_DIR,'unresolved.json'),attempt=join(JOURNAL_DIR,txid+'.attempt.json'),accepted=join(JOURNAL_DIR,txid+'.accepted.json'),permit=join(APPROVAL_DIR,'permit-write'),approval=join(APPROVAL_DIR,'approval.json');
  function quiet(){
    dir(ARCHIVE,0,0,0o700);dir(JOURNAL_DIR,uid,gid,0o700);
    if(!absent(APPROVAL_DIR))dir(APPROVAL_DIR,0,0,0o755);
    if(!absent(permit)||!absent('/run/bc1q21-fundraiser-web-writer'))fail();
    const state=run('/usr/bin/systemctl','show',UNIT,'--property=ActiveState','--property=MainPID','--property=ControlPID').split('\n');
    if(!state.includes('ActiveState=inactive')&&!state.includes('ActiveState=failed'))fail();
    if(!state.includes('MainPID=0')||!state.includes('ControlPID=0'))fail();
  }
  quiet();
  const root=read(rootProof,0,0,0o600),p=validateOwnerPaymentProof(JSON.parse(root.raw));
  const a=read(global,uid,gid,0o600),b=read(attempt,uid,gid,0o600);
  if(p.txid!==txid||a.raw!==b.raw||!matches(JSON.parse(a.raw),p))fail();
  const c=absent(accepted)?null:read(accepted,uid,gid,0o600);
  if(c){const x=JSON.parse(c.raw);if(Object.keys(x).length!==2||x.txid!==p.txid||x.digest!==p.digest)fail();}
  const auth=absent(approval)?null:read(approval,0,0,0o444,512);
  if(auth){const x=JSON.parse(auth.raw);if(x.purpose!=='bc1q21-owner-web-payment-v1'||x.txid!==p.txid||x.digest!==p.digest)fail();}
  const check=()=>{
    quiet();
    for(const [path,prior] of [[rootProof,root],[global,a],[attempt,b],[accepted,c],[approval,auth]]){
      if(prior?!sameStat(lstatSync(path),prior.stat):!absent(path))fail();
    }
  };
  const credential=read(CREDENTIAL,0,0,0o600,128);
  if(!/^bc1q21fundraiser:[0-9a-f]{64}\n$/.test(credential.raw))fail();
  const rpc=await createRestrictedCoreRpc({network:'mainnet',operatorApproved:true,mainnetReadOnly:true,port:8332,credentialFile:CREDENTIAL});
  const proof=await verifyOwnerConfirmedPayment(p,rpc);check();
  if(retire){
    // Keep the root authorization proof, per-txid attempt and acceptance
    // evidence forever. First durably archive confirmation, then only
    // remove the expired/used volatile approval and global unresolved lock.
    const receipt=join(ARCHIVE,txid+'.confirmed.json');
    durable(receipt,JSON.stringify(proof)+'\n');sync(ARCHIVE);check();
    if(auth){unlinkSync(approval);sync(APPROVAL_DIR);}
    unlinkSync(global);sync(JOURNAL_DIR);
    console.log('OWNER_WEB_CONFIRMED_ATTEMPT_RETIRED — permanent evidence retained; writer remains stopped');
  }else console.log('OWNER_WEB_CONFIRMATION_PASS — no marker or service change');
  console.log(JSON.stringify(proof));
}
main().catch(()=>{console.error('Owner reconciliation stopped — no spend or retry; preserve all records.');process.exitCode=1;});
