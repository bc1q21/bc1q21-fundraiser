// Separate future mainnet browser API. Never accepts a fixture response,
// sends secrets, or silently falls back to regtest. Read-only in 8F-B.
import {OWNER_ORIGIN,OWNER_MODE,OWNER_PAYMENT_MODE,PUBLIC_PAYMENT_MODE,PUBLIC_LIMITS,validFeeQuote} from '../src/owner-web-policy.mjs';
const ID=/^[0-9a-f]{64}$/,ADDRESS=/^[0-9A-Za-z]{14,90}$/;
const fail=()=>{throw Error('Private mainnet data unavailable');};
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
export function createOwnerWebClient({origin=globalThis.location?.origin,fetcher=globalThis.fetch,signal=()=>undefined,paymentPilot=false,allowPendingFunding=false,publicMode=false}={}){
  if(typeof paymentPilot!=='boolean'||(publicMode&&!paymentPilot)||origin!==OWNER_ORIGIN||typeof fetcher!=='function'||typeof signal!=='function')fail();
  async function call(op,body,max=18000000){
    const inner=AbortSignal.timeout(45000),outer=signal(),combined=outer?AbortSignal.any([inner,outer]):inner;
    const response=await fetcher(OWNER_ORIGIN+'/api/'+op,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(body),cache:'no-store',credentials:'same-origin',redirect:'error',referrerPolicy:'no-referrer',signal:combined});
    const authRequired=paymentPilot&&op==='submit-intent'&&response.status===403;
    const rejected=paymentPilot&&op==='submit-intent'&&(body.kind==='release'||(publicMode&&body.kind==='funding'))&&response.status===409;
    if((!response.ok&&!authRequired&&!rejected)||response.redirected||!response.body||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')||''))fail();
    const reader=response.body.getReader(),chunks=[];let n=0;
    try{for(;;){const {value,done}=await reader.read();if(done)break;n+=value.byteLength;if(n>max){await reader.cancel();fail();}chunks.push(value);}}
    finally{reader.releaseLock();}
    if(combined.aborted)fail();
    const bytes=new Uint8Array(n);let p=0;for(const c of chunks){bytes.set(c,p);p+=c.byteLength;}
    const envelope=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    if(envelope?.mode!==(publicMode?PUBLIC_PAYMENT_MODE:paymentPilot?OWNER_PAYMENT_MODE:OWNER_MODE)||Object.keys(envelope).length!==2||
      envelope.data?.network!=='mainnet'||Object.hasOwn(envelope.data,'rehearsal'))fail();
    if(authRequired&&envelope.data.outcome!=='authorization-required')fail();
    if(rejected&&(envelope.data.outcome!=='not-submitted'||envelope.data.txid!==body.txid))fail();
    return envelope.data;
  }
  async function window(op,address){
    if(typeof address!=='string'||!ADDRESS.test(address))fail();
    const d=await call(op,{address});
    if(d.fresh!==true||d.complete!==false||d.confirmedComplete!==undefined||
      d.coverage!=='verified-known-outputs'||d.completenessSource!=='external-index-unverified'||
      d.publicIndexAgreement!==true||d.coreVerifiedReturnedOutputs!==true||d.address!==address||
      !Array.isArray(d.utxos)||d.utxos.length>(publicMode?PUBLIC_LIMITS.releaseInputsMax:25)||!ID.test(d.tip?.hash||'')||
      !int(d.tip?.medianTimePast,500000000,0xffffffff)||!int(d.chainHeight,0,0xffffffff))fail();
    return d;
  }
  return Object.freeze({
    async capabilities(){const d=await call('capabilities',{},4096);
      if(publicMode){if(Object.keys(d).length!==4||d.publicPayments!==true||d.automaticPayments!==true||typeof d.paymentsEnabled!=='boolean')fail();}
      else if((Object.keys(d).length!==2&&!(paymentPilot&&Object.keys(d).length===3&&d.automaticPayments===true))||(paymentPilot?typeof d.paymentsEnabled!=='boolean':d.paymentsEnabled!==false))fail();return d;},
    async feeQuote(){const d=await call('fee-quote',{},4096);if(!validFeeQuote(d))fail();return d;},
    async tip(){const d=await call('tip',{},4096);
      if(!ID.test(d.hash||'')||!int(d.medianTimePast,500000000,0xffffffff)||!int(d.height,0,0xffffffff))fail();return d;},
    fundingWindow:address=>window('funding-window',address),
    releaseWindow:address=>window('release-window',address),
    async receipt(txid){
      if(typeof txid!=='string'||!ID.test(txid))fail();const d=await call('receipt',{txid},65536);
      const pending=allowPendingFunding===true&&d.coverage==='exact-mempool-outpoint'&&d.confirmed===false&&d.confirmations===0;
      if(d.txid!==txid||d.vout!==0||(!pending&&(d.coverage!=='exact-confirmed-outpoint'||d.confirmed!==true))||d.unspent!==true)fail();
      return d;
    },
    ...(!paymentPilot?{}:{
      async reviewIntent(packet){const d=await call('review-intent',packet,8192);if(d.outcome!=='reviewed'||!ID.test(d.digest||'')||d.txid!==packet.txid)fail();return d;},
      async submitIntent(packet){const d=await call('submit-intent',packet,8192);if(d.outcome==='authorization-required'||((packet.kind==='release'||(publicMode&&packet.kind==='funding'))&&d.outcome==='not-submitted'&&d.txid===packet.txid))return d;if(d.outcome!=='accepted'||d.txid!==packet.txid)fail();return d;}
    })
  });
}
