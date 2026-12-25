import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fixture} from './owner-live-signing-fixture.mjs';
import {createLiveSigningSession} from '../src/owner-live-signing.mjs';
test('exact live signing with correlated fresh review and independently computed amounts; disposable inputs only',async()=>{
 let now=Date.now();const f=fixture(now);
 const s=await createLiveSigningSession(f.policy,{now:()=>now});
 const req=s.createRequest();
 for(const patch of [{request:'00'.repeat(16)+':'+now},{enrollmentDigest:'00'.repeat(32)},{observedMs:now-300001},
   {snapshotDigest:'00'.repeat(32)},{snapshot:{...f.snapshot,reportedPendingCount:1}}]){
   await assert.rejects(()=>s.accept(f.line(req,now,patch)));
 }
 assert.equal((await s.accept(f.line(req,now))).valueSats,15000);
 await assert.rejects(async()=>s.load({...f.backup,words:'invalid'}));
 const r=s.load(f.backup);
 assert.deepEqual([r.contributionSats,r.setupFeeSats,r.minerFeeSats,r.changeSats],[10000,1000,585,3415]);
 await assert.rejects(()=>s.sign({approved:true}));
 const out=await s.sign({approved:true,acknowledgeIncompleteCoverage:true});
 assert.equal(out.packet.sourceTxid,f.policy.txid);
 assert.equal(out.packet.feeSats,585);
 assert.equal(out.packet.digest,createHash('sha256').update(out.packet.hex).digest('hex'));
 assert.ok(!JSON.stringify(out).includes(f.backup.words));
 const inspected=JSON.parse(execFileSync('python3',['-I','-B','-c',
  'import runpy,json,sys; m=runpy.run_path("tools/inspect-owner-live-funding.py"); f=m["load_funding"](); r=f["load_reader"](); x=json.load(sys.stdin); p,l,d=f["historical_enrollment"](r,r["compact"](x["policy"]["enrollment"]),x["policy"]["enrollmentDigest"],x["now"]); result=m["inspect"](r,p,l,d,x["policy"]["txid"],m["compact"](x["packet"]),x["now"]); print(json.dumps(result)); bad=dict(x["packet"]); bad["hex"]=bad["hex"][:-30]+("00" if bad["hex"][-30:-28]!="00" else "01")+bad["hex"][-28:]; bad["digest"]=m["sha"](bad["hex"].encode()).hex();\ntry: m["inspect"](r,p,l,d,x["policy"]["txid"],m["compact"](bad),x["now"])\nexcept Exception: pass\nelse: raise RuntimeError("accepted mutated signature/transaction")'],
  {input:JSON.stringify({policy:f.policy,packet:out.packet,now}),encoding:'utf8'}));
 assert.deepEqual([inspected.txid,inspected.signatureVerified,inspected.miningFeeSats],[out.packet.txid,true,585]);
 assert.equal(s.status(),'signed');
 await assert.rejects(()=>s.sign({approved:true,acknowledgeIncompleteCoverage:true}));
});
test('wrong backup, changed parent, expiry and wrong policy fail closed',async()=>{
 let now=Date.now();const f=fixture(now);
 await assert.rejects(()=>createLiveSigningSession({...f.policy,enrollmentDigest:'00'.repeat(32)}));
 const s=await createLiveSigningSession(f.policy,{now:()=>now}),req=s.createRequest();
 const snap=JSON.parse(JSON.stringify(f.snapshot));snap.utxos[0].rawHex='abcd';
 await s.accept(f.line(req,now,{snapshot:snap,snapshotDigest:createHash('sha256').update(JSON.stringify(snap)).digest('hex')}));
 assert.throws(()=>s.load(f.backup));
 s.clear();
 const req2=s.createRequest();await s.accept(f.line(req2,now));
 assert.throws(()=>s.load(fixture(now).backup));s.load(f.backup);
 now+=300001;
 await assert.rejects(()=>s.sign({approved:true,acknowledgeIncompleteCoverage:true}));
});
test('historical review is explicitly scoped, permits offline preparation without the five-minute deadline, and still expires',async()=>{
 const t=Date.now()-600000,f=fixture(t);let now=t+600000;
 const line=f.line('ab'.repeat(16)+':'+t,t);
 const s=await createLiveSigningSession(f.policy,{now:()=>now,historicalReadback:line});
 assert.equal(s.status(),'snapshot');
 assert.throws(()=>s.load({wrong:true}),/RECOVERY_FILE_INVALID/);
 assert.throws(()=>s.load(fixture(t).backup),/RECOVERY_MISMATCH/);
 assert.equal(s.load(f.backup).contributionSats,10000);
 const signed=await s.sign({approved:true,acknowledgeIncompleteCoverage:true});
 assert.equal(signed.packet.scope,'owner-signed-funding-historical-review-only');
 assert.equal(signed.packet.reviewedMs,t);
 assert.equal(signed.packet.createdMs,now);
 assert.equal(signed.packet.feeSats,585);
 assert.ok(!JSON.stringify(signed).includes(f.backup.words));
 await assert.rejects(()=>createLiveSigningSession(f.policy,{now:()=>t+86400001,historicalReadback:line}));
 await assert.rejects(()=>createLiveSigningSession(f.policy,{now:()=>now,historicalReadback:f.line('ab'.repeat(16)+':'+t,t,{snapshotDigest:'00'.repeat(32)})}));
 const inspected=JSON.parse(execFileSync('python3',['-I','-B','-c',
 'import runpy,json,sys; m=runpy.run_path("tools/inspect-owner-live-funding.py"); f=m["load_funding"](); r=f["load_reader"](); x=json.load(sys.stdin); p,l,d=f["historical_enrollment"](r,r["compact"](x["policy"]["enrollment"]),x["policy"]["enrollmentDigest"],x["now"]); print(json.dumps(m["inspect"](r,p,l,d,x["policy"]["txid"],m["compact"](x["packet"]),x["now"])))'],
 {input:JSON.stringify({policy:f.policy,packet:signed.packet,now}),encoding:'utf8'}));
 assert.equal(inspected.signatureVerified,true);assert.equal(inspected.historicalReview,true);
});
