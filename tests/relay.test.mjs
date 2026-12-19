import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegtestRelay,executePublic,validatePublicRequest} from '../server/relay.mjs';
import {createNodeClient} from '../web/node-client.mjs';
import {RETAIL_BASELINE} from '../server/retail-baseline.mjs';
globalThis.window=globalThis;await import('../src/contract-engine.mjs');
const txid='11'.repeat(32),hex='010203',feeSats=1000;
const info={chain:'regtest',initialblockdownload:false,blocks:101,headers:101,mediantime:1800000000,bestblockhash:'22'.repeat(32)};
const publicTx={hex,txid,feeSats};
function fakeRpc({chain='regtest',allowed=true,actualFee=0.00001,returned=txid}={}){
  const calls=[];return {calls,rpc:async(method,...args)=>{
    calls.push([method,...args]);
    switch(method){
      case 'getblockchaininfo':return {...info,chain};
      case 'decoderawtransaction':return {txid};
      case 'testmempoolaccept':return [{txid,allowed,fees:{base:actualFee}}];
      case 'sendrawtransaction':return returned;
      default:throw Error('Unexpected method');
    }
  }};
}
test('retail fee source pinned and canonical mainnet P2WPKH, not regtest fee',()=>{
  const b=globalThis.btcSigner;const a=RETAIL_BASELINE.mainnetFeeAddress;
  assert.equal(b.Address(b.NETWORK).decode(a).type,'wpkh');assert.equal(b.Address(b.NETWORK).encode(b.Address(b.NETWORK).decode(a)),a);
  assert.equal(RETAIL_BASELINE.setupFeeSats,1000);
  assert.throws(()=>b.Address({...b.TEST_NETWORK,bech32:'bcrt'}).decode(a));
});
test('reject extra fields, wrong format, fee cap, missing broadcast approval before RPC',()=>{
  for(const [op,body] of [['snapshot',{address:'bcrt1'+'a'.repeat(35),words:'SYNTHETIC PRIVATE SENTINEL'}],['tip',{story:'SYNTHETIC'}],
    ['broadcast',publicTx],['broadcast',{...publicTx,approved:false}],['preflight',{...publicTx,feeSats:1000001}],
    ['preflight',{...publicTx,hex:'aa','privateKey':'SYNTHETIC'}],['preflight',{...publicTx,hex:'abc'}],
    ['preflight',{...publicTx,txid:'bad'}],['snapshot',{address:'raw(evil)'}],['rpc',{method:'dumpwallet'}]])
    assert.throws(()=>validatePublicRequest(op,body));
});
test('preflight checks fee and never broadcasts; explicit submission re-preflights and caps fee/burn',async()=>{
  const {rpc,calls}=fakeRpc();
  assert.deepEqual(await executePublic({rpc,op:'preflight',data:publicTx}),{allowed:true,txid,feeSats});
  assert.ok(!calls.some(x=>x[0]==='sendrawtransaction'));
  assert.deepEqual(await executePublic({rpc,op:'broadcast',data:{...publicTx,approved:true}}),{accepted:true,txid});
  assert.equal(calls.filter(x=>x[0]==='testmempoolaccept').length,2);
  assert.deepEqual(calls.at(-1),['sendrawtransaction',hex,0.01,0]);
});
test('wrong network, rejected policy, mismatched fee stop submission',async()=>{
  for(const options of [{chain:'main'},{actualFee:0.00002}]){
    const {rpc,calls}=fakeRpc(options);
    await assert.rejects(()=>executePublic({rpc,op:'broadcast',data:{...publicTx,approved:true}}));
    assert.ok(!calls.some(x=>x[0]==='sendrawtransaction'));
  }
  const {rpc,calls}=fakeRpc({allowed:false});
  assert.deepEqual(await executePublic({rpc,op:'broadcast',data:{...publicTx,approved:true}}),{allowed:false,txid});
  assert.ok(!calls.some(x=>x[0]==='sendrawtransaction'));
});
test('HTTP relay exact origin/host, schema, no-store, no generic RPC endpoint or secret logging',async()=>{
  const {rpc,calls}=fakeRpc();
  const server=createRegtestRelay({rpc,minIntervalMs:0});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
  const post=(path,body,headers={})=>fetch(origin+path,{method:'POST',headers:{'content-type':'application/json',origin,...headers},body:JSON.stringify(body)});
  try{
    let res=await post('/api/tip',{}, {origin:'https://evil.invalid'});assert.equal(res.status,403);
    res=await post('/api/tip',{words:'SYNTHETIC PRIVATE SENTINEL'});assert.equal(res.status,400);
    assert.equal(calls.length,0);
    res=await post('/api/rpc',{method:'getwalletinfo'});assert.equal(res.status,404);
    res=await post('/api/tip',{});assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');
    assert.equal((await res.json()).network,'regtest');
    res=await fetch(origin+'/web/index.html');assert.equal(res.status,200);assert.match(res.headers.get('content-security-policy'),/connect-src 'self'/);
    assert.match(await res.text(),/data-connected="regtest"/);
    res=await fetch(origin+'/tests/fundraiser-connected.html');assert.equal(res.status,404);
  }finally{await new Promise(r=>server.close(r));}
});
test('browser client sends only whitelisted public fields, rejects bad receipt',async()=>{
  const requests=[];let invalid=false;
  const fetcher=async(url,opts)=>{requests.push([url,JSON.parse(opts.body),opts.credentials,opts.cache]);const data=url.endsWith('/snapshot')?{network:'regtest',fresh:true,complete:true}:url.endsWith('/tip')?{network:'regtest',medianTimePast:1800000000}:url.endsWith('/preflight')?{txid,feeSats,allowed:true}:{txid:invalid?'22'.repeat(32):txid,accepted:true};return new Response(JSON.stringify(data));};
  const client=createNodeClient({fetcher});
  await client.tip();await client.snapshot('bcrt1'+'a'.repeat(35));await client.preflight({...publicTx,words:'SYNTHETIC PRIVATE SENTINEL'});await client.broadcast({...publicTx,story:'SYNTHETIC CAMPAIGN SENTINEL'});
  assert.deepEqual(requests[0][1],{});assert.deepEqual(requests[1][1],{address:'bcrt1'+'a'.repeat(35)});
  assert.deepEqual(requests[2][1],publicTx);assert.deepEqual(requests[3][1],{...publicTx,approved:true});
  assert.ok(requests.every(x=>x[2]==='omit'&&x[3]==='no-store'));assert.ok(!JSON.stringify(requests).includes('SENTINEL'));
  invalid=true;await assert.rejects(()=>client.broadcast(publicTx));
});
test('provisional external snapshot cannot pass existing relay or browser gates; test injection forbidden normally',async()=>{
  const {rpc}=fakeRpc(),snapshot={network:'regtest',fresh:true,complete:false,completenessSource:'external-index-unverified',utxos:[]};
  const discovery={discover:async()=>snapshot};
  assert.throws(()=>createRegtestRelay({rpc,testDiscovery:discovery}),/Test-only/);
  await assert.rejects(()=>executePublic({rpc,discovery,op:'snapshot',data:{address:'bcrt1'+'a'.repeat(35)}}),/Incomplete/);
  const client=createNodeClient({fetcher:async()=>new Response(JSON.stringify(snapshot))});
  await assert.rejects(()=>client.snapshot('bcrt1'+'a'.repeat(35)),/Invalid snapshot/);
});

test('scoped release route requires explicit fixture opt-in, regtest, exact public schema and separate incomplete view',async()=>{
  const {rpc,calls}=fakeRpc();
  const address='2SyntheticIndexAddress';
  const snapshot={network:'regtest',fresh:true,complete:false,coverage:'verified-known-outputs',
    completenessSource:'external-index-unverified',publicIndexAgreement:true,coreVerifiedReturnedOutputs:true,address,utxos:[]};
  let result=snapshot;let lookups=0;
  const testReleaseDiscovery={discover:async(a)=>{assert.equal(a,address);lookups++;return result;}};
  assert.throws(()=>createRegtestRelay({rpc,testReleaseDiscovery}),/Test-only/);
  assert.throws(()=>createRegtestRelay({rpc,allowTestFixtures:'yes',testReleaseDiscovery}),/Test-only/);
  const defaultServer=createRegtestRelay({rpc,minIntervalMs:0});
  await new Promise(r=>defaultServer.listen(0,'127.0.0.1',r));
  const originOf=s=>'http://127.0.0.1:'+s.address().port;
  const post=(s,path,body,origin=originOf(s))=>fetch(originOf(s)+path,{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify(body)});
  try{
    assert.equal((await post(defaultServer,'/api/release-window',{address})).status,404);
    assert.doesNotMatch(await (await fetch(originOf(defaultServer)+'/web/index.html')).text(),/data-release-window/);
  }finally{await new Promise(r=>defaultServer.close(r));}
  const server=createRegtestRelay({rpc,allowTestFixtures:true,minIntervalMs:0,testReleaseDiscovery});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try{
    assert.match(await (await fetch(originOf(server)+'/web/index.html')).text(),/data-release-window="regtest"/);
    assert.equal((await post(server,'/api/release-window',{address},'https://evil.invalid')).status,403);
    assert.equal((await post(server,'/api/release-window',{address,words:'SYNTHETIC PRIVATE SENTINEL'})).status,400);
    assert.equal((await post(server,'/api/release-window',{address:'a'.repeat(600)})).status,400);
    assert.equal(lookups,0);
    const good=await post(server,'/api/release-window',{address});assert.equal(good.status,200);assert.equal(good.headers.get('cache-control'),'no-store');
    assert.deepEqual(await good.json(),snapshot);
    for(const bad of [{...snapshot,network:'mainnet'},{...snapshot,complete:true},{...snapshot,confirmedComplete:true},{...snapshot,address:'other'},{...snapshot,publicIndexAgreement:false},{...snapshot,utxos:Array(101).fill({})}]){
      result=bad;assert.equal((await post(server,'/api/release-window',{address})).status,503);
    }
    assert.ok(!calls.some(c=>c[0]==='sendrawtransaction'));
    const wrong=fakeRpc({chain:'main'});
    await assert.rejects(()=>executePublic({rpc:wrong.rpc,op:'release-window',data:{address},testReleaseDiscovery}),/non-regtest/);
    const normal={discover:async()=>({...snapshot,complete:true})};
    await assert.rejects(()=>executePublic({rpc,op:'snapshot',data:{address},discovery:normal}),/Incomplete/);
  }finally{await new Promise(r=>server.close(r));}
  result=snapshot;
  const sent=[];const client=createNodeClient({fetcher:async(url,opts)=>{sent.push([url,JSON.parse(opts.body)]);return new Response(JSON.stringify(result));}});
  assert.deepEqual(await client.releaseWindow(address),snapshot);
  assert.deepEqual(sent,[['../api/release-window',{address}]]);
  await assert.rejects(()=>client.snapshot(address),/Invalid snapshot/);
  for(const bad of [{...snapshot,network:'mainnet'},{...snapshot,complete:true},{...snapshot,coreVerifiedReturnedOutputs:false},{...snapshot,address:'different'}]){
    result=bad;await assert.rejects(()=>client.releaseWindow(address),/Invalid scoped/);
  }
});
