// No HTTP listener or live credential here. The isolated writer invokes
// this coordinator. Core's two role-bound adapters are supplied separately.
import {parseOwnerIntent,verifyOwnerIntent,ownerIntentSummary} from './owner-web-intent.mjs';
import {verifyRestrictedCoreReadiness} from './restricted-core-rpc.mjs';
const fail=()=>{throw Error('Private payment unavailable');};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const result=(status,body)=>({status,body:{network:'mainnet',...body}});
export function createOwnerPaymentService({operatorApproved=false,read,writer,approval,journal,enabled,clock=()=>Date.now(),allowPendingFunding=false,publicMode=false}={}){
  if(operatorApproved!==true||typeof read?.execute!=='function'||typeof writer?.rpc!=='function'||typeof writer?.submit!=='function'||
     typeof approval!=='function'||typeof journal?.ready!=='function'||typeof journal?.available!=='function'||typeof journal?.begin!=='function'||typeof journal?.accepted!=='function'||
     typeof enabled!=='function'||typeof clock!=='function')fail();
  let active=false,fault=false;
  return Object.freeze({ready:()=>!active&&!fault&&enabled()===true&&journal.ready()===true,async execute(op,body){
    if(!['review-intent','submit-intent'].includes(op))return result(404,{outcome:'not-submitted'});
    let intent;try{intent=parseOwnerIntent(body,{publicMode});}catch{return result(400,{outcome:'not-submitted'});}
    if(active||!enabled()||fault||!journal.available(intent))return result(503,{outcome:'blocked'});
    active=true;let attempted=false,last=clock(),end=performance.now()+40000;
    const check=()=>{
      const t=clock();if(!Number.isSafeInteger(t)||t<last||!enabled()||performance.now()>=end)fail();last=t;return t;
    };
    const approved=()=>{if(!approval(intent,check()))fail();};
    try{
      // Root approval only needed for submit, not public-transaction review.
      // Never implicitly turn a review into a submission.
      if(op==='submit-intent'&&!approval(intent,check()))return result(403,{outcome:'authorization-required'});
      await verifyOwnerIntent(intent,read,check(),{allowPendingFunding,publicMode});check();
      if(op==='review-intent')return result(200,{outcome:'reviewed',...ownerIntentSummary(intent)});
      approved();
      const rpc=async(method,...args)=>{approved();const value=await writer.rpc(intent,method,...args);approved();return value;};
      const anchor=await verifyRestrictedCoreReadiness(rpc,'mainnet',{now:check});
      if(!same(anchor,intent.anchor))fail();
      const p=intent.packet,d=await rpc('decoderawtransaction',p.hex);
      if(d?.txid!==p.txid||!Number.isSafeInteger(d.vsize)||d.vsize<1||d.vsize*p.rate>p.feeSats)fail();
      const a=await rpc('testmempoolaccept',[p.hex],0.01);
      if(!Array.isArray(a)||a.length!==1||a[0]?.allowed!==true||a[0].txid!==p.txid||a[0].vsize!==d.vsize||
        typeof a[0].fees?.base!=='number'||Math.round(a[0].fees.base*1e8)!==p.feeSats)fail();
      if(!same(await verifyRestrictedCoreReadiness(rpc,'mainnet',{now:check}),anchor))fail();
      approved();if(!journal.available(intent))fail();
      // Fail closed at or after durable begin, including filesystem failures.
      attempted=true;journal.begin(intent);
      const beforeDispatch=()=>{approved();return true;};
      beforeDispatch();
      const txid=await writer.submit(intent,beforeDispatch);
      if(txid!==p.txid)fail();
      journal.accepted(intent);
      return result(200,{outcome:'accepted',txid});
    }catch{
      if(attempted){if(!publicMode)fault=true;return result(503,{outcome:'uncertain'});}
      return result(503,{outcome:'not-submitted'});
    }finally{active=false;}
  }});
}
