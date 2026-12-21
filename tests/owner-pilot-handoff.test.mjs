import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createMainnetSimulationFixture} from './mainnet-simulation-fixture.mjs';
import {createMainnetReadOnlyCandidate} from '../server/mainnet-readonly-candidate.mjs';
import {performOwnerReadRehearsal} from '../server/owner-pilot-handoff-rehearsal.mjs';
import {createOwnerPilotSession} from '../web/owner-pilot-session.mjs';
import {newOwnerReadRequest,acceptOwnerReadResponse,validateOwnerSignedHandoff,parseOwnerPacket} from '../src/owner-pilot-handoff.mjs';
import {MAINNET_SETUP_FEE_ADDRESS} from '../src/mainnet-policy.mjs';
const b=globalThis.btcSigner;
const opts={feeRate:2,maxTotalFeeSats:10000};
function harness(){
  const f=createMainnetSimulationFixture(),now=f.wallClock;
  const reader=createMainnetReadOnlyCandidate({network:'mainnet',operatorApproved:true,rpc:f.rpc,fetcher:f.fetcher,enabled:f.enabled,wallClock:now,maxLookups:10,maxOther:40});
  const s=createOwnerPilotSession({now}),exchange=p=>performOwnerReadRehearsal(p,{fixtureOnly:true,operatorApproved:true,reader,now});
  const date=new Date(now()+86400000).toISOString().slice(0,10);
  return {f,s,reader,now,exchange,date};
}
test('offline fixture: backup reimport, review, refresh, exact signed handoff, verified receipt and mature release',async()=>{
  const {f,s,exchange,date,now}=harness();
  const exchangeInto=async(session,p)=>session.receive(await exchange(p));
  await exchangeInto(s,s.requestTip());
  const recovery=s.create(date);
  assert.equal(recovery.rehearsal,true);
  assert.throws(()=>s.requestReview({purpose:'initial-funding',contributionSats:10000,...opts}));
  assert.throws(()=>s.verifyBackup({...recovery,rehearsal:false}));
  s.verifyBackup(JSON.parse(JSON.stringify(recovery)));
  assert.throws(()=>s.requestReview({purpose:'release',destination:recovery.address,...opts}));
  const request=s.requestReview({purpose:'initial-funding',contributionSats:10000,...opts});
  assert.ok(!JSON.stringify(request).includes(recovery.words));
  const review=(await exchangeInto(s,request)).data;
  assert.equal(review.feeAddress,MAINNET_SETUP_FEE_ADDRESS);assert.equal(review.setupFeeSats,1000);
  await assert.rejects(()=>s.sign({approved:true,acknowledgeIncompleteCoverage:true}));
  await exchangeInto(s,s.requestRefresh());
  await assert.rejects(()=>s.sign({approved:true}));
  const {packet}=await s.sign({approved:true,acknowledgeIncompleteCoverage:true});
  assert.equal(packet.digest,createHash('sha256').update(packet.hex).digest('hex'));
  assert.equal(await validateOwnerSignedHandoff(packet,{now:now()}),packet);
  assert.ok(!JSON.stringify(packet).includes(recovery.words));
  assert.equal(f.submitted.length,0);
  await assert.rejects(()=>validateOwnerSignedHandoff({...packet,digest:'00'.repeat(32)},{now:now()}));
  await assert.rejects(()=>validateOwnerSignedHandoff({...packet,scope:'production'},{now:now()}));
  await assert.rejects(()=>s.sign({approved:true,acknowledgeIncompleteCoverage:true}));
  // Only the in-memory synthetic fixture receives these bytes. No real writer exists here.
  assert.equal((await f.rpc('testmempoolaccept',[packet.hex],0.01))[0].allowed,true);
  await f.rpc('sendrawtransaction',packet.hex,0.01,0);
  await assert.rejects(()=>exchangeInto(s,s.requestReceipt()));
  s.cancelPending();f.confirm();
  assert.equal((await exchangeInto(s,s.requestReceipt())).data.contributionSats,10000);
});
test('receipt and maturity: fabricated outputs only; release cannot repeat setup fee',async()=>{
  const {f,s,exchange,date,now}=harness();
  const deliver=async(session,p)=>session.receive(await exchange(p));
  await deliver(s,s.requestTip());const recovery=s.create(date);s.verifyBackup(recovery);
  await deliver(s,s.requestReview({purpose:'initial-funding',contributionSats:10000,...opts}));await deliver(s,s.requestRefresh());
  const {packet}=await s.sign({approved:true,acknowledgeIncompleteCoverage:true});
  await f.rpc('sendrawtransaction',packet.hex,0.01,0);f.confirm();
  assert.equal((await deliver(s,s.requestReceipt())).data.contributionSats,10000);
  assert.equal(s.status(),'received');assert.throws(()=>s.requestReceipt());
  const r=createOwnerPilotSession({now}),dest=b.p2wpkh(b.hex.decode(recovery.publicKey),b.NETWORK).address;
  assert.throws(()=>r.loadRelease(Object.fromEntries(Object.entries(recovery).filter(([k])=>k!=='rehearsal'))));
  r.loadRelease(recovery);assert.throws(()=>r.requestReview({purpose:'initial-funding',contributionSats:10000,...opts}));
  const terms={purpose:'release',destination:dest,...opts};
  assert.equal((await deliver(r,r.requestReview(terms))).data.mature,false);
  await deliver(r,r.requestRefresh());await assert.rejects(()=>r.sign({approved:true,acknowledgeIncompleteCoverage:true}));
  f.mature(recovery.address,date);
  assert.equal((await deliver(r,r.requestReview(terms))).data.mature,true);
  await deliver(r,r.requestRefresh());
  const claim=(await r.sign({approved:true,acknowledgeIncompleteCoverage:true})).packet;
  const tx=b.Transaction.fromRaw(b.hex.decode(claim.hex));assert.equal(tx.outputsLength,1);assert.equal(tx.lockTime,recovery.locktime);
  assert.equal((await f.rpc('testmempoolaccept',[claim.hex],0.01))[0].allowed,true);
  assert.equal(f.submitted.length,1);r.clear();assert.equal(r.status(),'start');
});
test('exact scope, correlation, freshness, fields and operator-only read allowlist',async()=>{
  const {s,reader,exchange,now}=harness();
  const req=s.requestTip(),response=await exchange(req);
  for(const p of [{...response,id:'99'.repeat(16)},{...response,observedMs:now()-400000},{...response,result:{...response.result,words:'forbidden'}},{...response,scope:'production'}]){
    assert.throws(()=>acceptOwnerReadResponse(req,p,now()));
  }
  await assert.rejects(()=>performOwnerReadRehearsal(req,{operatorApproved:true,reader,now}));
  await assert.rejects(()=>performOwnerReadRehearsal({...req,operation:'broadcast'},{fixtureOnly:true,operatorApproved:true,reader,now}));
  assert.throws(()=>newOwnerReadRequest('tip',{words:'forbidden'},{now:now()}));
  assert.throws(()=>parseOwnerPacket('{"x":"é"}'));assert.throws(()=>parseOwnerPacket('x'.repeat(101),100));
  s.receive(response);assert.throws(()=>s.receive(response));
});
test('changed or stale review fails closed; no signing after cancel or clear',async()=>{
  const {s,f,exchange,date,now}=harness();
  s.receive(await exchange(s.requestTip()));const recovery=s.create(date);const pub=s.verifyBackup(recovery);
  const terms={purpose:'initial-funding',contributionSats:10000,...opts};
  s.receive(await exchange(s.requestReview(terms)));
  f.fakeDeposit(pub.fundingAddress,12000);
  const response=await exchange(s.requestRefresh());
  assert.throws(()=>s.receive(response));assert.equal(s.status(),'verified');
  await assert.rejects(()=>s.sign({approved:true,acknowledgeIncompleteCoverage:true}));
  s.receive(await exchange(s.requestReview(terms)));s.requestRefresh();s.cancelPending();assert.equal(s.status(),'verified');
  const p=s.requestReview(terms);s.clear();assert.throws(()=>s.receive({...p,observedMs:now()}));
});
