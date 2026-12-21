import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
globalThis.window=globalThis;
const {createLiveEnrollmentSession}=await import('../src/owner-live-enrollment.mjs');
const now=Date.now(),date=new Date(now+2*86400000).toISOString().slice(0,10);
const response=(packet,digest)=>({schema:packet.schema,scope:packet.scope,network:'mainnet',kind:'readback',id:packet.id,
  enrollmentDigest:digest,observedMs:now,height:980000,tip:'ab'.repeat(32),medianTimePast:Math.floor(now/1000)-600,
  reportedConfirmed:0,reportedPending:0,verifiedOutputs:0,complete:false});
const line=x=>'OWNER_LIVE_ENROLLMENT_READBACK '+JSON.stringify(x);
test('live enrollment exact reimport, public-only enrollment, Python root validator interoperability, matching readback',async()=>{
  const s=createLiveEnrollmentSession({now:()=>now});
  const b=s.create(date);
  assert.equal(b.pilot,'bc1q21-owner-live-enrollment-v1');
  await assert.rejects(()=>s.verify({...b,pilot:'development-fixture-only'}));
  await assert.rejects(()=>s.verify({...b,words:'wrong'}));
  const p=await s.verify(b);
  assert.equal(p.packet.contractAddress,b.address);
  assert.ok(!p.raw.includes(b.words)&&!p.raw.includes('"words"'));
  assert.equal(p.digest,createHash('sha256').update(p.raw).digest('hex'));
  const result=execFileSync('python3',['-I','-B','-c',
    'import runpy,sys; m=runpy.run_path("tools/run-owner-live-enrollment.py"); p,l,d=m["validate"](sys.stdin.buffer.read(),int(sys.argv[1])); print(d)',String(now)],{input:p.raw,encoding:'utf8'}).trim();
  assert.equal(result,p.digest);
  for(const altered of [{id:'00'.repeat(16)},{enrollmentDigest:'00'.repeat(32)},{complete:true},{reportedPending:1},{reportedConfirmed:1},{observedMs:now-300001},{tip:'bad'},{medianTimePast:now}]){
    assert.throws(()=>s.accept(line({...response(p.packet,p.digest),...altered})));
  }
  assert.equal(s.accept(line(response(p.packet,p.digest))).complete,false);
  assert.throws(()=>s.accept(line(response(p.packet,p.digest))));
  s.clear();assert.equal(s.status(),'start');
});
test('no signing or funding action, past and far dates rejected, clear cancels enrollment',async()=>{
  const s=createLiveEnrollmentSession({now:()=>now});
  assert.deepEqual(Object.keys(s).sort(),['accept','clear','create','status','verify'].sort());
  assert.throws(()=>s.create(new Date(now-86400000).toISOString().slice(0,10)));
  assert.throws(()=>s.create(new Date(now+30*86400000).toISOString().slice(0,10)));
  const b=s.create(date);s.clear();await assert.rejects(()=>s.verify(b));
});
