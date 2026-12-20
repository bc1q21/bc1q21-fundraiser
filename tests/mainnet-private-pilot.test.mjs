import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parsePilotApproval} from '../server/mainnet-pilot-approval.mjs';
import {createProductionSubmissionMainnet,createProductionSubmissionRegtest} from '../server/production-submission-regtest.mjs';
import {createPrivateMainnetSubmission} from '../server/private-mainnet-submission.mjs';
import {createDedicatedMainnetSubmitRpc} from '../server/restricted-core-rpc.mjs';
import {createSubmissionInterlock} from '../server/submission-interlock.mjs';
const txid='aa'.repeat(32),tip='bb'.repeat(32),hex='abcd',feeSats=200;
const p={txid,hex,feeSats},broadcast={...p,approved:true};
const start=Date.now(),approval={purpose:'bc1q21-mainnet-one-shot-v1',txid,digest:createHash('sha256').update(hex).digest('hex'),feeSats,expiresMs:start+60000};
test('pilot approval is exact, expiring, rejects unknown fields and clock rollback',()=>{
  let now=start;
  const a=parsePilotApproval(approval,()=>now);
  assert.equal(a.allows(p),true);
  for(const wrong of [{hex:'abce'},{txid:tip},{feeSats:201}])assert.equal(a.allows({...p,...wrong}),false);
  for(const invalid of [{...approval,words:'secret'},{...approval,expiresMs:start+900001},{...approval,expiresMs:start},{...approval,feeSats:0}])
    assert.throws(()=>parsePilotApproval(invalid,()=>now));
  now+=60000;assert.equal(a.allows(p),false);
  now=start;assert.equal(a.allows(p),false);
  const b=parsePilotApproval(approval,()=>now);
  now--;assert.equal(b.allows(p),false);now=start;assert.equal(b.allows(p),false);
});
async function fixture(t,mode){
  const dir=await mkdtemp(join(tmpdir(),'pilot-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let now=start,tipHash=tip,chain='main',writes=true,enabled=true,sends=0;
  const approvalGate=parsePilotApproval(approval,()=>now);
  const writer=async(method,...args)=>{
    if(method==='getblockchaininfo')return {chain,blocks:100,headers:100,initialblockdownload:false,mediantime:Math.floor(start/1000),bestblockhash:tipHash};
    if(method==='getchainstates')return {headers:100,chainstates:[{blocks:100,validated:true,bestblockhash:tipHash}]};
    if(method==='decoderawtransaction')return {txid,vsize:100};
    if(method==='testmempoolaccept'){assert.deepEqual(args,[[hex],0.01]);return [{txid,allowed:true,vsize:100,fees:{base:0.000002}}];}
    if(method==='sendrawtransaction'){
      assert.deepEqual(args,[hex,0.01,0]);assert.equal((await readFile(join(dir,'submission-pending'))).length,0);
      sends++;if(mode==='lost')throw Error('synthetic lost response');return txid;
    }
    throw Error('Unexpected method');
  };
  const options={network:'mainnet',operatorApproved:true,read:{execute:async()=>({status:200,body:{readOnly:true}})},
    writer,interlock:createSubmissionInterlock(dir),enabled:()=>enabled,writesEnabled:()=>writes,pilotAllows:approvalGate.allows,
    wallClock:()=>now};
  return {dir,options,service:createProductionSubmissionMainnet(options),sends:()=>sends,
    expire:()=>now=start+60000,stale:()=>now=start+22000000,tip:()=>tipHash='cc'.repeat(32),wrongNetwork:()=>chain='regtest',
    stop:()=>enabled=false,writeStop:()=>writes=false};
}
test('one exact approved mainnet-shaped submission; empty bit retained even on acknowledgement and restart',async t=>{
  const f=await fixture(t),s=f.service;
  assert.throws(()=>createProductionSubmissionRegtest(f.options));
  assert.throws(()=>createProductionSubmissionMainnet({...f.options,pilotAllows:undefined}));
  assert.equal((await s.execute('broadcast',broadcast)).status,503);
  assert.equal((await s.execute('preflight',{...p,hex:'dead'})).status,503);
  assert.equal((await s.execute('preflight',p)).status,200);
  assert.equal((await s.execute('broadcast',broadcast)).status,200);
  assert.equal(f.sends(),1);
  const restarted=createProductionSubmissionMainnet({...f.options,interlock:createSubmissionInterlock(f.dir)});
  assert.equal((await restarted.execute('preflight',p)).status,503);
  assert.equal((await restarted.execute('broadcast',broadcast)).status,503);
  assert.equal((await restarted.execute('receipt',{txid})).status,200);
  assert.equal(f.sends(),1);
});
test('expiry, changes in tip, stops, stale and wrong network block sends; lost response latches',async t=>{
  for(const mode of ['expire','tip','stop','writeStop','stale','wrongNetwork','lost']){
    const f=await fixture(t,mode),s=f.service;
    assert.equal((await s.execute('preflight',p)).status,200);
    if(mode!=='lost')f[mode]();
    assert.equal((await s.execute('broadcast',broadcast)).status,503);
    assert.equal(f.sends(),mode==='lost'?1:0);
    if(mode==='lost')assert.equal(createSubmissionInterlock(f.dir).available(),false);
  }
});
test('no private unit or root-issued approval means no mainnet writer',async()=>{
  await assert.rejects(()=>createPrivateMainnetSubmission({operatorApproved:true,enabled:()=>true,writesEnabled:()=>true}));
  await assert.rejects(()=>createDedicatedMainnetSubmitRpc({network:'mainnet',operatorApproved:false,enabled:()=>true,writesEnabled:()=>true}));
  await assert.rejects(()=>createDedicatedMainnetSubmitRpc({network:'regtest',operatorApproved:true,enabled:()=>true,writesEnabled:()=>true}));
});
