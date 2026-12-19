// Mainnet-shaped submission rehearsal. No live credential, listener,
// transport or production activation. The caller supplies a synthetic RPC.
import {createHash} from 'node:crypto';
import {createMainnetReadOnlyCandidate} from './mainnet-readonly-candidate.mjs';
import {verifyRestrictedCoreReadiness} from './restricted-core-rpc.mjs';
import {validatePublicRequest} from './public-request.mjs';
const candidates=new WeakSet();
const fail=()=>{throw Error('Submission unavailable');};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const key=data=>createHash('sha256').update(data.hex).digest('hex');
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
function sats(value){
  if(typeof value!=='number'||!Number.isFinite(value)||value<=0||value>0.01||Number(value.toFixed(8))!==value)fail();
  return Math.round(value*1e8);
}
// No raw transaction retained by the coordinator. One short-lived preflight
// digest, tied to the exact txid, fee, tip and single explicit submission.
// Used solely with the isolated fixture. Real RPC activation requires a
// separately reviewed credential/transport and owner approval.
export function createMainnetSubmissionRehearsal({network,operatorApproved=false,rehearsalOnly=false,
  simulatedRpc,simulatedFetch,enabled,now=()=>performance.now(),wallClock=()=>Date.now(),
  deadlineMs=40000,preflightTtlMs=90000,intervalMs=60000,maxSubmissions=8,maxLookups=2,maxOther=12}={}){
  if(network!=='mainnet'||operatorApproved!==true||rehearsalOnly!==true||
     typeof simulatedRpc!=='function'||typeof simulatedFetch!=='function'||typeof enabled!=='function'||
     typeof now!=='function'||typeof wallClock!=='function'||!int(deadlineMs,100,40000)||
     !int(preflightTtlMs,1000,120000)||!int(intervalMs,1000,60000)||!int(maxSubmissions,2,12))fail();
  const read=createMainnetReadOnlyCandidate({network,operatorApproved,rpc:simulatedRpc,fetcher:simulatedFetch,
    enabled,now,wallClock,deadlineMs,intervalMs,maxLookups,maxOther});
  let active=false,writeFault=false,ticket=null,last=-Infinity,starts=[];
  const result=(status,body)=>({status,body:{...body,rehearsal:true}});
  const clock=()=>{const n=now();if(!Number.isFinite(n)||n<last)fail();last=n;return n;};
  const ops=new Set(['tip','funding-window','release-window','receipt','preflight','broadcast']);
  const service=Object.freeze({async execute(op,data){
    if(!ops.has(op))return result(404,{error:'Operation unavailable'});
    try{validatePublicRequest(op,data);}catch{return result(400,{error:'Invalid public request'});}
    if(enabled()!==true)return result(503,{error:'Rehearsal unavailable'});
    if(active)return result(429,{error:'Rehearsal busy; retry explicitly'});
    active=true;
    const writing=op==='preflight'||op==='broadcast';
    let attempted=false;
    try{
      if(!writing){const r=await read.execute(op,data);return result(r.status,r.body);}
      if(writeFault)return result(503,{error:'Submission locked; check exact transaction state',outcome:'uncertain'});
      const t=clock();starts=starts.filter(n=>t-n<intervalMs);
      if(starts.length>=maxSubmissions)return result(429,{error:'Submission busy; retry explicitly'});
      starts.push(t);
      const prior=ticket;ticket=null;
      const end=performance.now()+deadlineMs;
      const check=()=>{if(enabled()!==true||performance.now()>=end)fail();};
      let calls=0;
      const rpc=async(method,...args)=>{
        check();
        if(!['getblockchaininfo','getchainstates','decoderawtransaction','testmempoolaccept','sendrawtransaction'].includes(method)||++calls>9)fail();
        const value=await simulatedRpc(method,...args);check();return value;
      };
      const anchor=await verifyRestrictedCoreReadiness(rpc,'mainnet',{now:wallClock});
      const digest=key(data);
      if(op==='broadcast'&&(!prior||clock()>prior.expires||prior.digest!==digest||prior.txid!==data.txid||
        prior.feeSats!==data.feeSats||!same(prior.anchor,anchor)))fail();
      const decoded=await rpc('decoderawtransaction',data.hex);
      if(decoded?.txid!==data.txid||!int(decoded.vsize,1,100000)||data.feeSats>decoded.vsize*1000)fail();
      const accepted=await rpc('testmempoolaccept',[data.hex],0.01);
      const a=accepted?.[0];
      if(!Array.isArray(accepted)||accepted.length!==1||a?.txid!==data.txid||a.allowed!==true||
         a.vsize!==decoded.vsize||sats(a.fees?.base)!==data.feeSats)fail();
      const after=await verifyRestrictedCoreReadiness(rpc,'mainnet',{now:wallClock});
      if(!same(anchor,after))fail();
      if(op==='preflight'){
        ticket={digest,txid:data.txid,feeSats:data.feeSats,anchor,expires:clock()+preflightTtlMs};
        return result(200,{allowed:true,txid:data.txid,feeSats:data.feeSats});
      }
      check();attempted=true;
      const txid=await rpc('sendrawtransaction',data.hex,0.01,0);
      if(txid!==data.txid)fail();
      return result(200,{accepted:true,txid});
    }catch{
      ticket=null;
      if(attempted){writeFault=true;return result(503,{error:'Submission outcome uncertain; check exact transaction before any retry',outcome:'uncertain'});}
      return result(503,{error:'Preflight or approval unavailable; review again; no submission attempted',outcome:'not-submitted'});
    }finally{active=false;}
  }});
  candidates.add(service);return service;
}
export const isMainnetSubmissionRehearsal=service=>candidates.has(service);
