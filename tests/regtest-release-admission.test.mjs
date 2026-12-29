import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegtestReleaseAdmission} from '../server/regtest-release-admission.mjs';
import {createRegtestRelay} from '../server/relay.mjs';
const make=opts=>createRegtestReleaseAdmission({network:'regtest',operatorApproved:true,...opts});
test('bounded in-process regtest admission does not queue, release unresolved work or allow a stale release to unlock another operation',()=>{
  assert.throws(()=>make({network:'mainnet'}),/regtest/);
  assert.throws(()=>make({operatorApproved:false}),/regtest/);
  for(const bad of [{maxStarts:1},{maxStarts:11},{intervalMs:999},{intervalMs:600001}])assert.throws(()=>make(bad));
  let t=0;const gate=make({now:()=>t,intervalMs:1000});
  const a=gate.tryAcquire();assert.equal(typeof a,'function');
  t=5000;assert.equal(gate.tryAcquire(),null); // still active, even after time budget
  a();const b=gate.tryAcquire();assert.equal(typeof b,'function');
  a();assert.equal(gate.tryAcquire(),null); // stale release cannot unlock b
  b();const c=gate.tryAcquire();assert.equal(typeof c,'function');c();
  assert.equal(gate.tryAcquire(),null);
  t=5999;assert.equal(gate.tryAcquire(),null);
  t=6000;const d=gate.tryAcquire();assert.equal(typeof d,'function');d();
  t=5999;assert.throws(()=>gate.tryAcquire(),/clock/);
});
test('two fixture relays share a single active slot and rolling attempt budget; failures count, invalid request does not',async()=>{
  let t=0,entered,release,lookups=0,failNext=false;
  const waiting=new Promise(r=>{entered=r});
  const blocked=new Promise(r=>{release=r});
  const gate=make({now:()=>t,intervalMs:1000});
  const address='2SyntheticIndexAddress';
  const result={network:'regtest',fresh:true,complete:false,coverage:'verified-known-outputs',
    completenessSource:'external-index-unverified',publicIndexAgreement:true,coreVerifiedReturnedOutputs:true,address,utxos:[]};
  const rpc=async(method)=>{assert.equal(method,'getblockchaininfo');return {chain:'regtest',initialblockdownload:false,blocks:101,headers:101,mediantime:1800000000,bestblockhash:'22'.repeat(32)};};
  const d={discover:async a=>{assert.equal(a,address);lookups++;if(lookups===1){entered();await blocked;}if(failNext)throw Error('Synthetic provider failure');return result;}};
  assert.throws(()=>createRegtestRelay({rpc,testReleaseAdmission:gate}),/Test-only/);
  assert.throws(()=>createRegtestRelay({rpc,allowTestFixtures:true,testReleaseDiscovery:d,testReleaseAdmission:{tryAcquire:()=>()=>{}}}),/Test-only/);
  const spawn=()=>createRegtestRelay({rpc,allowTestFixtures:true,testReleaseDiscovery:d,testReleaseAdmission:gate,minIntervalMs:0});
  const a=spawn(),b=spawn();
  await Promise.all([a,b].map(s=>new Promise(r=>s.listen(0,'127.0.0.1',r))));
  const post=(s,body={address})=>{const origin='http://127.0.0.1:'+s.address().port;return fetch(origin+'/api/release-window',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});};
  try{
    assert.equal((await post(a,{address,story:'SYNTHETIC'})).status,400);
    const active=post(a);await waiting;
    assert.equal((await post(b)).status,429);assert.equal(lookups,1);
    release();assert.equal((await active).status,200);
    failNext=true;assert.equal((await post(b)).status,503);assert.equal(lookups,2);
    failNext=false;assert.equal((await post(a)).status,429);assert.equal(lookups,2);
    t=1000;assert.equal((await post(a)).status,200);assert.equal(lookups,3);
  }finally{release();await Promise.all([a,b].map(s=>new Promise(r=>s.close(r))));}
});
test('client disconnect does not release shared verification slot until the adapter settles',async()=>{
  const gate=make();let entered,finish,finished,lookups=0;
  const waiting=new Promise(r=>{entered=r;});
  const pending=new Promise(r=>{finish=r;});
  const done=new Promise(r=>{finished=r;});
  const address='2SyntheticIndexAddress';
  const result={network:'regtest',fresh:true,complete:false,coverage:'verified-known-outputs',
    completenessSource:'external-index-unverified',publicIndexAgreement:true,coreVerifiedReturnedOutputs:true,address,utxos:[]};
  const rpc=async()=>({chain:'regtest',initialblockdownload:false,blocks:101,headers:101,mediantime:1800000000,bestblockhash:'22'.repeat(32)});
  const d={discover:async()=>{lookups++;if(lookups===1){entered();await pending;finished();}return result;}};
  const spawn=()=>createRegtestRelay({rpc,allowTestFixtures:true,testReleaseDiscovery:d,testReleaseAdmission:gate,minIntervalMs:0});
  const a=spawn(),b=spawn();
  await Promise.all([a,b].map(s=>new Promise(r=>s.listen(0,'127.0.0.1',r))));
  const post=(s,signal)=>{const origin='http://127.0.0.1:'+s.address().port;return fetch(origin+'/api/release-window',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({address}),signal});};
  const controller=new AbortController();
  try{
    const active=post(a,controller.signal);const rejected=assert.rejects(active,/abort/i);await waiting;
    controller.abort();await rejected;
    assert.equal((await post(b)).status,429);assert.equal(lookups,1);
    finish();await done;
    // Let the adapter's settled promise propagate through executePublic.
    await new Promise(r=>setImmediate(r));
    assert.equal((await post(b)).status,200);assert.equal(lookups,2);
  }finally{finish();await Promise.all([a,b].map(s=>new Promise(r=>s.close(r))));}
});
