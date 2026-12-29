// Disposable synthetic inputs only; never fund these addresses or broadcast signed bytes.
import {createHash} from 'node:crypto';
globalThis.window=globalThis;
const {createContract,fundingAddress}=await import('../src/contract-engine.mjs');
const btc=globalThis.btcSigner;
export function fixture(now=Date.now()){
 const date=new Date(now+2*86400000).toISOString().slice(0,10);
 const r=createContract({date,network:'mainnet',medianTimePast:Math.floor(now/1000),nowMs:now});
 const backup={...r.recovery,pilot:'bc1q21-owner-live-enrollment-v1'};
 const funding=fundingAddress(backup);
 const enrollment={schema:backup.pilot,scope:'owner-unfunded-pilot-only',network:'mainnet',kind:'enrollment',
  id:'12'.repeat(16),createdMs:now,date,fundingAddress:funding,contractAddress:r.contract.address,
  publicKey:r.contract.publicKey,redeemScript:r.contract.redeemScript};
 const parent=new btc.Transaction();parent.addInput({txid:new Uint8Array(32).fill(7),index:0});
 parent.addOutput({script:btc.OutScript.encode(btc.Address(btc.NETWORK).decode(funding)),amount:15000n});
 const policy={enrollment,enrollmentDigest:createHash('sha256').update(JSON.stringify(enrollment)).digest('hex'),txid:parent.id,vout:0};
 const snapshot={network:'mainnet',fresh:true,complete:false,completenessSource:'external-index-unverified',coreVerifiedReturnedOutputs:true,
   tip:{hash:'11'.repeat(32),medianTimePast:Math.floor(now/1000)-600},chainHeight:981000,
   coverage:'verified-known-outputs',address:funding,windowLimit:25,reportedOutputCount:1,reportedConfirmedCount:1,
   reportedPendingCount:0,unverifiedReportedConfirmedCount:0,pendingCoverage:'not-verified',
   utxos:[{txid:parent.id,vout:0,value:15000,rawHex:parent.hex,unspent:true,confirmed:true,confirmations:75,coinbase:false}],
   publicIndexAgreement:true,publicIndexes:['mempool.space','blockstream.info']};
 function line(request,t=now,patch={}){
   const x={schema:'bc1q21-live-funding-signing-v1',scope:'owner-signing-review-only',network:'mainnet',kind:'funding-review',
     request,enrollmentDigest:policy.enrollmentDigest,txid:policy.txid,firstObservedMs:t,observedMs:t,
     snapshotDigest:createHash('sha256').update(JSON.stringify(snapshot)).digest('hex'),snapshot,...patch};
   return 'OWNER_LIVE_SIGNING_SNAPSHOT '+JSON.stringify(x);
 }
 return {backup,policy,snapshot,line};
}
