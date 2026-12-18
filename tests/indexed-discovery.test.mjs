import test from 'node:test';
import assert from 'node:assert/strict';
import {createIndexedDiscovery} from '../server/indexed-discovery.mjs';
const id='11'.repeat(32),pending='22'.repeat(32),tip='aa'.repeat(32),block='bb'.repeat(32),script='a914'+'cc'.repeat(20)+'87';
const address='2SyntheticIndexAddress';
const row={txid:id,vout:0,value:10000,status:{confirmed:true,block_hash:block,block_height:100}};
const row2={txid:pending,vout:0,value:20000,status:{confirmed:false}};
const stats={address,chain_stats:{funded_txo_count:2,spent_txo_count:1,funded_txo_sum:30000,spent_txo_sum:20000,tx_count:3},
  mempool_stats:{funded_txo_count:1,spent_txo_count:0,funded_txo_sum:20000,spent_txo_sum:0,tx_count:1}};
const info={chain:'regtest',initialblockdownload:false,headers:101,blocks:101,bestblockhash:tip,mediantime:1800000000};
function fixture(overrides={},indexOverrides={}){
  const calls=[],rpc=async(method,...args)=>{
    calls.push([method,...args]);if(overrides[method])return overrides[method](...args);
    switch(method){
      case 'getblockchaininfo':return info;
      case 'getrawmempool':return {txids:[pending],mempool_sequence:7};
      case 'validateaddress':return {address,isvalid:true,scriptPubKey:script};
      case 'getblockhash':return block;
      case 'getrawtransaction':return args[0]===id?'aa':'bb';
      case 'decoderawtransaction':return {txid:args[0]==='aa'?id:pending,vin:[{txid:'44'.repeat(32)}],vout:[{n:0,value:args[0]==='aa'?0.0001:0.0002,scriptPubKey:{hex:script}}]};
      case 'gettxout':return {bestblock:tip,confirmations:args[0]===id?2:0,value:args[0]===id?0.0001:0.0002,scriptPubKey:{hex:script},coinbase:false};
      default:throw Error('Unexpected method');
    }
  };
  const index={tip:async()=>tip,utxos:async()=>[row,row2],stats:async()=>stats,raw:async()=>{throw Error('Unexpected fallback')},...indexOverrides};
  return {rpc,index,calls};
}
const adapter=f=>createIndexedDiscovery({rpc:f.rpc,index:f.index,network:'regtest',operatorApprovedIndex:true});
test('indexed discovery reconciles per-address totals and verifies every output without scanning entire UTXO set',async()=>{
  const f=fixture(),s=await adapter(f).discover(address);
  assert.equal(s.completenessSource,'operator-approved-index');assert.equal(s.coreVerifiedReturnedOutputs,true);
  assert.deepEqual(s.utxos.map(r=>[r.txid,r.value,r.confirmations]),[[id,10000,2],[pending,20000,0]]);
  assert.ok(!f.calls.some(x=>x[0]==='scantxoutset'));
  assert.equal(f.calls.filter(x=>x[0]==='gettxout').length,2);
});
test('partial lists, wrong total, duplicates, stale index, inconsistent blockchain status fail closed',async()=>{
  const cases=[
    fixture({}, {utxos:()=>[row]}),
    fixture({}, {utxos:()=>[{...row,value:9999},row2]}),
    fixture({}, {utxos:()=>[row,row]}),
    fixture({}, {tip:()=>block}),
    fixture({gettxout:()=>null}),
    fixture({getblockhash:()=>tip}),
    fixture({getblockchaininfo:()=>({...info,chain:'main'})})
  ];
  for(const f of cases)await assert.rejects(()=>adapter(f).discover(address));
});
test('changes in index or node sequence reject a snapshot',async()=>{
  let sequence=0;
  await assert.rejects(()=>adapter(fixture({getrawmempool:()=>({txids:[pending],mempool_sequence:++sequence})})).discover(address),/changed/);
  let n=0;await assert.rejects(()=>adapter(fixture({}, {utxos:()=>++n===1?[row,row2]:[row]})).discover(address));
});
test('pruned fallback exposes only confirmed txid; raw data verified and wrong parent rejected',async()=>{
  let ids=[];const f=fixture({getrawtransaction:x=>{if(x===id)throw Error('pruned');return 'bb';}},{raw:x=>{ids.push(x);return 'aa';}});
  const s=await adapter(f).discover(address);assert.equal(s.utxos.length,2);assert.deepEqual(ids,[id]);
  f.index.raw=()=> 'bb';await assert.rejects(()=>adapter(f).discover(address),/Raw parent ID mismatch/);
});
test('index must be explicitly trusted; consistent omission caveat is visible, never claim independent completeness',async()=>{
  const f=fixture();assert.throws(()=>createIndexedDiscovery({rpc:f.rpc,index:f.index,network:'regtest'}));
  const emptyStats={address,chain_stats:{funded_txo_count:0,spent_txo_count:0,funded_txo_sum:0,spent_txo_sum:0,tx_count:0},
    mempool_stats:{funded_txo_count:0,spent_txo_count:0,funded_txo_sum:0,spent_txo_sum:0,tx_count:0}};
  // Deliberately demonstrate the trust boundary: an internally consistent
  // but dishonest index can claim zero; Core cannot verify an omitted row.
  const s=await adapter(fixture({}, {utxos:()=>[],stats:()=>emptyStats})).discover(address);
  assert.equal(s.utxos.length,0);assert.equal(s.completenessSource,'operator-approved-index');
});
