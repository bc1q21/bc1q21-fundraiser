import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {releaseFixture} from './owner-live-release-fixture.mjs';
import {createOwnerLiveReleaseSession} from '../src/owner-live-release.mjs';

test('one exact mature release, correct accounting and independent Python legacy ECDSA inspection',async()=>{
  const f=await releaseFixture(),s=await createOwnerLiveReleaseSession(f.policy,{now:()=>f.now});
  for(const p of [{releaseMature:false},{medianTimePast:f.snapshot.locktime},{complete:true},{contractUnspent:false},
    {fundingTxid:'00'.repeat(32)},{blockHash:'00'.repeat(32)},{confirmations:0},{valueSats:9999},{vout:1},{rawHex:'ab'.repeat(200)},
    {observedMs:f.now-1800001}]){
    await assert.rejects(()=>s.accept(f.line(p)));
  }
  await assert.rejects(()=>s.accept('OWNER_LIVE_RELEASE_WAIT {}'),/NOT_MATURE/);
  assert.equal((await s.accept(f.line())).valueSats,10000);
  assert.throws(()=>s.load({...f.backup,words:'invalid'}),/RECOVERY_MISMATCH/);
  const r=s.load(f.backup);assert.deepEqual([r.inputSats,r.feeSats,r.outputSats],[10000,630,9370]);
  await assert.rejects(()=>s.sign({approved:true}));
  const {packet}=await s.sign({approved:true,acknowledgeExactOutpoint:true});
  assert.equal(packet.fundingTxid,f.policy.fundingTxid);
  assert.equal(packet.digest,createHash('sha256').update(packet.hex).digest('hex'));
  assert.ok(!JSON.stringify(packet).includes(f.backup.words));
  const result=JSON.parse(execFileSync('python3',['-I','-B','-c',
    `import runpy,json,sys,hashlib
m=runpy.run_path("tools/inspect-owner-live-release.py")
x=json.load(sys.stdin);p=x["policy"]
c=m["load"]("inspect-owner-live-funding.py",m["INSPECTOR_SHA"])
o=m["load"]("run-owner-release-observation.py",m["OBSERVATION_SHA"])
r=c["load_funding"]()["load_reader"]()
e,l=o["validated_original_enrollment"](r,r["compact"](p["enrollment"]),p["enrollmentDigest"],x["now"])
def inspect(packet):
 return m["inspect"](c,r,e,l,p["enrollmentDigest"],p["fundingTxid"],p["fundingDigest"],p["destination"],p["feeRate"],p["maxTotalFeeSats"],c["compact"](packet),x["now"])
res=inspect(x["packet"])
for bad in [dict(x["packet"],feeSats=631),dict(x["packet"],destination="wrong"),dict(x["packet"],reviewMedianTimePast=l),dict(x["packet"],fundingVout=1)]:
 try:inspect(bad)
 except Exception:pass
 else:raise RuntimeError("accepted mutated packet")
bad=dict(x["packet"]); b=bytearray.fromhex(bad["hex"]);b[50]^=1;bad["hex"]=b.hex()
bad["digest"]=hashlib.sha256(bad["hex"].encode()).hexdigest();bad["txid"]=c["hash256"](b)[::-1].hex()
try:inspect(bad)
except Exception:pass
else:raise RuntimeError("accepted altered signature")
print(json.dumps(res))`],{encoding:'utf8',input:JSON.stringify({policy:f.policy,packet,now:f.now})}));
  assert.deepEqual([result.txid,result.feeSats,result.outputSats,result.signatureVerified,result.broadcast],[packet.txid,630,9370,true,false]);
  await assert.rejects(()=>s.sign({approved:true,acknowledgeExactOutpoint:true}));
});

test('release fails closed on immature local time, fee cap, wrong backup or expired review',async()=>{
  const f=await releaseFixture();let now=f.now;
  await assert.rejects(()=>createOwnerLiveReleaseSession({...f.policy,maxTotalFeeSats:629}));
  await assert.rejects(()=>createOwnerLiveReleaseSession({...f.policy,destination:'wrong'}));
  const pre=await createOwnerLiveReleaseSession(f.policy,{now:()=>f.snapshot.locktime*1000});await assert.rejects(()=>pre.accept(f.line()));
  const s=await createOwnerLiveReleaseSession(f.policy,{now:()=>now});
  await s.accept(f.line());assert.throws(()=>s.load({...f.backup,address:'wrong'}));s.load(f.backup);
  now+=1800001;await assert.rejects(()=>s.sign({approved:true,acknowledgeExactOutpoint:true}));
  s.clear();assert.equal(s.status(),'start');
});
