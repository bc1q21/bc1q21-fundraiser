import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parsePilotApproval} from '../server/mainnet-pilot-approval.mjs';
import {createProductionSubmissionMainnet,createProductionSubmissionRegtest} from '../server/production-submission-regtest.mjs';
import {createPrivateMainnetSubmission} from '../server/private-mainnet-submission.mjs';
import {createDedicatedMainnetSubmitRpc,createAnchoredPilotWriter} from '../server/restricted-core-rpc.mjs';
import {createSubmissionInterlock} from '../server/submission-interlock.mjs';
const txid='aa'.repeat(32),tip='bb'.repeat(32),other='cc'.repeat(32),hex='abcd',feeSats=200;
const p={txid,hex,feeSats},broadcast={...p,approved:true};
const start=Date.now(),mtp=Math.floor(start/1000);
const anchor={network:'mainnet',height:100,hash:tip,medianTimePast:mtp,validated:true};
const approval={purpose:'bc1q21-mainnet-one-shot-v2',txid,digest:createHash('sha256').update(hex).digest('hex'),feeSats,
  reviewTip:tip,reviewHeight:100,reviewMedianTimePast:mtp,reviewedMs:start,expiresMs:start+60000};
test('v2 approval exact transaction and anchor, expiry, no v1 fallback or unknown fields, clock rollback',()=>{
  let now=start;
  const a=parsePilotApproval(approval,()=>now);
  assert.equal(a.allows(p),true);assert.equal(a.permitsAnchor(anchor),true);
  for(const wrong of [{hex:'abce'},{txid:tip},{feeSats:201}])assert.equal(a.allows({...p,...wrong}),false);
  const v1={purpose:'bc1q21-mainnet-one-shot-v1',txid,digest:approval.digest,feeSats,expiresMs:approval.expiresMs};
  for(const invalid of [v1,{...approval,words:'secret'},{...approval,expiresMs:start+300001},{...approval,expiresMs:start},
    {...approval,feeSats:0},{...approval,reviewTip:'bad'},{...approval,reviewHeight:0},{...approval,reviewMedianTimePast:mtp-21601},
    {...approval,reviewedMs:start+30001},{...approval,reviewedMs:start-300001}])
    assert.throws(()=>parsePilotApproval(invalid,()=>now));
  for(const wrong of [{hash:other},{height:101},{medianTimePast:mtp+1},{validated:false},{network:'regtest'},{extra:true}]){
    const x=parsePilotApproval(approval,()=>now);assert.equal(x.permitsAnchor({...anchor,...wrong}),false);
    assert.equal(x.permitsAnchor(anchor),false);assert.equal(x.allows(p),false);
  }
  now+=60000;assert.equal(a.allows(p),false);now=start;assert.equal(a.allows(p),false);
  const b=parsePilotApproval(approval,()=>now);
  now--;assert.equal(b.allows(p),false);now=start;assert.equal(b.allows(p),false);
});
async function fixture(t,mode){
  const dir=await mkdtemp(join(tmpdir(),'pilot-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let now=start,mono=1000,tipHash=tip,height=100,median=mtp,chain='main',writes=true,enabled=true,sends=0,afterMarker=false;
  const calls=[];
  const approvalGate=parsePilotApproval(approval,()=>now),disk=createSubmissionInterlock(dir);
  const interlock={available:disk.available,accepted:disk.accepted,begin(){
    disk.begin();afterMarker=true;
    if(mode==='post-marker-tip')tipHash=other;
    if(mode==='post-marker-expiry')now=start+60000;
  }};
  const raw=async(method,...args)=>{
    calls.push(method);
    if(mode==='during-final-read'&&afterMarker&&method==='getchainstates')tipHash=other;
    if(mode==='during-final-deadline'&&afterMarker&&method==='getchainstates')mono+=91000;
    if(method==='getblockchaininfo')return {chain,blocks:height,headers:height,initialblockdownload:false,mediantime:median,bestblockhash:tipHash};
    if(method==='getchainstates')return {headers:height,chainstates:[{blocks:height,validated:true,bestblockhash:tipHash}]};
    if(method==='decoderawtransaction')return {txid,vsize:100};
    if(method==='testmempoolaccept'){
      assert.deepEqual(args,[[hex],0.01]);if(mode==='during-preflight')tipHash=other;
      return [{txid,allowed:true,vsize:100,fees:{base:0.000002}}];
    }
    if(method==='sendrawtransaction'){
      assert.deepEqual(args,[hex,0.01,0]);assert.equal((await readFile(join(dir,'submission-pending'))).length,0);
      sends++;if(mode==='lost')throw Error('synthetic lost response');return txid;
    }
    throw Error('Unexpected method');
  };
  const w=createAnchoredPilotWriter({approval:approvalGate,rpc:raw,enabled:()=>enabled,writesEnabled:()=>writes,wallClock:()=>now});
  const options={network:'mainnet',operatorApproved:true,read:{execute:async()=>({status:200,body:{readOnly:true}})},
    writer:w.rpc,interlock,enabled:()=>enabled,writesEnabled:()=>writes,pilotAllows:w.allows,pilotAllowsAnchor:w.allowsAnchor,
    pilotSubmit:w.submit,wallClock:()=>now,now:()=>mono};
  return {dir,options,w,calls,service:createProductionSubmissionMainnet(options),sends:()=>sends,
    expire:()=>now=start+60000,stale:()=>median=mtp-21601,tip:()=>tipHash=other,restoreTip:()=>tipHash=tip,
    height:()=>height=101,median:()=>median=mtp+1,wrongNetwork:()=>chain='regtest',
    stop:()=>enabled=false,writeStop:()=>writes=false,disk};
}
test('exact root-reviewed anchor through successful one-shot; generic writer cannot send; durable marker persists',async t=>{
  const f=await fixture(t),s=f.service;
  assert.throws(()=>createProductionSubmissionRegtest(f.options));
  for(const key of ['pilotAllows','pilotAllowsAnchor','pilotSubmit'])assert.throws(()=>createProductionSubmissionMainnet({...f.options,[key]:undefined}));
  await assert.rejects(()=>f.w.rpc('sendrawtransaction',hex,0.01,0));assert.equal(f.calls.length,0);
  assert.equal((await s.execute('broadcast',broadcast)).status,503);
  assert.equal((await s.execute('preflight',{...p,hex:'dead'})).status,503);
  assert.equal((await s.execute('preflight',p)).status,200);
  assert.equal((await s.execute('broadcast',broadcast)).status,200);
  assert.deepEqual(f.calls.slice(-4),['getblockchaininfo','getchainstates','getblockchaininfo','sendrawtransaction']);
  assert.equal(f.sends(),1);
  const restarted=createProductionSubmissionMainnet({...f.options,interlock:createSubmissionInterlock(f.dir)});
  assert.equal((await restarted.execute('preflight',p)).status,503);
  assert.equal((await restarted.execute('broadcast',broadcast)).status,503);
  assert.equal((await restarted.execute('receipt',{txid})).status,200);
  assert.equal(f.sends(),1);
});
test('already changed reviewed anchor blocks preflight, does not revive if observed tip restored',async t=>{
  for(const mode of ['tip','height','median']){
    const f=await fixture(t);f[mode]();
    assert.equal((await f.service.execute('preflight',p)).status,503,mode);
    assert.ok(!f.calls.includes('testmempoolaccept'));assert.equal(f.sends(),0);
    if(mode==='tip'){f.restoreTip();assert.equal((await f.service.execute('preflight',p)).status,503);}
  }
  const f=await fixture(t,'during-preflight');
  assert.equal((await f.service.execute('preflight',p)).status,503);
  assert.equal(f.sends(),0);assert.equal(f.disk.available(),true);
});
test('expiry, changed anchor, stops, stale and wrong network block sends; lost response locks',async t=>{
  for(const mode of ['expire','tip','stop','writeStop','stale','wrongNetwork','lost']){
    const f=await fixture(t,mode),s=f.service;
    assert.equal((await s.execute('preflight',p)).status,200);
    if(mode!=='lost')f[mode]();
    assert.equal((await s.execute('broadcast',broadcast)).status,503,mode);
    assert.equal(f.sends(),mode==='lost'?1:0);
    if(mode==='lost')assert.equal(f.disk.available(),false);
  }
});
test('post-marker chain movement, expiry and deadline block dispatch, retain uncertain marker and no retry',async t=>{
  for(const mode of ['post-marker-tip','post-marker-expiry','during-final-read','during-final-deadline']){
    const f=await fixture(t,mode),s=f.service;
    assert.equal((await s.execute('preflight',p)).status,200);
    const r=await s.execute('broadcast',broadcast);
    assert.equal(r.status,503,mode);assert.equal(r.body.outcome,'uncertain',mode);
    assert.equal(f.sends(),0,mode);assert.equal(f.disk.available(),false);
    assert.equal((await s.execute('broadcast',broadcast)).status,503);
    assert.equal(f.sends(),0);
  }
});
test('no private unit or root-issued approval means no mainnet writer',async()=>{
  await assert.rejects(()=>createPrivateMainnetSubmission({operatorApproved:true,enabled:()=>true,writesEnabled:()=>true}));
  await assert.rejects(()=>createDedicatedMainnetSubmitRpc({network:'mainnet',operatorApproved:false,enabled:()=>true,writesEnabled:()=>true}));
  await assert.rejects(()=>createDedicatedMainnetSubmitRpc({network:'regtest',operatorApproved:true,enabled:()=>true,writesEnabled:()=>true}));
});
