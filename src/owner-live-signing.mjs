// Exact one-deposit owner-only live initial funding. No network or broadcast.
import {recoverContract,fundingAddress,reviewCorroboratedMainnetInitialFunding,signCorroboratedMainnetInitialFunding} from './contract-engine.mjs';
import {dateToLocktime,INPUT_SEQUENCE} from './contract-plan.mjs';
import {MAINNET_SETUP_FEE_ADDRESS} from './mainnet-policy.mjs';
import {validateOwnerReadResult} from './owner-pilot-handoff.mjs';
const SCHEMA='bc1q21-live-funding-signing-v1',ENROLL='bc1q21-owner-live-enrollment-v1';
const FRESH=300000,REQUEST_AGE=1200000,HISTORICAL_AGE=86400000;
const fail=(code='REVIEW_REJECTED')=>{throw Error(code);};
const exact=(x,keys)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const hex=(x,n)=>typeof x==='string'&&x.length===n&&/^[0-9a-f]+$/.test(x);
const bytesHex=x=>Array.from(x,b=>b.toString(16).padStart(2,'0')).join('');
const clone=x=>JSON.parse(JSON.stringify(x));
const recent=(t,now,age)=>int(t,1,Number.MAX_SAFE_INTEGER)&&int(now,1,Number.MAX_SAFE_INTEGER)&&t<=now+30000&&now-t<=age;
const digest=async(s,crypto)=>bytesHex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))));
const terms={inputSats:15000,contributionSats:10000,setupFeeSats:1000,feeRate:3,minerFeeSats:585,changeSats:3415};
const pk=['schema','network','date','locktime','derivationPath','publicKey','redeemScript','scriptPubKey','address','words','pilot'];
export async function createLiveSigningSession(policy,{now=()=>Date.now(),crypto=globalThis.crypto,btc=globalThis.btcSigner,historicalReadback=null}={}){
  if(!crypto?.subtle||!crypto?.getRandomValues||!btc?.Transaction||
    !exact(policy,['enrollment','enrollmentDigest','txid','vout'])||
    !hex(policy.enrollmentDigest,64)||!hex(policy.txid,64)||policy.vout!==0)fail();
  const p=clone(policy),e=p.enrollment;
  const historical=historicalReadback!==null,age=historical?HISTORICAL_AGE:FRESH;
  if(!exact(e,['schema','scope','network','kind','id','createdMs','date','fundingAddress','contractAddress','publicKey','redeemScript'])||
     e.schema!==ENROLL||e.scope!=='owner-unfunded-pilot-only'||e.network!=='mainnet'||e.kind!=='enrollment'||
     !hex(e.id,32)||!int(e.createdMs,1,Number.MAX_SAFE_INTEGER)||
     typeof e.fundingAddress!=='string'||typeof e.contractAddress!=='string'||
     !/^(02|03)[0-9a-f]{64}$/.test(e.publicKey)||!/^([0-9a-f]{2}){1,70}$/.test(e.redeemScript)||
     await digest(JSON.stringify(e),crypto)!==p.enrollmentDigest)fail();
  const lock=dateToLocktime(e.date);
  if(lock<=now()/1000||now()-e.createdMs>14*86400000||e.createdMs>now()+30000)fail();
  let state='start',request=null,review=null,snapshot=null,meta=null,recovery=null,epoch=0,busy=false,last=0;
  const clock=()=>{const t=now();if(!int(t,1,Number.MAX_SAFE_INTEGER)||t<last||t/1000>=lock)fail();last=t;return t;};
  function clear(){epoch++;state='start';request=review=snapshot=meta=recovery=null;busy=false;}
  function fresh(){const t=clock();return request&&meta&&(historical||recent(Number(request.split(':')[1]),t,REQUEST_AGE))&&
    recent(meta.firstObservedMs,t,age)&&recent(meta.observedMs,t,age);}
  function createRequest(){
    if(state!=='start'||busy||historical)fail();
    const t=clock();request=bytesHex(crypto.getRandomValues(new Uint8Array(16)))+':'+t;state='requested';return request;
  }
  async function accept(line,internal=false){
    if(state!=='requested'||busy||(historical&&!internal)||typeof line!=='string'||line.length>2100000)fail();
    const tag='OWNER_LIVE_SIGNING_SNAPSHOT ';
    if(!line.trim().startsWith(tag))fail();
    let x;try{x=JSON.parse(line.trim().slice(tag.length));}catch{fail();}
    const t=clock(),created=Number(request.split(':')[1]);
    if(!exact(x,['schema','scope','network','kind','request','enrollmentDigest','txid','firstObservedMs','observedMs','snapshotDigest','snapshot'])||
      x.schema!==SCHEMA||x.scope!=='owner-signing-review-only'||x.network!=='mainnet'||x.kind!=='funding-review'||
      x.request!==request||x.enrollmentDigest!==p.enrollmentDigest||x.txid!==p.txid||!hex(x.snapshotDigest,64)||
      !recent(created,historical?x.firstObservedMs:t,REQUEST_AGE)||!recent(x.firstObservedMs,t,age)||!recent(x.observedMs,t,age)||
      x.firstObservedMs<created-30000||x.observedMs<x.firstObservedMs||x.observedMs-x.firstObservedMs>90000)fail();
    const s=validateOwnerReadResult({operation:'funding-window',body:{address:e.fundingAddress}},x.snapshot,x.observedMs);
    if(s.reportedOutputCount!==1||s.reportedConfirmedCount!==1||s.reportedPendingCount!==0||s.unverifiedReportedConfirmedCount!==0||
      s.utxos.length!==1||s.tip.medianTimePast>=lock||s.utxos[0].txid!==p.txid||s.utxos[0].vout!==p.vout||
      s.utxos[0].value!==terms.inputSats||s.utxos[0].coinbase!==false)fail();
    const g=epoch;busy=true;
    try{
      if(await digest(JSON.stringify(s),crypto)!==x.snapshotDigest||g!==epoch)fail();
      snapshot=clone(s);meta={firstObservedMs:x.firstObservedMs,observedMs:x.observedMs,snapshotDigest:x.snapshotDigest};
      state='snapshot';return {height:s.chainHeight,confirmations:s.utxos[0].confirmations,valueSats:terms.inputSats,complete:false};
    }finally{if(g===epoch)busy=false;}
  }
  function load(saved){
    if(state!=='snapshot'||busy)fail('REVIEW_STATE');
    if(!fresh())fail('REVIEW_EXPIRED');
    if(!exact(saved,pk)||saved.network!=='mainnet'||saved.pilot!==ENROLL||
      typeof saved.words!=='string'||saved.words.length>256)fail('RECOVERY_FILE_INVALID');
    let c,f;
    try{c=recoverContract(saved);f=fundingAddress(saved);}catch{fail('RECOVERY_MISMATCH');}
    if(c.address!==e.contractAddress||c.date!==e.date||c.publicKey!==e.publicKey||c.redeemScript!==e.redeemScript||
      f!==e.fundingAddress||c.locktime!==lock)fail('RECOVERY_MISMATCH');
    let r;
    try{r=reviewCorroboratedMainnetInitialFunding({recovery:saved,snapshot,contributionSats:terms.contributionSats,
      feeRate:terms.feeRate,maxTotalFeeSats:terms.minerFeeSats});}catch{fail('TRANSACTION_REVIEW_FAILED');}
    if(!Object.keys(terms).every(k=>r[k]===terms[k])||r.maxTotalFeeSats!==terms.minerFeeSats||
      r.inputs.length!==1||r.inputs[0].txid!==p.txid||r.inputs[0].vout!==p.vout||
      r.pending.length||r.zeroValue.length||r.coverage!=='verified-known-outputs'||r.feeAddress!==MAINNET_SETUP_FEE_ADDRESS||
      r.funding!==e.fundingAddress||r.contractAddress!==e.contractAddress||r.outputs.length!==3)fail('TRANSACTION_REVIEW_FAILED');
    recovery={...c,words:saved.words,pilot:ENROLL};review=r;state='review';
    return {...terms,contractAddress:e.contractAddress,feeAddress:r.feeAddress,changeAddress:e.fundingAddress,date:e.date,
      tip:snapshot.tip.hash,height:snapshot.chainHeight,confirmations:snapshot.utxos[0].confirmations,complete:false};
  }
  async function sign({approved=false,acknowledgeIncompleteCoverage=false}={}){
    if(state!=='review'||busy||approved!==true||acknowledgeIncompleteCoverage!==true||!fresh()||!recovery||!review)fail();
    const g=epoch;busy=true;
    try{
      const signed=signCorroboratedMainnetInitialFunding({recovery,snapshot,approvedReview:review,acknowledgeIncompleteCoverage:true});
      const parsed=btc.Transaction.fromRaw(btc.hex.decode(signed.hex));
      const input=parsed.getInput(0);
      if(parsed.id!==signed.txid||parsed.hex!==signed.hex||parsed.version!==2||parsed.lockTime!==0||
        parsed.inputsLength!==1||parsed.outputsLength!==3||!parsed.hasWitnesses||btc.hex.encode(input.txid)!==p.txid||
        input.index!==p.vout||input.sequence!==INPUT_SEQUENCE||input.finalScriptSig.length!==0||
        input.finalScriptWitness?.length!==2||input.finalScriptWitness[0].at(-1)!==1||
        btc.p2wpkh(input.finalScriptWitness[1],btc.NETWORK).address!==e.fundingAddress||
        signed.feeSats!==terms.minerFeeSats||signed.inputSats!==terms.inputSats||signed.changeSats!==terms.changeSats||
        signed.contractSats!==terms.contributionSats||signed.setupFeeSats!==terms.setupFeeSats)fail();
      for(let i=0;i<3;i++){
        const out=parsed.getOutput(i);if(out.amount!==BigInt(review.outputs[i].value)||btc.hex.encode(out.script)!==review.outputs[i].script)fail();
      }
      const txDigest=await digest(signed.hex,crypto);
      if(g!==epoch||!fresh())fail();
      const packet={schema:SCHEMA,scope:historical?'owner-signed-funding-historical-review-only':'owner-signed-funding-only',network:'mainnet',kind:'signed-funding',
        purpose:'initial-funding',enrollmentDigest:p.enrollmentDigest,sourceTxid:p.txid,sourceVout:p.vout,
        snapshotDigest:meta.snapshotDigest,reviewTip:snapshot.tip.hash,reviewHeight:snapshot.chainHeight,
        reviewMedianTimePast:snapshot.tip.medianTimePast,reviewedMs:meta.observedMs,createdMs:clock(),
        txid:signed.txid,digest:txDigest,feeSats:signed.feeSats,hex:signed.hex};
      recovery=review=snapshot=meta=null;state='signed';
      return {packet,summary:{txid:packet.txid,digest:txDigest,feeSats:packet.feeSats,changeSats:terms.changeSats}};
    }catch(e){if(g===epoch){recovery=review=snapshot=meta=null;state='stopped';}throw e;}
    finally{if(g===epoch)busy=false;}
  }
  if(historical){
    const tag='OWNER_LIVE_SIGNING_SNAPSHOT ';
    if(typeof historicalReadback!=='string'||historicalReadback.length>2100000||!historicalReadback.startsWith(tag))fail();
    let x;try{x=JSON.parse(historicalReadback.slice(tag.length));}catch{fail();}
    if(typeof x.request!=='string'||!/^[0-9a-f]{32}:[0-9]{13}$/.test(x.request))fail();
    request=x.request;state='requested';
    await accept(historicalReadback,true);
  }
  return Object.freeze({status:()=>state,createRequest,accept:line=>accept(line),load,sign,clear});
}
