// Development-only wallet engine. No transport, storage, DOM or broadcast.
// Vendor files are byte-identical to the reviewed Retail baseline.
import '../vendor/btc-signer.js';
import {MAINNET_SETUP_FEE_ADDRESS} from './mainnet-policy.mjs';
import { HDKey } from '../vendor/bip32.bundle.js';
import { bip39 } from '../vendor/bip39.bundle.js';
import { wordlist } from '../vendor/scure.wordlist.english.js';
import { DERIVATION_PATH, dateToLocktime, redeemScriptFor, planRelease, creationTerms,
         INPUT_SEQUENCE } from './contract-plan.mjs';

const btc = globalThis.btcSigner;
const { hex } = btc;
const REGTEST = Object.freeze({...btc.TEST_NETWORK, bech32:'bcrt'});
const SCHEMA = 'bc1q21-fundraiser-recovery-v1';
const MAX_MONEY = 2100000000000000n;
const MAX_PARENT_BYTES = 1000000;
const MAX_INPUTS = 500;
const KEY_PATH = [0x80000054,0x80000000,0x80000000,1,0];
const FUNDING_PATH = [0x80000054,0x80000000,0x80000000,0,0];
// Retail's second BIP84 external receiving address. Distinct from the
// temporary funding wallet and the time-locked signing key.
const RETAIL_RELEASE_PATH = [0x80000054,0x80000000,0x80000000,0,1];
const fail = message => { throw new Error(message); };

function networkFor(name) {
  if (name === 'mainnet') return btc.NETWORK;
  if (name === 'regtest') return REGTEST;
  fail('Unsupported network');
}
function withKey(words, path, fn) {
  if (typeof words !== 'string' || words.split(' ').length !== 12 ||
      !bip39.validateMnemonic(words,wordlist)) fail('Invalid 12-word recovery phrase');
  const seed = bip39.mnemonicToSeedSync(words);
  const keys = [];
  try {
    keys.push(HDKey.fromMasterSeed(seed));
    for (const index of path) {
      const key = keys.at(-1).deriveChild(index);
      keys.push(key);
      if (key.index !== index || !key.privateKey) fail('Unexpected child derivation');
    }
    return fn(keys.at(-1));
  } finally {
    seed.fill(0);
    for (const key of keys.reverse()) key.wipePrivateData();
  }
}
function publicContract(key, date, network) {
  const locktime = dateToLocktime(date);
  const publicKey = hex.encode(key.publicKey);
  const redeemScript = redeemScriptFor(locktime,publicKey);
  const pay = btc.p2sh({script:hex.decode(redeemScript)},networkFor(network));
  return {schema:SCHEMA,network,date,locktime,derivationPath:DERIVATION_PATH,
    publicKey,redeemScript,scriptPubKey:hex.encode(pay.script),address:pay.address};
}
// Reconstruct from private recovery words and a date independently of all
// bc1q21 servers, setup transactions or campaign data.
export function reconstructContract(words,date,network) {
  return withKey(words,KEY_PATH,key=>publicContract(key,date,network));
}
// Called only in a secure browser context; tests use the Node Web Crypto API.
// Return the private package separately from the public contract.
export function createContract({date,network,medianTimePast, nowMs=Date.now()}) {
  networkFor(network);
  const locktime = dateToLocktime(date);
  if (!Number.isSafeInteger(medianTimePast) || medianTimePast < 500000000 ||
      !Number.isSafeInteger(nowMs) || locktime <= medianTimePast || locktime <= nowMs/1000)
    fail('Choose a future release date');
  if (!globalThis.crypto?.getRandomValues) fail('Secure random number generator unavailable');
  const entropy=new Uint8Array(16);
  try {
    globalThis.crypto.getRandomValues(entropy);
    const words=bip39.entropyToMnemonic(entropy,wordlist);
    const contract=reconstructContract(words,date,network);
    return {contract,recovery:{...contract,words}};
  } finally {entropy.fill(0);}
}
const publicFields=['schema','network','date','locktime','derivationPath','publicKey','redeemScript','scriptPubKey','address'];
function validateRecovery(recovery, key) {
  if (!recovery || recovery.schema!==SCHEMA) fail('Unsupported recovery package');
  const expected=publicContract(key,recovery.date,recovery.network);
  for(const field of publicFields)
    if(recovery[field]!==expected[field]) fail('Recovery package does not match the contract');
  return expected;
}
export function recoverContract(recovery) {
  return withKey(recovery?.words,KEY_PATH,key=>validateRecovery(recovery,key));
}
export function fundingAddress(recovery) {
  const c=recoverContract(recovery);
  return withKey(recovery.words,FUNDING_PATH,key=>btc.p2wpkh(key.publicKey,networkFor(c.network)).address);
}

// Verify the original contract before deriving a receiving wallet address.
// No recovery word or key leaves the local caller.
export function retailReleaseAddress(recovery) {
  const c=recoverContract(recovery);
  return withKey(recovery.words,RETAIL_RELEASE_PATH,key=>btc.p2wpkh(key.publicKey,networkFor(c.network)).address);
}

function canonicalPublicContract(contract) {
  if (!contract || contract.schema!==SCHEMA || contract.derivationPath!==DERIVATION_PATH)
    fail('Invalid contract descriptor');
  const network=networkFor(contract.network);
  const locktime=dateToLocktime(contract.date);
  if (contract.locktime!==locktime) fail('Contract date mismatch');
  // The library validates the secp256k1 public point.
  btc.p2wpkh(hex.decode(contract.publicKey),network);
  const redeemScript=redeemScriptFor(locktime,contract.publicKey);
  const pay=btc.p2sh({script:hex.decode(redeemScript)},network);
  if (contract.redeemScript!==redeemScript || contract.address!==pay.address ||
      contract.scriptPubKey!==hex.encode(pay.script)) fail('Contract script or address mismatch');
  return contract;
}
function destinationScript(address,network, type='wpkh') {
  if (typeof address!=='string' || address!==address.trim()) fail('Invalid destination address');
  const codec=btc.Address(networkFor(network));
  const decoded=codec.decode(address);
  if (decoded.type!==type || codec.encode(decoded)!==address) fail('Wrong destination address type or network');
  return hex.encode(btc.OutScript.encode(decoded));
}
function validTip(tip) {
  return tip && /^[0-9a-f]{64}$/.test(tip.hash) &&
    Number.isSafeInteger(tip.medianTimePast) && tip.medianTimePast>=500000000;
}
function amount(n,minimum=1) {
  if (!Number.isSafeInteger(n) || n<minimum || BigInt(n)>MAX_MONEY) fail('Invalid output value');
  return n;
}
function outpoint(row) {
  if (!row || typeof row.txid!=='string' || !/^[0-9a-f]{64}$/.test(row.txid) ||
      !Number.isSafeInteger(row.vout) || row.vout<0 || row.vout>0xfffffffe) fail('Invalid outpoint');
  return row.txid+':'+row.vout;
}
// Each listed row includes the full raw parent and the status from a node
// snapshot. Reject inconsistent/malformed raw data; this cannot establish
// completeness/freshness without an authoritative transport adapter.
function decodeSnapshot(snapshot, contractScript, network, {allowConfirmedOnly=false,scopedNetwork=null,contractAddress,allowPendingFunding=false}={}) {
  const confirmedOnly=allowConfirmedOnly===true&&snapshot?.complete===false&&snapshot.confirmedComplete===true&&
    snapshot.coverage==='confirmed-only'&&snapshot.completenessSource==='operator-core-confirmed-scan'&&
    snapshot.pendingCoverage==='not-checked'&&snapshot.address===contractAddress&&
    Number.isSafeInteger(snapshot.chainHeight)&&snapshot.chainHeight>=0;
  const count=(n,max=10000)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
  const pendingWindow=allowPendingFunding===true&&snapshot?.pendingCoverage==='verified-known-funding-output';
  const verifiedWindow=scopedNetwork===network&&['regtest','mainnet'].includes(network)&&
    snapshot?.network===network&&snapshot.complete===false&&snapshot.confirmedComplete===undefined&&
    snapshot.coverage==='verified-known-outputs'&&snapshot.completenessSource==='external-index-unverified'&&
    snapshot.coreVerifiedReturnedOutputs===true&&snapshot.publicIndexAgreement===true&&
    same(snapshot.publicIndexes,['mempool.space','blockstream.info'])&&
    (snapshot.pendingCoverage==='not-verified'||pendingWindow)&&snapshot.address===contractAddress&&
    count(snapshot.chainHeight,0xffffffff)&&count(snapshot.reportedOutputCount)&&
    count(snapshot.reportedConfirmedCount)&&count(snapshot.reportedPendingCount)&&
    count(snapshot.unverifiedReportedConfirmedCount)&&
    count(snapshot.windowLimit,100)&&snapshot.windowLimit>0&&Array.isArray(snapshot.utxos)&&
    snapshot.reportedOutputCount===snapshot.reportedConfirmedCount+snapshot.reportedPendingCount&&
    (pendingWindow?(snapshot.windowLimit===1&&snapshot.reportedOutputCount===1&&snapshot.utxos.length===1&&
      snapshot.reportedConfirmedCount===snapshot.utxos.filter(x=>x.confirmed===true).length&&snapshot.unverifiedReportedConfirmedCount===0):
      (snapshot.utxos.length===Math.min(snapshot.reportedConfirmedCount,snapshot.windowLimit)&&
      snapshot.unverifiedReportedConfirmedCount===snapshot.reportedConfirmedCount-snapshot.utxos.length));
  if (!snapshot || snapshot.network!==network || snapshot.fresh!==true ||
      (snapshot.complete!==true&&!confirmedOnly&&!verifiedWindow) || (snapshot.complete===true&&(['confirmed-only','verified-known-outputs'].includes(snapshot.coverage)||['external-index-unverified','operator-core-confirmed-scan'].includes(snapshot.completenessSource))) ||
      !validTip(snapshot.tip) || !Array.isArray(snapshot.utxos))
    fail('Unavailable, stale or wrong-network chain snapshot');
  const cache=new Map(),seen=new Set(),listed=[],decodedPrevouts=[],parents=new Map();
  for(const row of snapshot.utxos) {
    const id=outpoint(row);
    if(seen.has(id)) fail('Duplicate outpoint');
    seen.add(id);
    amount(row.value,0);
    if(row.unspent!==true || typeof row.confirmed!=='boolean') fail('Unverified output status');
    if((confirmedOnly||verifiedWindow)&&((!pendingWindow&&row.confirmed!==true)||!Number.isSafeInteger(row.confirmations)||row.confirmations<(pendingWindow?0:1)||
      row.confirmations>snapshot.chainHeight+1||typeof row.coinbase!=='boolean'))fail('Unverified confirmed-only output');
    if(typeof row.rawHex!=='string' || row.rawHex.length>MAX_PARENT_BYTES*2 ||
        !/^(?:[0-9a-f]{2})+$/.test(row.rawHex)) fail('Invalid raw funding transaction');
    let parsed=cache.get(row.txid);
    if(!parsed) {
      try {parsed=btc.Transaction.fromRaw(hex.decode(row.rawHex),{allowUnknownOutputs:true,allowUnknownInputs:true});}
      catch (_) {fail('Cannot decode funding transaction');}
      if(parsed.id!==row.txid || parsed.hex!==row.rawHex) fail('Funding transaction ID or serialization mismatch');
      cache.set(row.txid,parsed); parents.set(row.txid,row.rawHex);
    } else if(parents.get(row.txid)!==row.rawHex) fail('Conflicting funding transactions');
    if(row.vout>=parsed.outputsLength) fail('Funding output missing');
    const actual=parsed.getOutput(row.vout);
    if(actual.amount!==BigInt(row.value) || hex.encode(actual.script)!==contractScript)
      fail('Funding output amount or contract script mismatch');
    if(parsed.inputsLength===0) fail('Funding transaction has no inputs');
    const first=parsed.getInput(0);
    const coinbase=parsed.inputsLength===1 && first.index===0xffffffff && hex.encode(first.txid)==='0'.repeat(64);
    if(row.coinbase!==undefined && row.coinbase!==coinbase) fail('Coinbase status mismatch');
    if(row.confirmations!==undefined && (!Number.isSafeInteger(row.confirmations)||row.confirmations<0||
       row.confirmed!==(row.confirmations>0))) fail('Confirmation count mismatch');
    if(coinbase && (!Number.isSafeInteger(row.confirmations)||row.confirmations<1))
      fail('Coinbase confirmation count unavailable');
    const immature=coinbase && row.confirmations<100;
    listed.push({txid:row.txid,vout:row.vout,value:row.value,confirmed:row.confirmed&&!immature,
      ...(immature?{pendingReason:'immature-coinbase'}:{})});
    decodedPrevouts.push({txid:row.txid,vout:row.vout,value:row.value,scriptPubKey:contractScript});
  }
  return {listed,decodedPrevouts,parents,confirmedOnly,verifiedWindow};
}
function constructReview({contract,snapshot,destination,feeRate,maxTotalFeeSats,allowConfirmedOnly=false,scopedNetwork=null}) {
  const c=canonicalPublicContract(contract);
  const script=destinationScript(destination,c.network);
  const decoded=decodeSnapshot(snapshot,c.scriptPubKey,c.network,{allowConfirmedOnly,scopedNetwork,contractAddress:c.address});
  const plan=planRelease({locktime:c.locktime,medianTimePast:snapshot.tip.medianTimePast,
    contractScript:c.scriptPubKey,listed:decoded.listed,decodedPrevouts:decoded.decodedPrevouts,
    fresh:true,complete:true,destinationScript:script,feeRate,maxTotalFeeSats});
  const order=(a,b)=>a.txid.localeCompare(b.txid)||a.vout-b.vout;
  return {review:{network:c.network,contractAddress:c.address,destination,feeRate,maxTotalFeeSats,
    ...(decoded.confirmedOnly?{coverage:'confirmed-only',pendingCoverage:'not-checked'}:{}),
    ...(decoded.verifiedWindow?{coverage:'verified-known-outputs',completeness:'not-proven',
      pendingCoverage:'not-verified',windowLimit:snapshot.windowLimit,
      verifiedOutputCount:snapshot.utxos.length,reportedOutputCount:snapshot.reportedOutputCount,
      reportedConfirmedCount:snapshot.reportedConfirmedCount,reportedPendingCount:snapshot.reportedPendingCount,
      unverifiedReportedConfirmedCount:snapshot.unverifiedReportedConfirmedCount,
      chainHeight:snapshot.chainHeight,scopeTipHash:snapshot.tip.hash,scopeMedianTimePast:snapshot.tip.medianTimePast,
      coverageWarning:'Only reported confirmed outputs verified in this batch. Other deposits may exist. Return to recheck and retain your recovery backup.'}:{}),
    confirmed:plan.confirmed.slice().sort(order),pending:plan.pending.slice().sort(order),
    confirmedSats:plan.confirmedSats,pendingSats:plan.pendingSats,mature:plan.mature,
    deferred:plan.deferred.slice().sort(order),totalFeeSats:plan.totalFeeSats,
    netSats:plan.netSats,batches:plan.batches},parents:decoded.parents};
}
// Returns only public data. The UI must display the full review and obtain
// an explicit approval. Approval is bound to the exact inputs, destination
// and fee; a changed snapshot requires a new review.
export function reviewRelease(options) { return constructReview({...options,scopedNetwork:null}).review; }
function parseCompact(sig) {
  // Parse strict DER returned by the vetted signer for an independent verify
  // via BIP32's ECDSA verification API. No ECDSA implementation here.
  if (!(sig instanceof Uint8Array) || sig.length<9 || sig.length>73 ||
      sig.at(-1)!==1 || sig[0]!==0x30 || sig[1]!==sig.length-3) fail('Invalid SIGHASH_ALL signature');
  let p=2;const compact=new Uint8Array(64);
  for(let i=0;i<2;i++) {
    if(sig[p++]!==2) fail('Invalid DER integer');
    const n=sig[p++];
    if(n<1 || n>33 || p+n>sig.length-1 || (sig[p]&0x80) ||
      (n>1 && sig[p]===0 && !(sig[p+1]&0x80))) fail('Invalid DER integer encoding');
    const value=sig.subarray(p+(n===33?1:0),p+n);
    if(value.length>32 || (n===33 && sig[p]!==0)) fail('Invalid DER scalar');
    compact.set(value,32*i+32-value.length);
    p+=n;
  }
  if(p!==sig.length-1) fail('Invalid DER length');
  return compact;
}
function same(a,b) {return JSON.stringify(a)===JSON.stringify(b);}
function signedRelease(key,c,b,parents,feeRate) {
  if(!b.inputs.length || b.inputs.length>MAX_INPUTS || b.sequence!==INPUT_SEQUENCE ||
      b.locktime!==c.locktime) fail('Invalid release batch');
  const redeem=hex.decode(c.redeemScript);
  const tx=new btc.Transaction({version:2,lockTime:c.locktime,allowUnknownInputs:true});
  for(const input of b.inputs) {
    tx.addInput({txid:hex.decode(input.txid),index:input.vout,sequence:INPUT_SEQUENCE,
      nonWitnessUtxo:hex.decode(parents.get(input.txid)),redeemScript:redeem,sighashType:1});
  }
  tx.addOutput({script:hex.decode(b.destinationScript),amount:BigInt(b.outputSats)});
  const raw=btc.RawTx.decode(tx.unsignedTx);
  for(let i=0;i<b.inputs.length;i++) {
    if(!tx.signIdx(key.privateKey,i,[1])) fail('Input signing failed');
    const partial=tx.getInput(i).partialSig;
    if(partial.length!==1 || hex.encode(partial[0][0])!==c.publicKey) fail('Wrong signing key');
    const signature=partial[0][1];
    if(!key.verify(tx.preimageLegacy(i,redeem,1),parseCompact(signature))) fail('Signature verification failed');
    raw.inputs[i].finalScriptSig=btc.Script.encode([signature,redeem]);
  }
  const bytes=btc.RawTx.encode(raw);
  const signed=btc.Transaction.fromRaw(bytes,{allowUnknownInputs:true});
  if(signed.hex!==hex.encode(bytes) || signed.version!==2 || signed.lockTime!==c.locktime ||
    signed.hasWitnesses || signed.inputsLength!==b.inputs.length || signed.outputsLength!==1 ||
    signed.vsize>b.maximumVbytes || signed.vsize>=100000) fail('Signed transaction shape or size mismatch');
  for(let i=0;i<b.inputs.length;i++) {
    const actual=signed.getInput(i),expected=b.inputs[i];
    const pushes=btc.Script.decode(actual.finalScriptSig);
    if(hex.encode(actual.txid)!==expected.txid || actual.index!==expected.vout ||
       actual.sequence!==INPUT_SEQUENCE || pushes.length!==2 || hex.encode(pushes[1])!==c.redeemScript ||
       !key.verify(signed.preimageLegacy(i,redeem,1),parseCompact(pushes[0]))) fail('Signed input verification failed');
  }
  const output=signed.getOutput(0);
  const total=b.inputs.reduce((s,x)=>s+x.value,0);
  const fee=total-Number(output.amount);
  if(total!==b.inputSats || output.amount!==BigInt(b.outputSats) ||
     hex.encode(output.script)!==b.destinationScript || fee!==b.feeSats ||
     fee<signed.vsize*feeRate) fail('Signed output or fee mismatch');
  return {hex:signed.hex,txid:signed.id,vsize:signed.vsize,inputSats:total,
    outputSats:Number(output.amount),feeSats:fee};
}
// Only one batch per approval. Refresh and re-review before the next batch.
// The engine never broadcasts; the authoritative transport must test
// mempool acceptance and revalidate status before any broadcast.
export function signReviewedRelease({recovery,snapshot,approvedReview,batchIndex=0,allowConfirmedOnly=false}) {
  return withKey(recovery?.words,KEY_PATH,key=>{
    const c=validateRecovery(recovery,key);
    const {review,parents}=constructReview({contract:c,snapshot,
      destination:approvedReview?.destination,feeRate:approvedReview?.feeRate,
      maxTotalFeeSats:approvedReview?.maxTotalFeeSats,allowConfirmedOnly});
    if(!same(review,approvedReview)) fail('Blockchain snapshot or approved review changed; review again');
    if(!review.mature || !Number.isSafeInteger(batchIndex) || batchIndex<0 ||
       batchIndex>=review.batches.length) fail('No approved mature batch');
    return signedRelease(key,c,review.batches[batchIndex],parents,review.feeRate);
  });
}

// Separate isolated regtest experiment. No production caller or UI route.
// Explicitly scoped approval, never a claim of exhaustive balance.
export function reviewCorroboratedRegtestRelease(options){
  return reviewScopedRelease(options,'regtest');
}
function reviewScopedRelease(options,network){
  if(options?.contract?.network!==network)fail('Verified-output trial is '+network+' only');
  const {review}=constructReview({...options,allowConfirmedOnly:false,scopedNetwork:network});
  if(review.coverage!=='verified-known-outputs')fail('Verified-output trial requires an incomplete window');
  return review;
}
export function signCorroboratedRegtestRelease(options){return signScopedRelease(options,'regtest');}
function signScopedRelease({recovery,snapshot,approvedReview,acknowledgeIncompleteCoverage=false},network){
  if(recovery?.network!==network||acknowledgeIncompleteCoverage!==true)
    fail((network==='regtest'?'Regtest':'Mainnet')+' and explicit incomplete coverage acknowledgement required');
  return withKey(recovery.words,KEY_PATH,key=>{
    const c=validateRecovery(recovery,key);
    const {review,parents}=constructReview({contract:c,snapshot,destination:approvedReview?.destination,
      feeRate:approvedReview?.feeRate,maxTotalFeeSats:approvedReview?.maxTotalFeeSats,
      scopedNetwork:network});
    if(review.coverage!=='verified-known-outputs'||!same(review,approvedReview))fail('Verified-output scope or approved review changed; review again');
    if(!review.mature||review.batches.length!==1)fail('No approved mature window batch');
    return signedRelease(key,c,review.batches[0],parents,review.feeRate);
  });
}

// Funding is deliberately separate from claiming. This draft accepts an
// explicit configured fee address, not a production address embedded in code.
// The production interface must pin and verify its approved fee address.
function constructFundingReview({contract,snapshot,funding,feeAddress,contributionSats,
                                  feeRate,maxTotalFeeSats,scopedNetwork=null,allowPendingFunding=false}) {
  const c=canonicalPublicContract(contract);
  if(!Number.isSafeInteger(feeRate)||feeRate<1||feeRate>1000||
     !Number.isSafeInteger(maxTotalFeeSats)||maxTotalFeeSats<=0) fail('Invalid funding fee limits');
  const fundingScript=destinationScript(funding,c.network);
  const feeScript=destinationScript(feeAddress,c.network);
  if(funding===feeAddress) fail('Fee and funding addresses must differ');
  const decoded=decodeSnapshot(snapshot,fundingScript,c.network,{scopedNetwork,contractAddress:funding,allowPendingFunding});
  if(scopedNetwork&&!decoded.verifiedWindow)fail("Verified funding window required");
  const usePending=allowPendingFunding===true&&snapshot.pendingCoverage==='verified-known-funding-output';
  if(usePending&&(decoded.listed.length!==1||snapshot.reportedOutputCount!==1||snapshot.utxos[0].coinbase===true))fail('Exactly one verified deposit required');
  const zeroValue=decoded.listed.filter(x=>(x.confirmed||usePending)&&x.value===0).sort((a,b)=>a.txid.localeCompare(b.txid)||a.vout-b.vout);
  const inputs=decoded.listed.filter(x=>(x.confirmed||usePending)&&x.value>0).sort((a,b)=>a.txid.localeCompare(b.txid)||a.vout-b.vout);
  const pending=decoded.listed.filter(x=>!x.confirmed&&!usePending).sort((a,b)=>a.txid.localeCompare(b.txid)||a.vout-b.vout);
  if(!inputs.length||inputs.length>MAX_INPUTS) fail('Unsupported initial funding input count');
  const inputSats=inputs.reduce((n,x)=>amount(n+x.value),0);
  // Conservative P2WPKH size bound includes all three possible outputs.
  const maxVsize=120+75*inputs.length, minerFeeSats=maxVsize*feeRate;
  if(minerFeeSats>maxTotalFeeSats) fail('Funding fee exceeds approved maximum');
  const terms=creationTerms(c.date,snapshot.tip.medianTimePast,minerFeeSats,contributionSats);
  const changeSats=inputSats-terms.requiredSats;
  if(changeSats<0 || (changeSats>0&&changeSats<1000)) fail('Insufficient funds or uneconomic funding change; revise amount');
  const outputs=[{script:c.scriptPubKey,value:terms.contributionSats},
    {script:feeScript,value:terms.setupFeeSats}];
  if(changeSats>0) outputs.push({script:fundingScript,value:changeSats});
  return {review:{network:c.network,contractAddress:c.address,funding,feeAddress,feeRate,maxTotalFeeSats,
    inputs,pending,zeroValue,inputSats,contributionSats:terms.contributionSats,setupFeeSats:terms.setupFeeSats,
    minerFeeSats,changeSats,maxVsize,outputs,...(decoded.verifiedWindow?{coverage:"verified-known-outputs",completeness:"not-proven",pendingCoverage:usePending?"verified-known-funding-output":"not-verified",windowLimit:snapshot.windowLimit,verifiedOutputCount:snapshot.utxos.length,reportedConfirmedCount:snapshot.reportedConfirmedCount,reportedPendingCount:snapshot.reportedPendingCount,unverifiedReportedConfirmedCount:snapshot.unverifiedReportedConfirmedCount,chainHeight:snapshot.chainHeight,scopeTipHash:snapshot.tip.hash,scopeMedianTimePast:snapshot.tip.medianTimePast}:{} )},parents:decoded.parents};
}
export function reviewInitialFunding({recovery,snapshot,feeAddress,contributionSats,feeRate,maxTotalFeeSats}) {
  const contract=recoverContract(recovery);
  return constructFundingReview({contract,snapshot,funding:fundingAddress(recovery),
    feeAddress,contributionSats,feeRate,maxTotalFeeSats}).review;
}
export function reviewCorroboratedRegtestInitialFunding({recovery,snapshot,feeAddress,contributionSats,feeRate,maxTotalFeeSats}) {
  if(recovery?.network!=='regtest')fail('Regtest only');
  return constructFundingReview({contract:recoverContract(recovery),snapshot,funding:fundingAddress(recovery),feeAddress,contributionSats,feeRate,maxTotalFeeSats,scopedNetwork:'regtest'}).review;
}
export function signCorroboratedRegtestInitialFunding(options) {
  if(options.recovery?.network!=='regtest'||options.acknowledgeIncompleteCoverage!==true||options.approvedReview?.coverage!=='verified-known-outputs')fail('Explicit limited coverage approval required');
  return signInitialFunding({...options,scopedNetwork:'regtest'});
}
export function signReviewedInitialFunding(options) {
  return signInitialFunding({...options,scopedNetwork:null});
}
function signInitialFunding({recovery,snapshot,approvedReview,configuredFeeAddress,scopedNetwork,allowPendingFunding=false}) {
  const c=recoverContract(recovery);
  return withKey(recovery.words,FUNDING_PATH,key=>{
    const pay=btc.p2wpkh(key.publicKey,networkFor(c.network));
    if(approvedReview?.feeAddress!==configuredFeeAddress) fail('Configured fee address mismatch');
    const {review,parents}=constructFundingReview({contract:c,snapshot,funding:pay.address,
      feeAddress:configuredFeeAddress,contributionSats:approvedReview?.contributionSats,
      feeRate:approvedReview?.feeRate,maxTotalFeeSats:approvedReview?.maxTotalFeeSats,scopedNetwork,allowPendingFunding});
    if(!same(review,approvedReview)) fail('Funding snapshot or approved review changed; review again');
    const result=signFundingKeyTransaction(key,pay,review,parents);
    return {...result,contractSats:review.contributionSats,setupFeeSats:review.setupFeeSats,changeSats:review.changeSats};
  });
}


// Shared native SegWit signer; both paths verify every exact prevout,
// SIGHASH_ALL signature, output, transaction size, and fee before export.
function signFundingKeyTransaction(key,pay,review,parents) {
  const tx=new btc.Transaction({version:2,lockTime:0});
  for(const input of review.inputs) tx.addInput({txid:hex.decode(input.txid),index:input.vout,
    sequence:INPUT_SEQUENCE,nonWitnessUtxo:hex.decode(parents.get(input.txid)),
    witnessUtxo:{script:pay.script,amount:BigInt(input.value)},sighashType:1});
  for(const out of review.outputs) tx.addOutput({script:hex.decode(out.script),amount:BigInt(out.value)});
  for(let i=0;i<review.inputs.length;i++) if(!tx.signIdx(key.privateKey,i,[1])) fail('Funding signature failed');
  tx.finalize();
  const signed=btc.Transaction.fromRaw(tx.extract());
  if(signed.version!==2 || signed.lockTime!==0 || !signed.hasWitnesses ||
     signed.inputsLength!==review.inputs.length || signed.outputsLength!==review.outputs.length ||
     signed.vsize>review.maxVsize) fail('Signed funding shape or size mismatch');
  const scriptCode=btc.OutScript.encode({type:'pkh',hash:pay.hash});
  for(let i=0;i<review.inputs.length;i++){
    const input=signed.getInput(i),expected=review.inputs[i],witness=input.finalScriptWitness;
    if(hex.encode(input.txid)!==expected.txid || input.index!==expected.vout || input.sequence!==INPUT_SEQUENCE ||
       witness?.length!==2 || hex.encode(witness[1])!==hex.encode(key.publicKey) ||
       input.finalScriptSig.length!==0 || !key.verify(signed.preimageWitnessV0(i,scriptCode,1,BigInt(expected.value)),parseCompact(witness[0])))
      fail('Funding input signature or outpoint mismatch');
  }
  let outputSats=0;
  for(let i=0;i<review.outputs.length;i++){
    const expected=review.outputs[i],actual=signed.getOutput(i);
    if(actual.amount!==BigInt(expected.value)||hex.encode(actual.script)!==expected.script) fail('Funding output mismatch');
    outputSats+=expected.value;
  }
  const feeSats=review.inputSats-outputSats;
  if(feeSats!==review.minerFeeSats||feeSats<signed.vsize*review.feeRate) fail('Funding fee mismatch');
  return {hex:signed.hex,txid:signed.id,vsize:signed.vsize,inputSats:review.inputSats,
    outputSats,feeSats};
}

// Recovery of excess funds sent to the TEMPORARY P2WPKH funding address.
// This key is separate from the CLTV contract key; no locktime, no creation
// output, no service fee. It cannot spend any locked campaign output.
// Only one reviewed batch, with every skipped/unconfirmed row disclosed.
function constructChangeReview({contract,snapshot,pay,destination,feeRate,maxTotalFeeSats,allowConfirmedOnly=false}) {
  const c=canonicalPublicContract(contract);
  if(!Number.isSafeInteger(feeRate)||feeRate<1||feeRate>1000||
    !Number.isSafeInteger(maxTotalFeeSats)||maxTotalFeeSats<=0||BigInt(maxTotalFeeSats)>MAX_MONEY)fail('Invalid recovery fee limits');
  const destinationHex=destinationScript(destination,c.network);
  if(destination===pay.address)fail('Use a different receiving wallet address');
  if(snapshot?.address!==undefined&&snapshot.address!==pay.address)fail('Wrong funding address snapshot');
  const decoded=decodeSnapshot(snapshot,hex.encode(pay.script),c.network,{allowConfirmedOnly,contractAddress:pay.address});
  const order=(a,b)=>a.txid.localeCompare(b.txid)||a.vout-b.vout;
  const confirmed=decoded.listed.filter(x=>x.confirmed).sort(order),pending=decoded.listed.filter(x=>!x.confirmed).sort(order);
  const sum=rows=>rows.reduce((n,x)=>amount(n+x.value,0),0);
  const confirmedSats=sum(confirmed),pendingSats=sum(pending);
  amount(confirmedSats+pendingSats,0);
  const economic=confirmed.filter(x=>x.value>75*feeRate).sort((a,b)=>b.value-a.value||order(a,b));
  const deferred=confirmed.filter(x=>x.value<=75*feeRate).map(x=>({...x,reason:'uneconomic-at-selected-rate'}));
  let inputs=economic.slice(0,MAX_INPUTS).sort(order),inputSats=sum(inputs),maxVsize=120+75*inputs.length;
  let minerFeeSats=maxVsize*feeRate,netSats=inputSats-minerFeeSats;
  for(const x of economic.slice(MAX_INPUTS))deferred.push({...x,reason:'later-batch'});
  // Conservative output floor; don't burn fees for a dust-sized recovery.
  if(!inputs.length||netSats<1000){
    for(const x of inputs)deferred.push({...x,reason:'below-minimum-net-output'});
    inputs=[];inputSats=0;maxVsize=0;minerFeeSats=0;netSats=0;
  }
  if(minerFeeSats>maxTotalFeeSats)fail('Recovery fee exceeds approved maximum');
  deferred.sort(order);
  return {review:{purpose:'temporary-funding-change',network:c.network,contractAddress:c.address,
    funding:pay.address,destination,feeRate,maxTotalFeeSats,
    ...(decoded.confirmedOnly?{coverage:'confirmed-only',pendingCoverage:'not-checked'}:{}),
    ...(decoded.verifiedWindow?{coverage:'verified-known-outputs',completeness:'not-proven',
      pendingCoverage:'not-verified',windowLimit:snapshot.windowLimit,
      verifiedOutputCount:snapshot.utxos.length,reportedOutputCount:snapshot.reportedOutputCount,
      reportedConfirmedCount:snapshot.reportedConfirmedCount,reportedPendingCount:snapshot.reportedPendingCount,
      unverifiedReportedConfirmedCount:snapshot.unverifiedReportedConfirmedCount,
      chainHeight:snapshot.chainHeight,scopeTipHash:snapshot.tip.hash,scopeMedianTimePast:snapshot.tip.medianTimePast,
      coverageWarning:'Only reported confirmed outputs verified in this batch. Other deposits may exist. Return to recheck and retain your recovery backup.'}:{}),
    confirmed,pending,confirmedSats,pendingSats,deferred,inputs,inputSats,maxVsize,minerFeeSats,netSats,
    setupFeeSats:0,outputs:inputs.length?[{script:destinationHex,value:netSats}]:[]},parents:decoded.parents};
}
export function reviewFundingChange({recovery,snapshot,destination,feeRate,maxTotalFeeSats,allowConfirmedOnly=false}) {
  const c=recoverContract(recovery);
  return withKey(recovery.words,FUNDING_PATH,key=>constructChangeReview({contract:c,snapshot,
    pay:btc.p2wpkh(key.publicKey,networkFor(c.network)),destination,feeRate,maxTotalFeeSats,allowConfirmedOnly}).review);
}
export function signReviewedFundingChange({recovery,snapshot,approvedReview,allowConfirmedOnly=false}) {
  const c=recoverContract(recovery);
  return withKey(recovery.words,FUNDING_PATH,key=>{
    const pay=btc.p2wpkh(key.publicKey,networkFor(c.network));
    const {review,parents}=constructChangeReview({contract:c,snapshot,pay,destination:approvedReview?.destination,
      feeRate:approvedReview?.feeRate,maxTotalFeeSats:approvedReview?.maxTotalFeeSats,allowConfirmedOnly});
    if(!same(review,approvedReview))fail('Funding change snapshot or approved review changed; review again');
    if(!review.inputs.length)fail('No eligible funding change');
    const result=signFundingKeyTransaction(key,pay,review,parents);
    if(result.outputSats!==review.netSats)fail('Funding change accounting mismatch');
    return {...result,purpose:review.purpose,setupFeeSats:0};
  });
}

// Mainnet-shaped candidate: isolated from the regtest UI/relay. These local
// operations do not fetch, transmit, or activate a production route.
export function reviewCorroboratedMainnetRelease(options){
  return reviewScopedRelease(options,'mainnet');
}
export function signCorroboratedMainnetRelease(options){
  return signScopedRelease(options,'mainnet');
}
export function reviewCorroboratedMainnetInitialFunding({recovery,snapshot,contributionSats,feeRate,maxTotalFeeSats,feeAddress=MAINNET_SETUP_FEE_ADDRESS,allowPendingFunding=false}){
  if(recovery?.network!=='mainnet'||feeAddress!==MAINNET_SETUP_FEE_ADDRESS)fail('Mainnet fee pin or network mismatch');
  return constructFundingReview({contract:recoverContract(recovery),snapshot,funding:fundingAddress(recovery),
    feeAddress:MAINNET_SETUP_FEE_ADDRESS,contributionSats,feeRate,maxTotalFeeSats,scopedNetwork:'mainnet',allowPendingFunding}).review;
}
export function signCorroboratedMainnetInitialFunding(options){
  if(options?.recovery?.network!=='mainnet'||options.acknowledgeIncompleteCoverage!==true||
    options.approvedReview?.coverage!=='verified-known-outputs'||options.approvedReview?.feeAddress!==MAINNET_SETUP_FEE_ADDRESS||
    (options.configuredFeeAddress!==undefined&&options.configuredFeeAddress!==MAINNET_SETUP_FEE_ADDRESS))fail('Mainnet fee pin, network or coverage approval mismatch');
  return signInitialFunding({...options,configuredFeeAddress:MAINNET_SETUP_FEE_ADDRESS,scopedNetwork:'mainnet'});
}

// Private owner pilot only: one exact confirmed P2SH outpoint, not an
// address-wide scan. Do not use the general complete/corroborated snapshot
// routes to impersonate completeness or public-index agreement.
function exactOwnerRelease({contract,snapshot,fundingTxid,destination,feeRate,maxTotalFeeSats}) {
  const c=canonicalPublicContract(contract);
  if(c.network!=='mainnet'||!snapshot||snapshot.network!=='mainnet'||
    snapshot.scope!=='owner-exact-contract-outpoint-only'||snapshot.complete!==false||
    snapshot.releaseMature!==true||snapshot.contractUnspent!==true||snapshot.sourceSpent!==true||
    snapshot.broadcast!==false||snapshot.fundingTxid!==fundingTxid||snapshot.vout!==0||
    snapshot.valueSats!==10000||snapshot.locktime!==c.locktime||!validTip({hash:snapshot.tip,medianTimePast:snapshot.medianTimePast})||
    !Number.isSafeInteger(snapshot.height)||!Number.isSafeInteger(snapshot.blockHeight)||
    snapshot.blockHeight<1||snapshot.height-snapshot.blockHeight+1!==snapshot.confirmations||
    !Number.isSafeInteger(snapshot.confirmations)||snapshot.confirmations<1||
    snapshot.medianTimePast<=c.locktime||!Number.isSafeInteger(feeRate)||feeRate<1||feeRate>9||
    !Number.isSafeInteger(maxTotalFeeSats)||maxTotalFeeSats<1||maxTotalFeeSats>2000||
    typeof snapshot.rawHex!=='string'||!(/^(?:[0-9a-f]{2}){100,1000}$/).test(snapshot.rawHex))fail('Exact owner release scope mismatch');
  const parent=btc.Transaction.fromRaw(hex.decode(snapshot.rawHex),{allowUnknownOutputs:true,allowUnknownInputs:true});
  if(parent.id!==fundingTxid||parent.hex!==snapshot.rawHex||parent.outputsLength!==3||parent.inputsLength!==1||
    parent.getInput(0).index===0xffffffff||parent.getOutput(0).amount!==10000n||
    hex.encode(parent.getOutput(0).script)!==c.scriptPubKey)fail('Exact parent mismatch');
  const script=destinationScript(destination,'mainnet');
  if(destination===MAINNET_SETUP_FEE_ADDRESS)fail('Release destination is the setup fee address');
  const row={txid:fundingTxid,vout:0,value:10000,confirmed:true};
  // Complete only for the explicitly selected, independently decoded outpoint,
  // not for the address. No other output can enter this plan.
  const plan=planRelease({locktime:c.locktime,medianTimePast:snapshot.medianTimePast,contractScript:c.scriptPubKey,
    listed:[row],decodedPrevouts:[{...row,scriptPubKey:c.scriptPubKey}],fresh:true,complete:true,
    destinationScript:script,feeRate,maxTotalFeeSats});
  if(!plan.mature||plan.batches.length!==1||plan.deferred.length||plan.batches[0].inputs.length!==1||
    plan.totalFeeSats!==210*feeRate||plan.netSats!==10000-plan.totalFeeSats)fail('Exact release accounting');
  return {review:{scope:snapshot.scope,complete:false,network:'mainnet',contractAddress:c.address,
    fundingTxid,destination,feeRate,maxTotalFeeSats,tip:snapshot.tip,height:snapshot.height,
    medianTimePast:snapshot.medianTimePast,locktime:c.locktime,feeSats:plan.totalFeeSats,
    outputSats:plan.netSats,inputSats:10000,batch:plan.batches[0]},parents:new Map([[fundingTxid,snapshot.rawHex]])};
}
export function reviewExactOwnerMainnetRelease(options){return exactOwnerRelease(options).review;}
export function signExactOwnerMainnetRelease({recovery,snapshot,fundingTxid,approvedReview,acknowledgeExactOutpoint=false}){
  if(acknowledgeExactOutpoint!==true)fail('Exact outpoint acknowledgement required');
  return withKey(recovery?.words,KEY_PATH,key=>{
    const c=validateRecovery(recovery,key);
    const {review,parents}=exactOwnerRelease({contract:c,snapshot,fundingTxid,destination:approvedReview?.destination,
      feeRate:approvedReview?.feeRate,maxTotalFeeSats:approvedReview?.maxTotalFeeSats});
    if(!same(review,approvedReview))fail('Exact release review changed');
    return signedRelease(key,c,review.batch,parents,review.feeRate);
  });
}
