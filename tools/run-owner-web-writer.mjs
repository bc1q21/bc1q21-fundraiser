// Review candidate only. Fixed systemd context; local socket, independent
// credentials and root-issued exact approval. No HTTP/TLS public listener.
import {lstatSync,chmodSync} from 'node:fs';
import {createOwnerWebCoreReader} from '../server/owner-web-core-reader.mjs';
import {createOwnerCoreWriter} from '../server/owner-web-core-writer.mjs';
import {createMainnetReadOnlyCandidate} from '../server/owner-web-read-candidate.mjs';
import {createOwnerPaymentService} from '../server/owner-web-payment.mjs';
import {createOwnerPaymentJournal,createPublicPaymentJournal,loadOwnerApproval,APPROVAL_DIR} from '../server/owner-web-approval.mjs';
import {createOwnerWriterSocket,WEB_WRITER_DIR,WEB_WRITER_SOCKET} from '../server/owner-web-writer-socket.mjs';
const fail=()=>{throw Error('Private owner writer stopped');};
const publicMode=process.argv[2]==='--owner-approved-public-web-writer';
const control=publicMode?'/etc/bc1q21-fundraiser-public-control':APPROVAL_DIR;
let revoked=false;
function enabled(){
  if(revoked)return false;
  try{
    const d=lstatSync(control),p=lstatSync(control+'/permit-write');
    if(d.isDirectory()&&d.uid===0&&d.gid===0&&(d.mode&0o7777)===0o755&&
      p.isFile()&&p.uid===0&&p.gid===0&&p.nlink===1&&p.size===0&&(p.mode&0o7777)===0o444)return true;
  }catch{}
  revoked=true;return false;
}
async function main(){
  if(process.argv.length!==3||!['--owner-approved-private-web-writer','--owner-approved-automatic-web-writer','--owner-approved-public-web-writer'].includes(process.argv[2])||
     process.env.CREDENTIALS_DIRECTORY!=='/run/credentials/bc1q21-fundraiser-web-writer.service'||!process.getuid?.()||!enabled())fail();
  const d=lstatSync(WEB_WRITER_DIR);
  if(!d.isDirectory()||d.uid!==process.getuid()||d.gid!==process.getgid()||(d.mode&0o7777)!==0o750)fail();
  const automatic=publicMode||process.argv[2]==='--owner-approved-automatic-web-writer';
  const journal=publicMode?createPublicPaymentJournal():createOwnerPaymentJournal(undefined,{automatic});if(!journal.ready())fail();
  const rpc=await createOwnerWebCoreReader({operatorApproved:true,enabled,writerContext:true,allowPendingFunding:automatic});
  const read=createMainnetReadOnlyCandidate({network:'mainnet',operatorApproved:true,rpc,enabled,fetcher:globalThis.fetch,allowPendingFunding:automatic,publicMode});
  const writer=await createOwnerCoreWriter({operatorApproved:true,enabled,automatic,publicMode});
  const service=createOwnerPaymentService({operatorApproved:true,read,writer,approval:automatic?()=>enabled():loadOwnerApproval,journal,enabled,allowPendingFunding:automatic,publicMode});
  const server=createOwnerWriterSocket(service,{automatic,publicMode}),close=()=>{server.closeAllConnections();server.close(()=>process.exit(0));};
  for(const sig of ['SIGINT','SIGTERM','SIGHUP'])process.once(sig,close);
  server.once('error',()=>{console.error('Private owner writer stopped');process.exit(1);});
  server.listen(WEB_WRITER_SOCKET,()=>{chmodSync(WEB_WRITER_SOCKET,0o660);console.log(publicMode?'Public Fundraiser writer ready':automatic?'Private automatic payment writer ready':'Private owner writer ready — exact approval required');});
  setInterval(()=>{if(!enabled())close();},1000).unref();
}
main().catch(()=>{console.error('Private owner writer stopped');process.exitCode=1;});
