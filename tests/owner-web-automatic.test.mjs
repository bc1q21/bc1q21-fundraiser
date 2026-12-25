import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,chmodSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createMainnetSimulationFixture} from './mainnet-simulation-fixture.mjs';
import {createMainnetReadOnlyCandidate} from '../server/owner-web-read-candidate.mjs';
import {createOwnerPaymentService} from '../server/owner-web-payment.mjs';
import {createOwnerPaymentJournal} from '../server/owner-web-approval.mjs';
import {assertExactFundingReview,ownerFundingQuote} from '../src/owner-web-policy.mjs';
import {verifyExactMainnetFundingReceipt} from '../web/mainnet-workflow.mjs';
import {safeLink,satsNumber} from '../web/materials.mjs';
import {ownerReadParams} from '../server/owner-web-core-reader.mjs';
globalThis.window=globalThis;
const {createContract,fundingAddress,reviewCorroboratedMainnetInitialFunding,signCorroboratedMainnetInitialFunding}=await import('../src/contract-engine.mjs');
async function setup(t,amount=11390,extra=false){
  const f=createMainnetSimulationFixture({automaticDeposit:false,allowPendingFunding:true});
  const read=createMainnetReadOnlyCandidate({network:'mainnet',operatorApproved:true,rpc:f.rpc,fetcher:f.fetcher,enabled:f.enabled,wallClock:f.wallClock,maxLookups:10,maxOther:40,allowPendingFunding:true});
  const date=new Date(Date.now()+86400000).toISOString().slice(0,10);
  const tip=(await read.execute('tip',{})).body;
  const {contract,recovery}=createContract({date,network:'mainnet',medianTimePast:tip.medianTimePast});
  const source=fundingAddress(recovery);
  const deposit=f.fakeDeposit(source,amount,false);
  if(extra)f.fakeDeposit(source,1000,false);
  const snapshot=(await read.execute('funding-window',{address:source})).body;
  const opts={recovery,snapshot,contributionSats:10000,feeRate:2,maxTotalFeeSats:390,allowPendingFunding:true};
  const dir=mkdtempSync(join(tmpdir(),'automatic-owner-test-'));chmodSync(dir,0o700);t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const make=()=>createOwnerPaymentService({operatorApproved:true,read,writer:{rpc:(_i,m,...a)=>f.rpc(m,...a),submit:(i,before)=>{before();return f.rpc('sendrawtransaction',i.packet.hex,0.01,0);}},approval:()=>f.enabled(),journal:createOwnerPaymentJournal(dir,{automatic:true}),enabled:f.enabled,clock:f.wallClock,allowPendingFunding:true});
  return {f,read,contract,recovery,source,deposit,snapshot,opts,dir,make};
}
function sign(s){
  const review=reviewCorroboratedMainnetInitialFunding(s.opts);
  const n=s.f.wallClock(),q=ownerFundingQuote(10000,{network:'mainnet',source:'two-public-estimates',rate:2,issuedMs:n,expiresMs:n+60000},n);
  assertExactFundingReview(q,review,{allowPendingFunding:true});
  const signed=signCorroboratedMainnetInitialFunding({...s.opts,approvedReview:review,acknowledgeIncompleteCoverage:true});
  const packet={kind:'funding',hex:signed.hex,txid:signed.txid,feeSats:signed.feeSats,source:s.source,date:s.contract.date,publicKey:s.contract.publicKey,destination:s.contract.address,rate:review.feeRate,inputSats:signed.inputSats,tip:review.scopeTipHash,height:review.chainHeight,mtp:review.scopeMedianTimePast};
  return {signed,packet};
}
test('pending exact deposit -> automatic funding -> verified pending outpoint without mining, no replay',async t=>{
  const s=await setup(t);
  assert.equal(s.snapshot.reportedPendingCount,1);assert.equal(s.snapshot.utxos[0].confirmed,false);
  assert.throws(()=>reviewCorroboratedMainnetInitialFunding({...s.opts,allowPendingFunding:false}));
  const {signed,packet}=sign(s);
  const result=await s.make().execute('submit-intent',packet);assert.equal(result.status,200,JSON.stringify(result));
  assert.equal(existsSync(join(s.dir,'unresolved.json')),false);
  assert.equal(existsSync(join(s.dir,packet.txid+'.attempt.json')),true);
  assert.equal(await s.f.output(s.deposit,0),null);
  const snapshot=(await s.read.execute('receipt',{txid:signed.txid})).body;
  assert.equal(snapshot.confirmed,false);assert.equal(snapshot.confirmations,0);
  assert.equal(verifyExactMainnetFundingReceipt({recovery:s.recovery,signed,snapshot,contribution:10000,allowPendingFunding:true}).contributionSats,10000);
  assert.throws(()=>verifyExactMainnetFundingReceipt({recovery:s.recovery,signed,snapshot,contribution:10000}));
  assert.equal((await s.make().execute('submit-intent',packet)).status,503);assert.equal(s.f.submitted.length,1);
});
test('wrong or multiple pending amounts cannot sign; uncertain broadcast cannot be replayed',async t=>{
  const wrong=await setup(t,11391);assert.throws(()=>sign(wrong));assert.equal(wrong.f.submitted.length,0);
  const multiple=await setup(t,11390,true);assert.throws(()=>sign(multiple));assert.equal(multiple.f.submitted.length,0);
  const s=await setup(t),{packet}=sign(s);s.f.uncertain();assert.equal((await s.make().execute('submit-intent',packet)).body.outcome,'uncertain');
  assert.equal(existsSync(join(s.dir,'unresolved.json')),true);assert.equal((await s.make().execute('submit-intent',packet)).status,503);assert.equal(s.f.submitted.length,1);
});
test('bare HTTPS domain, strict unsafe URL and amount parsing, scoped mempool RPC',()=>{
  assert.equal(safeLink('bc1q21.com'),'https://bc1q21.com/');assert.equal(satsNumber('20000'),20000);
  for(const v of ['javascript:alert(1)','http://example.com','evil.com@other.com','https://user:pass@example.com'])assert.throws(()=>safeLink(v));
  assert.throws(()=>satsNumber('2,000000'));const id='11'.repeat(32);
  assert.equal(ownerReadParams('getrawtransaction',[id,0]),false);assert.equal(ownerReadParams('getrawtransaction',[id,0],true),true);
});

test('release review refresh: new block preserves approval; new donation or fee requires approval',async()=>{
  const {sameReleaseTerms,assertOwnerReleaseReview}=await import('../src/owner-web-policy.mjs');
  const {retailReleaseAddress,reviewCorroboratedMainnetRelease,signCorroboratedMainnetRelease}=await import('../src/contract-engine.mjs');
  const f=createMainnetSimulationFixture({automaticDeposit:false,allowPendingFunding:true});
  const date=new Date(Date.now()+86400000).toISOString().slice(0,10);
  const {contract,recovery}=createContract({date,network:'mainnet',medianTimePast:Math.floor(Date.now()/1000)-60});
  f.fakeDeposit(contract.address,10000);f.mature(contract.address,date);
  const read=createMainnetReadOnlyCandidate({network:'mainnet',operatorApproved:true,rpc:f.rpc,fetcher:f.fetcher,enabled:f.enabled,wallClock:f.wallClock,maxLookups:10,allowPendingFunding:true});
  const review=async(rate=2)=>{
    const snapshot=(await read.execute('release-window',{address:contract.address})).body;
    const r=reviewCorroboratedMainnetRelease({contract,snapshot,destination:retailReleaseAddress(recovery),feeRate:rate,maxTotalFeeSats:2000});
    assertOwnerReleaseReview(r,contract.locktime,f.wallClock());
    return {r,snapshot};
  };
  const first=await review();f.advanceBlock();const fresh=await review();
  assert.notEqual(first.r.scopeTipHash,fresh.r.scopeTipHash);
  assert.equal(sameReleaseTerms(first.r,fresh.r),true);
  assert.throws(()=>signCorroboratedMainnetRelease({recovery,snapshot:fresh.snapshot,approvedReview:first.r,acknowledgeIncompleteCoverage:true}));
  assert.equal(signCorroboratedMainnetRelease({recovery,snapshot:fresh.snapshot,approvedReview:fresh.r,acknowledgeIncompleteCoverage:true}).outputSats,fresh.r.netSats);
  f.fakeDeposit(contract.address,3000);
  const changed=await review();assert.equal(sameReleaseTerms(fresh.r,changed.r),false);
  assert.equal(changed.r.confirmedSats,63000);
  const changedFee=await review(1);assert.equal(sameReleaseTerms(changed.r,changedFee.r),false);
  assert.deepEqual(f.submitted,[]);
});
