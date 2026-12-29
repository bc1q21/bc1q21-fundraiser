// Shared durable submission coordinator, with separate regtest and
// explicitly approved one-shot mainnet pilot entry points. No listener.
// One active operation; immutable role-separated RPC capabilities; bounded
// volatile preflight digests; zero customer records, persistent safety bit.
import {createHash} from 'node:crypto';
import {createDedicatedRegtestRpc,verifyRestrictedCoreReadiness,CORE_SUBMISSION_METHODS} from './restricted-core-rpc.mjs';
import {createProductionCandidateRegtest} from './production-candidate-regtest.mjs';
import {createSubmissionInterlock} from './submission-interlock.mjs';
import {validatePublicRequest} from './public-request.mjs';
import {RegtestRpcRejected} from './regtest-rpc.mjs';
const fail=()=>{throw Error('Submission unavailable');};
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const digest=hex=>createHash('sha256').update(hex).digest('hex');
const readOps=new Set(['tip','funding-window','release-window','receipt']),writeOps=new Set(['preflight','broadcast']);
const methods=new Set(CORE_SUBMISSION_METHODS);
const roleSeparatedServices=new WeakSet();
export const isRoleSeparatedRegtest=service=>roleSeparatedServices.has(service);
const result=(status,body)=>({status,body});
const unavailable=()=>result(503,{error:'Submission unavailable; review again',outcome:'not-submitted'});
const uncertain=()=>result(503,{error:'Submissions locked; independently verify transaction state',outcome:'uncertain'});
function feeSats(v){if(typeof v!=='number'||!Number.isFinite(v)||v<=0||v>0.01||Number(v.toFixed(8))!==v)fail();return Math.round(v*1e8);}

// Pure coordinator for deterministic fixtures and the real regtest adapter.
// Rehearsal entry point hard-refuses mainnet even if caller sets approval.
export function createProductionSubmissionRegtest(options={}){
  if(options.network!=='regtest')fail();
  return createDurableCoordinator(options, false);
}

// A pilot is intentionally more restrictive than the eventual public
// service. Keep the empty safety bit after even an acknowledged send:
// only the owner can reconcile it and authorize the next transaction.
export function createProductionSubmissionMainnet(options={}){
  if(options.network!=='mainnet'||options.operatorApproved!==true||typeof options.pilotAllows!=='function'||
    typeof options.pilotAllowsAnchor!=='function'||typeof options.pilotSubmit!=='function')fail();
  return createDurableCoordinator(options,true);
}
function createDurableCoordinator({network,operatorApproved=false,read,writer,interlock,enabled,writesEnabled,pilotAllows,pilotAllowsAnchor,pilotSubmit,
  now=()=>performance.now(),wallClock=()=>Date.now(),intervalMs=60000,maxWrites=8,ttlMs=90000,maxTickets=4,deadlineMs=40000}={},pilot){
  if(network!==(pilot?'mainnet':'regtest')||operatorApproved!==true||typeof read?.execute!=='function'||typeof writer!=='function'||
    typeof interlock?.available!=='function'||typeof interlock?.begin!=='function'||typeof interlock?.accepted!=='function'||
    typeof enabled!=='function'||typeof writesEnabled!=='function'||typeof now!=='function'||typeof wallClock!=='function'||
    !int(intervalMs,1000,60000)||!int(maxWrites,2,12)||!int(ttlMs,1000,90000)||!int(maxTickets,1,4)||!int(deadlineMs,100,40000))fail();
  let active=false,last=-Infinity,starts=[],faulted=false,pilotStopped=false;
  const tickets=new Map();
  const clear=()=>tickets.clear();
  function clock(){const t=now();if(!Number.isFinite(t)||t<last)fail();last=t;return t;}
  function allowed(){return enabled()===true;}
  function writable(){return allowed()&&writesEnabled()===true&&!faulted&&!pilotStopped&&interlock.available()===true;}
  return Object.freeze({async execute(op,body){
    if(!readOps.has(op)&&!writeOps.has(op))return result(404,{error:'Operation unavailable'});
    try{validatePublicRequest(op,body);}catch{return result(400,{error:'Invalid public request'});}
    if(active)return result(429,{error:'Candidate busy; retry explicitly'});
    active=true;let attempted=false,pilotEngaged=false;
    try{
      if(!allowed()){clear();return unavailable();}
      if(readOps.has(op)){
        if(!writable())clear();
        // Keep the outer shared slot occupied even if the client disconnects.
        return await read.execute(op,body);
      }
      if(!writable()){clear();return faulted||!interlock.available()?uncertain():unavailable();}
      if(pilot&&pilotAllows(body)!==true){clear();return unavailable();}
      const t=clock();starts=starts.filter(x=>t-x<intervalMs);
      for(const [k,v] of tickets)if(t>=v.expires)tickets.delete(k);
      if(starts.length>=maxWrites)return result(429,{error:'Submission busy; retry explicitly'});
      const key=digest(body.hex),prior=tickets.get(key);
      // One client's invalid submission cannot consume another digest.
      if(op==='broadcast'){
        if(prior)tickets.delete(key);
        if(!prior||prior.txid!==body.txid||prior.feeSats!==body.feeSats)return unavailable();
      }else{
        if(prior)tickets.delete(key);
        if(tickets.size>=maxTickets)return result(429,{error:'Preflight slots busy; retry explicitly'});
      }
      starts.push(t);
      pilotEngaged=pilot;
      const end=performance.now()+deadlineMs;
      const check=()=>{if(!writable()||(pilot&&pilotAllows(body)!==true)||performance.now()>=end)fail();};
      let calls=0;
      const rpc=async(method,...args)=>{
        check();if(!methods.has(method)||++calls>9)fail();
        let value;
        try{value=await writer(method,...args);}
        catch(e){if(!(e instanceof RegtestRpcRejected))faulted=true;throw e;}
        check();return value;
      };
      const anchor=await verifyRestrictedCoreReadiness(rpc,network,{now:wallClock});
      if(pilot&&pilotAllowsAnchor(anchor)!==true){clear();return unavailable();}
      if(op==='broadcast'&&!same(prior.anchor,anchor))return unavailable();
      const decoded=await rpc('decoderawtransaction',body.hex);
      if(decoded?.txid!==body.txid||!int(decoded.vsize,1,100000)||body.feeSats>decoded.vsize*1000)fail();
      const a=await rpc('testmempoolaccept',[body.hex],0.01);
      if(!Array.isArray(a)||a.length!==1||a[0]?.txid!==body.txid||a[0].allowed!==true||
         a[0].vsize!==decoded.vsize||feeSats(a[0].fees?.base)!==body.feeSats)fail();
      const after=await verifyRestrictedCoreReadiness(rpc,network,{now:wallClock});
      if(pilot&&pilotAllowsAnchor(after)!==true){clear();return unavailable();}
      if(!same(anchor,after))fail();
      if(op==='preflight'){
        tickets.set(key,{txid:body.txid,feeSats:body.feeSats,anchor,expires:clock()+ttlMs});
        return result(200,{allowed:true,txid:body.txid,feeSats:body.feeSats});
      }
      if(clock()>=prior.expires)fail();
      check();
      // Durable marker must exist before the RPC can leave this process.
      // After begin(), availability is deliberately false, so recheck the
      // operator switch directly; leave marker if anything is uncertain.
      interlock.begin();attempted=true;
      const beforeDispatch=()=>{
        if(!allowed()||writesEnabled()!==true||performance.now()>=end||clock()>=prior.expires||
          (pilot&&(pilotAllows(body)!==true||pilotAllowsAnchor(anchor)!==true)))fail();
        return true;
      };
      beforeDispatch();
      // Mainnet cannot invoke sendrawtransaction through the ordinary RPC
      // capability. The private writer checks the root-bound chain again
      // *after* creation of the durable marker, then calls beforeDispatch
      // immediately before its one allowed raw submission.
      const txid=pilot?await pilotSubmit(body,beforeDispatch):await writer('sendrawtransaction',body.hex,0.01,0);
      if(txid!==body.txid)fail();
      if(!pilot)interlock.accepted();
      return result(200,{accepted:true,txid});
    }catch{
      if(pilotEngaged){pilotStopped=true;clear();}
      if(attempted||faulted){faulted=true;clear();return uncertain();}
      return unavailable();
    }finally{active=false;}
  }});
}

// Actual loopback Core role credentials, still isolated regtest. External
// index results MUST be injected test fixtures. No live provider or server.
export async function createRoleSeparatedRegtest({network,operatorApproved=false,port,readerCredential,writerCredential,stateDirectory,
  enabled,writesEnabled,fixtureFetcher,trialLimits}={}){
  if(network!=='regtest'||operatorApproved!==true||typeof enabled!=='function'||typeof writesEnabled!=='function'||
     typeof fixtureFetcher!=='function'||readerCredential===writerCredential||enabled()!==true)fail();
  const interlock=createSubmissionInterlock(stateDirectory);
  const reader=await createDedicatedRegtestRpc({network,operatorApproved,role:'reader',port,credentialFile:readerCredential});
  const writer=await createDedicatedRegtestRpc({network,operatorApproved,role:'submitter',port,credentialFile:writerCredential});
  // Explicit disposable test timing overrides only; no spread of unknown
  // properties, and no network/credentials or method changes.
  const readLimits=trialLimits?{windowLimit:trialLimits.windowLimit,intervalMs:trialLimits.intervalMs,
    maxLookups:trialLimits.maxLookups,maxOther:trialLimits.maxOther}:{};
  const writeLimits=trialLimits?{intervalMs:trialLimits.intervalMs,maxWrites:trialLimits.maxWrites}:{};
  const read=createProductionCandidateRegtest({network,operatorApproved,rpc:reader,enabled,fetcher:fixtureFetcher,...readLimits});
  const service=createProductionSubmissionRegtest({network,operatorApproved,read,writer,interlock,enabled,writesEnabled,...writeLimits});
  roleSeparatedServices.add(service);return service;
}
