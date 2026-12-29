import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, createPublicKey, createHmac, createECDH, pbkdf2Sync, verify} from 'node:crypto';
globalThis.window=globalThis; // Only the Node test adapter; actual browser has window.
const { createContract, reconstructContract, recoverContract, fundingAddress, retailReleaseAddress,
  reviewRelease, signReviewedRelease }=await import('../src/contract-engine.mjs');
const {btcSigner:b}=globalThis;
const {hex}=b;
const NET={...b.TEST_NETWORK,bech32:'bcrt'};
const {contract,recovery}=createContract({date:'2030-01-01',network:'regtest',
  medianTimePast:1800000000,nowMs:1800000000000});
const other=createContract({date:'2030-01-01',network:'regtest',
  medianTimePast:1800000000,nowMs:1800000000000});
const destination=b.p2wpkh(hex.decode(other.contract.publicKey),NET).address;
const fixture=(n,value,confirmed=true,witness=false,script=contract.scriptPubKey)=>{
  const tx=new b.Transaction();
  tx.addInput({txid:new Uint8Array(32).fill(n%256),index:n,sequence:0xfffffffd});
  tx.addOutput({script:hex.decode(script),amount:BigInt(value)});
  if(witness) {
    const raw=b.RawTx.decode(tx.unsignedTx);
    raw.segwitFlag=true; raw.witnesses=[[new Uint8Array([n%256])]];
    const serialized=b.RawTx.encode(raw);
    return {txid:tx.id,vout:0,value,confirmed,unspent:true,rawHex:hex.encode(serialized)};
  }
  return {txid:tx.id,vout:0,value,confirmed,unspent:true,rawHex:tx.hex};
};
const snap=(utxos,medianTimePast=contract.locktime+1)=>({
  network:'regtest',fresh:true,complete:true,tip:{hash:'11'.repeat(32),medianTimePast},utxos
});
const review=(snapshot,extras={})=>reviewRelease({contract,snapshot,destination,
  feeRate:2,maxTotalFeeSats:100000,...extras});
const sign=(snapshot,approvedReview,extras={})=>signReviewedRelease({recovery,snapshot,approvedReview,...extras});
test('fresh 128-bit mnemonic, private/public separation, deterministic recovery, independent address validation',()=>{
  assert.equal(recovery.words.split(' ').length,12);
  assert.ok(!('words' in contract));
  assert.notEqual(contract.address,other.contract.address);
  assert.deepEqual(recoverContract(JSON.parse(JSON.stringify(recovery))),contract);
  assert.deepEqual(reconstructContract(recovery.words,contract.date,contract.network),contract);
  assert.notEqual(fundingAddress(recovery),contract.address);
  const script=Buffer.from(contract.redeemScript,'hex');
  const h=createHash('ripemd160').update(createHash('sha256').update(script).digest()).digest('hex');
  assert.equal(contract.scriptPubKey,'a914'+h+'87');
  assert.throws(()=>recoverContract({...recovery,words:other.recovery.words}));
  assert.throws(()=>recoverContract({...recovery,locktime:contract.locktime-1}));
  assert.throws(()=>recoverContract({...recovery,derivationPath:"m/84'/0'/0'/1/1"}));
  assert.throws(()=>createContract({date:'2030-01-01',network:'regtest',medianTimePast:contract.locktime,nowMs:contract.locktime*1000}));
});
// Independent BIP39/BIP32 implementation with Node/OpenSSL crypto, no
// derivation helper from the browser's pinned libraries. Random test-only words.
test('Retail receiving address derives the second BIP84 external key from the verified original words',()=>{
  const c=createContract({date:'2030-01-01',network:'mainnet',medianTimePast:1800000000,nowMs:1800000000000});
  const seed=pbkdf2Sync(c.recovery.words.normalize('NFKD'),'mnemonic',2048,64,'sha512');
  const hmac=(key,data)=>createHmac('sha512',key).update(data).digest();
  const compressed=key=>{const ec=createECDH('secp256k1');ec.setPrivateKey(key);return ec.getPublicKey(null,'compressed');};
  const n=BigInt('0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141');
  let pair=hmac('Bitcoin seed',seed);seed.fill(0);
  let key=Buffer.from(pair.subarray(0,32)),chain=Buffer.from(pair.subarray(32));pair.fill(0);
  try{
    for(const index of [0x80000054,0x80000000,0x80000000,0,1]){
      const idx=Buffer.alloc(4);idx.writeUInt32BE(index);
      const prefix=index>=0x80000000?Buffer.concat([Buffer.alloc(1),key]):compressed(key);
      const next=hmac(chain,Buffer.concat([prefix,idx]));
      const sum=(BigInt('0x'+next.subarray(0,32).toString('hex'))+BigInt('0x'+key.toString('hex')))%n;
      key.fill(0);chain.fill(0);prefix.fill(0);
      key=Buffer.from(sum.toString(16).padStart(64,'0'),'hex');chain=Buffer.from(next.subarray(32));next.fill(0);
    }
    const expected=b.p2wpkh(compressed(key),b.NETWORK).address;
    assert.equal(retailReleaseAddress(c.recovery),expected);
    assert.notEqual(expected,fundingAddress(c.recovery));
    assert.notEqual(expected,c.contract.address);
    assert.throws(()=>retailReleaseAddress({...c.recovery,words:other.recovery.words}));
    assert.throws(()=>retailReleaseAddress({...c.recovery,address:other.contract.address}));
  }finally{key.fill(0);chain.fill(0);}
});

test('six independent actual serialized parents, all signed, exact single output and fees, independent OpenSSL ECDSA verification',()=>{
  const inputs=[10726,10458,12543,17048,15377,9147].map((v,i)=>fixture(i+1,v,true,i%2===0));
  const snapshot=snap(inputs), approval=review(snapshot), result=sign(snapshot,approval);
  assert.equal(result.inputSats,75299);
  assert.equal(result.outputSats+result.feeSats,75299);
  assert.ok(result.feeSats>=2*result.vsize);
  assert.ok(result.vsize<1000);
  const tx=b.RawTx.decode(hex.decode(result.hex));
  assert.equal(tx.inputs.length,6);
  assert.equal(tx.outputs.length,1);
  assert.equal(tx.outputs[0].amount,BigInt(result.outputSats));
  assert.equal(tx.lockTime,contract.locktime);
  const publicKey=Buffer.concat([Buffer.from('3036301006072a8648ce3d020106052b8104000a032200','hex'),Buffer.from(contract.publicKey,'hex')]);
  const key=createPublicKey({key:publicKey,type:'spki',format:'der'});
  for(let i=0;i<tx.inputs.length;i++){
    const input=tx.inputs[i], [signature,redeem]=b.Script.decode(input.finalScriptSig);
    assert.equal(hex.encode(redeem),contract.redeemScript);
    assert.equal(signature.at(-1),1);
    assert.equal(input.sequence,0xfffffffd);
    const preimage=b.RawTx.encode({...tx,inputs:tx.inputs.map((r,j)=>({...r,finalScriptSig:j===i?redeem:new Uint8Array()}))});
    const once=createHash('sha256').update(preimage).update(Buffer.from('01000000','hex')).digest();
    assert.equal(verify('sha256',once,key,signature.slice(0,-1)),true);
  }
  const txid=createHash('sha256').update(createHash('sha256').update(Buffer.from(result.hex,'hex')).digest()).digest().reverse().toString('hex');
  assert.equal(txid,result.txid);
});
test('pending inputs excluded and original output absence does not prevent recovery; repeat release',()=>{
  const snapshot=snap([fixture(10,10000),fixture(11,22000,false),fixture(12,17000,true,true)]);
  const approved=review(snapshot);
  assert.equal(approved.confirmedSats,27000);assert.equal(approved.pendingSats,22000);
  assert.equal(approved.batches[0].inputs.length,2);
  assert.equal(sign(snapshot,approved).inputSats,27000);
  const later=snap([fixture(11,22000),fixture(13,19000)]);
  const result=sign(later,review(later));
  assert.equal(result.inputSats,41000);
  assert.equal(review(snap([])).batches.length,0);
});
test('locked, wrong key, wrong network, changed snapshot or altered approved output must not sign',()=>{
  const first=fixture(31,31000);
  const before=snap([first],contract.locktime);
  assert.throws(()=>sign(before,review(before)),/mature/);
  const current=snap([first]), approved=review(current);
  assert.throws(()=>sign(current,approved,{recovery:other.recovery}));
  assert.throws(()=>review({...current,network:'mainnet'}));
  assert.throws(()=>review(current,{destination:b.p2wpkh(hex.decode(other.contract.publicKey)).address}));
  assert.throws(()=>sign(snap([fixture(32,31000)]),approved),/changed/);
  assert.throws(()=>sign(snap([first,fixture(33,1000)]),approved),/changed/);
  const altered=structuredClone(approved);altered.batches[0].outputSats+=1;
  assert.throws(()=>sign(current,altered),/changed/);
  const redirected=structuredClone(approved);redirected.destination=b.p2wpkh(hex.decode(contract.publicKey),NET).address;
  assert.throws(()=>sign(current,redirected),/changed/);
  assert.throws(()=>sign({...current,fresh:false},approved));
});
test('reject fraudulent parent value, script, txid, spent state, duplicate, malformed raw transaction',()=>{
  const row=fixture(41,10000,true,true);
  const wrongScript=fixture(42,10000,true,false,'0014'+'11'.repeat(20));
  for(const utxos of [[{...row,value:9999}],[{...row,txid:'11'.repeat(32)}],[wrongScript],
      [{...row,unspent:false}],[row,row],[{...row,vout:2}],[{...row,rawHex:'00'}],
      [{...row,confirmed:undefined}],[{...row,rawHex:row.rawHex+'00'}]]) {
    assert.throws(()=>review(snap(utxos)));
  }
});
test('one parent can pay the same contract twice at distinct output indexes',()=>{
  const t=new b.Transaction();t.addInput({txid:new Uint8Array(32).fill(89),index:89});
  for(const amount of [10000n,20000n])t.addOutput({script:hex.decode(contract.scriptPubKey),amount});
  const utxos=[10000,20000].map((value,vout)=>({txid:t.id,vout,value,confirmed:true,unspent:true,rawHex:t.hex}));
  const snapshot=snap(utxos);
  assert.equal(sign(snapshot,review(snapshot)).inputSats,30000);
});
test('initial funding signs exactly one contract contribution and one configured fee output, with disclosed change',async()=>{
  const {reviewInitialFunding,signReviewedInitialFunding}=await import('../src/contract-engine.mjs');
  const funding=fundingAddress(recovery);
  const script=hex.encode(b.OutScript.encode(b.Address(NET).decode(funding)));
  const snapshot=snap([fixture(90,30000,true,true,script)],contract.locktime-100);
  const feeAddress=destination;
  const approvedReview=reviewInitialFunding({recovery,snapshot,feeAddress,contributionSats:10000,feeRate:2,maxTotalFeeSats:5000});
  const result=signReviewedInitialFunding({recovery,snapshot,approvedReview,configuredFeeAddress:feeAddress});
  assert.equal(result.contractSats,10000);assert.equal(result.setupFeeSats,1000);
  assert.equal(result.inputSats,result.outputSats+result.feeSats);
  assert.ok(result.feeSats>=2*result.vsize);
  const signed=b.Transaction.fromRaw(hex.decode(result.hex));
  assert.equal(signed.outputsLength,3);
  assert.equal(hex.encode(signed.getOutput(0).script),contract.scriptPubKey);
  assert.equal(signed.getOutput(1).amount,1000n);
  assert.equal(signed.getOutputAddress(1,NET),feeAddress);
  assert.equal(signed.getOutputAddress(2,NET),funding);
  assert.throws(()=>signReviewedInitialFunding({recovery,snapshot,approvedReview,configuredFeeAddress:funding}),/mismatch/);
  assert.throws(()=>signReviewedInitialFunding({recovery,snapshot:snap([fixture(91,30000,true,true,script)],contract.locktime-100),approvedReview,configuredFeeAddress:feeAddress}),/changed/);
  const changed=structuredClone(approvedReview);changed.outputs[1].value=1001;
  assert.throws(()=>signReviewedInitialFunding({recovery,snapshot,approvedReview:changed,configuredFeeAddress:feeAddress}),/changed/);
});
test('zero-value confirmed output is explicitly deferred, not allowed to poison valid deposits',()=>{
  const zero=fixture(91,0),positive=fixture(92,30000);
  const snapshot=snap([zero,positive]);const approved=review(snapshot);
  assert.equal(approved.confirmedSats,30000);assert.equal(approved.confirmed.length,2);
  assert.equal(approved.deferred[0].value,0);assert.equal(approved.deferred[0].reason,'uneconomic-at-selected-rate');
  const signed=sign(snapshot,approved);assert.equal(signed.inputSats,30000);
});

test('confirmed-only scope requires explicit offline opt-in, exact contract, and identical refreshed review; no pending balance claim',()=>{
  const row={...fixture(93,30000),confirmations:2,coinbase:false};
  const full=snap([row]),confirmed={...full,address:contract.address,chainHeight:100,complete:false,confirmedComplete:true,
    coverage:'confirmed-only',completenessSource:'operator-core-confirmed-scan',pendingCoverage:'not-checked'};
  assert.throws(()=>review(confirmed));
  const approved=review(confirmed,{allowConfirmedOnly:true});
  assert.equal(approved.coverage,'confirmed-only');assert.equal(approved.pendingCoverage,'not-checked');
  assert.throws(()=>sign(confirmed,approved));
  assert.equal(sign(confirmed,approved,{allowConfirmedOnly:true}).inputSats,30000);
  assert.throws(()=>sign(full,approved,{allowConfirmedOnly:true}),/changed/);
  for(const bad of [{...confirmed,address:other.contract.address},{...confirmed,complete:true},
    {...confirmed,utxos:[{...row,confirmed:false,confirmations:0}]},{...confirmed,confirmedComplete:false},
    {...confirmed,completenessSource:'external-index-unverified'},{...full,completenessSource:'external-index-unverified'}])
    assert.throws(()=>review(bad,{allowConfirmedOnly:true}));
});

test('temporary funding change is recoverable before maturity, separate key, exact one output and no service fee',async()=>{
  const {reviewFundingChange,signReviewedFundingChange}=await import('../src/contract-engine.mjs');
  const funding=fundingAddress(recovery),script=hex.encode(b.OutScript.encode(b.Address(NET).decode(funding)));
  const snapshot={...snap([fixture(110,18000,true,true,script),fixture(111,7000,false,false,script),fixture(112,0,true,false,script)],contract.locktime-86400),address:funding};
  const opts={recovery,snapshot,destination,feeRate:2,maxTotalFeeSats:10000};
  const approvedReview=reviewFundingChange(opts);
  assert.equal(approvedReview.confirmedSats,18000);assert.equal(approvedReview.pendingSats,7000);
  assert.equal(approvedReview.deferred[0].value,0);assert.equal(approvedReview.setupFeeSats,0);
  const signed=signReviewedFundingChange({recovery,snapshot,approvedReview});
  assert.equal(signed.inputSats,18000);assert.equal(signed.outputSats+signed.feeSats,18000);assert.equal(signed.setupFeeSats,0);
  const tx=b.Transaction.fromRaw(hex.decode(signed.hex));assert.equal(tx.lockTime,0);assert.equal(tx.outputsLength,1);assert.equal(tx.getOutputAddress(0,NET),destination);
  assert.equal(tx.inputsLength,1);assert.ok(tx.hasWitnesses);
  assert.notEqual(hex.encode(tx.getInput(0).finalScriptWitness[1]),contract.publicKey);
  assert.throws(()=>reviewFundingChange({...opts,destination:funding}),/different/);
  assert.throws(()=>reviewFundingChange({...opts,destination:contract.address}));
  assert.throws(()=>reviewFundingChange({...opts,snapshot:{...snapshot,address:contract.address}}));
  assert.throws(()=>reviewFundingChange({...opts,snapshot:snap([fixture(113,20000)],contract.locktime-86400)}),/script mismatch/);
  assert.throws(()=>reviewFundingChange({...opts,snapshot:{...snapshot,network:'mainnet'}}));
  assert.throws(()=>reviewFundingChange({...opts,maxTotalFeeSats:1}),/fee exceeds/);
  assert.throws(()=>signReviewedFundingChange({recovery,snapshot:{...snapshot,utxos:snapshot.utxos.slice(0,1)},approvedReview}),/changed/);
  const altered=structuredClone(approvedReview);altered.outputs[0].value--;
  assert.throws(()=>signReviewedFundingChange({recovery,snapshot,approvedReview:altered}),/changed/);
  const small=reviewFundingChange({...opts,snapshot:snap([fixture(114,500,true,false,script)])});
  assert.equal(small.inputs.length,0);assert.equal(small.deferred[0].reason,'below-minimum-net-output');
  assert.throws(()=>signReviewedFundingChange({recovery,snapshot:snap([fixture(114,500,true,false,script)]),approvedReview:small}),/No eligible/);
});
test('temporary change review enforces confirmed-only scope; cannot use omitted or stale external snapshots',async()=>{
  const {reviewFundingChange,signReviewedFundingChange}=await import('../src/contract-engine.mjs');
  const funding=fundingAddress(recovery),script=hex.encode(b.OutScript.encode(b.Address(NET).decode(funding)));
  const full={...snap([{...fixture(115,20000,true,true,script),confirmations:2,coinbase:false}]),address:funding};
  const snapshot={...full,chainHeight:100,complete:false,confirmedComplete:true,coverage:'confirmed-only',completenessSource:'operator-core-confirmed-scan',pendingCoverage:'not-checked'};
  const opts={recovery,snapshot,destination,feeRate:2,maxTotalFeeSats:5000};
  assert.throws(()=>reviewFundingChange(opts));const approvedReview=reviewFundingChange({...opts,allowConfirmedOnly:true});
  assert.equal(approvedReview.coverage,'confirmed-only');assert.equal(approvedReview.pendingCoverage,'not-checked');
  assert.throws(()=>signReviewedFundingChange({recovery,snapshot,approvedReview}));
  assert.equal(signReviewedFundingChange({recovery,snapshot,approvedReview,allowConfirmedOnly:true}).setupFeeSats,0);
  assert.throws(()=>signReviewedFundingChange({recovery,snapshot:full,approvedReview,allowConfirmedOnly:true}),/changed/);
  assert.throws(()=>reviewFundingChange({...opts,snapshot:{...snapshot,completenessSource:'external-index-unverified'},allowConfirmedOnly:true}));
});
test('temporary funding change defers extra batches explicitly instead of omitting inputs',async()=>{
  const {reviewFundingChange}=await import('../src/contract-engine.mjs');
  const funding=fundingAddress(recovery),script=hex.encode(b.OutScript.encode(b.Address(NET).decode(funding)));
  const rows=Array.from({length:501},(_,i)=>fixture(i+200,10000,true,false,script));
  const approved=reviewFundingChange({recovery,snapshot:snap(rows),destination,feeRate:1,maxTotalFeeSats:100000});
  assert.equal(approved.inputs.length,500);assert.equal(approved.deferred.length,1);assert.equal(approved.deferred[0].reason,'later-batch');
  assert.equal(approved.confirmedSats,approved.inputSats+approved.deferred[0].value);
});

test('two public indexes do not promote an external view to signing coverage, even if complete is mislabelled',async()=>{
  const row={...fixture(117,30000),confirmations:2,coinbase:false};
  const metadata={completenessSource:'external-index-unverified',publicIndexAgreement:true,publicIndexes:['mempool.space','blockstream.info']};
  const full=snap([row]),approval=review(full);
  for(const complete of [false,true]){
    const external={...full,...metadata,complete};
    assert.throws(()=>review(external,{allowConfirmedOnly:true}));
    assert.throws(()=>sign(external,approval,{allowConfirmedOnly:true}));
  }
  const {reviewFundingChange}=await import('../src/contract-engine.mjs');
  const script=hex.encode(b.OutScript.encode(b.Address(NET).decode(fundingAddress(recovery))));
  const funding=snap([{...fixture(118,30000,true,true,script),confirmations:2,coinbase:false}]);
  for(const complete of [false,true])assert.throws(()=>reviewFundingChange({
    recovery,snapshot:{...funding,...metadata,complete},destination,feeRate:2,maxTotalFeeSats:5000,allowConfirmedOnly:true}));
});

test('provisional output window has separate regtest-only review, explicit acknowledgement and exact approval',async()=>{
  const {reviewCorroboratedRegtestRelease,signCorroboratedRegtestRelease}=await import('../src/contract-engine.mjs');
  const row={...fixture(94,30000),confirmations:2,coinbase:false};
  const snapshot={...snap([row]),complete:false,address:contract.address,chainHeight:101,
    coverage:'verified-known-outputs',completenessSource:'external-index-unverified',
    coreVerifiedReturnedOutputs:true,publicIndexAgreement:true,publicIndexes:['mempool.space','blockstream.info'],
    pendingCoverage:'not-verified',windowLimit:1,reportedOutputCount:4,reportedConfirmedCount:3,
    reportedPendingCount:1,unverifiedReportedConfirmedCount:2};
  const scoped=(s=snapshot,extras={})=>reviewCorroboratedRegtestRelease({contract,snapshot:s,destination,feeRate:2,maxTotalFeeSats:100000,...extras});
  const approval=scoped();
  assert.equal(approval.coverage,'verified-known-outputs');assert.equal(approval.completeness,'not-proven');
  assert.equal(approval.verifiedOutputCount,1);assert.equal(approval.unverifiedReportedConfirmedCount,2);
  assert.equal(approval.reportedPendingCount,1);assert.equal(approval.pendingCoverage,'not-verified');
  assert.match(approval.coverageWarning,/Other deposits may exist/);
  const scopedSign=(s=snapshot,a=approval,extras={})=>signCorroboratedRegtestRelease({recovery,snapshot:s,approvedReview:a,acknowledgeIncompleteCoverage:true,...extras});
  assert.throws(()=>review(snapshot,{allowCorroboratedRegtest:true,allowConfirmedOnly:true}));
  assert.throws(()=>sign(snapshot,approval,{allowCorroboratedRegtest:true,allowConfirmedOnly:true}));
  assert.throws(()=>scopedSign(snapshot,approval,{acknowledgeIncompleteCoverage:false}));
  const signed=scopedSign();
  assert.equal(signed.inputSats,30000);assert.equal(signed.inputSats,signed.outputSats+signed.feeSats);
  assert.equal(b.Transaction.fromRaw(hex.decode(signed.hex),{allowUnknownInputs:true}).outputsLength,1);
  assert.throws(()=>scopedSign({...snapshot,tip:{...snapshot.tip,hash:'22'.repeat(32)}}),/changed/);
  assert.throws(()=>scopedSign({...snapshot,reportedOutputCount:5,reportedConfirmedCount:4,unverifiedReportedConfirmedCount:3}),/changed/);
  assert.throws(()=>scopedSign(snapshot,{...approval,coverageWarning:''}),/changed/);
  const locked={...snapshot,tip:{...snapshot.tip,medianTimePast:contract.locktime}};
  assert.throws(()=>scopedSign(locked,scoped(locked)),/mature/);
  const zero={...snapshot,utxos:[],reportedOutputCount:0,reportedConfirmedCount:0,reportedPendingCount:0,unverifiedReportedConfirmedCount:0};
  assert.match(scoped(zero).coverageWarning,/Other deposits may exist/);
  assert.throws(()=>scopedSign(zero,scoped(zero)),/mature/);
  for(const bad of [
    {...snapshot,complete:true},{...snapshot,confirmedComplete:true},{...snapshot,address:other.contract.address},
    {...snapshot,coreVerifiedReturnedOutputs:false},{...snapshot,publicIndexAgreement:false},
    {...snapshot,publicIndexes:['mempool.space']},{...snapshot,reportedOutputCount:5},
    {...snapshot,windowLimit:101},{...snapshot,windowLimit:2},{...snapshot,unverifiedReportedConfirmedCount:1},
    {...snapshot,utxos:[{...row,confirmed:false,confirmations:0}]},{...snapshot,utxos:[{...row,confirmations:999}]},
    {...snapshot,utxos:[{...row,value:29999}]},{...snapshot,utxos:[{...row,unspent:false}]},
    {...snapshot,fresh:false},snap([row])]){
    assert.throws(()=>scoped(bad));
  }
  const main=reconstructContract(recovery.words,contract.date,'mainnet');
  assert.throws(()=>scoped({...snapshot,network:'mainnet',address:main.address},{contract:main,destination:b.p2wpkh(hex.decode(other.contract.publicKey)).address}),/regtest only/);
  assert.throws(()=>scopedSign(snapshot,approval,{recovery:{...main,words:recovery.words}}),/Regtest/);
});

test('scoped regtest initial funding requires distinct explicit approval, exact reviewed scope and exact funding receipt',async()=>{
  const {reviewInitialFunding,signReviewedInitialFunding,reviewCorroboratedRegtestInitialFunding,signCorroboratedRegtestInitialFunding}=await import('../src/contract-engine.mjs');
  const {testFeeAddress,verifyExactRegtestFundingReceipt}=await import('../web/workflow.mjs');
  const funding=fundingAddress(recovery),script=hex.encode(b.OutScript.encode(b.Address(NET).decode(funding))),feeAddress=testFeeAddress();
  const row={...fixture(70,30000,true,false,script),confirmations:1,coinbase:false};
  const snapshot={...snap([row],contract.locktime-100),complete:false,coverage:'verified-known-outputs',completenessSource:'external-index-unverified',
    publicIndexes:['mempool.space','blockstream.info'],coreVerifiedReturnedOutputs:true,publicIndexAgreement:true,pendingCoverage:'not-verified',
    address:funding,chainHeight:100,windowLimit:2,reportedOutputCount:1,reportedConfirmedCount:1,reportedPendingCount:0,unverifiedReportedConfirmedCount:0};
  const options={recovery,snapshot,feeAddress,contributionSats:10000,feeRate:2,maxTotalFeeSats:10000};
  assert.throws(()=>reviewInitialFunding(options));
  const reviewed=reviewCorroboratedRegtestInitialFunding(options);
  assert.equal(reviewed.inputSats,30000);assert.equal(reviewed.completeness,'not-proven');
  const signing={recovery,snapshot,approvedReview:reviewed,configuredFeeAddress:feeAddress};
  assert.throws(()=>signReviewedInitialFunding(signing));assert.throws(()=>signCorroboratedRegtestInitialFunding(signing));
  signing.acknowledgeIncompleteCoverage=true;
  assert.throws(()=>signCorroboratedRegtestInitialFunding({...signing,snapshot:{...snapshot,tip:{...snapshot.tip,hash:'22'.repeat(32)}}}),/changed/);
  assert.throws(()=>signCorroboratedRegtestInitialFunding({...signing,snapshot:{...snapshot,complete:true}}));
  const signed=signCorroboratedRegtestInitialFunding(signing);
  assert.equal(signed.contractSats,10000);assert.equal(signed.setupFeeSats,1000);
  const point={network:'regtest',coverage:'exact-confirmed-outpoint',txid:signed.txid,vout:0,confirmed:true,unspent:true,confirmations:1,value:10000,scriptPubKey:contract.scriptPubKey,tip:snapshot.tip,chainHeight:100};
  const receipt={contract,signed,snapshot:point,contribution:10000,feeAddress};
  assert.equal(verifyExactRegtestFundingReceipt(receipt).txid,signed.txid);
  for(const bad of [{...point,value:1},{...point,vout:1},{...point,unspent:false},{...point,scriptPubKey:script},{...point,txid:'44'.repeat(32)}])assert.throws(()=>verifyExactRegtestFundingReceipt({...receipt,snapshot:bad}));
});
