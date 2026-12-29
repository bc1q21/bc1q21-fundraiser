import test from 'node:test';
import assert from 'node:assert/strict';
import {MAINNET_SETUP_FEE_ADDRESS} from '../src/mainnet-policy.mjs';
import {RETAIL_BASELINE} from '../server/retail-baseline.mjs';
import {createMainnetReadOnlyCandidate} from '../server/mainnet-readonly-candidate.mjs';
globalThis.window=globalThis;
const e=await import('../src/contract-engine.mjs');
const w=await import('../web/mainnet-workflow.mjs');
const b=globalThis.btcSigner;
const now=Math.floor(Date.now()/1000),tip='aa'.repeat(32),block='bb'.repeat(32),height=101;
const {recovery,contract}=e.createContract({date:'2030-01-01',network:'mainnet',medianTimePast:now,nowMs:now*1000});
const matured=e.reconstructContract(recovery.words,'2020-01-01','mainnet'),matureRecovery={...matured,words:recovery.words};
const funding=e.fundingAddress(recovery);
const destination=b.p2wpkh(b.hex.decode(contract.publicKey),b.NETWORK).address;
const scriptOf=a=>b.hex.encode(b.OutScript.encode(b.Address(b.NETWORK).decode(a)));
function row(address,n,value){
  const tx=new b.Transaction();tx.addInput({txid:new Uint8Array(32).fill(n),index:n,sequence:0xfffffffd});
  tx.addOutput({script:b.hex.decode(scriptOf(address)),amount:BigInt(value)});
  return {txid:tx.id,vout:0,value,rawHex:tx.hex,confirmed:true,confirmations:2,coinbase:false,unspent:true};
}
const scoped=(address,utxos)=>({network:'mainnet',fresh:true,complete:false,coverage:'verified-known-outputs',
  completenessSource:'external-index-unverified',coreVerifiedReturnedOutputs:true,publicIndexAgreement:true,
  publicIndexes:['mempool.space','blockstream.info'],pendingCoverage:'not-verified',address,chainHeight:height,
  reportedOutputCount:utxos.length,reportedConfirmedCount:utxos.length,reportedPendingCount:0,
  unverifiedReportedConfirmedCount:0,windowLimit:25,tip:{hash:tip,medianTimePast:now},utxos});
const opts={feeRate:2,maxTotalFeeSats:5000};
test('mainnet-shaped setup: pinned one-time fee, exact change, independent backup and receipt; no network',()=>{
  assert.equal(MAINNET_SETUP_FEE_ADDRESS,RETAIL_BASELINE.mainnetFeeAddress);
  assert.deepEqual(w.recoverMainnetPaper({words:recovery.words,date:contract.date,address:contract.address}),recovery);
  assert.throws(()=>w.checkMainnetPrivatePackage({...recovery,network:'regtest'}));
  const snapshot=scoped(funding,[row(funding,1,30000)]);
  const params={recovery,snapshot,contributionSats:10000,...opts};
  const approvedReview=e.reviewCorroboratedMainnetInitialFunding(params);
  const sign=extra=>e.signCorroboratedMainnetInitialFunding({recovery,snapshot,approvedReview,acknowledgeIncompleteCoverage:true,...extra});
  assert.equal(approvedReview.coverage,'verified-known-outputs');assert.equal(approvedReview.setupFeeSats,1000);
  assert.throws(()=>e.reviewCorroboratedMainnetInitialFunding({...params,feeAddress:destination}));
  assert.throws(()=>sign({configuredFeeAddress:destination}));assert.throws(()=>sign({acknowledgeIncompleteCoverage:false}));
  assert.throws(()=>sign({snapshot:{...snapshot,tip:{...snapshot.tip,hash:block}}}));
  assert.throws(()=>e.reviewCorroboratedRegtestInitialFunding({...params,feeAddress:MAINNET_SETUP_FEE_ADDRESS}));
  assert.throws(()=>e.reviewInitialFunding({...params,feeAddress:MAINNET_SETUP_FEE_ADDRESS}));
  const signed=sign({}),tx=b.Transaction.fromRaw(b.hex.decode(signed.hex));
  assert.equal(tx.getOutput(0).amount,10000n);assert.equal(tx.getOutputAddress(1,b.NETWORK),MAINNET_SETUP_FEE_ADDRESS);
  assert.equal(tx.getOutput(1).amount,1000n);assert.equal(tx.getOutputAddress(2,b.NETWORK),funding);
  assert.equal(signed.inputSats,signed.outputSats+signed.feeSats);
  const receipt={network:'mainnet',coverage:'exact-confirmed-outpoint',txid:signed.txid,vout:0,confirmed:true,
    unspent:true,confirmations:1,value:10000,scriptPubKey:contract.scriptPubKey,chainHeight:height,tip:snapshot.tip};
  const verify=s=>w.verifyExactMainnetFundingReceipt({recovery,signed,snapshot:s,contribution:10000});
  assert.equal(verify(receipt).setupFeeSats,1000);
  for(const patch of [{network:'regtest'},{value:9999},{unspent:false},{confirmations:0},{scriptPubKey:matured.scriptPubKey}])assert.throws(()=>verify({...receipt,...patch}));
});
test('mainnet-shaped release: multiple independent parents, no additional service fee, repeated recovery; strict scope',()=>{
  const snapshot=scoped(matured.address,[row(matured.address,2,20000),row(matured.address,3,30000)]);
  const review=s=>e.reviewCorroboratedMainnetRelease({contract:matured,snapshot:s,destination,...opts});
  const approvedReview=review(snapshot);
  const sign=extra=>e.signCorroboratedMainnetRelease({recovery:matureRecovery,snapshot,approvedReview,acknowledgeIncompleteCoverage:true,...extra});
  assert.equal(approvedReview.confirmedSats,50000);assert.equal(approvedReview.completeness,'not-proven');
  assert.throws(()=>sign({acknowledgeIncompleteCoverage:false}));
  assert.throws(()=>sign({snapshot:{...snapshot,tip:{...snapshot.tip,hash:block}}}));
  assert.throws(()=>review({...snapshot,publicIndexAgreement:false}));assert.throws(()=>review({...snapshot,network:'regtest'}));
  assert.throws(()=>review({...snapshot,complete:true}));assert.throws(()=>review({...snapshot,utxos:snapshot.utxos.slice(0,1)}));
  assert.throws(()=>e.reviewCorroboratedRegtestRelease({contract:matured,snapshot,destination,...opts}));
  const tx=sign({}),raw=b.Transaction.fromRaw(b.hex.decode(tx.hex));
  assert.equal(raw.inputsLength,2);assert.equal(raw.outputsLength,1);assert.equal(raw.getOutputAddress(0,b.NETWORK),destination);
  assert.equal(tx.outputSats+tx.feeSats,50000);
  const later=scoped(matured.address,[row(matured.address,4,15000)]);
  assert.equal(sign({snapshot:later,approvedReview:review(later)}).inputSats,15000);
  const locked=scoped(contract.address,[row(contract.address,5,15000)]);
  const lockedReview=e.reviewCorroboratedMainnetRelease({contract,snapshot:locked,destination,...opts});
  assert.throws(()=>sign({recovery,snapshot:locked,approvedReview:lockedReview}),/mature/);
});
function fixture({address=matured.address,validated=true,disagree=false,enabled=()=>true}={}){
  const r=row(address,6,20000),raw=b.Transaction.fromRaw(b.hex.decode(r.rawHex)),script=scriptOf(address);
  const rows=[{txid:r.txid,vout:0,value:r.value,status:{confirmed:true,block_height:100,block_hash:block}}];
  const blank={funded_txo_count:0,spent_txo_count:0,funded_txo_sum:0,spent_txo_sum:0,tx_count:0};
  const stats={address,chain_stats:{...blank,funded_txo_count:1,funded_txo_sum:r.value,tx_count:1},mempool_stats:blank};
  const calls=[],requests=[];
  const rpc=async(method,...args)=>{calls.push(method);switch(method){
    case 'getblockchaininfo':return {chain:'main',initialblockdownload:false,headers:height,blocks:height,bestblockhash:tip,mediantime:now};
    case 'getchainstates':return {headers:height,chainstates:[{validated,blocks:height,bestblockhash:tip}]};
    case 'validateaddress':return {isvalid:true,address,scriptPubKey:script};
    case 'getblockhash':return block;
    case 'getrawtransaction':return r.rawHex;
    case 'decoderawtransaction':return {txid:raw.id,vin:[{txid:'11'.repeat(32)}],vout:[{n:0,value:r.value/1e8,scriptPubKey:{hex:script}}]};
    case 'gettxout':return {bestblock:tip,confirmations:2,value:r.value/1e8,scriptPubKey:{hex:script},coinbase:false};
    default:throw Error('Unexpected RPC');
  }};
  const fetcher=async(url,options)=>{
    const u=new URL(url);requests.push(u.hostname);
    assert.ok(['mempool.space','blockstream.info'].includes(u.hostname));assert.equal(options.credentials,'omit');
    if(u.pathname==='/api/blocks/tip/hash')return new Response(tip);
    const data=u.pathname.endsWith('/utxo')?(disagree&&u.hostname==='blockstream.info'?[]:rows):stats;
    return new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});
  };
  const options={network:'mainnet',operatorApproved:true,rpc,fetcher,enabled};
  return {options,calls,requests,r};
}
test('inactive read-only service: Core readiness, two bounded index lookups, exact receipt; never a write or generic RPC',async()=>{
  const f=fixture(),c=createMainnetReadOnlyCandidate(f.options);
  const out=await c.execute('release-window',{address:matured.address});
  assert.equal(out.status,200);assert.equal(out.body.utxos[0].value,20000);assert.equal(out.body.complete,false);
  assert.equal(out.body.coverage,'verified-known-outputs');
  assert.equal((await c.execute('receipt',{txid:f.r.txid})).body.coverage,'exact-confirmed-outpoint');
  assert.equal((await c.execute('broadcast',{})).status,404);assert.equal((await c.execute('preflight',{})).status,404);
  assert.equal((await c.execute('tip',{words:'never send'})).status,400);
  assert.equal((await c.execute('funding-window',{address:matured.address})).status,503);
  assert.equal((await c.execute('release-window',{address:matured.address})).status,429);
  assert.ok(!f.calls.some(m=>['sendrawtransaction','testmempoolaccept','scantxoutset','getrawmempool'].includes(m)));
  assert.ok(f.requests.includes('mempool.space')&&f.requests.includes('blockstream.info'));
  const fund=fixture({address:funding});assert.equal((await createMainnetReadOnlyCandidate(fund.options).execute('funding-window',{address:funding})).status,200);
});
test('owner gate, stop marker, unvalidated chainstate, provider mismatch all fail closed',async()=>{
  const f=fixture();assert.throws(()=>createMainnetReadOnlyCandidate({...f.options,operatorApproved:false}));
  assert.throws(()=>createMainnetReadOnlyCandidate({...f.options,network:'regtest'}));
  for(const bad of [fixture({validated:false}),fixture({disagree:true}),fixture({enabled:()=>false})]){
    assert.equal((await createMainnetReadOnlyCandidate(bad.options).execute('release-window',{address:matured.address})).status,503);
  }
});

test('fixed staging probe: positive public P2SH fixture, aggregate result only and no write/scan',async()=>{
  const {runFixedStageProbe,STAGE_CORE_BUDGET,STAGE_INDEX_BUDGET}=await import('../server/fixed-stage-probe.mjs');
  const {FIXTURE_ADDRESS}=await import('../tools/public-mainnet-fixture.mjs');
  const f=fixture({address:FIXTURE_ADDRESS});
  const out=await runFixedStageProbe({approved:true,...f.options});
  assert.deepEqual(Object.keys(out).sort(),['complete','coreCalls','elapsedMs','indexRequests','scope','totalSats','verifiedOutputs'].sort());
  assert.equal(out.scope,'fixed-public-fixture-only');assert.equal(out.verifiedOutputs,1);
  assert.equal(out.totalSats,20000);assert.equal(out.complete,false);
  assert.equal(out.coreCalls,f.calls.length);assert.equal(out.indexRequests,f.requests.length);
  assert.ok(out.coreCalls<=STAGE_CORE_BUDGET&&out.indexRequests<=STAGE_INDEX_BUDGET);
  assert.ok(!f.calls.some(m=>['sendrawtransaction','testmempoolaccept','scantxoutset','getrawmempool'].includes(m)));
});
test('fixed stage fails closed for no approval, stop, wrong address, unvalidated chain, index disagreement',async()=>{
  const {runFixedStageProbe}=await import('../server/fixed-stage-probe.mjs');
  const {FIXTURE_ADDRESS}=await import('../tools/public-mainnet-fixture.mjs');
  const f=fixture({address:FIXTURE_ADDRESS});
  await assert.rejects(()=>runFixedStageProbe({...f.options,approved:false}));
  assert.equal(f.calls.length,0);
  await assert.rejects(()=>runFixedStageProbe({...f.options,approved:true,enabled:()=>false}));
  assert.equal(f.calls.length,0);
  for(const bad of [fixture(),fixture({address:FIXTURE_ADDRESS,validated:false}),
    fixture({address:FIXTURE_ADDRESS,disagree:true})]){
    await assert.rejects(()=>runFixedStageProbe({approved:true,...bad.options}));
  }
});
test('fixed stage rejects wrong fixed script, mid-operation stop, and missing positive output',async()=>{
  const {runFixedStageProbe}=await import('../server/fixed-stage-probe.mjs');
  const {FIXTURE_ADDRESS}=await import('../tools/public-mainnet-fixture.mjs');
  const f=fixture({address:FIXTURE_ADDRESS});
  const badRpc=async(method,...params)=>{
    const r=await f.options.rpc(method,...params);
    return method==='validateaddress'?{...r,scriptPubKey:'a914'+'ff'.repeat(20)+'87'}:r;
  };
  await assert.rejects(()=>runFixedStageProbe({...f.options,approved:true,rpc:badRpc}));
  const stopped=fixture({address:FIXTURE_ADDRESS});
  await assert.rejects(()=>runFixedStageProbe({...stopped.options,approved:true,enabled:()=>stopped.calls.length<2}));
  assert.ok(stopped.calls.length<=2);
  const empty=fixture({address:FIXTURE_ADDRESS});
  const blank={funded_txo_count:0,spent_txo_count:0,funded_txo_sum:0,spent_txo_sum:0,tx_count:0};
  const fetcher=async(url,options)=>{
    const u=new URL(url);if(u.pathname.endsWith('/hash'))return empty.options.fetcher(url,options);
    return new Response(JSON.stringify(u.pathname.endsWith('/utxo')?[]:{address:FIXTURE_ADDRESS,chain_stats:blank,mempool_stats:blank}),{headers:{'content-type':'application/json'}});
  };
  await assert.rejects(()=>runFixedStageProbe({...empty.options,approved:true,fetcher}));
});
test('stage approval is exact, short-lived and rejects stale/extended/wrong-purpose policy',async()=>{
  const {verifyStageApproval,STAGE_APPROVAL}=await import('../server/fixed-stage-probe.mjs');
  const now=123456789,valid={schema:1,purpose:STAGE_APPROVAL,expiresMs:now+1000};
  assert.equal(verifyStageApproval(valid,now),valid.expiresMs);
  for(const bad of [null,{}, {...valid,schema:2},{...valid,purpose:'wrong'},
    {...valid,expiresMs:now},{...valid,expiresMs:now+300001},{...valid,extra:true}]){
    assert.throws(()=>verifyStageApproval(bad,now));
  }
});
test('review-only unit and guarded CLI do not expose a listener or automatic activation',async()=>{
  const {readFile}=await import('node:fs/promises');
  const {spawnSync}=await import('node:child_process');
  const unit=await readFile(new URL('../infrastructure/production-candidate/bc1q21-fundraiser-stage.service.review',import.meta.url),'utf8');
  for(const expected of ['Type=oneshot','User=bc1q21-fundraiser','ProtectSystem=strict','CPUQuota=25%',
    'MemoryMax=256M','TimeoutStartSec=70s','Restart=no','LoadCredential=core-reader:','LoadCredential=stage-approval:'])assert.ok(unit.includes(expected));
  assert.doesNotMatch(unit,/^\[Install\]|^WantedBy=|^ExecStartPre=|^ExecStartPost=|submitter|sendrawtransaction/m);
  const file=new URL('../tools/run-fixed-mainnet-stage.mjs',import.meta.url);
  const result=spawnSync(process.execPath,[file.pathname],{encoding:'utf8',timeout:3000});
  assert.equal(result.status,1);assert.match(result.stderr,/FIXED_READONLY_STAGE_UNAVAILABLE/);
});
