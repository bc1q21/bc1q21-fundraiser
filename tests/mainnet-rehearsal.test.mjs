import test from 'node:test';
import assert from 'node:assert/strict';
import {createMainnetSimulationFixture} from './mainnet-simulation-fixture.mjs';
import {createMainnetSubmissionRehearsal} from '../server/mainnet-submission-rehearsal.mjs';
import {createMainnetRehearsalRelay} from '../server/mainnet-rehearsal-relay.mjs';
import {createNodeClient} from '../web/node-client.mjs';
import {campaignData,publicMaterial,shareText} from '../web/materials.mjs';
import {verifyExactMainnetFundingReceipt} from '../web/mainnet-workflow.mjs';
import {createContract,fundingAddress,reviewCorroboratedMainnetInitialFunding,signCorroboratedMainnetInitialFunding,reviewCorroboratedMainnetRelease,signCorroboratedMainnetRelease} from '../src/contract-engine.mjs';
const b=globalThis.btcSigner;
const date=new Date(Date.now()+86400000).toISOString().slice(0,10);
const {contract,recovery}=createContract({date,network:'mainnet',medianTimePast:Math.floor(Date.now()/1000)-60});
const destination=b.p2wpkh(b.hex.decode(contract.publicKey),b.NETWORK).address;
const body=tx=>({hex:tx.hex,txid:tx.txid,feeSats:tx.feeSats});
const opts={feeRate:2,maxTotalFeeSats:10000};
function service(f,extra={}){
  return createMainnetSubmissionRehearsal({network:'mainnet',operatorApproved:true,rehearsalOnly:true,
    simulatedRpc:f.rpc,simulatedFetch:f.fetcher,enabled:f.enabled,wallClock:f.wallClock,maxLookups:10,maxOther:40,...extra});
}
async function prepare(f,c){
  const r=await c.execute('funding-window',{address:fundingAddress(recovery)});
  assert.equal(r.status,200,JSON.stringify(r.body));
  const approvedReview=reviewCorroboratedMainnetInitialFunding({recovery,snapshot:r.body,contributionSats:10000,...opts});
  return signCorroboratedMainnetInitialFunding({recovery,snapshot:r.body,approvedReview,acknowledgeIncompleteCoverage:true});
}
test('synthetic mainnet complete lifecycle: exact local funding, confirmed receipt, maturity, three inputs, one fee',async()=>{
  const f=createMainnetSimulationFixture(),c=service(f),tx=await prepare(f,c);
  assert.equal((await c.execute('broadcast',{...body(tx),approved:true})).status,503);
  assert.equal(f.submitted.length,0);
  assert.equal((await c.execute('preflight',body(tx))).status,200);
  assert.equal((await c.execute('broadcast',{...body(tx),approved:true})).status,200);
  assert.equal(f.submitted.length,1);
  assert.equal((await c.execute('receipt',{txid:tx.txid})).status,503);
  f.confirm();
  const receipt=(await c.execute('receipt',{txid:tx.txid})).body;
  assert.equal(verifyExactMainnetFundingReceipt({recovery,signed:tx,snapshot:receipt,contribution:10000}).setupFeeSats,1000);
  const review=snapshot=>reviewCorroboratedMainnetRelease({contract,snapshot,destination,...opts});
  const early=await c.execute('release-window',{address:contract.address});assert.equal(early.status,200);
  assert.equal(review(early.body).mature,false);
  f.mature(contract.address,date);
  const r=await c.execute('release-window',{address:contract.address});assert.equal(r.status,200);
  const approvedReview=review(r.body),claim=signCorroboratedMainnetRelease({recovery,snapshot:r.body,approvedReview,acknowledgeIncompleteCoverage:true});
  assert.equal(claim.inputSats,60000);assert.equal(claim.outputSats+claim.feeSats,60000);
  assert.equal((await c.execute('preflight',body(claim))).status,200);
  assert.equal((await c.execute('broadcast',{...body(claim),approved:true})).status,200);
  assert.equal(f.submitted.length,2);f.confirm();
  const out=await f.output(claim.txid,0);assert.equal(Math.round(out.value*1e8),claim.outputSats);
  assert.equal((await c.execute('release-window',{address:contract.address})).body.utxos.length,0);
});
test('approval binds exact bytes, fee, tip and expiry, rejects changed preflight and explicit retry',async()=>{
  for(const kind of ['fee','bytes','tip','expired','stop','deny']){
    const f=createMainnetSimulationFixture();let t=1000;const c=service(f,{now:()=>t,preflightTtlMs:1000});
    const tx=await prepare(f,c),p=body(tx);assert.equal((await c.execute('preflight',p)).status,200);
    let sent={...p,approved:true};
    if(kind==='fee')sent.feeSats++;
    if(kind==='bytes')sent.hex=sent.hex.slice(0,-2)+'01';
    if(kind==='tip')f.mature(contract.address,date);
    if(kind==='expired')t+=1001;
    if(kind==='stop')f.stop();
    if(kind==='deny')f.deny();
    assert.notEqual((await c.execute('broadcast',sent)).status,200,kind);
    assert.equal(f.submitted.length,0,kind);
    assert.notEqual((await c.execute('broadcast',{...p,approved:true})).status,200,kind);
  }
});
test('uncertain simulated submission consumes approval, locks further writes, receipt remains usable',async()=>{
  const f=createMainnetSimulationFixture(),c=service(f),tx=await prepare(f,c),p=body(tx);
  assert.equal((await c.execute('preflight',p)).status,200);f.uncertain();
  const result=await c.execute('broadcast',{...p,approved:true});
  assert.equal(result.body.outcome,'uncertain');assert.equal(f.submitted.length,1);
  assert.equal((await c.execute('preflight',p)).body.outcome,'uncertain');
  assert.equal((await c.execute('broadcast',{...p,approved:true})).body.outcome,'uncertain');assert.equal(f.submitted.length,1);
  f.confirm();assert.equal((await c.execute('receipt',{txid:tx.txid})).status,200);
});
test('fixture-only relay: exact paths, origin, body, marker and no generic RPC or production activation',async()=>{
  const f=createMainnetSimulationFixture(),c=service(f);
  assert.throws(()=>service(f,{rehearsalOnly:false}));assert.throws(()=>service(f,{operatorApproved:false}));
  assert.throws(()=>createMainnetRehearsalRelay({candidate:c}));assert.throws(()=>createMainnetRehearsalRelay({fixtureOnly:true,candidate:{execute:()=>{}}}));
  const s=createMainnetRehearsalRelay({candidate:c,fixtureOnly:true});
  await new Promise(r=>s.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+s.address().port;
  try{
    const page=await fetch(origin+'/web/index.html');assert.match(await page.text(),/data-mainnet-rehearsal="fixture-only"/);
    const post=(path,data,o=origin)=>fetch(origin+'/api/'+path,{method:'POST',headers:{origin:o,'content-type':'application/json'},body:JSON.stringify(data)});
    assert.equal((await post('tip',{},'https://evil.invalid')).status,403);
    assert.equal((await post('tip',{words:'no secrets'})).status,400);
    assert.equal((await post('simulate-release-status',{txid:'0'.repeat(64)})).status,400);
    assert.equal((await post('getblockchaininfo',{})).status,404);
    assert.equal((await post('scan',{})).status,404);
    assert.equal((await post('tip',{})).status,200);
    assert.equal((await fetch(origin+'/server/mainnet-submission-rehearsal.mjs')).status,404);
    const client=createNodeClient({productionCandidate:true,mainnetRehearsal:true,fetcher:(path,init)=>fetch(new URL(path,origin+'/web/index.html'),{...init,headers:{...init.headers,origin}})});
    assert.equal((await client.tip()).network,'mainnet');
    assert.equal((await client.fundingWindow(fundingAddress(recovery))).coverage,'verified-known-outputs');
    await assert.rejects(()=>client.snapshot(contract.address));
    const wrong=createNodeClient({productionCandidate:true,mainnetRehearsal:true,fetcher:async()=>new Response(JSON.stringify({network:'mainnet',medianTimePast:1234567890}))});
    await assert.rejects(()=>wrong.tip(),/rehearsal/);
  }finally{s.closeAllConnections();await new Promise(r=>s.close(r));}
});
test('mainnet-shaped fixture poster contains no real funding address, payment URI or live explorer',()=>{
  const campaign=campaignData({title:'Synthetic test',beneficiary:'Synthetic',story:'Synthetic',date,target:''});
  const m=publicMaterial(campaign,contract,{rehearsal:true});
  assert.equal(m.test,true);assert.equal(m.rehearsal,true);assert.ok(!shareText(m).includes(contract.address));
  assert.ok(m.funding.startsWith('https://example.invalid/'));assert.ok(m.tracking.startsWith('https://example.invalid/'));
  assert.match(shareText(m),/DO NOT DONATE REAL BITCOIN/);
});
