// Development-only, public-data file exchange. No network, filesystem,
// credentials, RPC, approval issuance or arbitrary request types.
const SCHEMA='bc1q21-owner-handoff-v1',SCOPE='development-fixture-only';
const MAX_PACKET=18000000,MAX_MONEY=2100000000000000,MAX_AGE=300000,MAX_SKEW=30000;
const ID=/^[0-9a-f]{64}$/,NONCE=/^[0-9a-f]{32}$/,ADDRESS=/^[A-Za-z0-9]{14,90}$/;
const int=(v,lo,hi)=>Number.isSafeInteger(v)&&v>=lo&&v<=hi;
const fail=()=>{throw Error('Owner handoff rejected');};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const exact=(v,ks)=>{
  if(!v||Object.getPrototypeOf(v)!==Object.prototype||Object.keys(v).length!==ks.length||!ks.every(k=>Object.hasOwn(v,k)))fail();
  return v;
};
const isHex=(x,max)=>typeof x==='string'&&x.length>=2&&x.length<=max&&x.length%2===0&&/^[0-9a-f]+$/.test(x);
const nowOK=n=>int(n,1,Number.MAX_SAFE_INTEGER);
function recent(ts,now){
  if(!nowOK(ts)||!nowOK(now)||ts>now+MAX_SKEW||now-ts>MAX_AGE)fail();
}
function bodyFor(operation,body){
  if(operation==='tip')exact(body,[]);
  else if(operation==='funding-window'||operation==='release-window'){
    exact(body,['address']);if(typeof body.address!=='string'||!ADDRESS.test(body.address))fail();
  }else if(operation==='receipt'){
    exact(body,['txid']);if(typeof body.txid!=='string'||!ID.test(body.txid))fail();
  }else fail();
  return body;
}
function checkRoot(x,keys,kind){
  exact(x,keys);
  if(x.schema!==SCHEMA||x.scope!==SCOPE||x.network!=='mainnet'||x.kind!==kind||typeof x.id!=='string'||!NONCE.test(x.id))fail();
}
export function parseOwnerPacket(raw,max=MAX_PACKET){
  if(typeof raw!=='string'||raw.length>max||!/^[\x20-\x7e\r\n\t]*$/.test(raw))fail();
  let x;try{x=JSON.parse(raw);}catch{fail();}
  // ASCII JSON only in this protocol; bounded before further parsing.
  return x;
}
export function newOwnerReadRequest(operation,body,{now=Date.now(),random=globalThis.crypto}={}){
  if(!random?.getRandomValues||!nowOK(now))fail();
  bodyFor(operation,body);
  const bytes=random.getRandomValues(new Uint8Array(16)),id=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  return validateOwnerReadRequest({schema:SCHEMA,scope:SCOPE,network:'mainnet',kind:'read-request',
    id,operation,createdMs:now,body:{...body}},now);
}
export function validateOwnerReadRequest(x,now=Date.now()){
  checkRoot(x,['schema','scope','network','kind','id','operation','createdMs','body'],'read-request');
  recent(x.createdMs,now);bodyFor(x.operation,x.body);
  return x;
}
function tip(t,height=false,observed){
  exact(t,height?['network','hash','medianTimePast','height']:['hash','medianTimePast']);
  if(typeof t.hash!=='string'||!ID.test(t.hash)||!int(t.medianTimePast,500000000,0xffffffff)||
     (height&&(t.network!=='mainnet'||!int(t.height,1,0xffffffff)))||
     observed/1000-t.medianTimePast>21600||t.medianTimePast-observed/1000>7200)fail();
  return t;
}
export function validateOwnerReadResult(req,result,observed){
  const {operation,body}=req;
  if(operation==='tip')return tip(result,true,observed);
  if(operation==='receipt'){
    exact(result,['network','coverage','txid','vout','confirmed','unspent','confirmations','value','scriptPubKey','tip','chainHeight']);
    if(result.network!=='mainnet'||result.coverage!=='exact-confirmed-outpoint'||result.txid!==body.txid||result.vout!==0||
       result.confirmed!==true||result.unspent!==true||!int(result.chainHeight,1,0xffffffff)||
       !int(result.confirmations,1,result.chainHeight+1)||!int(result.value,1,MAX_MONEY)||
       typeof result.scriptPubKey!=='string'||!/^a914[0-9a-f]{40}87$/.test(result.scriptPubKey))fail();
    tip(result.tip,false,observed);return result;
  }
  if(operation!=='funding-window'&&operation!=='release-window')fail();
  exact(result,['network','fresh','complete','completenessSource','coreVerifiedReturnedOutputs','tip','chainHeight',
    'coverage','address','windowLimit','reportedOutputCount','reportedConfirmedCount','reportedPendingCount',
    'unverifiedReportedConfirmedCount','pendingCoverage','utxos','publicIndexAgreement','publicIndexes']);
  const c=n=>int(n,0,10000);
  if(result.network!=='mainnet'||result.fresh!==true||result.complete!==false||result.completenessSource!=='external-index-unverified'||
     result.coreVerifiedReturnedOutputs!==true||result.coverage!=='verified-known-outputs'||result.address!==body.address||
     result.pendingCoverage!=='not-verified'||result.publicIndexAgreement!==true||
     !same(result.publicIndexes,['mempool.space','blockstream.info'])||!int(result.chainHeight,1,0xffffffff)||
     !int(result.windowLimit,1,25)||!c(result.reportedOutputCount)||!c(result.reportedConfirmedCount)||!c(result.reportedPendingCount)||
     !c(result.unverifiedReportedConfirmedCount)||result.reportedOutputCount!==result.reportedConfirmedCount+result.reportedPendingCount||
     !Array.isArray(result.utxos)||result.utxos.length!==Math.min(result.reportedConfirmedCount,result.windowLimit)||
     result.unverifiedReportedConfirmedCount!==result.reportedConfirmedCount-result.utxos.length)fail();
  tip(result.tip,false,observed);
  let rawBytes=0,total=0;const seen=new Set();
  for(const row of result.utxos){
    exact(row,['txid','vout','value','rawHex','unspent','confirmed','confirmations','coinbase']);
    if(typeof row.txid!=='string'||!ID.test(row.txid)||!int(row.vout,0,0xfffffffe)||!int(row.value,0,MAX_MONEY)||
       !isHex(row.rawHex,2000000)||row.unspent!==true||row.confirmed!==true||!int(row.confirmations,1,result.chainHeight+1)||
       typeof row.coinbase!=='boolean')fail();
    rawBytes+=row.rawHex.length/2;total+=row.value;
    const outpoint=row.txid+':'+row.vout;if(seen.has(outpoint)||rawBytes>8000000||!int(total,0,MAX_MONEY))fail();seen.add(outpoint);
  }
  return result;
}
export function makeOwnerReadResponse(request,result,now=Date.now()){
  validateOwnerReadRequest(request,now);validateOwnerReadResult(request,result,now);
  if(now<request.createdMs-MAX_SKEW)fail();
  return {schema:SCHEMA,scope:SCOPE,network:'mainnet',kind:'read-response',id:request.id,operation:request.operation,
    requestCreatedMs:request.createdMs,observedMs:now,body:{...request.body},result};
}
export function acceptOwnerReadResponse(request,response,now=Date.now()){
  validateOwnerReadRequest(request,now);
  checkRoot(response,['schema','scope','network','kind','id','operation','requestCreatedMs','observedMs','body','result'],'read-response');
  recent(response.observedMs,now);bodyFor(response.operation,response.body);
  if(response.id!==request.id||response.operation!==request.operation||response.requestCreatedMs!==request.createdMs||
     response.observedMs<request.createdMs-MAX_SKEW||!same(response.body,request.body))fail();
  return validateOwnerReadResult(request,response.result,response.observedMs);
}
// Public signed transaction only. This is NOT the root-issued approval
// credential and cannot be used by the reviewed deployment's pilot gate.
const TX_KEYS=['schema','scope','network','kind','purpose','hex','txid','feeSats','digest','reviewTip','createdMs'];
async function asciiDigest(hex,crypto=globalThis.crypto){
  if(!crypto?.subtle)fail();
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(hex))),b=>b.toString(16).padStart(2,'0')).join('');
}
function transactionShape(p,btc){
  exact(p,TX_KEYS);
  if(p.schema!==SCHEMA||p.scope!==SCOPE||p.network!=='mainnet'||p.kind!=='unsigned-approval-request'||
     !['initial-funding','release'].includes(p.purpose)||!isHex(p.hex,200000)||typeof p.txid!=='string'||!ID.test(p.txid)||
     typeof p.digest!=='string'||!ID.test(p.digest)||typeof p.reviewTip!=='string'||!ID.test(p.reviewTip)||
     !int(p.feeSats,1,1000000)||!nowOK(p.createdMs))fail();
  const tx=btc.Transaction.fromRaw(btc.hex.decode(p.hex));
  if(tx.id!==p.txid||tx.hex!==p.hex||!int(tx.vsize,1,100000)||p.feeSats>1000*tx.vsize)fail();
  return p;
}
export async function prepareOwnerSignedHandoff(signed,{purpose,reviewTip,now=Date.now(),btc=globalThis.btcSigner,crypto=globalThis.crypto}={}){
  if(!isHex(signed?.hex,200000))fail();
  const p={schema:SCHEMA,scope:SCOPE,network:'mainnet',kind:'unsigned-approval-request',purpose,hex:signed.hex,
    txid:signed.txid,feeSats:signed.feeSats,digest:await asciiDigest(signed.hex,crypto),reviewTip,createdMs:now};
  return transactionShape(p,btc);
}
export async function validateOwnerSignedHandoff(packet,{btc=globalThis.btcSigner,crypto=globalThis.crypto,now=Date.now()}={}){
  transactionShape(packet,btc);recent(packet.createdMs,now);
  if(await asciiDigest(packet.hex,crypto)!==packet.digest)fail();
  return packet;
}
