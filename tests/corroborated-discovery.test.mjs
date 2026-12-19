import test from 'node:test';
import assert from 'node:assert/strict';
import {createCorroboratedDiscovery} from '../server/corroborated-discovery.mjs';
import {createBlockstreamIndex} from '../server/mempool-index.mjs';
const id='11'.repeat(32),tip='aa'.repeat(32),block='bb'.repeat(32),script='a914'+'cc'.repeat(20)+'87',address='2SyntheticIndexAddress';
const row={txid:id,vout:0,value:10000,status:{confirmed:true,block_hash:block,block_height:100}};
const rows=[row,{...row,vout:1,value:20000}];
const blank={funded_txo_count:0,spent_txo_count:0,funded_txo_sum:0,spent_txo_sum:0,tx_count:0};
const statsFor=rs=>({address,chain_stats:{...blank,funded_txo_count:rs.length,funded_txo_sum:rs.reduce((n,r)=>n+r.value,0),tx_count:rs.length?1:0},mempool_stats:blank});
const json=x=>new Response(JSON.stringify(x),{headers:{'content-type':'application/json'}});
const plain=x=>new Response(x,{headers:{'content-type':'text/plain'}});
function fixture({primary=rows,secondary=rows,network='regtest',transform,spent=false}={}){
  const calls=[],requests=[],medianTimePast=Math.floor(Date.now()/1000)-300;
  const rpc=async(method,...args)=>{
    calls.push(method);
    switch(method){
      case 'validateaddress':return {isvalid:true,address,scriptPubKey:script};
      case 'getblockchaininfo':return {chain:network==='mainnet'?'main':'regtest',initialblockdownload:false,headers:101,blocks:101,bestblockhash:tip,mediantime:medianTimePast};
      case 'getblockhash':return block;
      case 'getrawtransaction':throw Error('historical block pruned');
      case 'decoderawtransaction':return {txid:id,vin:[{txid:'22'.repeat(32)}],vout:rows.map(r=>({n:r.vout,value:r.value/1e8,scriptPubKey:{hex:script}}))};
      case 'gettxout':return spent?null:{bestblock:tip,confirmations:2,value:rows[args[1]].value/1e8,scriptPubKey:{hex:script},coinbase:false};
      default:throw Error('Unexpected RPC '+method);
    }
  };
  const fetcher=async(url,opts)=>{
    const u=new URL(url);assert.ok(['https://mempool.space','https://blockstream.info'].includes(u.origin));
    assert.equal(u.search,'');assert.equal(u.hash,'');assert.equal(opts.method,'GET');assert.equal(opts.redirect,'error');
    assert.equal(opts.credentials,'omit');assert.equal(opts.referrerPolicy,'no-referrer');assert.equal(opts.cache,'no-store');
    assert.deepEqual(Object.keys(opts.headers),['Accept']);assert.equal(opts.body,undefined);assert.ok(opts.signal);
    requests.push([u.hostname,u.pathname]);
    const rs=u.hostname==='mempool.space'?primary:secondary;let r;
    if(u.pathname==='/api/blocks/tip/hash')r=plain(tip);
    else if(u.pathname==='/api/address/'+address+'/utxo')r=json(rs);
    else if(u.pathname==='/api/address/'+address)r=json(statsFor(rs));
    else if(u.pathname==='/api/tx/'+id+'/hex'&&u.hostname==='mempool.space')r=plain('aa');
    else throw Error('Unexpected route');
    return transform?transform(u,r):r;
  };
  return {rpc,fetcher,network,calls,requests};
}
const discovery=(f,opts={})=>createCorroboratedDiscovery({rpc:f.rpc,network:f.network,fetcher:f.fetcher,operatorApprovedIndexes:true,...opts});
test('two fixed public destinations corroborate exact rows independent of order; Core validates each; never promote coverage',async()=>{
  const f=fixture({network:'mainnet',secondary:[...rows].reverse().map(r=>({...r,status:{...r.status,block_time:123}}))});
  const s=await discovery(f).discover(address);
  assert.equal(s.publicIndexAgreement,true);assert.equal(s.complete,false);assert.equal(s.confirmedComplete,undefined);
  assert.equal(s.completenessSource,'external-index-unverified');
  assert.deepEqual(s.publicIndexes,['mempool.space','blockstream.info']);
  assert.equal(s.coreVerifiedReturnedOutputs,true);assert.equal(s.utxos.reduce((n,r)=>n+r.value,0),30000);
  assert.equal(f.calls.filter(x=>x==='gettxout').length,2);assert.equal(f.requests.length,13);
  assert.ok(!f.calls.some(x=>['getrawmempool','scantxoutset'].includes(x)));
});
test('one provider coherently omits an outpoint or replaces it with equal value: refuse',async()=>{
  for(const f of [fixture({primary:[row]}),fixture({secondary:[row]}),
    fixture({secondary:[{...row,txid:'99'.repeat(32)},rows[1]]}),
    fixture({secondary:[row,{...rows[1],status:{...rows[1].status,block_hash:tip}}]})]){
    await assert.rejects(()=>discovery(f).discover(address),/disagree/);
    assert.ok(!f.calls.includes('gettxout'));
  }
});
test('both providers can coherently omit same output; agreement never claims completeness even for zero',async()=>{
  for(const rs of [[row],[]]){
    const f=fixture({primary:rs,secondary:rs}),s=await discovery(f).discover(address);
    assert.equal(s.utxos.length,rs.length);assert.equal(s.complete,false);
    assert.equal(s.confirmedComplete,undefined);assert.equal(s.publicIndexAgreement,true);
  }
});
test('either index outage, rate limit, stale tip, later changed view or Core-spent output fail closed',async()=>{
  for(const host of ['mempool.space','blockstream.info']){
    for(const status of [429,503])await assert.rejects(()=>discovery(fixture({transform:(u,r)=>u.hostname===host?new Response('',{status}):r})).discover(address),/unavailable/);
  }
  await assert.rejects(()=>discovery(fixture({transform:(u,r)=>u.hostname==='blockstream.info'&&u.pathname.endsWith('/hash')?plain(block):r})).discover(address),/disagree/);
  let reads=0;
  await assert.rejects(()=>discovery(fixture({transform:(u,r)=>u.hostname==='blockstream.info'&&u.pathname.endsWith('/utxo')&&++reads===2?json([row]):r})).discover(address),/disagree/);
  await assert.rejects(()=>discovery(fixture({spent:true})).discover(address),/disagrees with Core/);
});
test('explicit config, malformed index, count and request bounds, concurrent call rejected',async()=>{
  const f=fixture();
  assert.throws(()=>discovery(f,{operatorApprovedIndexes:false}));assert.throws(()=>discovery(f,{fetcher:undefined}));
  await assert.rejects(()=>discovery(f,{maxRequests:12}).discover(address),/budget/);
  await assert.rejects(()=>discovery(f,{maxUtxos:1}).discover(address),/Invalid public index output list/);
  await assert.rejects(()=>discovery(fixture({secondary:[row,row]})).discover(address),/Duplicate/);
  const h=discovery(f),first=h.discover(address);
  await assert.rejects(()=>h.discover(address),/busy/);await first;
  const b=createBlockstreamIndex({operatorApproved:true,fetcher:f.fetcher});
  assert.throws(()=>b.utxos(address+'?url=https://evil.invalid'));assert.throws(()=>b.raw(id+'/../'));
});
