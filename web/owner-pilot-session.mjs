// Owner-side local rehearsal state. No fetch, storage, wallet RPC or
// submission. Requests and exports are public-only except private backup.
import {createContract,recoverContract,fundingAddress,reviewCorroboratedMainnetInitialFunding,
  reviewCorroboratedMainnetRelease,signCorroboratedMainnetInitialFunding,signCorroboratedMainnetRelease} from '../src/contract-engine.mjs';
import {verifyExactMainnetFundingReceipt} from './mainnet-workflow.mjs';
import {newOwnerReadRequest,acceptOwnerReadResponse,prepareOwnerSignedHandoff} from '../src/owner-pilot-handoff.mjs';
const fail=()=>{throw Error('Owner session unavailable; review again');};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const KEYS=['schema','network','date','locktime','derivationPath','publicKey','redeemScript','scriptPubKey','address','words','rehearsal'];
const cleanRecovery=x=>{
  if(!x||Object.getPrototypeOf(x)!==Object.prototype||Object.keys(x).length!==KEYS.length||
     !KEYS.every(k=>Object.hasOwn(x,k))||x.network!=='mainnet'||x.rehearsal!==true||typeof x.words!=='string'||x.words.length>256)fail();
  const contract=recoverContract(x);
  return {contract,recovery:{...contract,words:x.words,rehearsal:true}};
};
const copy=x=>JSON.parse(JSON.stringify(x));
// Public enrollment descriptor only; recovery words never leave this session.
const publicEnrollment=(contract,recovery)=>({contractAddress:contract.address,date:contract.date,
  fundingAddress:fundingAddress(recovery),publicKey:contract.publicKey,redeemScript:contract.redeemScript});
export function createOwnerPilotSession({now=()=>Date.now(),random=globalThis.crypto,crypto=globalThis.crypto,btc=globalThis.btcSigner}={}){
  let epoch=0,busy=false,step='start',mode=null,recovery=null,contract=null,pending=null,tip=null,tipObserved=0,terms=null,review=null,
    reviewedAt=0,refresh=null,refreshAt=0,signed=null,handoff=null,used=new Set();
  const clear=()=>{
    epoch++;busy=false;step='start';mode=recovery=contract=pending=tip=terms=review=refresh=signed=handoff=null;
    tipObserved=reviewedAt=refreshAt=0;used=new Set();
  };
  function request(operation,body,next){
    if(pending||busy)fail();
    const p=newOwnerReadRequest(operation,body,{now:now(),random});
    if(used.has(p.id))fail();used.add(p.id);pending={packet:p,next};return copy(p);
  }
  const fresh=t=>Number.isSafeInteger(t)&&now()>=t-30000&&now()-t<=300000;
  function reviewFor(snapshot){
    if(terms.purpose==='initial-funding')return reviewCorroboratedMainnetInitialFunding({recovery,snapshot,
      contributionSats:terms.contributionSats,feeRate:terms.feeRate,maxTotalFeeSats:terms.maxTotalFeeSats});
    return reviewCorroboratedMainnetRelease({contract,snapshot,destination:terms.destination,
      feeRate:terms.feeRate,maxTotalFeeSats:terms.maxTotalFeeSats});
  }
  return Object.freeze({
    clear,
    cancelPending(){
      if(!pending||busy)fail();
      const next=pending.next;pending=null;
      if(next==='tip')step='start';
      else if(next==='receipt')step='signed';
      else {review=refresh=null;reviewedAt=refreshAt=0;step='verified';}
    },
    requestTip(){if(step!=='start')fail();return request('tip',{},'tip');},
    receive(response){
      if(!pending||busy)fail();
      const p=pending;pending=null;  // response consumption is one-use, even on failure
      try{
        const result=acceptOwnerReadResponse(p.packet,response,now());
        if(p.next==='tip'){
          tip=result;tipObserved=response.observedMs;step='tip';return {type:'tip',data:copy(tip)};
        }
        if(p.next==='review'){
          review=reviewFor(result);reviewedAt=response.observedMs;step='review';return {type:'review',data:copy(review)};
        }
        if(p.next==='refresh'){
          if(!review||response.observedMs<reviewedAt||!fresh(reviewedAt)||!same(reviewFor(result),review))fail();
          refresh=result;refreshAt=response.observedMs;step='ready';return {type:'ready',data:copy(review)};
        }
        if(p.next==='receipt'){
          const data=verifyExactMainnetFundingReceipt({recovery,signed,snapshot:result,contribution:terms.contributionSats});
          step='received';return {type:'receipt',data};
        }
        fail();
      }catch(e){
        if(p.next==='tip'){tip=null;step='start';}
        else if(p.next==='receipt'){step='signed';}
        else {review=refresh=null;reviewedAt=refreshAt=0;step='verified';}
        throw e;
      }
    },
    create(date){
      if(step!=='tip'||pending||!fresh(tipObserved))fail();
      const r=createContract({date,network:'mainnet',medianTimePast:tip.medianTimePast,nowMs:now()});
      mode='initial-funding';recovery={...r.recovery,rehearsal:true};contract=r.contract;step='backup';return copy(recovery);
    },
    verifyBackup(saved){
      if(step!=='backup'||pending)fail();
      const s=cleanRecovery(saved);
      if(!same(s.recovery,recovery))fail();
      step='verified';return publicEnrollment(contract,recovery);
    },
    loadRelease(saved){
      if(step!=='start'||pending)fail();
      const s=cleanRecovery(saved);mode='release';recovery=s.recovery;contract=s.contract;step='verified';
      return publicEnrollment(contract,recovery);
    },
    requestReview(input){
      if(step!=='verified'||pending||!recovery||input?.purpose!==mode)fail();
      // Explicit whitelist of public review terms, no other private fields.
      if(!Number.isSafeInteger(input.feeRate)||input.feeRate<1||input.feeRate>1000||
         !Number.isSafeInteger(input.maxTotalFeeSats)||input.maxTotalFeeSats<1||input.maxTotalFeeSats>1000000)fail();
      if(input.purpose==='initial-funding'){
        if(!Number.isSafeInteger(input.contributionSats)||input.contributionSats<10000||input.contributionSats>2100000000000000)fail();
        terms={purpose:input.purpose,contributionSats:input.contributionSats,feeRate:input.feeRate,maxTotalFeeSats:input.maxTotalFeeSats};
      }else{
        if(typeof input.destination!=='string'||input.destination.length>90)fail();
        terms={purpose:input.purpose,destination:input.destination,feeRate:input.feeRate,maxTotalFeeSats:input.maxTotalFeeSats};
      }
      review=refresh=null;
      return request(terms.purpose==='initial-funding'?'funding-window':'release-window',
        {address:terms.purpose==='initial-funding'?fundingAddress(recovery):contract.address},'review');
    },
    requestRefresh(){
      if(step!=='review'||!review||pending)fail();
      if(!fresh(reviewedAt)){review=refresh=null;step='verified';fail();}
      return request(terms.purpose==='initial-funding'?'funding-window':'release-window',
        {address:terms.purpose==='initial-funding'?fundingAddress(recovery):contract.address},'refresh');
    },
    async sign({approved=false,acknowledgeIncompleteCoverage=false}={}){
      if(step!=='ready'||pending||busy||approved!==true||acknowledgeIncompleteCoverage!==true||
        !review||!refresh||!fresh(reviewedAt)||!fresh(refreshAt))fail();
      const current=epoch;busy=true;
      try{
        const options={recovery,snapshot:refresh,approvedReview:review,acknowledgeIncompleteCoverage:true};
        const tx=terms.purpose==='initial-funding'?signCorroboratedMainnetInitialFunding(options):signCorroboratedMainnetRelease(options);
        const packet=await prepareOwnerSignedHandoff(tx,{purpose:terms.purpose,reviewTip:refresh.tip.hash,now:now(),btc,crypto});
        if(epoch!==current)fail();
        signed=tx;handoff=packet;refresh=null;step='signed';
        // Public signed metadata, never the words or any recovery object.
        return {packet:copy(packet),summary:{txid:tx.txid,feeSats:tx.feeSats,digest:packet.digest}};
      }catch(e){if(epoch===current){review=refresh=null;step='verified';}throw e;}
      finally{if(epoch===current)busy=false;}
    },
    requestReceipt(){
      if(step!=='signed'||terms?.purpose!=='initial-funding'||!signed||pending)fail();
      return request('receipt',{txid:signed.txid},'receipt');
    },
    status(){return step;}
  });
}
