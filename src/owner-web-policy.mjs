// Phase 8F-B candidate only. These are conservative proposed pilot bounds,
// not an authorization to fund or publish. No existing operator state changes.
export const OWNER_ORIGIN='https://fundraiser.bc1q21.com';
export const OWNER_MODE='owner-mainnet-v1';
export const OWNER_PAYMENT_MODE='owner-mainnet-payment-v1';
export const PUBLIC_PAYMENT_MODE='public-mainnet-payment-v1';
export const OWNER_CLAIM_PATH='/web/index.html';
export const PILOT_LIMITS=Object.freeze({
  contributionMin:10000,contributionMax:20000,feeMax:2000,
  fundingInputMax:23000,releaseInputMax:100000,releaseInputsMax:25,
  fundingVbytes:195,quoteLifetimeMs:60000
});
// No artificial amount or total fee ceiling in public mode. Monetary bounds
// are Bitcoin's maximum supply; the engine and Core still enforce exact
// fee arithmetic, fee-rate/standard transaction policy and maturity.
const MAX_MONEY=2100000000000000;
export const PUBLIC_LIMITS=Object.freeze({...PILOT_LIMITS,
  contributionMax:MAX_MONEY-1000,fundingInputMax:MAX_MONEY,
  releaseInputMax:MAX_MONEY,feeMax:MAX_MONEY,releaseInputsMax:100,
  signedHexMax:33000,requestBytesMax:40000
});
export function paymentLimits(publicMode=false){return publicMode===true?PUBLIC_LIMITS:PILOT_LIMITS;}
const fail=()=>{throw Error('Fundraiser website policy rejected');};
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
export function validFeeQuote(q,now=Date.now()){
  return q!==null&&typeof q==='object'&&Object.getPrototypeOf(q)===Object.prototype&&
    Object.keys(q).length===5&&q.network==='mainnet'&&q.source==='two-public-estimates'&&
    int(q.rate,1,1000)&&int(q.issuedMs,1,Number.MAX_SAFE_INTEGER-PILOT_LIMITS.quoteLifetimeMs)&&
    q.expiresMs===q.issuedMs+PILOT_LIMITS.quoteLifetimeMs&&int(now,1,Number.MAX_SAFE_INTEGER)&&
    q.issuedMs<=now+5000&&now<q.expiresMs;
}
export function ownerFundingQuote(contribution,q,now=Date.now(),{publicMode=false}={}){
  const limits=paymentLimits(publicMode);
  if(!int(contribution,limits.contributionMin,limits.contributionMax)||!validFeeQuote(q,now))fail();
  const fee=limits.fundingVbytes*q.rate,total=contribution+1000+fee;
  if(fee>limits.feeMax||total>limits.fundingInputMax)fail();
  return Object.freeze({contribution,setup:1000,rate:q.rate,fee,total,issuedMs:q.issuedMs,expiresMs:q.expiresMs});
}
export function assertExactFundingReview(q,r,{allowPendingFunding=false}={}){
  const pending=allowPendingFunding===true&&r?.pendingCoverage==='verified-known-funding-output';
  // This owner experiment permits a single exact confirmed deposit only.
  // Any partial, excess, pending, zero-value or deferred output stops.
  // A public rollout needs a qualified UX for these cases; do not silently
  // subtract a fee or burn/abandon change in this restricted pilot.
  if(!q||!r||r.network!=='mainnet'||r.coverage!=='verified-known-outputs'||
    r.contributionSats!==q.contribution||r.setupFeeSats!==q.setup||r.feeRate!==q.rate||
    r.minerFeeSats!==q.fee||r.inputSats!==q.total||r.changeSats!==0||
    r.inputs?.length!==1||r.inputs[0].value!==q.total||r.pending?.length!==0||
    r.zeroValue?.length!==0||(pending?(r.reportedConfirmedCount+r.reportedPendingCount!==1||r.reportedConfirmedCount!==Number(r.inputs[0].confirmed)):(r.reportedConfirmedCount!==1||r.reportedPendingCount!==0))||
    r.unverifiedReportedConfirmedCount!==0||r.verifiedOutputCount!==1||
    r.outputs?.length!==2)fail();
  return r;
}
export function assertOwnerReleaseReview(r,locktime,now=Date.now(),{publicMode=false}={}){
  const b=r?.batches?.[0],limits=paymentLimits(publicMode);
  if(r?.network!=='mainnet'||r.coverage!=='verified-known-outputs'||r.mature!==true||
    !int(locktime,500000000,0x7fffffff)||!(now/1000>locktime)||
    !int(r.scopeMedianTimePast,500000000,0xffffffff)||r.scopeMedianTimePast<=locktime||
    r.batches?.length!==1||!b||
    !Array.isArray(r.deferred)||!int(b.inputSats,1,limits.releaseInputMax)||
    !int(b.feeSats,1,limits.feeMax)||!int(b.outputSats,1,b.inputSats)||
    b.outputSats!==b.inputSats-b.feeSats||!Array.isArray(b.inputs)||
    !int(b.inputs.length,1,limits.releaseInputsMax))fail();
  if(publicMode){
    if(!int(r.reportedConfirmedCount,1,10000)||!int(r.verifiedOutputCount,b.inputs.length,limits.releaseInputsMax)||
       r.unverifiedReportedConfirmedCount!==r.reportedConfirmedCount-r.verifiedOutputCount||
       !Array.isArray(r.pending)||r.verifiedOutputCount!==b.inputs.length+r.deferred.length+r.pending.length||
       b.inputSats+r.deferred.reduce((n,x)=>n+x.value,0)!==r.confirmedSats||
       b.feeSats!==(50+160*b.inputs.length)*r.feeRate)fail();
  }else if(r.unverifiedReportedConfirmedCount!==0||r.deferred.length!==0||b.inputSats!==r.confirmedSats||
    r.reportedConfirmedCount!==b.inputs.length||r.verifiedOutputCount!==b.inputs.length)fail();
  return b;
}
// Both reviews must have been independently derived from validated snapshots.
// Only the consensus anchor may differ without another user confirmation.
export function sameReleaseTerms(a,b){
  const terms=r=>Object.fromEntries(Object.entries(r).filter(([k])=>!['scopeTipHash','scopeMedianTimePast','chainHeight'].includes(k)));
  return !!a&&!!b&&JSON.stringify(terms(a))===JSON.stringify(terms(b));
}
export function parseOwnerClaimLink(raw){
  if(typeof raw!=='string'||raw.length>180)fail();
  let u;try{u=new URL(raw);}catch{fail();}
  if(u.origin!==OWNER_ORIGIN||u.username||u.password||u.search||u.pathname!==OWNER_CLAIM_PATH)fail();
  const m=/^#claim-v1=(\d{4}-\d{2}-\d{2})\.([3][1-9A-HJ-NP-Za-km-z]{25,34})$/.exec(u.hash);
  if(!m)fail();
  const ms=Date.parse(m[1]+'T00:00:00Z');
  if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==m[1]||
    ms/1000<500000000||m[1]>'2038-01-18')fail();
  return Object.freeze({date:m[1],address:m[2],url:u.href});
}
export function ownerClaimLink(contract){
  if(contract?.network!=='mainnet')fail();
  return parseOwnerClaimLink(OWNER_ORIGIN+OWNER_CLAIM_PATH+'#claim-v1='+contract.date+'.'+contract.address).url;
}
