import test from 'node:test';
import assert from 'node:assert/strict';
import {createMempoolIndex} from '../server/mempool-index.mjs';
import {createOperatorConfirmedDiscovery} from '../server/operator-confirmed-discovery.mjs';
import {createHybridDiscovery} from '../server/hybrid-discovery.mjs';
const id='11'.repeat(32),tip='aa'.repeat(32),block='bb'.repeat(32),script='a914'+'cc'.repeat(20)+'87';
const address='2SyntheticIndexAddress';
const row={txid:id,vout:0,value:10000,status:{confirmed:true,block_hash:block,block_height:100}};
const empty={funded_txo_count:0,spent_txo_count:0,funded_txo_sum:0,spent_txo_sum:0,tx_count:0};
const stats={address,chain_stats:{...empty,funded_txo_count:1,funded_txo_sum:10000,tx_count:1},mempool_stats:empty};
const info={chain:'regtest',initialblockdownload:false,headers:101,blocks:101,bestblockhash:tip,mediantime:Math.floor(Date.now()/1000)-300};
const json=x=>new Response(JSON.stringify(x),{headers:{'content-type':'application/json'}});
const plain=x=>new Response(x,{headers:{'content-type':'text/plain'}});
function fixture({rows=[row],indexStats=stats,network='regtest',overrides={},transform,pruned=false}={}){
  const requests=[],calls=[];
  const rpc=async(method,...args)=>{
    calls.push([method,...args]);if(overrides[method])return overrides[method](...args);
    switch(method){
      case 'validateaddress':return {address,isvalid:true,scriptPubKey:script};
      case 'getblockchaininfo':return {...info,chain:network==='mainnet'?'main':'regtest'};
      case 'getblockhash':return block;
      case 'getrawtransaction':if(pruned)throw Error('pruned');return 'aa';
      case 'decoderawtransaction':return {txid:id,vin:[{txid:'44'.repeat(32)}],vout:[{n:0,scriptPubKey:{hex:script},value:0.0001}]};
      case 'gettxout':return {bestblock:tip,confirmations:2,value:0.0001,scriptPubKey:{hex:script},coinbase:false};
      case 'getrawmempool':return {txids:[],mempool_sequence:1};
      case 'scantxoutset':return {success:true,bestblock:tip,height:101,total_amount:0.0001,unspents:[{txid:id,vout:0,height:100,scriptPubKey:script,amount:0.0001}]};
      default:throw Error('Unexpected RPC');
    }
  };
  const fetcher=async(url,opts)=>{
    const u=new URL(url);assert.equal(u.origin,'https://mempool.space');assert.equal(u.search,'');assert.equal(u.hash,'');
    assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');
    assert.equal(opts.referrerPolicy,'no-referrer');assert.equal(opts.cache,'no-store');assert.ok(opts.signal);
    assert.deepEqual(Object.keys(opts.headers),['Accept']);assert.equal(opts.body,undefined);
    requests.push(u.pathname);
    let response;
    if(u.pathname==='/api/blocks/tip/hash')response=plain(tip);
    else if(u.pathname==='/api/address/'+address+'/utxo')response=json(rows);
    else if(u.pathname==='/api/address/'+address)response=json(indexStats);
    else if(u.pathname==='/api/tx/'+id+'/hex')response=plain('aa');
    else throw Error('Unexpected route');
    return transform?transform(u.pathname,response):response;
  };
  return {rpc,fetcher,network,requests,calls};
}
const hybrid=(f,opts={})=>createHybridDiscovery({rpc:f.rpc,fetcher:f.fetcher,network:f.network,operatorApprovedIndex:true,...opts});

test('fixed external transport sends only approved public GETs, no caller-supplied URL or headers',async()=>{
  const f=fixture(),i=createMempoolIndex({operatorApproved:true,fetcher:f.fetcher});
  assert.equal(await i.tip(),tip);assert.deepEqual(await i.utxos(address),[row]);assert.deepEqual(await i.stats(address),stats);
  assert.equal(await i.raw(id),'aa');
  for(const bad of ['https://evil.invalid',address+'?x=1',address+'/../',address+'\n'])assert.throws(()=>i.utxos(bad));
  assert.throws(()=>i.raw(id+'?'));
  assert.throws(()=>createMempoolIndex({fetcher:f.fetcher}));
  assert.equal(f.requests.length,4);
});
test('external index transport refuses HTTP failures, redirects, invalid MIME/JSON/UTF8 and large replies',async()=>{
  const oversized=new Uint8Array(1025);
  for(const response of [
    new Response('rate limit',{status:429}),new Response('unavailable',{status:503}),
    new Response('redirect',{status:302,headers:{location:'https://evil.invalid'}}),plain('not JSON'),
    new Response('{bad json',{headers:{'content-type':'application/json'}}),
    new Response(new Uint8Array([0xff]),{headers:{'content-type':'application/json'}}),
    new Response(oversized,{headers:{'content-type':'application/json'}}),
    new Response('[]',{headers:{'content-type':'application/json','content-length':'9999'}})
  ]){
    const index=createMempoolIndex({operatorApproved:true,maxBytes:1024,fetcher:async()=>response});
    await assert.rejects(()=>index.utxos(address),/unavailable or invalid/);
  }
  const index=createMempoolIndex({operatorApproved:true,fetcher:async()=>{throw Error('private response detail');}});
  await assert.rejects(()=>index.tip(),e=>!e.message.includes('private response detail'));
});
test('external deadline cancels request; mainnet lookup is provisional even with all returned outputs verified',async()=>{
  const index=createMempoolIndex({operatorApproved:true,timeoutMs:100,fetcher:async(_url,{signal})=>new Promise((_,reject)=>{
    const keepAlive=setTimeout(()=>reject(Error('late')),5000);
    signal.addEventListener('abort',()=>{clearTimeout(keepAlive);reject(Error('aborted'));},{once:true});
  })});
  await assert.rejects(()=>index.tip(),/unavailable/);
  const f=fixture({network:'mainnet',pruned:true}),s=await hybrid(f).discover(address);
  assert.equal(s.utxos[0].value,10000);assert.equal(s.coreVerifiedReturnedOutputs,true);assert.equal(s.complete,false);
  assert.equal(s.completenessSource,'external-index-unverified');assert.equal(s.mempoolSequence,undefined);
  assert.ok(!f.calls.some(x=>['getrawmempool','scantxoutset'].includes(x[0])));
  assert.equal(f.requests.filter(x=>x.endsWith('/hex')).length,1);
  assert.throws(()=>hybrid(f,{verifyRegtestWithCore:true}));
  assert.throws(()=>createHybridDiscovery({rpc:f.rpc,network:'regtest',operatorApprovedIndex:true}));
});
test('independent isolated Core reconciliation promotes exact match, refuses coherent omission',async()=>{
  const f=fixture(),s=await hybrid(f,{verifyRegtestWithCore:true}).discover(address);
  assert.equal(s.complete,true);assert.equal(s.completenessSource,'independent-regtest-core-scan');
  assert.ok(f.calls.some(x=>x[0]==='scantxoutset'));
  const lie=fixture({rows:[],indexStats:{address,chain_stats:empty,mempool_stats:empty}});
  assert.equal((await hybrid(lie).discover(address)).complete,false);
  await assert.rejects(()=>hybrid(lie,{verifyRegtestWithCore:true}).discover(address),/disagrees/);
});
test('partial, wrong value, duplicate, ahead/off-chain, missing or spent returned output fail closed',async()=>{
  for(const f of [
    fixture({rows:[]}),fixture({rows:[{...row,value:5000}]}),fixture({rows:[row,row]}),
    fixture({overrides:{getblockhash:()=>tip}}),fixture({overrides:{gettxout:()=>null}}),
    fixture({overrides:{gettxout:()=>({bestblock:tip,confirmations:2,value:0.0002,scriptPubKey:{hex:script},coinbase:false})}}),
    fixture({transform:(p,r)=>p.endsWith('/hash')?plain(block):r}),
    fixture({overrides:{validateaddress:()=>({isvalid:false})}})
  ])await assert.rejects(()=>hybrid(f).discover(address));
});
test('changes, provider refusal, bounded request budget and concurrent work fail closed without false zero balance',async()=>{
  let n=0;
  const changed=fixture({transform:(p,r)=>p.endsWith('/utxo')&&++n===2?json([]):r});
  await assert.rejects(()=>hybrid(changed).discover(address));
  await assert.rejects(()=>hybrid(fixture({pruned:true}),{maxLookups:6}).discover(address),/budget/);
  const e=fixture({transform:(p,r)=>p.endsWith('/utxo')?new Response('busy',{status:429}):r});
  await assert.rejects(()=>hybrid(e).discover(address));
  const f=fixture();let release;
  const original=f.fetcher;f.fetcher=async(...args)=>{if(!release)await new Promise(r=>{release=r;});return original(...args);};
  const h=hybrid(f),p=h.discover(address);
  while(!release)await new Promise(r=>setTimeout(r,1));
  await assert.rejects(()=>h.discover(address),/busy/);release();await p;
  assert.equal((await h.discover(address)).complete,false);
});
test('1,201 external candidates are checked individually with one raw fallback per parent; no whole mempool scan',async()=>{
  const count=1201,rows=Array.from({length:count},(_,vout)=>({...row,vout,value:10000}));
  const f=fixture({network:'mainnet',rows,pruned:true,indexStats:{address,chain_stats:{...empty,funded_txo_count:count,funded_txo_sum:count*10000,tx_count:1},mempool_stats:empty},
    overrides:{decoderawtransaction:()=>({txid:id,vin:[{txid:'44'.repeat(32)}],vout:rows.map(r=>({n:r.vout,value:.0001,scriptPubKey:{hex:script}}))})}});
  const r=await hybrid(f).discover(address);
  assert.equal(r.utxos.length,count);assert.equal(r.utxos.reduce((n,u)=>n+u.value,0),12010000);
  assert.equal(r.complete,false);
  assert.equal(f.requests.filter(x=>x.endsWith('/hex')).length,1);
  assert.equal(f.calls.filter(x=>x[0]==='gettxout').length,count);
  assert.ok(!f.calls.some(x=>['getrawmempool','scantxoutset'].includes(x[0])));
  await assert.rejects(()=>hybrid(f,{maxUtxos:1200}).discover(address),/Incomplete/);
});

const operator=(f,opts={})=>createOperatorConfirmedDiscovery({rpc:f.rpc,network:f.network,fetcher:f.fetcher,operatorApprovedIndex:true,operatorApprovedScan:true,...opts});
test('private operator mainnet policy independently enumerates confirmed outputs; never attests to pending coverage',async()=>{
  const f=fixture({network:'mainnet',pruned:true}),snap=await operator(f).discover(address);
  assert.equal(snap.complete,false);assert.equal(snap.confirmedComplete,true);assert.equal(snap.coverage,'confirmed-only');
  assert.equal(snap.pendingCoverage,'not-checked');assert.equal(snap.address,address);assert.equal(snap.utxos[0].value,10000);
  assert.equal(f.calls.filter(x=>x[0]==='scantxoutset').length,1);
  assert.ok(!f.calls.some(x=>x[0]==='getrawmempool'));
  assert.throws(()=>operator(f,{operatorApprovedScan:false}));assert.throws(()=>operator(f,{operatorApprovedIndex:false}));
});
test('operator scan refuses coherent omission, incomplete scan, wrong totals, changed tip and mempool-spent confirmed output',async()=>{
  const omitted=fixture({rows:[],indexStats:{address,chain_stats:empty,mempool_stats:empty}});
  for(const f of [omitted,fixture({overrides:{scantxoutset:()=>({success:false})}}),
    fixture({overrides:{scantxoutset:()=>({success:true,bestblock:tip,height:101,total_amount:0,unspents:[{txid:id,vout:0,height:100,scriptPubKey:script,amount:.0001}]})}}),
    fixture({overrides:{gettxout:()=>null}})])await assert.rejects(()=>operator(f).discover(address));
  let n=0;const changed=fixture({overrides:{getblockchaininfo:()=>++n===1?info:{...info,bestblockhash:block}}});
  await assert.rejects(()=>operator(changed).discover(address),/changed/);
  let reads=0;const pendingSpend=fixture({overrides:{gettxout:()=>++reads===1?{bestblock:tip,confirmations:2,value:.0001,scriptPubKey:{hex:script},coinbase:false}:null}});
  await assert.rejects(()=>operator(pendingSpend).discover(address),/changed or has a pending spend/);
});
