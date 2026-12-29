// Review candidate only. Separate private service; no wallet or writer
// credential, prior marker, approval, or production deploy hook.
import {lstatSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {createOwnerWebCoreReader,ownerWebTokenDigest} from '../server/owner-web-core-reader.mjs';
import {createMainnetReadOnlyCandidate} from '../server/owner-web-read-candidate.mjs';
import {createOwnerWebGateway} from '../server/owner-web-gateway.mjs';
import {ownerFeeEstimate} from '../server/owner-web-fees.mjs';
const CONTROL='/run/bc1q21-fundraiser-web-control';
const fail=()=>{throw Error('Owner web reader stopped');};
export function ownerWebControl(inspect=lstatSync,control=CONTROL){
  let armed=false,revoked=false;
  return ()=>{
    if(revoked)return false;
    let ok=false;
    try{
      const d=inspect(control),f=inspect(control+'/permit-read');
      ok=d.isDirectory()&&d.uid===0&&d.gid===0&&(d.mode&0o7777)===0o755&&
        f.isFile()&&f.uid===0&&f.gid===0&&f.nlink===1&&f.size===0&&(f.mode&0o7777)===0o444;
    }catch{}
    if(armed&&!ok)revoked=true;if(ok)armed=true;
    return ok&&!revoked;
  };
}
async function main(){
  if(process.argv.length!==3||!['--owner-approved-private-web-read-only','--owner-approved-private-web-payment-pilot','--owner-approved-automatic-web-payment-pilot','--owner-approved-public-web-reader'].includes(process.argv[2])||
    process.env.CREDENTIALS_DIRECTORY!=='/run/credentials/bc1q21-fundraiser-web-reader.service'||!process.getuid?.())fail();
  const publicMode=process.argv[2]==='--owner-approved-public-web-reader';
  const enabled=ownerWebControl(lstatSync,publicMode?'/etc/bc1q21-fundraiser-public-control':CONTROL);
  if(!enabled())fail();
  const tokenDigest=await ownerWebTokenDigest();
  const automatic=publicMode||process.argv[2]==='--owner-approved-automatic-web-payment-pilot';
  const rpc=await createOwnerWebCoreReader({operatorApproved:true,enabled,allowPendingFunding:automatic});
  const read=createMainnetReadOnlyCandidate({network:'mainnet',operatorApproved:true,rpc,enabled,fetcher:globalThis.fetch,allowPendingFunding:automatic,publicMode});
  const paymentPilot=automatic||process.argv[2]==='--owner-approved-private-web-payment-pilot';
  const payments=paymentPilot?(await import('../server/owner-web-writer-socket.mjs')).ownerWriterClient({automatic,publicMode}):undefined;
  const server=createOwnerWebGateway({operatorApproved:true,tokenDigest,read,enabled,feeQuote:()=>ownerFeeEstimate({enabled,publicMode}),paymentPilot,payments,automatic,publicMode});
  const close=()=>{server.closeAllConnections();server.close(()=>process.exit(0));};
  process.once('SIGTERM',close);process.once('SIGINT',close);process.once('SIGHUP',close);
  server.once('error',()=>{console.error('Owner web reader stopped');process.exit(1);});
  if(!enabled())fail();
  server.listen(18767,'127.0.0.1',()=>console.log(publicMode?'Public Fundraiser gateway ready':paymentPilot?(automatic?'Private automatic payment gateway ready':'Owner web payment gateway ready — exact writer approval required'):'Owner web reader ready — read-only, no payment capability'));
  const tick=setInterval(()=>{if(!enabled()){clearInterval(tick);close();}},1000);tick.unref();
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  main().catch(()=>{console.error('Owner web reader stopped');process.exitCode=1;});
}
