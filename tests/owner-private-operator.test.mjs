import test from 'node:test';
import assert from 'node:assert/strict';
import {chmod,link,symlink,stat} from 'node:fs/promises';
import {operatorFixture,fixtureSpool} from './owner-private-operator-fixture.mjs';
import {createOwnerPilotSession} from '../web/owner-pilot-session.mjs';
import {newOwnerReadRequest} from '../src/owner-pilot-handoff.mjs';
import {createPrivateOperatorRehearsal,parseOperatorFixturePacket} from '../server/owner-private-operator-rehearsal.mjs';
import {parsePilotApproval} from '../server/mainnet-pilot-approval.mjs';
import {createHash} from 'node:crypto';
import {MAINNET_SETUP_FEE_ADDRESS} from '../src/mainnet-policy.mjs';
const b=globalThis.btcSigner,SCOPE='development-fixture-only',terms={feeRate:2,maxTotalFeeSats:10000};
const decision=(s,action)=>({scope:SCOPE,action,txid:s.txid,digest:s.digest,feeSats:s.feeSats,reviewTip:s.reviewTip,reviewHeight:s.reviewHeight,reviewMedianTimePast:s.reviewMedianTimePast,reviewedMs:s.reviewedMs,purpose:s.purpose});
// Known fixture-only destination: no real funds or addresses from customers.
const destination=b.p2wpkh(b.hex.decode('0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798'),b.NETWORK).address;
async function exchange(t,h,s,p){
  const f=await fixtureSpool(t);
  await f.put('read-request',JSON.stringify(p));
  const response=await h.operator.read(await f.take('read-request',4096));
  await f.put('read-response',JSON.stringify(response,null,2));
  return s.receive(parseOperatorFixturePacket(await f.take('read-response'),18000000));
}
async function signed(t,{h,recovery,purpose='initial-funding'}={}){
  h=h||await operatorFixture(t);const s=createOwnerPilotSession({now:h.now});let pub;
  if(purpose==='initial-funding'){
    await exchange(t,h,s,s.requestTip());
    const date=new Date(h.now()+86400000).toISOString().slice(0,10);
    recovery=s.create(date);pub=s.verifyBackup(recovery);
  }else{pub=s.loadRelease(recovery);}
  const enrollment={scope:SCOPE,purpose,...pub,releaseDestination:destination,contributionSats:10000,maxFeeSats:10000};
  assert.ok(!JSON.stringify(enrollment).includes(recovery.words));
  for(const bad of [{...enrollment,date:'2030-01-01'},{...enrollment,redeemScript:'00'},{...enrollment,words:'private'}])assert.throws(()=>h.operator.enroll(bad));
  h.operator.enroll(enrollment);
  const req=s.requestReview({purpose,contributionSats:10000,destination,...terms});
  const first=await exchange(t,h,s,req);assert.equal(first.type,'review');
  await exchange(t,h,s,s.requestRefresh());
  const {packet}=await s.sign({approved:true,acknowledgeIncompleteCoverage:true});
  const f=await fixtureSpool(t);
  await f.put('signed-request',JSON.stringify(packet,null,2));
  assert.ok(!JSON.stringify(h.requests).includes(recovery.words));
  return {h,s,recovery,packet,raw:await f.take('signed-request',201000),enrollment};
}
test('owner-specific file handoff, independently checked funding, separate approval, one send, confirmed receipt and mature release',async t=>{
  const {h,s,recovery,raw,packet}=await signed(t),op=h.operator;
  const summary=await op.inspect(raw);
  assert.equal(summary.outputs[0].sats,10000);assert.equal(summary.outputs[1].sats,1000);assert.equal(summary.complete,false);
  assert.equal(summary.outputs[1].script,b.hex.encode(b.OutScript.encode(b.Address(b.NETWORK).decode(MAINNET_SETUP_FEE_ADDRESS))));
  assert.equal(h.fixture.submitted.length,0);assert.throws(()=>parsePilotApproval(packet,h.now));
  await assert.rejects(()=>op.submit(decision(summary,'fixture-submit')));
  await assert.rejects(()=>op.preflight(decision(summary,'fixture-submit')));
  h.mockAuthorize(summary);
  await assert.rejects(()=>op.preflight({...decision(summary,'fixture-preflight'),digest:'ff'.repeat(32)}));
  assert.equal((await op.preflight(decision(summary,'fixture-preflight'))).allowed,true);
  assert.equal(h.fixture.submitted.length,0);
  assert.equal((await op.submit(decision(summary,'fixture-submit'))).accepted,true);
  assert.equal(h.fixture.submitted.length,1);assert.equal(h.interlock.available(),false);
  assert.equal((await stat(joinState(h,'submission-pending'))).size,0);
  await assert.rejects(()=>op.submit(decision(summary,'fixture-submit')));
  h.fixture.confirm();
  assert.equal((await exchange(t,h,s,s.requestReceipt())).data.contributionSats,10000);
  // A separate fixture-only session/enrollment after maturity, sharing only
  // fabricated blockchain history. Old durable marker is not reset or reused.
  h.fixture.mature(recovery.address,recovery.date);
  const release=await signed(t,{h:await operatorFixture(t,{fixture:h.fixture}),recovery,purpose:'release'});
  const rs=await release.h.operator.inspect(release.raw);
  assert.equal(rs.outputs.length,1);assert.equal(rs.purpose,'release');
  release.h.mockAuthorize(rs);
  await release.h.operator.preflight(decision(rs,'fixture-preflight'));
  await release.h.operator.submit(decision(rs,'fixture-submit'));
  assert.equal(h.fixture.submitted.length,2);
  assert.ok(!JSON.stringify(h.requests).includes(recovery.words));
});
function joinState(h,file){return h.state+'/'+file;}
test('strict packet encodings and file guards reject duplicate keys, overwrites, links and broad permissions',async t=>{
  assert.throws(()=>parseOperatorFixturePacket('{"x":1,"x":1}'));
  assert.throws(()=>parseOperatorFixturePacket('{"x": 1}'));
  assert.throws(()=>parseOperatorFixturePacket('{"x":"\\u0061"}'));
  assert.throws(()=>createPrivateOperatorRehearsal({fixtureOnly:true,exchange:()=>{}}));
  const f=await fixtureSpool(t);await f.put('read-request','{}');
  await assert.rejects(()=>f.put('read-request','{}'));
  await assert.rejects(()=>f.take('read-request',1));
  await link(f.path('read-request'),f.path('read-response'));
  await assert.rejects(()=>f.take('read-request'));
  await symlink(f.path('read-request'),f.path('signed-request'));
  await assert.rejects(()=>f.take('signed-request'));
  const g=await fixtureSpool(t);await g.put('read-request','{}');await chmod(g.path('read-request'),0o644);
  await assert.rejects(()=>g.take('read-request'));
});
test('operator rejects query outside enrollment, replay, secret fields and arbitrary operation before transport',async t=>{
  const h=await operatorFixture(t),op=h.operator;
  const tip=newOwnerReadRequest('tip',{}, {now:h.now()});
  const wrong=newOwnerReadRequest('funding-window',{address:destination},{now:h.now()});
  for(const x of [wrong,{...tip,operation:'broadcast'},{...tip,words:'private'}, {...tip,scope:'production'}]){
    await assert.rejects(()=>op.read(JSON.stringify(x)));
  }
  assert.equal(h.requests.length,0);await op.read(JSON.stringify(tip));await assert.rejects(()=>op.read(JSON.stringify(tip)));
  assert.equal(h.requests.length,1);
});
test('wrong scope, fee or review tip and forged digest rejected before preflight; no inspection is authority',async t=>{
  const {h,packet,raw}=await signed(t);
  for(const p of [{...packet,scope:'production'},{...packet,digest:'aa'.repeat(32)},
    {...packet,feeSats:packet.feeSats+1},{...packet,reviewTip:'aa'.repeat(31)+'ab'},{...packet,words:'private'}]){
    await assert.rejects(()=>h.operator.inspect(JSON.stringify(p)));
  }
  // Even a recomputed digest and txid cannot authorize changed public terms.
  for(const mutate of [
    x=>x.outputs[0].script[3]^=1,
    x=>{x.outputs[0].amount-=1n;x.outputs[1].amount+=1n;},
    x=>x.inputs[0].txid[0]^=1,
    x=>x.inputs[0].sequence=0xffffffff
  ]){
    const tx=b.RawTx.decode(b.hex.decode(packet.hex));mutate(tx);
    const rebuilt=b.Transaction.fromRaw(b.RawTx.encode(tx),{allowUnknownInputs:true}),hex=rebuilt.hex;
    await assert.rejects(()=>h.operator.inspect(JSON.stringify({...packet,hex,txid:rebuilt.id,digest:createHash('sha256').update(hex).digest('hex')})));
  }
  const summary=await h.operator.inspect(raw);
  await assert.rejects(()=>h.operator.preflight(decision(summary,'fixture-preflight'))); // missing independent mock permit
  assert.equal(h.operator.status(),'stopped');assert.equal(h.fixture.submitted.length,0);
  await assert.rejects(()=>h.operator.preflight(decision(summary,'fixture-preflight')));
});
test('revocation, internal anchor mismatch, expiry, changed tip and lost response never retry',async t=>{
  for(const mode of ['revoked','internal-tip','expiry','changed-tip','lost']){
    const {h,raw,recovery}=await signed(t),op=h.operator,summary=await op.inspect(raw);
    h.mockAuthorize(summary);
    await op.preflight(decision(summary,'fixture-preflight'));
    if(mode==='revoked')h.stopWrite();
    if(mode==='internal-tip')h.internalTipMismatch();
    if(mode==='expiry')h.advance(91000);
    if(mode==='changed-tip')h.fixture.mature(recovery.address,recovery.date);
    if(mode==='lost')h.loseResponse();
    await assert.rejects(()=>op.submit(decision(summary,'fixture-submit')));
    assert.equal(h.fixture.submitted.length,mode==='lost'?1:0,mode);
    if(mode==='lost'){assert.equal(op.status(),'uncertain');assert.equal(h.interlock.available(),false);}
    await assert.rejects(()=>op.submit(decision(summary,'fixture-submit')));
    assert.equal(h.fixture.submitted.length,mode==='lost'?1:0,mode);
  }
});
test('enrolled address, operation and receipt scope cannot be substituted; changed snapshots cannot be approved',async t=>{
  const {h,packet,recovery,enrollment}=await signed(t),op=h.operator;
  for(const [operation,body] of [
    ['funding-window',{address:destination}],['release-window',{address:recovery.address}],['receipt',{txid:packet.txid}]
  ]){
    const n=h.requests.length;
    await assert.rejects(()=>op.read(JSON.stringify(newOwnerReadRequest(operation,body,{now:h.now()}))));
    assert.equal(h.requests.length,n);
  }
  const n=h.requests.length;
  assert.throws(()=>op.enroll(enrollment));assert.equal(h.requests.length,n);
  h.fixture.fakeDeposit(enrollment.fundingAddress,12345);
  await op.read(JSON.stringify(newOwnerReadRequest('funding-window',{address:enrollment.fundingAddress},{now:h.now()})));
  await assert.rejects(()=>op.inspect(JSON.stringify(packet)));
  assert.equal(h.fixture.submitted.length,0);
});
