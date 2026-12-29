// Manual private service entrypoint. No activation by import, no user port,
// credential path, public bind or relayed generic RPC. systemd owns runtime.
import {lstatSync} from 'node:fs';
import {createPrivateMainnetReader} from '../server/private-mainnet-reader.mjs';
import {createPrivateMainnetSubmission} from '../server/private-mainnet-submission.mjs';
import {privateControl,privateSocketDirectorySafe,SOCKET,createOwnerSocketServer} from '../server/private-pilot-transport.mjs';
import {PRIVATE_READER_DIRECTORY} from '../server/systemd-reader-credential.mjs';
const fail=()=>{throw Error('Private service unavailable');};
async function main(){
  const mode=process.argv[2];
  if(process.argv.length!==3||!['--owner-approved-private-read-only','--owner-approved-one-shot-pilot'].includes(mode)||
    process.env.CREDENTIALS_DIRECTORY!==PRIVATE_READER_DIRECTORY||!privateSocketDirectorySafe())fail();
  // Never replace an existing socket or other path. No stale-socket cleanup.
  try{lstatSync(SOCKET);fail();}catch(e){if(e.code!=='ENOENT')throw e;}
  process.umask(0o077);
  const gate=privateControl(),pilot=mode==='--owner-approved-one-shot-pilot';
  let stopping=false;
  const control={enabled:()=>!stopping&&gate.enabled(),writesEnabled:()=>!stopping&&gate.writesEnabled()};
  if(!control.enabled()||(pilot&&!control.writesEnabled()))fail();
  const args={operatorApproved:true,enabled:control.enabled,writesEnabled:control.writesEnabled};
  const candidate=await (pilot?createPrivateMainnetSubmission(args):createPrivateMainnetReader(args));
  if(!control.enabled()||(pilot&&!control.writesEnabled()))fail();
  const server=createOwnerSocketServer({candidate,control,pilot});
  server.on('error',()=>{console.error('PRIVATE_SERVICE_UNAVAILABLE');process.exit(1);});
  server.listen({path:SOCKET,readableAll:false,writableAll:false},()=>{
    try{
      const st=lstatSync(SOCKET);
      if(!st.isSocket()||st.uid!==process.getuid()||st.gid!==process.getgid()||(st.mode&0o077)!==0)fail();
      console.log(pilot?'PRIVATE_ONE_SHOT_PILOT_READY':'PRIVATE_READ_ONLY_READY');
    }catch{server.close();process.exit(1);}
  });
  // Stop accepting new operations immediately. A write already in flight
  // may have reached Core; the durable marker remains for reconciliation.
  const stop=()=>{stopping=true;server.close(()=>process.exit(0));server.closeIdleConnections();};
  process.once('SIGTERM',stop);process.once('SIGINT',stop);
}
main().catch(()=>{console.error('PRIVATE_SERVICE_UNAVAILABLE');process.exitCode=1;});
