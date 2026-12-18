import test from 'node:test';
import assert from 'node:assert/strict';
import {createCoreDiscovery,preflightSignedTransaction} from '../src/core-discovery.mjs';
const id1='11'.repeat(32),id2='22'.repeat(32),id3='33'.repeat(32);
const hash='aa'.repeat(32),script='a914'+'bc'.repeat(20)+'87',address='2SyntheticOnlyAddress';
const info={chain:'regtest',initialblockdownload:false,blocks:123,headers:123,
  bestblockhash:hash,mediantime:1893456010};
const confirmed={txid:id1,vout:0,scriptPubKey:script,height:120,amount:0.0001};
const raw1='ab',raw2='cd',raw3='ef';
const parent=(id,value)=>({txid:id,vin:[{txid:'0f'.repeat(32)}],
  vout:[{n:0,value,scriptPubKey:{hex:script}}]});
function fixture(overrides={}){
  const calls=[];
  const rpc=async(method,...args)=>{
    calls.push([method,...args]);
    if(overrides[method])return overrides[method](...args);
    switch(method){
      case 'validateaddress':return {isvalid:true,address,scriptPubKey:script};
      case 'getblockchaininfo':return info;
      case 'getrawmempool':return {txids:[id2],mempool_sequence:1};
      case 'scantxoutset':return {success:true,bestblock:hash,height:123,
        unspents:[confirmed],total_amount:0.0001};
      case 'getblockhash':return 'bb'.repeat(32);
      case 'getrawtransaction':return args[0]===id1?raw1:args[0]===id2?raw2:raw3;
      case 'decoderawtransaction':return args[0]===raw1?parent(id1,0.0001):args[0]===raw2?parent(id2,0.0002):parent(id3,0.0003);
      case 'gettxout':return {bestblock:hash,confirmations:args[0]===id1?4:0,
        value:args[0]===id1?0.0001:0.0002,scriptPubKey:{hex:script},coinbase:false};
      case 'testmempoolaccept':return [{txid:id3,allowed:true,fees:{base:0.000002}}];
      default:throw Error('Unexpected RPC');
    }
  };
  return {rpc,calls};
}
test('authoritative confirmed and pending discovery with scan, exact status and stable mempool anchor',async()=>{
  const {rpc,calls}=fixture();
  const s=await createCoreDiscovery({rpc,network:'regtest'}).discover(address);
  assert.deepEqual(s.utxos.map(x=>[x.txid,x.value,x.confirmations,x.confirmed]),[[id1,10000,4,true],[id2,20000,0,false]]);
  assert.equal(s.complete,true);assert.equal(s.fresh,true);assert.equal(s.tip.hash,hash);
  assert.ok(calls.some(x=>x[0]==='scantxoutset'&&x[2][0]==='raw('+script+')'));
  assert.ok(calls.some(x=>x[0]==='getrawtransaction'&&x[1]===id1&&x.length===4));
});
test('pruned raw parent fallback receives only txid; mismatched raw is rejected',async()=>{
  const {rpc}=fixture({getrawtransaction:(id)=>{if(id===id1)throw Error('Pruned');return raw2;}});
  let received=[];
  const s=await createCoreDiscovery({rpc,network:'regtest',rawParentFallback:async(...args)=>{received=args;return raw1;}}).discover(address);
  assert.deepEqual(received,[id1]);assert.equal(s.utxos.length,2);
  await assert.rejects(createCoreDiscovery({rpc,network:'regtest',rawParentFallback:async()=>raw3}).discover(address),/transaction ID mismatch/);
});
test('confirmed UTXO already spent in mempool does not enter release; chain-only proof required',async()=>{
  const {rpc}=fixture({gettxout:(id,_v,include)=>id===id1&&include?null:{bestblock:hash,
    confirmations:id===id1?4:0,value:id===id1?0.0001:0.0002,scriptPubKey:{hex:script},coinbase:false}});
  const s=await createCoreDiscovery({rpc,network:'regtest'}).discover(address);
  assert.deepEqual(s.utxos.map(x=>x.txid),[id2]);
  const broken=fixture({gettxout:()=>null});
  await assert.rejects(createCoreDiscovery({rpc:broken.rpc,network:'regtest'}).discover(address),/disappeared/);
});
test('wrong network, unsynced node, partial scan, fake amounts or excessive mempool fail closed',async()=>{
  for(const overrides of [
    {getblockchaininfo:()=>({...info,chain:'main'})},
    {getblockchaininfo:()=>({...info,initialblockdownload:true})},
    {getblockchaininfo:()=>({...info,headers:124})},
    {scantxoutset:()=>({success:false})},
    {scantxoutset:()=>({success:true,bestblock:hash,height:123,unspents:[confirmed],total_amount:0.0002})},
    {gettxout:()=>({bestblock:hash,confirmations:4,value:0.0009,scriptPubKey:{hex:script},coinbase:false})},
    {getrawmempool:()=>({txids:[id1,id2,id3],mempool_sequence:4})}
  ]){
    const {rpc}=fixture(overrides);
    await assert.rejects(createCoreDiscovery({rpc,network:'regtest',maxMempoolTransactions:2}).discover(address));
  }
});
test('changed block or mempool sequence invalidates complete snapshot',async()=>{
  let n=0;
  const {rpc}=fixture({getrawmempool:()=>({txids:[id2],mempool_sequence:++n})});
  await assert.rejects(createCoreDiscovery({rpc,network:'regtest'}).discover(address),/changed/);
  n=0;
  const f=fixture({getblockchaininfo:()=>({...info,bestblockhash:++n===1?hash:'bb'.repeat(32)})});
  await assert.rejects(createCoreDiscovery({rpc:f.rpc,network:'regtest'}).discover(address),/changed/);
});
test('empty address returns complete zero only after both scans succeed',async()=>{
  const {rpc}=fixture({getrawmempool:()=>({txids:[],mempool_sequence:1}),
    scantxoutset:()=>({success:true,bestblock:hash,height:123,unspents:[],total_amount:0})});
  const s=await createCoreDiscovery({rpc,network:'regtest'}).discover(address);
  assert.deepEqual(s.utxos,[]);
});
test('preflight validates transaction ID and never calls sendrawtransaction',async()=>{
  const {rpc,calls}=fixture();
  const ok=await preflightSignedTransaction({rpc,network:'regtest',hex:raw3,expectedTxid:id3});
  assert.deepEqual(ok,{allowed:true,txid:id3,feeSats:200});
  assert.ok(!calls.some(x=>x[0]==='sendrawtransaction'));
  await assert.rejects(preflightSignedTransaction({rpc,network:'regtest',hex:raw1,expectedTxid:id3}),/ID mismatch/);
  const reject=fixture({testmempoolaccept:()=>[{txid:id3,allowed:false,'reject-reason':'non-final'}]});
  const blocked=await preflightSignedTransaction({rpc:reject.rpc,network:'regtest',hex:raw3,expectedTxid:id3});
  assert.equal(blocked.allowed,false);
});
test('zero-value consensus-valid output is discovered (not silently dropped or fatal)',async()=>{
  const {rpc}=fixture({
    getrawmempool:()=>({txids:[],mempool_sequence:1}),
    scantxoutset:()=>({success:true,bestblock:hash,height:123,unspents:[{...confirmed,amount:0}],total_amount:0}),
    decoderawtransaction:()=>parent(id1,0),
    gettxout:()=>({bestblock:hash,confirmations:4,value:0,scriptPubKey:{hex:script},coinbase:false})
  });
  const s=await createCoreDiscovery({rpc,network:'regtest'}).discover(address);assert.equal(s.utxos[0].value,0);
});
