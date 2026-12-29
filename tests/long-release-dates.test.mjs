import test from 'node:test';
import assert from 'node:assert/strict';
import {dateToLocktime,redeemScriptFor,isMature,MAX_DATE,MAX_TIMESTAMP} from '../src/contract-plan.mjs';
import {redeemScriptFor as oldScript,dateToLocktime as oldDate} from './fixtures/pre-2105/src/contract-plan.mjs';
import {ownerClaimLink,parseOwnerClaimLink,assertOwnerReleaseReview} from '../src/owner-web-policy.mjs';
import {previewClaimLink,parsePreviewClaimLink} from '../web/materials.mjs';
globalThis.window=globalThis;
const {createContract,recoverContract,reconstructContract,retailReleaseAddress,reviewRelease,signReviewedRelease}=await import('../src/contract-engine.mjs');
const key='0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798',btc=globalThis.btcSigner;
test('every previously valid day preserves exact original script; every new day has independent positive minimal ScriptNum',()=>{
  let count=0,oldCount=0;
  for(let lock=Date.parse('1985-11-06T00:00:00Z')/1000;lock<=MAX_TIMESTAMP;lock+=86400){
    const date=new Date(lock*1000).toISOString().slice(0,10);
    if(lock<500000000)continue;
    assert.equal(dateToLocktime(date),lock);
    const script=redeemScriptFor(lock,key);
    const raw=Buffer.alloc(5);raw.writeUInt32LE(lock);
    const size=lock>=0x80000000?5:4;
    assert.equal(script,('0'+size)+raw.subarray(0,size).toString('hex')+'b17521'+key+'ac');
    if(date<='2038-01-18'){
      assert.equal(oldDate(date),lock);assert.equal(oldScript(lock,key),script);oldCount++;
    }
    assert.equal(isMature(lock,lock),false);
    assert.equal(isMature(lock,lock+1),true);
    count++;
  }
  assert.ok(count>43000&&oldCount>19000);
  assert.equal(MAX_DATE,'2105-12-31');
  assert.throws(()=>dateToLocktime('2106-01-01'));
  assert.throws(()=>redeemScriptFor(MAX_TIMESTAMP+1,key));
});
for(const date of ['2038-01-18','2038-01-19','2038-01-20','2044-12-27','2105-12-31']){
  test('fundraiser claim links, recovery, maturity and signed serialization: '+date,()=>{
    const {contract,recovery}=createContract({date,network:'mainnet',medianTimePast:1800000000,nowMs:1800000000000});
    const link=ownerClaimLink(contract);
    assert.equal(parseOwnerClaimLink(link).date,date);
    const preview=previewClaimLink('http://127.0.0.1:8765',contract);
    assert.equal(parsePreviewClaimLink(preview).date,date);
    assert.throws(()=>parseOwnerClaimLink(link.replace(date,'2106-01-01')));
    assert.throws(()=>parsePreviewClaimLink(preview.replace(date,'2106-01-01')));
    assert.deepEqual(recoverContract(JSON.parse(JSON.stringify(recovery))),contract);
    assert.deepEqual(reconstructContract(recovery.words,date,'mainnet'),contract);
    const p=new btc.Transaction();p.addInput({txid:new Uint8Array(32).fill(9),index:0});
    p.addOutput({script:btc.hex.decode(contract.scriptPubKey),amount:20000n});
    const destination=retailReleaseAddress(recovery),lock=contract.locktime;
    const snapshot={network:'mainnet',fresh:true,complete:true,tip:{hash:'11'.repeat(32),medianTimePast:lock},utxos:[{txid:p.id,vout:0,value:20000,confirmed:true,unspent:true,rawHex:p.hex}]};
    const review=s=>reviewRelease({contract,snapshot:s,destination,feeRate:2,maxTotalFeeSats:5000});
    assert.equal(review(snapshot).mature,false);
    assert.throws(()=>signReviewedRelease({recovery,snapshot,approvedReview:review(snapshot)}));
    const mature={...snapshot,tip:{...snapshot.tip,medianTimePast:lock+1}},r=review(mature);
    const signed=signReviewedRelease({recovery,snapshot:mature,approvedReview:r});
    assert.equal(btc.Transaction.fromRaw(btc.hex.decode(signed.hex),{allowUnknownInputs:true}).lockTime,lock);
    assert.equal(signed.inputSats,signed.feeSats+signed.outputSats);
    const scoped={...r,coverage:'verified-known-outputs',scopeMedianTimePast:lock+1,reportedConfirmedCount:1,verifiedOutputCount:1,unverifiedReportedConfirmedCount:0,pending:[]};
    assert.equal(assertOwnerReleaseReview(scoped,lock,(lock+1)*1000,{publicMode:true}).outputSats,signed.outputSats);
    assert.throws(()=>assertOwnerReleaseReview(scoped,lock,lock*1000,{publicMode:true}));
  });
}
