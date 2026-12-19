// One read-only, fixed-public-fixture staging operation. No HTTP listener,
// user-supplied identifiers, signing, submission, scans, or retry loop.
import {createMainnetReadOnlyCandidate} from './mainnet-readonly-candidate.mjs';
import {CORE_READ_METHODS} from './restricted-core-rpc.mjs';
import {FIXTURE_ADDRESS,FIXTURE_SCRIPT} from '../tools/public-mainnet-fixture.mjs';

export const STAGE_LIMIT=16;
export const STAGE_CORE_BUDGET=8+4*STAGE_LIMIT;
export const STAGE_INDEX_BUDGET=12+STAGE_LIMIT;
export const STAGE_APPROVAL='bc1q21-fundraiser-fixed-readonly-stage-v1';
const fail=()=>{throw Error('Fixed staging probe unavailable');};
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
export function verifyStageApproval(value,nowMs=Date.now()){
  if(!value||Object.getPrototypeOf(value)!==Object.prototype||
    Object.keys(value).sort().join(',')!=='expiresMs,purpose,schema'||
    value.schema!==1||value.purpose!==STAGE_APPROVAL||
    !integer(nowMs,0,Number.MAX_SAFE_INTEGER)||
    !integer(value.expiresMs,nowMs+1,nowMs+300000))fail();
  return value.expiresMs;
}
export async function runFixedStageProbe({approved=false,rpc,fetcher,enabled,now=()=>performance.now()}={}){
  if(approved!==true||typeof rpc!=='function'||typeof fetcher!=='function'||
    typeof enabled!=='function'||typeof now!=='function'||enabled()!==true)fail();
  const start=now();let coreCalls=0,indexRequests=0;
  const check=()=>{const t=now();if(!Number.isFinite(t)||t<start||t-start>=40000||enabled()!==true)fail();};
  check();
  const service=createMainnetReadOnlyCandidate({network:'mainnet',operatorApproved:true,enabled,
    windowLimit:STAGE_LIMIT,deadlineMs:40000,
    rpc:async(method,...params)=>{
      check();if(!CORE_READ_METHODS.includes(method)||++coreCalls>STAGE_CORE_BUDGET)fail();
      if(method==='validateaddress'&&(params.length!==1||params[0]!==FIXTURE_ADDRESS))fail();
      const result=await rpc(method,...params);check();
      if(method==='validateaddress'&&(result?.isvalid!==true||result.address!==FIXTURE_ADDRESS||result.scriptPubKey!==FIXTURE_SCRIPT))fail();
      return result;
    },
    fetcher:async(url,options)=>{
      check();const u=new URL(url);
      if(u.protocol!=='https:'||u.port||u.username||u.password||u.search||u.hash||
        !['mempool.space','blockstream.info'].includes(u.hostname)||options?.method!=='GET'||
        options.redirect!=='error'||options.credentials!=='omit'||++indexRequests>STAGE_INDEX_BUDGET)fail();
      const result=await fetcher(url,options);check();return result;
    }});
  const reply=await service.execute('release-window',{address:FIXTURE_ADDRESS});
  check();const b=reply.body;
  // Positive bounded fixture only; empty, pending, deferred, or changed
  // evidence is a failed/unavailable probe rather than proof of zero funds.
  if(reply.status!==200||b?.address!==FIXTURE_ADDRESS||b.network!=='mainnet'||
    b.complete!==false||b.coverage!=='verified-known-outputs'||b.publicIndexAgreement!==true||
    b.coreVerifiedReturnedOutputs!==true||b.fresh!==true||
    !Array.isArray(b.utxos)||!integer(b.utxos.length,1,STAGE_LIMIT)||
    b.reportedOutputCount!==b.utxos.length||b.reportedConfirmedCount!==b.utxos.length||
    b.reportedPendingCount!==0||b.unverifiedReportedConfirmedCount!==0||
    b.utxos.some(u=>u.confirmed!==true||u.unspent!==true||!integer(u.value,1,2100000000000000)))fail();
  const totalSats=b.utxos.reduce((n,u)=>n+u.value,0);
  if(!integer(totalSats,1,2100000000000000))fail();
  return Object.freeze({scope:'fixed-public-fixture-only',verifiedOutputs:b.utxos.length,totalSats,
    elapsedMs:Math.round(now()-start),coreCalls,indexRequests,complete:false});
}
