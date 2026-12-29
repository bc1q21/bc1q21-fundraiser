import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrivateRegtestScanFirst} from '../server/operator-scan-first-regtest.mjs';
const a='2SyntheticAddressA',b='2SyntheticAddressB',empty='2SyntheticAddressC',addresses=[a,b,empty];
const scripts={[a]:'a914'+'11'.repeat(20)+'87',[b]:'a914'+'22'.repeat(20)+'87',[empty]:'a914'+'33'.repeat(20)+'87'};
const tip='ab'.repeat(32),block='cd'.repeat(32),id='01'.repeat(32),other='02'.repeat(32);
const rows=[{txid:id,vout:0,scriptPubKey:scripts[a],amount:0.00011,height:100},
  {txid:id,vout:1,scriptPubKey:scripts[b],amount:0.00022,height:100},
  {txid:other,vout:0,scriptPubKey:scripts[a],amount:0.00033,height:101}];
const raw={[id]:'0101',[other]:'0202'};
function fixture({transform,pruned=false,primaryDown=false,bothDown=false,badRaw=false}={}){
  const calls=[],requests=[];
  const rpc=async(method,...args)=>{
    calls.push([method,...args]);let r;
    switch(method){
      case 'getblockchaininfo':r={chain:'regtest',initialblockdownload:false,blocks:101,headers:101,mediantime:1800000000,bestblockhash:tip};break;
      case 'validateaddress':r={isvalid:true,address:args[0],scriptPubKey:scripts[args[0]]};break;
      case 'scantxoutset':r=args[0]==='status'?null:{success:true,bestblock:tip,height:101,unspents:structuredClone(rows),total_amount:0.00066};break;
      case 'getblockhash':r=block;break;
      case 'getrawtransaction':if(pruned)throw Error('Pruned parent');r=raw[args[0]];break;
      case 'decoderawtransaction':{
        const key=Object.keys(raw).find(k=>raw[k]===args[0]);
        r={txid:key,vin:[{txid:'99'.repeat(32)}],vout:rows.filter(u=>u.txid===key).map(u=>({n:u.vout,value:u.amount,scriptPubKey:{hex:u.scriptPubKey}}))};break;
      }
      case 'gettxout':{
        const u=rows.find(x=>x.txid===args[0]&&x.vout===args[1]);assert.equal(args[2],true);
        r={bestblock:tip,confirmations:102-u.height,value:u.amount,scriptPubKey:{hex:u.scriptPubKey},coinbase:false};break;
      }
      default:throw Error('Unexpected RPC '+method);
    }
    return transform?transform(method,args,r,calls):r;
  };
  const fetcher=async(url,opts)=>{
    const u=new URL(url);requests.push(u);
    assert.ok(['mempool.space','blockstream.info'].includes(u.hostname));
    assert.match(u.pathname,/^\/api\/tx\/[0-9a-f]{64}\/hex$/);assert.equal(u.search,'');
    assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');assert.equal(opts.body,undefined);
    if(bothDown||(primaryDown&&u.hostname==='mempool.space'))return new Response('',{status:429});
    return new Response(badRaw?'deadbeef':raw[u.pathname.split('/')[3]],{headers:{'content-type':'text/plain'}});
  };
  return {rpc,fetcher,calls,requests};
}
const make=(f,opts={})=>createPrivateRegtestScanFirst({network:'regtest',rpc:f.rpc,operatorApprovedScan:true,fetcher:f.fetcher,...opts});
test('one confirmed chainstate scan discovers every matching output for multiple addresses, no external enumeration',async()=>{
  const f=fixture();const snapshots=await make(f).discoverBatch(addresses);
  assert.deepEqual(snapshots.map(s=>s.address),addresses);
  assert.deepEqual(snapshots.map(s=>s.utxos.reduce((n,r)=>n+r.value,0)),[44000,22000,0]);
  assert.ok(snapshots.every(s=>s.confirmedComplete===true&&s.complete===false&&s.pendingCoverage==='not-checked'&&s.coverage==='confirmed-only'));
  assert.deepEqual(f.calls.filter(c=>c[0]==='scantxoutset'),[['scantxoutset','status'],['scantxoutset','start',addresses.map(x=>'raw('+scripts[x]+')')]]);
  assert.equal(f.calls.filter(c=>c[0]==='getrawtransaction').length,2);
  assert.equal(f.calls.filter(c=>c[0]==='gettxout').length,3);
  assert.equal(f.requests.length,0);assert.ok(!f.calls.some(c=>c[0]==='getrawmempool'||c[0]==='sendrawtransaction'));
});
test('pruned history obtains only known raw txids, uses backup on outage, never reports an incomplete confirmed result',async()=>{
  const f=fixture({pruned:true,primaryDown:true});
  const snaps=await make(f,{operatorApprovedRawFallback:true}).discoverBatch(addresses);
  assert.equal(snaps[0].utxos.length,2);assert.equal(snaps[1].utxos.length,1);
  assert.equal(f.requests.length,4);
  assert.ok(f.requests.every(u=>!u.pathname.includes('/address/')));
  await assert.rejects(()=>make(fixture({pruned:true}),{}).discoverBatch(addresses),/parent unavailable/);
  await assert.rejects(()=>make(fixture({pruned:true,bothDown:true}),{operatorApprovedRawFallback:true}).discoverBatch(addresses),/parent unavailable/);
  await assert.rejects(()=>make(fixture({pruned:true,badRaw:true}),{operatorApprovedRawFallback:true}).discoverBatch(addresses),/ID mismatch/);
  await assert.rejects(()=>make(fixture({pruned:true,primaryDown:true}),{operatorApprovedRawFallback:true,maxFallbackRequests:1}).discoverBatch(addresses),/budget/);
});
test('malformed, wrong-network, duplicate, busy and oversized scan requests fail closed',async()=>{
  assert.throws(()=>make(fixture(),{network:'mainnet'}),/regtest/);
  assert.throws(()=>make(fixture(),{operatorApprovedScan:false}),/approval|regtest/);
  assert.throws(()=>make(fixture(),{operatorApprovedRawFallback:true,fetcher:undefined}),/regtest/);
  const f=fixture(),d=make(f);
  for(const bad of [[],[a,a],['raw(evil)'],Array(9).fill(a),[{address:a,words:'SYNTHETIC'}]])await assert.rejects(()=>d.discoverBatch(bad),/Invalid address batch/);
  assert.equal(f.calls.length,0);
  const main=fixture({transform:(m,args,r)=>m==='getblockchaininfo'?{...r,chain:'main'}:r});
  await assert.rejects(()=>make(main).discoverBatch(addresses),/wrong network/);
  assert.deepEqual(main.calls.map(x=>x[0]),['getblockchaininfo']);
  const busy=fixture({transform:(m,args,r)=>m==='scantxoutset'&&args[0]==='status'?{progress:12}:r});
  await assert.rejects(()=>make(busy).discoverBatch(addresses),/Another scan/);
  assert.ok(!busy.calls.some(c=>c[1]==='start'||c[1]==='abort'));
  await assert.rejects(()=>make(fixture(),{maxUtxos:2}).discoverBatch(addresses),/oversized/);
  await assert.rejects(()=>make(fixture(),{maxParents:1}).discoverBatch(addresses),/count/);
  const running=d.discoverBatch(addresses);await assert.rejects(()=>d.discoverBatch(addresses),/progress/);await running;
});
test('wrong anchors, duplicate/malformed outpoints, value/coinbase mismatches, pending spends or changed tip never yield a snapshot',async()=>{
  const corruptions=[
    (m,args,r)=>m==='scantxoutset'&&args[0]==='start'?{...r,total_amount:0.001}:r,
    (m,args,r)=>m==='scantxoutset'&&args[0]==='start'?{...r,success:false}:r,
    (m,args,r)=>m==='scantxoutset'&&args[0]==='start'?{...r,bestblock:block}:r,
    (m,args,r)=>m==='scantxoutset'&&args[0]==='start'?{...r,unspents:[r.unspents[0],r.unspents[0]]}:r,
    (m,args,r)=>m==='scantxoutset'&&args[0]==='start'?{...r,unspents:[{...r.unspents[0],scriptPubKey:'00'}]}:r,
    (m,args,r)=>m==='gettxout'?null:r,
    (m,args,r)=>m==='gettxout'?{...r,value:0.001}:r,
    (m,args,r)=>m==='gettxout'?{...r,coinbase:true}:r,
    (m,args,r,calls)=>m==='getblockchaininfo'&&calls.filter(c=>c[0]===m).length===3?{...r,bestblockhash:block}:r
  ];
  for(const transform of corruptions){
    const f=fixture({transform});
    await assert.rejects(()=>make(f).discoverBatch(addresses));
    assert.ok(!f.calls.some(c=>c[0]==='sendrawtransaction'||c[1]==='abort'));
  }
});
test('oversized raw data and exceeded time budgets stop without aborting another node operation',async()=>{
  const oversized=fixture({transform:(m,args,r)=>m==='getrawtransaction'?'ab'.repeat(1025):r});
  await assert.rejects(()=>make(oversized,{maxRawBytes:1024}).discoverBatch(addresses),/raw parent budget/i);
  const delay=async r=>{await new Promise(resolve=>setTimeout(resolve,130));return r;};
  const scan=fixture({transform:(m,args,r)=>m==='scantxoutset'&&args[0]==='start'?delay(r):r});
  await assert.rejects(()=>make(scan,{maxScanMs:100}).discoverBatch(addresses),/Scan exceeded/);
  const verification=fixture({transform:(m,args,r)=>m==='getrawtransaction'?delay(r):r});
  await assert.rejects(()=>make(verification,{maxVerificationMs:100}).discoverBatch(addresses),/deadline/);
  for(const f of [oversized,scan,verification])assert.ok(!f.calls.some(c=>c[1]==='abort'||c[0]==='sendrawtransaction'));
});
