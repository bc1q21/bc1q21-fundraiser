import test from 'node:test';
import assert from 'node:assert/strict';
import {probePublicMainnetFixture,FIXTURE_ADDRESS,FIXTURE_SCRIPT} from '../tools/public-mainnet-fixture.mjs';
globalThis.window=globalThis;await import('../src/contract-engine.mjs');const bitcoin=globalThis.btcSigner;
const tip='aa'.repeat(32),block='bb'.repeat(32);
const tx=new bitcoin.Transaction();tx.addInput({txid:new Uint8Array(32).fill(1),index:0,sequence:0xfffffffd});
tx.addOutput({script:bitcoin.hex.decode(FIXTURE_SCRIPT),amount:10000n});
tx.addOutput({script:bitcoin.hex.decode(FIXTURE_SCRIPT),amount:20000n});
const rows=[0,1].map(vout=>({txid:tx.id,vout,value:(vout+1)*10000,status:{confirmed:true,block_height:100,block_hash:block}}));
const blank={funded_txo_count:0,spent_txo_count:0,funded_txo_sum:0,spent_txo_sum:0,tx_count:0};
function fixture({rs=rows,raw=tx.hex,tipValue=tip,pending=false,transform}={}){
  let calls=[];
  const stats={address:FIXTURE_ADDRESS,chain_stats:{...blank,funded_txo_count:rs.length,funded_txo_sum:rs.reduce((n,r)=>n+r.value,0),tx_count:rs.length?1:0},mempool_stats:pending?{...blank,tx_count:1}:blank};
  const run=async(method,args,result)=>{calls.push(method);assert.ok(args.at(-1) instanceof AbortSignal);return transform?transform(method,result):result;};
  return {calls,tip:async(...args)=>run('tip',args,tipValue),
    utxos:async(...args)=>{assert.equal(args[0],FIXTURE_ADDRESS);return run('utxos',args,rs);},
    stats:async(...args)=>{assert.equal(args[0],FIXTURE_ADDRESS);return run('stats',args,stats);},
    raw:async(...args)=>{assert.equal(args[0],tx.id);return run('raw',args,raw);}};
}
const probe=(primary=fixture(),secondary=fixture(),opts={})=>probePublicMainnetFixture({primary,secondary,bitcoin,...opts});
test('fixed public zero-hash script matches independently encoded address; compare every nonempty output and raw parent without completeness claim',async()=>{
  assert.equal(bitcoin.Address(bitcoin.NETWORK).encode({type:'sh',hash:new Uint8Array(20)}),FIXTURE_ADDRESS);
  const a=fixture(),b=fixture({rs:[...rows].reverse()}),r=await probe(a,b);
  assert.equal(r.rows.length,2);assert.equal(r.totalSats,30000);assert.equal(r.publicIndexesAgree,true);
  assert.equal(r.rawOutputsVerified,true);assert.equal(r.coreVerified,false);assert.equal(r.complete,false);assert.equal(r.requests,14);
  assert.equal(a.calls.filter(k=>k==='raw').length,1);assert.equal(b.calls.filter(k=>k==='raw').length,1);
});
test('coherently missing one output from one source, zero, pending, different tip and duplicates rejected',async()=>{
  for(const other of [fixture({rs:[rows[0]]}),fixture({rs:[]}),fixture({pending:true}),fixture({tipValue:block}),fixture({rs:[rows[0],rows[0]]})])
    await assert.rejects(()=>probe(fixture(),other));
  await assert.rejects(()=>probe(fixture({rs:[]}),fixture({rs:[]})),/Nonempty/);
});
test('same false claimed amount rejected by actual parent, malformed or mismatched raw rejected',async()=>{
  const wrong=[{...rows[0],value:9999},rows[1]];
  await assert.rejects(()=>probe(fixture({rs:wrong}),fixture({rs:wrong})),/raw output mismatch/);
  await assert.rejects(()=>probe(fixture(),fixture({raw:'aa'})),/raw parent disagreement/);
});
test('changed view, provider failure, bounded rows and deadline fail closed',async()=>{
  let n=0;
  await assert.rejects(()=>probe(fixture(),fixture({transform:(m,r)=>m==='tip'&&++n===2?block:r})),/tip disagreement/);
  await assert.rejects(()=>probe(fixture(),fixture({transform:()=>{throw Error('unavailable');}})),/unavailable/);
  await assert.rejects(()=>probe(fixture(),fixture(),{maxRows:1}),/bounded/);
  await assert.rejects(()=>probe(fixture(),fixture(),{deadlineMs:100,pause:()=>new Promise(r=>setTimeout(r,125))}),/deadline/);
});
