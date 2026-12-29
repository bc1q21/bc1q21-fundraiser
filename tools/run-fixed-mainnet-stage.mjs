// REVIEW ONLY until the owner separately authorizes installation and the
// exact fixed read-only VPS stage. Never called by CI or a public route.
import {open,constants,lstat} from 'node:fs/promises';
import {lstatSync} from 'node:fs';
import {createRestrictedCoreRpc} from '../server/restricted-core-rpc.mjs';
import {runFixedStageProbe,verifyStageApproval} from '../server/fixed-stage-probe.mjs';

const DIR='/run/credentials/bc1q21-fundraiser-stage.service';
const CONTROL='/etc/bc1q21-fundraiser';
const fail=()=>{throw Error('Stage approval or readiness unavailable');};
async function approval(){
  const f=await open(DIR+'/stage-approval',constants.O_RDONLY|constants.O_NOFOLLOW);
  try{
    const st=await f.stat();
    if(!st.isFile()||st.size<1||st.size>256||(st.mode&0o077)||
      (st.uid!==0&&st.uid!==process.getuid()))fail();
    return verifyStageApproval(JSON.parse(await f.readFile('utf8')));
  }finally{await f.close();}
}
try{
  if(process.argv.length!==3||process.argv[2]!=='--owner-approved-fixed-readonly-stage'||
    process.versions.node.split('.')[0]!=='24'||typeof process.getuid!=='function'||process.getuid()===0||
    process.env.CREDENTIALS_DIRECTORY!==DIR)fail();
  const expires=await approval();
  const st=await lstat(CONTROL);
  if(!st.isDirectory()||st.uid!==0||(st.mode&0o022))fail();
  // Root-owned directory; any marker object disables. Inability to check
  // also disables. Operator can stop this one-shot service independently.
  const enabled=()=>{
    if(Date.now()>=expires)return false;
    try{lstatSync(CONTROL+'/stage-stop');return false;}
    catch(e){return e?.code==='ENOENT';}
  };
  if(!enabled())fail();
  // Startup readiness and negative permission check precede the one
  // bounded lookup. Credential is never printed or made available to JS UI.
  const start=performance.now();
  const rpc=await createRestrictedCoreRpc({network:'mainnet',operatorApproved:true,
    mainnetReadOnly:true,port:8332,credentialFile:DIR+'/core-reader',timeoutMs:5000});
  if(!enabled())fail();
  const result=await runFixedStageProbe({approved:true,rpc,fetcher:globalThis.fetch,enabled});
  if(!enabled())fail();
  console.log('FIXED_READONLY_STAGE_PASS '+JSON.stringify({...result,totalElapsedMs:Math.round(performance.now()-start)}));
}catch{
  console.error('FIXED_READONLY_STAGE_UNAVAILABLE — stop and review; no automatic retry');
  process.exitCode=1;
}
