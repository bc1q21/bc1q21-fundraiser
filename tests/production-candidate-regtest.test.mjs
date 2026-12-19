import test from 'node:test';
import assert from 'node:assert/strict';
import {createProductionCandidateRegtest} from '../server/production-candidate-regtest.mjs';
import {RegtestRpcRejected} from '../server/regtest-rpc.mjs';
import {createRegtestRelay} from '../server/relay.mjs';
const hash='11'.repeat(32),txid='22'.repeat(32),script='a914'+'33'.repeat(20)+'87';
const info={chain:'regtest',blocks:100,headers:100,initialblockdownload:false,mediantime:1800000000,bestblockhash:hash};
const point={bestblock:hash,confirmations:1,coinbase:false,value:0.0001,scriptPubKey:{hex:script}};
function candidate(opts={}){
  return createProductionCandidateRegtest({network:'regtest',operatorApproved:true,enabled:()=>true,
    fetcher:async()=>{throw Error('unexpected network');},
    rpc:async(method)=>{if(method==='getblockchaininfo')return info;if(method==='gettxout')return point;throw Error('unexpected RPC');},...opts});
}
test('bounded candidate only permits explicit regtest configuration and exact public schemas',async()=>{
  assert.throws(()=>candidate({network:'mainnet'}));assert.throws(()=>candidate({operatorApproved:false}));
  const c=candidate();
  assert.equal((await c.execute('snapshot',{address:'a'.repeat(30)})).status,404);
  assert.equal((await c.execute('receipt',{txid,vout:0})).status,400);
  assert.equal((await c.execute('broadcast',{hex:'00',txid,feeSats:1,approved:false})).status,400);
  assert.equal((await c.execute('tip',{words:'not allowed'})).status,400);
  assert.equal((await c.execute('tip',{})).status,200);
  assert.throws(()=>createRegtestRelay({rpc:async()=>{},testProductionCandidate:c}));
  assert.throws(()=>createRegtestRelay({rpc:async()=>{},allowTestFixtures:true,testProductionCandidate:{execute:c.execute}}));
});
test('exact funding receipt requires confirmed unspent P2SH output and stable synchronized tip',async()=>{
  const got=await candidate().execute('receipt',{txid});
  assert.deepEqual(got,{status:200,body:{network:'regtest',coverage:'exact-confirmed-outpoint',txid,vout:0,
    confirmed:true,unspent:true,confirmations:1,value:10000,scriptPubKey:script,tip:{hash,medianTimePast:1800000000},chainHeight:100}});
  for(const row of [null,{...point,confirmations:0},{...point,coinbase:true},{...point,bestblock:txid},{...point,scriptPubKey:{hex:'0014'+'33'.repeat(20)}}]){
    const c=candidate({rpc:async(method)=>method==='getblockchaininfo'?info:row});
    assert.equal((await c.execute('receipt',{txid})).status,503);
  }
  let tips=0;const moving=candidate({rpc:async method=>method==='getblockchaininfo'?{...info,bestblockhash:tips++?txid:hash}:point});
  assert.equal((await moving.execute('receipt',{txid})).status,503);
});
test('one shared active slot, separate bounded lookup and other quotas, no retry or automatic queue',async()=>{
  let clock=0,calls=0,unlock;
  const hold=new Promise(r=>unlock=r);
  const c=candidate({now:()=>clock,maxOther:4,rpc:async method=>{calls++;if(calls===1)await hold;return method==='getblockchaininfo'?info:null;}});
  const first=c.execute('tip',{});assert.equal((await c.execute('receipt',{txid})).status,429);assert.equal(calls,1);unlock();
  assert.equal((await first).status,200);
  for(let i=0;i<3;i++)assert.equal((await c.execute('tip',{})).status,200);
  assert.equal((await c.execute('tip',{})).status,429);
  for(let i=0;i<2;i++)assert.equal((await c.execute('funding-window',{address:'a'.repeat(30)})).status,503);
  assert.equal((await c.execute('release-window',{address:'a'.repeat(30)})).status,429);
  clock=60000;assert.equal((await c.execute('tip',{})).status,200);
  clock--;assert.equal((await c.execute('tip',{})).status,503);
});
test('kill switch and uncertain RPC failure stop new work, definite rejection does not simulate success',async()=>{
  let enabled=true,count=0;
  const c=candidate({enabled:()=>enabled,rpc:async()=>{count++;enabled=false;return info;}});
  assert.equal((await c.execute('tip',{})).status,503);assert.equal((await c.execute('tip',{})).status,503);assert.equal(count,1);
  count=0;const fault=candidate({rpc:async()=>{count++;throw Error('transport timeout');}});
  assert.equal((await fault.execute('tip',{})).status,503);assert.equal((await fault.execute('receipt',{txid})).status,503);assert.equal(count,1);
  count=0;const known=candidate({rpc:async()=>{count++;if(count===1)throw new RegtestRpcRejected(-1);return info;}});
  assert.equal((await known.execute('tip',{})).status,503);assert.equal((await known.execute('tip',{})).status,200);
});
test('broadcast uses matching txid and fees, explicit approval, preflight, network check and bounded RPC parameters',async()=>{
  const calls=[];const c=candidate({rpc:async(method,...args)=>{calls.push([method,...args]);switch(method){
    case 'getblockchaininfo':return info;case 'decoderawtransaction':return {txid};
    case 'testmempoolaccept':return [{txid,allowed:true,fees:{base:0.000001}}];case 'sendrawtransaction':return txid;
    default:throw Error('unexpected RPC');
  }}});
  const request={hex:'00',txid,feeSats:100,approved:true};
  assert.equal((await c.execute('broadcast',{...request,feeSats:99})).status,503);
  assert.ok(!calls.some(([m])=>m==='sendrawtransaction'));
  assert.equal((await c.execute('broadcast',request)).status,200);
  assert.deepEqual(calls.at(-1),['sendrawtransaction','00',0.01,0]);
});
