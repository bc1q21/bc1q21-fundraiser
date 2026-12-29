import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {dateToLocktime, redeemScriptFor, creationTerms, isMature, planRelease,
        reconcileAddressOutputs, MAX_DATE, DERIVATION_PATH, INPUT_SEQUENCE} from '../src/contract-plan.mjs';

// A public synthetic curve point, no live recovery words or wallet material.
const publicKey = '0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798';
const date = '2030-01-01';
const locktime = dateToLocktime(date);
const redeem = redeemScriptFor(locktime, publicKey);
const hash160 = createHash('ripemd160').update(createHash('sha256')
  .update(Buffer.from(redeem, 'hex')).digest()).digest('hex');
const contractScript = 'a914' + hash160 + '87';
const destinationScript = '0014' + '11'.repeat(20);
const row = (i, value, confirmed = true) => ({txid: i.toString(16).padStart(64,'0'), vout: 0, value, confirmed});
function args(listed, extras = {}) {
  return {locktime, medianTimePast:locktime+1, contractScript, destinationScript, listed,
    decodedPrevouts:listed.map(r=>({...r,scriptPubKey:contractScript})),
    fresh:true, complete:true, feeRate:2, maxTotalFeeSats:1000000, ...extras};
}
test('UTC date, supported boundary, invalid calendar and height timestamps', () => {
  assert.equal(locktime, 1893456000);
  assert.equal(dateToLocktime(MAX_DATE), 4291660800);
  for (const date of ['2030-02-30','2030-1-01','2106-01-01','2106-02-08','1970-01-01','not a date'])
    assert.throws(()=>dateToLocktime(date));
  assert.throws(()=>redeemScriptFor(499999999, publicKey));
  assert.throws(()=>redeemScriptFor(locktime,'04'+'00'.repeat(64)));
});
test('script bytes match retail single CLTV form', () => {
  const t = Buffer.alloc(4); t.writeUInt32LE(locktime);
  assert.equal(redeem,'04'+t.toString('hex')+'b17521'+publicKey+'ac');
  assert.equal(redeem.length/2,42);
});
test('one setup fee and separate minimum contract deposit', () => {
  const terms = creationTerms(date,locktime-1000,500);
  assert.equal(terms.requiredSats,11500);
  assert.equal(terms.contributionSats,10000);
  assert.equal(terms.setupFeeSats,1000);
  assert.equal(terms.derivationPath,DERIVATION_PATH);
  assert.throws(()=>creationTerms(date,locktime-1,500,9999));
  assert.throws(()=>creationTerms(date,locktime,500));
});
test('strict network median-time boundary', () => {
  assert.equal(isMature(locktime,locktime-1),false);
  assert.equal(isMature(locktime,locktime),false);
  assert.equal(isMature(locktime,locktime+1),true);
  const p=planRelease(args([row(1,10000)],{medianTimePast:locktime}));
  assert.equal(p.batches.length,0);
  assert.equal(p.deferred[0].reason,'locked');
});
test('House of Life regression: synthetic six additional deposits, original already spent', () => {
  const values=[10726,10458,12543,17048,15377,9147];
  const result=planRelease(args(values.map((v,i)=>row(i+2,v))));
  assert.equal(result.confirmedSats,75299);
  assert.equal(result.batches.length,1);
  assert.equal(result.batches[0].inputs.length,6);
  assert.equal(result.batches[0].locktime,locktime);
  assert.equal(result.batches[0].sequence,INPUT_SEQUENCE);
  assert.equal(result.netSats + result.totalFeeSats,75299);
  assert.equal(result.deferred.length,0);
});
test('first deposit and every later confirmed contribution are included', () => {
  const result=planRelease(args([row(1,10000),row(2,20000),row(3,30000),row(4,1000,false)]));
  assert.equal(result.batches[0].inputs.length,3);
  assert.equal(result.confirmedSats,60000);
  assert.equal(result.pendingSats,1000);
});
test('repeat claim after maturity and no funds after sweeping', () => {
  assert.equal(planRelease(args([])).batches.length,0);
  const result=planRelease(args([row(21,35000)]));
  assert.equal(result.batches[0].inputs[0].txid,row(21,35000).txid);
  assert.equal(result.confirmedSats,35000);
});
test('multiple outputs of one transaction remain distinct', () => {
  const first=row(1,10000);
  const result=planRelease(args([first,{...first,vout:1,value:22000}]));
  assert.equal(result.batches[0].inputs.length,2);
  assert.equal(result.confirmedSats,32000);
});
test('large campaign is fully batched below conservative size bounds', () => {
  const result=planRelease(args(Array.from({length:1201},(_,i)=>row(i+1,10000))));
  assert.deepEqual(result.batches.map(b=>b.inputs.length),[500,500,201]);
  assert.ok(result.batches.every(b=>b.maximumVbytes<100000));
  assert.equal(result.netSats+result.totalFeeSats,12010000);
});
test('deferred uneconomic and tiny net balance accounted explicitly', () => {
  const result=planRelease(args([row(1,10000),row(2,320),row(3,1)]));
  assert.equal(result.deferred.reduce((n,r)=>n+r.value,0),321);
  assert.equal(result.netSats+result.totalFeeSats+321,10321);
  assert.equal(planRelease(args([row(1,400)])).deferred[0].reason,'batch-net-below-minimum');
});
test('fees and invalid destinations fail closed', () => {
  const rows=[row(1,10000)];
  for (const extras of [{feeRate:0},{feeRate:NaN},{feeRate:1.5},{maxTotalFeeSats:1},
      {destinationScript:'0014ff'}])
    assert.throws(()=>planRelease(args(rows,extras)));
});
test('reject stale, incomplete, duplicate, mismatched, malformed, or unknown records', () => {
  const a=row(1,10000), b=row(2,20000);
  const cases=[
    args([a],{fresh:false}), args([a],{complete:false}),
    args([a,a]), args([a],{decodedPrevouts:[]}),
    args([a],{decodedPrevouts:[{...a,value:9999,scriptPubKey:contractScript}]}),
    args([a],{decodedPrevouts:[{...a,scriptPubKey:'a914'+'22'.repeat(20)+'87'}]}),
    args([a],{decodedPrevouts:[{...b,scriptPubKey:contractScript}]}),
    args([a],{decodedPrevouts:[{...a,scriptPubKey:contractScript},{...b,scriptPubKey:contractScript}]}),
    args([{...a,confirmed:undefined}]),args([{...a,value:-1}]),
    args([{...a,value:10.5}]),args([{...a,vout:-1}]),args([{...a,txid:'bad'}]),
  ];
  for(const c of cases) assert.throws(()=>reconcileAddressOutputs(c));
});
test('new snapshot removes spent outpoints and adds confirmed/new deposits', () => {
  const initial=planRelease(args([row(1,10000),row(2,20000,false)]));
  const refreshed=planRelease(args([row(2,20000),row(3,30000)]));
  assert.equal(initial.confirmedSats,10000);
  assert.equal(refreshed.confirmedSats,50000);
  assert.ok(refreshed.batches[0].inputs.every(r=>r.txid!==row(1,10000).txid));
});
