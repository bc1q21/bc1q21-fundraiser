import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,chmodSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createMainnetSimulationFixture} from './mainnet-simulation-fixture.mjs';
import {createMainnetReadOnlyCandidate} from '../server/owner-web-read-candidate.mjs';
import {createOwnerPaymentService} from '../server/owner-web-payment.mjs';
import {createPublicPaymentJournal} from '../server/owner-web-approval.mjs';
import {parseOwnerIntent} from '../server/owner-web-intent.mjs';
import {assertExactFundingReview,assertOwnerReleaseReview,ownerFundingQuote,PUBLIC_LIMITS} from '../src/owner-web-policy.mjs';
import {createContract,fundingAddress,retailReleaseAddress,reviewCorroboratedMainnetInitialFunding,signCorroboratedMainnetInitialFunding,reviewCorroboratedMainnetRelease,signCorroboratedMainnetRelease} from '../src/contract-engine.mjs';
function setup(t){
  const f=createMainnetSimulationFixture({automaticDeposit:false,allowPendingFunding:true});
  const read=createMainnetReadOnlyCandidate({network:'mainnet',operatorApproved:true,rpc:f.rpc,fetcher:f.fetcher,enabled:f.enabled,wallClock:f.wallClock,allowPendingFunding:true,publicMode:true});
  const date=new Date(Date.now()+86400000).toISOString().slice(0,10);
  const {contract,recovery}=createContract({date,network:'mainnet',medianTimePast:Math.floor(Date.now()/1000)-60});
  const dir=mkdtempSync(join(tmpdir(),'public-fundraiser-test-'));chmodSync(dir,0o700);t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const journal=createPublicPaymentJournal(dir);
  const service=createOwnerPaymentService({operatorApproved:true,read,writer:{rpc:(_i,m,...a)=>f.rpc(m,...a),submit:(i,before)=>{before();return f.rpc('sendrawtransaction',i.packet.hex,0.01,0);}},approval:()=>f.enabled(),journal,enabled:f.enabled,clock:f.wallClock,allowPendingFunding:true,publicMode:true});
  return {f,read,contract,recovery,dir,journal,service,date};
}
function packet(s,kind,signed,review){
  const fund=kind==='funding';
  return {kind,hex:signed.hex,txid:signed.txid,feeSats:signed.feeSats,source:fund?fundingAddress(s.recovery):s.contract.address,date:s.date,publicKey:s.contract.publicKey,destination:fund?s.contract.address:retailReleaseAddress(s.recovery),rate:review.feeRate,inputSats:signed.inputSats,tip:review.scopeTipHash,height:review.chainHeight,mtp:review.scopeMedianTimePast};
}
test('public initial contribution and mining fee beyond former pilot ceilings; no block mining',async t=>{
  const s=setup(t),n=s.f.wallClock(),q=ownerFundingQuote(200000,{network:'mainnet',source:'two-public-estimates',rate:20,issuedMs:n,expiresMs:n+60000},n,{publicMode:true});
  assert.equal(q.fee,3900);assert.throws(()=>ownerFundingQuote(200000,{network:'mainnet',source:'two-public-estimates',rate:20,issuedMs:n,expiresMs:n+60000},n));
  const source=fundingAddress(s.recovery);s.f.fakeDeposit(source,q.total,false);
  const snapshot=(await s.read.execute('funding-window',{address:source})).body;
  const opts={recovery:s.recovery,snapshot,contributionSats:q.contribution,feeRate:q.rate,maxTotalFeeSats:q.fee,allowPendingFunding:true};
  const r=reviewCorroboratedMainnetInitialFunding(opts);assertExactFundingReview(q,r,{allowPendingFunding:true});
  const p=packet(s,'funding',signCorroboratedMainnetInitialFunding({...opts,approvedReview:r,acknowledgeIncompleteCoverage:true}),r);
  assert.throws(()=>parseOwnerIntent(p));
  assert.equal((await s.service.execute('submit-intent',p)).status,200);
  assert.equal((await s.f.output(p.txid,0)).confirmations,0);
});
async function release(s,rate=5){
  const response=await s.read.execute('release-window',{address:s.contract.address});assert.equal(response.status,200,JSON.stringify(response));
  const snapshot=response.body;
  const r=reviewCorroboratedMainnetRelease({contract:s.contract,snapshot,destination:retailReleaseAddress(s.recovery),feeRate:rate,maxTotalFeeSats:PUBLIC_LIMITS.feeMax});
  const b=assertOwnerReleaseReview(r,s.contract.locktime,s.f.wallClock(),{publicMode:true});
  const signed=signCorroboratedMainnetRelease({recovery:s.recovery,snapshot,approvedReview:r,acknowledgeIncompleteCoverage:true});
  return {r,b,p:packet(s,'release',signed,r)};
}
test('30 donations above 100,000 sats and fee above 2,000 sats release in one transaction',async t=>{
  const s=setup(t);for(let i=0;i<28;i++)s.f.fakeDeposit(s.contract.address,10000);
  s.f.mature(s.contract.address,s.date);
  const {r,b,p}=await release(s);
  assert.equal(b.inputs.length,30);assert.equal(b.inputSats,330000);assert.equal(b.feeSats,24250);assert.equal(b.outputSats,305750);
  assert.throws(()=>assertOwnerReleaseReview(r,s.contract.locktime,s.f.wallClock()));
  assert.throws(()=>parseOwnerIntent(p));
  assert.equal((await s.service.execute('submit-intent',p)).status,200);
  assert.equal((await s.f.output(p.txid,0)).confirmations,0);assert.equal(s.f.submitted.length,1);
});
test('bounded verified release window leaves subsequent donations available, does not lose balance',async t=>{
  const s=setup(t);for(let i=0;i<100;i++)s.f.fakeDeposit(s.contract.address,10000);
  s.f.mature(s.contract.address,s.date);
  const {r,b,p}=await release(s);
  assert.equal(b.inputs.length,100);assert.equal(r.unverifiedReportedConfirmedCount,2);
  assert.equal((await s.service.execute('submit-intent',p)).status,200);
  const next=await release(s);assert.equal(next.b.inputs.length,2);
  assert.equal(b.inputSats+next.b.inputSats,1050000);
  assert.equal((await s.service.execute('submit-intent',next.p)).status,200);
});
test('uncertain public attempt isolates its inputs without blocking other campaigns',t=>{
  const s=setup(t),id=n=>n.toString(16).padStart(64,'0'),intent=(n,source)=>({packet:{kind:'release',txid:id(n)},digest:id(n+10),outpoints:[{txid:id(source),vout:0}]});
  const uncertain=intent(1,100),other=intent(2,200),overlap=intent(3,100);
  s.journal.begin(uncertain);assert.equal(s.journal.available(overlap),false);
  assert.equal(s.journal.ready(),true);assert.equal(s.journal.available(other),true);
  s.journal.begin(other);s.journal.accepted(other);
  assert.equal(s.journal.available(other),false);assert.equal(s.journal.available(intent(4,200)),true);
  assert.equal(createPublicPaymentJournal(s.dir).available(overlap),false);
});
