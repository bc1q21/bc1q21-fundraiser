// Review-only interactive root approval helper for the separate web pilot.
// Input is the PUBLIC signed transaction intent copied from the private UI.
// No private keys/recovery words, no shell interpolation, no broadcast,
// no Core configuration change or prior-pilot state access.
import {createInterface} from 'node:readline/promises';
import {lstatSync,openSync,closeSync,fsyncSync,writeFileSync,fchmodSync,linkSync,unlinkSync,constants} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {join} from 'node:path';
import {parseOwnerIntent,ownerIntentSummary} from '../server/owner-web-intent.mjs';
import {APPROVAL_DIR,JOURNAL_DIR} from '../server/owner-web-approval.mjs';
import {ownerPaymentProof,validateOwnerPaymentProof} from '../server/owner-web-reconciliation.mjs';
const PROOF_DIR='/var/lib/bc1q21-fundraiser-web-reconciled';
const stop=()=>{throw Error('Owner approval stopped');};
const absent=p=>{try{lstatSync(p);return false;}catch(e){return e.code==='ENOENT';}};
function safety(){
  const d=lstatSync(APPROVAL_DIR),p=lstatSync(join(APPROVAL_DIR,'permit-write')),j=lstatSync(JOURNAL_DIR),a=lstatSync(PROOF_DIR);
  if(!d.isDirectory()||d.uid!==0||d.gid!==0||(d.mode&0o7777)!==0o755||
    !p.isFile()||p.uid!==0||p.gid!==0||p.nlink!==1||p.size!==0||(p.mode&0o7777)!==0o444||
    !a.isDirectory()||a.uid!==0||a.gid!==0||(a.mode&0o7777)!==0o700||!j.isDirectory()||j.uid===0||(j.mode&0o7777)!==0o700||!absent(join(JOURNAL_DIR,'unresolved.json'))||
    !absent(join(APPROVAL_DIR,'approval.json')))stop();
}
async function main(){
  if(process.getuid?.()!==0||process.argv.length!==3||process.argv[2]!=='--owner-approved-exact-web-payment'||!process.stdin.isTTY||!process.stdout.isTTY)stop();
  safety();
  const rl=createInterface({input:process.stdin,output:process.stdout,terminal:false});
  try{
    const line=await rl.question('Paste the one-line signed payment intent from the PRIVATE pilot (never the 12 words):\n');
    if(line.length>22000)stop();
    const i=parseOwnerIntent(JSON.parse(line)),summary=ownerIntentSummary(i);
    console.log(JSON.stringify(summary,null,2));
    console.log('Compare the source, destination, date, amounts, fee and exact digest with your browser and your own receiving wallet. This permits one real Bitcoin transaction only. A changed Bitcoin tip stops it.');
    if((await rl.question('To authorize, type the full transaction digest shown above: '))!==i.digest)stop();
    safety();if(!absent(join(JOURNAL_DIR,i.packet.txid+'.attempt.json')))stop();
    const n=Date.now(),raw={purpose:'bc1q21-owner-web-payment-v1',digest:i.digest,txid:i.packet.txid,issuedMs:n,expiresMs:n+300000};
    // Durable independent proof survives reboot; no signed bytes or words.
    const proof=validateOwnerPaymentProof(ownerPaymentProof(i));
    const proofFile=join(PROOF_DIR,i.packet.txid+'.authorization.json');
    const fd=openSync(proofFile,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|constants.O_NOFOLLOW,0o600);
    try{writeFileSync(fd,JSON.stringify(proof)+'\n');fsyncSync(fd);}finally{closeSync(fd);}
    const pd=openSync(PROOF_DIR,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(pd);}finally{closeSync(pd);}
    // Exclusive creation, root only. Partial/failed writes cannot authorize.
    const tmp=join(APPROVAL_DIR,'.approval-'+randomBytes(16).toString('hex'));
    const f=openSync(tmp,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|constants.O_NOFOLLOW,0o600);
    try{writeFileSync(f,JSON.stringify(raw)+'\n');fchmodSync(f,0o444);fsyncSync(f);}finally{closeSync(f);}
    try{linkSync(tmp,join(APPROVAL_DIR,'approval.json'));}finally{unlinkSync(tmp);}
    const d=openSync(APPROVAL_DIR,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(d);}finally{closeSync(d);}
    console.log('Exact owner authorization issued for five minutes. No transaction submitted by this helper.');
  }finally{rl.close();}
}
main().catch(()=>{console.error('Owner approval stopped — no broadcast requested.');process.exitCode=1;});
