// Automated isolated Bitcoin Core regtest, never mainnet. No production RPC,
// no existing wallet, no credentials or real Bitcoin. No seed in logs/files.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {createCoreDiscovery,preflightSignedTransaction} from '../src/core-discovery.mjs';
import {createCorroboratedRegtestWindow} from '../server/corroborated-discovery.mjs';
import {createPrivateRegtestScanFirst} from '../server/operator-scan-first-regtest.mjs';
import {createMempoolFixture} from './mempool-fixture.mjs';
globalThis.window=globalThis;
const engine=await import('../src/contract-engine.mjs');
const btc=globalThis.btcSigner;
const daemon=process.env.BITCOIND||'bitcoind';
const cli=process.env.BITCOIN_CLI||'bitcoin-cli';
for(const tool of [daemon,cli]) {
  const check=spawnSync(tool,['--version'],{stdio:'ignore'});
  if(check.error||check.status!==0) throw Error('Bitcoin Core binaries missing; install verified bitcoind and bitcoin-cli');
}
const port=await new Promise((resolve,reject)=>{
  const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{
    const p=s.address().port;s.close(()=>resolve(p));
  });
});
const datadir=mkdtempSync(join(tmpdir(),'fundraiser-regtest-'));
const base=['-regtest','-datadir='+datadir,'-rpcport='+port];
let started=false;
function rpc(method,...args) {
  let out;
  try {out=execFileSync(cli,[...base,'-stdin',method],
    {input:args.map(x=>typeof x==='string'?x:JSON.stringify(x)).join('\n')+(args.length?'\n':''),
    encoding:'utf8',timeout:60000,maxBuffer:20*1024*1024,stdio:['pipe','pipe','pipe']}).trim();}
  catch(e){throw Error('Regtest RPC failed: '+method+' '+String(e.stderr||'').slice(0,300));}
  if(!out) return null;
  try{return JSON.parse(out);}catch(_){return out;}
}
function walletOf(name,method,...args) {
  const out=execFileSync(cli,[...base,'-rpcwallet='+name,method,
    ...args.map(x=>typeof x==='string'?x:JSON.stringify(x))],{encoding:'utf8',timeout:60000,stdio:['ignore','pipe','pipe']}).trim();
  if(!out)return null;try{return JSON.parse(out);}catch(_){return out;}
}
function wallet(method,...args){return walletOf('synthetic-funder',method,...args);}
function sats(n) {
  const v=Math.round(Number(n)*1e8);assert.ok(Number.isSafeInteger(v)&&v>=0);return v;
}
function send(address,n){return wallet('sendtoaddress',address,(n/1e8).toFixed(8));}
function stamp(){const tip=rpc('getblockchaininfo');assert.equal(tip.chain,'regtest');return {hash:tip.bestblockhash,medianTimePast:tip.mediantime};}
const discovery=createCoreDiscovery({rpc,network:'regtest'});
function snapshot(address){return discovery.discover(address);}
let miner;
function mine(n){rpc('generatetoaddress',n,miner);}
// Core learns confirmed parent txids via txindex. In regtest indexing is
// asynchronous, so wait until its indexed height reaches the current tip.
async function syncIndex(){
  for(let attempt=0;attempt<100;attempt++){
    const info=rpc('getindexinfo').txindex;
    if(info?.synced&&info.best_block_height===rpc('getblockcount'))return;
    await new Promise(r=>setTimeout(r,100));
  }
  throw Error('Regtest txindex did not catch up');
}
function accepted(tx){const [r]=rpc('testmempoolaccept',[tx.hex]);assert.equal(r.allowed,true,JSON.stringify(r));assert.equal(r.txid,tx.txid);return r;}
function broadcast(tx){accepted(tx);assert.equal(rpc('sendrawtransaction',tx.hex),tx.txid);}
try {
  execFileSync(daemon,[...base,'-daemonwait','-server=1','-txindex=1','-listen=0','-connect=0',
    '-dnsseed=0','-discover=0','-rpcbind=127.0.0.1','-fallbackfee=0.00002',
    '-persistmempool=0'],{timeout:60000,stdio:['ignore','pipe','pipe']});
  started=true;
  assert.equal(rpc('getblockchaininfo').chain,'regtest');
  rpc('createwallet','synthetic-funder');
  rpc('createwallet','synthetic-recipients');
  miner=wallet('getnewaddress','','bech32');
  // Separate wallet: donor coin selection must never consume beneficiary
  // or service fee outputs. This makes the balance assertions repeatable.
  const recipient=walletOf('synthetic-recipients','getnewaddress','','bech32');
  const feeAddress=walletOf('synthetic-recipients','getnewaddress','','bech32');
  const date='2030-01-01';
  const maturity=Date.parse(date+'T00:00:00Z')/1000;
  rpc('setmocktime',maturity-86400);
  mine(101);await syncIndex();
  const {contract,recovery}=engine.createContract({date,network:'regtest',
    medianTimePast:stamp().medianTimePast,nowMs:(maturity-86400)*1000});
  assert.equal(rpc('validateaddress',contract.address).isvalid,true);
  assert.equal(rpc('validateaddress',contract.address).scriptPubKey,contract.scriptPubKey);
  const funding=engine.fundingAddress(recovery);
  send(funding,30000);mine(1);await syncIndex();
  const firstSnapshot=await snapshot(funding);
  const approved=engine.reviewInitialFunding({recovery,snapshot:firstSnapshot,
    feeAddress,contributionSats:10000,feeRate:2,maxTotalFeeSats:5000});
  const initial=engine.signReviewedInitialFunding({recovery,snapshot:await snapshot(funding),
    approvedReview:approved,configuredFeeAddress:feeAddress});
  assert.equal(initial.setupFeeSats,1000);assert.equal(initial.contractSats,10000);
  broadcast(initial);mine(1);await syncIndex();
  assert.equal((await snapshot(contract.address)).utxos.reduce((n,r)=>n+r.value,0),10000);
  assert.equal((await snapshot(feeAddress)).utxos.reduce((n,r)=>n+r.value,0),1000);
  console.log('PASS initial locally signed funding, one fee, exact contract contribution');
  // Restore temporary funding change from the private backup BEFORE the
  // CLTV date. The contract and service fee outputs must remain untouched.
  const changeRecipient=walletOf('synthetic-recipients','getnewaddress','','bech32');
  const changeRecovery=JSON.parse(JSON.stringify(recovery));
  const changeSnap=await snapshot(funding);
  assert.equal(changeSnap.utxos.reduce((n,r)=>n+r.value,0),initial.changeSats);
  assert.ok(changeSnap.tip.medianTimePast<maturity);
  const changeApproved=engine.reviewFundingChange({recovery:changeRecovery,snapshot:changeSnap,
    destination:changeRecipient,feeRate:2,maxTotalFeeSats:5000});
  const changeTx=engine.signReviewedFundingChange({recovery:changeRecovery,snapshot:await snapshot(funding),approvedReview:changeApproved});
  assert.equal(changeTx.inputSats,initial.changeSats);assert.equal(changeTx.setupFeeSats,0);
  const changePreflight=await preflightSignedTransaction({rpc,network:'regtest',hex:changeTx.hex,expectedTxid:changeTx.txid});
  assert.equal(changePreflight.allowed,true);assert.equal(changePreflight.feeSats,changeTx.feeSats);
  broadcast(changeTx);mine(1);await syncIndex();
  assert.equal((await snapshot(funding)).utxos.length,0);
  assert.equal((await snapshot(changeRecipient)).utxos.reduce((n,r)=>n+r.value,0),changeTx.outputSats);
  assert.equal((await snapshot(contract.address)).utxos.reduce((n,r)=>n+r.value,0),10000);
  assert.equal((await snapshot(feeAddress)).utxos.reduce((n,r)=>n+r.value,0),1000);
  assert.throws(()=>engine.signReviewedFundingChange({recovery:changeRecovery,snapshot:changeSnap,approvedReview:{...changeApproved,destination:feeAddress}}),/changed/);
  console.log('PASS temporary funding change recovered BEFORE maturity: '+changeTx.inputSats+' gross, '+changeTx.feeSats+' mining fee, '+changeTx.outputSats+' recovered; zero remaining, contract and single setup fee untouched');

  // Six deposits, last one deliberately pending.
  for(const value of [10726,10458,12543,17048,15377]) {send(contract.address,value);mine(1);}
  await syncIndex();send(contract.address,9147);
  let c=await snapshot(contract.address);
  const review=(s)=>engine.reviewRelease({contract,snapshot:s,destination:recipient,feeRate:2,maxTotalFeeSats:10000});
  assert.equal(review(c).pendingSats,9147);
  assert.equal(review(c).confirmedSats,76152);
  assert.equal(review(c).mature,false);
  assert.throws(()=>engine.signReviewedRelease({recovery,snapshot:c,approvedReview:review(c)}),/mature/);
  mine(1);await syncIndex();
  c=await snapshot(contract.address);
  assert.equal(review(c).confirmedSats,85299);
  assert.equal(review(c).pendingSats,0);
  // Deliberately supply a simulated mature chain time to the test engine;
  // DO NOT broadcast this early transaction. Core must reject by consensus.
  const fakeMature={...c,tip:{...c.tip,medianTimePast:maturity+1}};
  const premature=engine.signReviewedRelease({recovery,snapshot:fakeMature,approvedReview:review(fakeMature)});
  const [early]=rpc('testmempoolaccept',[premature.hex]);
  assert.equal(early.allowed,false);
  assert.match(early['reject-reason']||'unknown',/non-final|locktime/i);
  console.log('PASS pending detection, local maturity gate and actual Core early-spend rejection');
  rpc('setmocktime',maturity+7200);
  mine(12);await syncIndex();
  c=await snapshot(contract.address);
  assert.ok(c.tip.medianTimePast>maturity);
  // Recover using only the serialized private package, no original txid or
  // setup records. Full seven-input sweep signed independently.
  const imported=JSON.parse(JSON.stringify(recovery));
  const recovered=engine.recoverContract(imported);
  assert.deepEqual(recovered,contract);
  const finalReview=review(c);
  const release=engine.signReviewedRelease({recovery:imported,snapshot:await snapshot(contract.address),approvedReview:finalReview});
  assert.equal(release.inputSats,85299);
  assert.equal(release.inputSats,release.outputSats+release.feeSats);
  const preflight=await preflightSignedTransaction({rpc,network:'regtest',hex:release.hex,expectedTxid:release.txid});
  assert.equal(preflight.allowed,true);assert.equal(preflight.feeSats,release.feeSats);
  const acceptance=accepted(release);
  assert.equal(sats(acceptance.fees.base),release.feeSats);
  broadcast(release);mine(1);await syncIndex();
  assert.equal((await snapshot(contract.address)).utxos.length,0);
  assert.equal((await snapshot(recipient)).utxos.reduce((n,r)=>n+r.value,0),release.outputSats);
  console.log('PASS mature seven-input sweep, exact fees and independently reconstructed recovery');
  // New payments at same address after initial funding and all prior
  // contributions have been spent. No fee paid again.
  send(contract.address,20000);mine(1);await syncIndex();
  c=await snapshot(contract.address);
  const second=engine.signReviewedRelease({recovery:imported,snapshot:c,approvedReview:review(c)});
  assert.equal(second.inputSats,20000);
  broadcast(second);mine(1);await syncIndex();
  assert.equal((await snapshot(contract.address)).utxos.length,0);
  assert.equal((await snapshot(feeAddress)).utxos.reduce((n,r)=>n+r.value,0),1000);
  // Invalidate the latest block and verify spent status stays conservative
  // if the second release is pending in the mempool, then reconfirm.
  const tip=stamp().hash;rpc('invalidateblock',tip);
  assert.equal((await snapshot(contract.address)).utxos.length,0);
  rpc('reconsiderblock',tip);await syncIndex();
  assert.equal((await snapshot(contract.address)).utxos.length,0);
  console.log('PASS post-maturity repeat release, no second service fee, reorg/retry status');
  // Pruned-parent path simulation: the authoritative scan and gettxout
  // are still Core; only raw hex is sourced via an independent txid lookup.
  send(contract.address,15000);mine(1);await syncIndex();
  let fallbacks=0;
  const fallbackDiscovery=createCoreDiscovery({network:'regtest',
    rpc:(method,...args)=>{
      if(method==='getrawtransaction'&&args.length===3)throw Error('Simulated pruned block');
      return rpc(method,...args);
    },rawParentFallback:id=>{fallbacks++;return rpc('getrawtransaction',id,0);}});
  const fallbackSnapshot=await fallbackDiscovery.discover(contract.address);
  assert.equal(fallbacks,1);
  assert.deepEqual(review(fallbackSnapshot),review(await snapshot(contract.address)));
  const fallbackRelease=engine.signReviewedRelease({recovery:imported,snapshot:fallbackSnapshot,approvedReview:review(fallbackSnapshot)});
  broadcast(fallbackRelease);mine(1);await syncIndex();
  console.log('PASS simulated pruned raw-parent fallback verified against Core');
  // Direct coinbase deposits should never poison or disappear from a campaign.
  // Maturity is a separate gate from the contract locktime.
  rpc('generatetoaddress',1,contract.address);await syncIndex();
  let coinSnapshot=await snapshot(contract.address);
  let coinReview=review(coinSnapshot);
  assert.equal(coinReview.batches.length,0);
  assert.equal(coinReview.pending.length,1);
  assert.equal(coinReview.pending[0].pendingReason,'immature-coinbase');
  const coinValue=coinReview.pendingSats;
  assert.ok(coinValue>0);
  mine(100);await syncIndex();
  coinSnapshot=await snapshot(contract.address);coinReview=review(coinSnapshot);
  assert.equal(coinReview.confirmedSats,coinValue);
  const coinRelease=engine.signReviewedRelease({recovery:imported,snapshot:coinSnapshot,approvedReview:coinReview});
  broadcast(coinRelease);mine(1);await syncIndex();
  assert.equal((await snapshot(contract.address)).utxos.length,0);
  console.log('PASS immature direct coinbase deferred and later released');
  // 1,201 real confirmed UTXOs, spread over 13 parent transactions.
  // These outputs are created only by the isolated synthetic donor wallet,
  // not a production fundraiser. Use multiple outputs per parent to keep
  // the harness fast. Core itself signs the donor transactions.
  const largeCount=1201,perOutput=10000;
  const minerScript=rpc('validateaddress',miner).scriptPubKey;
  for(let offset=0;offset<largeCount;offset+=100){
    const n=Math.min(100,largeCount-offset);
    const donor=wallet('listunspent',1).find(x=>x.spendable&&sats(x.amount)>n*perOutput+20000);
    assert.ok(donor,'Synthetic donor has a mature input');
    const t=new btc.Transaction({version:2});
    t.addInput({txid:btc.hex.decode(donor.txid),index:donor.vout,sequence:0xfffffffd});
    for(let j=0;j<n;j++)t.addOutput({script:btc.hex.decode(contract.scriptPubKey),amount:BigInt(perOutput)});
    const minerFee=1000+n*80;
    t.addOutput({script:btc.hex.decode(minerScript),amount:BigInt(sats(donor.amount)-n*perOutput-minerFee)});
    const signed=wallet('signrawtransactionwithwallet',t.hex);
    assert.equal(signed.complete,true);
    const depositTxid=rpc('decoderawtransaction',signed.hex).txid;
    broadcast({hex:signed.hex,txid:depositTxid});mine(1);
  }
  await syncIndex();
  let large=await snapshot(contract.address);
  assert.equal(large.utxos.length,largeCount);
  const largeReview=s=>engine.reviewRelease({contract,snapshot:s,destination:recipient,feeRate:2,maxTotalFeeSats:1000000});
  let largeApproved=largeReview(large);
  assert.deepEqual(largeApproved.batches.map(x=>x.inputs.length),[500,500,201]);
  const beforeLarge=(await snapshot(recipient)).utxos.reduce((n,r)=>n+r.value,0);
  let largeFees=0,largeNet=0,largeInputs=0;
  for(const expectedCount of [500,500,201]){
    assert.equal(largeApproved.batches[0].inputs.length,expectedCount);
    const tx=engine.signReviewedRelease({recovery:imported,snapshot:await snapshot(contract.address),approvedReview:largeApproved});
    const verified=await preflightSignedTransaction({rpc,network:'regtest',hex:tx.hex,expectedTxid:tx.txid});
    assert.equal(verified.allowed,true);assert.equal(verified.feeSats,tx.feeSats);
    broadcast(tx);mine(1);await syncIndex();
    largeFees+=tx.feeSats;largeNet+=tx.outputSats;largeInputs+=expectedCount;
    large=await snapshot(contract.address);
    assert.equal(large.utxos.length,largeCount-largeInputs);
    assert.throws(()=>engine.signReviewedRelease({recovery:imported,snapshot:large,approvedReview:largeApproved}),/changed/);
    largeApproved=largeReview(large);
    console.log('PASS Core accepted mature batch with '+expectedCount+' inputs; '+large.utxos.length+' remaining');
  }
  assert.equal(largeInputs,largeCount);
  assert.equal(largeNet+largeFees,largeCount*perOutput);
  assert.equal((await snapshot(recipient)).utxos.reduce((n,r)=>n+r.value,0)-beforeLarge,largeNet);
  assert.equal((await snapshot(feeAddress)).utxos.reduce((n,r)=>n+r.value,0),1000);
  assert.equal(largeApproved.confirmedSats,0);
  console.log('PASS all 1,201 confirmed outputs released across 500/500/201-input batches, net '+largeNet+' sats, fees '+largeFees+' sats');
  // Isolated Phase 6B trial: both independently queried mock providers can
  // coherently omit the same real regtest outpoint. Never represent the
  // resulting confirmed-only window or a zero view as exhaustive coverage.
  const primary=createMempoolFixture(rpc),secondary=createMempoolFixture(rpc,'https://blockstream.info');
  const register=id=>{primary.add(id);secondary.add(id);return id;};
  const hidden=register(send(contract.address,11000));
  for(const value of [20000,25000,30000])register(send(contract.address,value));
  mine(1);await syncIndex();
  register(send(contract.address,17000)); // pending: not verified by this policy
  primary.omit(hidden);secondary.omit(hidden);
  let rawFallbacks=0;
  const window=createCorroboratedRegtestWindow({network:'regtest',operatorApprovedIndexes:true,windowLimit:2,
    rpc:(method,...args)=>{
      if(method==='getrawtransaction'&&args.length===3){rawFallbacks++;throw Error('Simulated historical pruned block');}
      return rpc(method,...args);
    },fetcher:(url,opts)=>(new URL(url).hostname==='mempool.space'?primary:secondary).fetcher(url,opts)});
  const wreview=s=>engine.reviewCorroboratedRegtestRelease({contract,snapshot:s,destination:recipient,feeRate:2,maxTotalFeeSats:5000});
  const wsign=(s,a)=>engine.signCorroboratedRegtestRelease({recovery:imported,snapshot:s,approvedReview:a,acknowledgeIncompleteCoverage:true});
  let paid=0,fees=0;
  const beforeTrial=(await snapshot(recipient)).utxos.reduce((n,r)=>n+r.value,0);
  const trialRelease=async(s,expected)=>{
    const approval=wreview(s);assert.equal(approval.completeness,'not-proven');
    assert.match(approval.coverageWarning,/Other deposits may exist/);
    assert.equal(approval.confirmedSats,expected);
    const fresh=await window.discover(contract.address);
    assert.deepEqual(wreview(fresh),approval);
    const tx=wsign(fresh,approval);
    assert.equal(tx.inputSats,expected);
    const preflight=await preflightSignedTransaction({rpc,network:'regtest',hex:tx.hex,expectedTxid:tx.txid});
    assert.equal(preflight.allowed,true);assert.equal(preflight.feeSats,tx.feeSats);
    register(rpc('sendrawtransaction',tx.hex));paid+=tx.outputSats;fees+=tx.feeSats;
    mine(1);await syncIndex();
  };
  let w=await window.discover(contract.address);
  assert.equal(w.reportedConfirmedCount,3);assert.equal(w.reportedPendingCount,1);assert.equal(w.unverifiedReportedConfirmedCount,1);
  assert.equal(w.utxos.length,2);assert.throws(()=>engine.reviewRelease({contract,snapshot:w,destination:recipient,feeRate:2,maxTotalFeeSats:5000}));
  await trialRelease(w,55000);
  assert.equal((await snapshot(contract.address)).utxos.reduce((n,r)=>n+r.value,0),48000);
  w=await window.discover(contract.address);assert.equal(w.reportedConfirmedCount,2);await trialRelease(w,37000);
  w=await window.discover(contract.address);assert.equal(w.utxos.length,0);
  assert.match(wreview(w).coverageWarning,/Other deposits may exist/);
  assert.throws(()=>wsign(w,wreview(w)),/mature/);
  assert.equal((await snapshot(contract.address)).utxos.reduce((n,r)=>n+r.value,0),11000);
  // One index knows the omitted outpoint now, the other does not: refuse.
  primary.omit(null);await assert.rejects(()=>window.discover(contract.address),/disagree/);
  secondary.omit(null);secondary.unavailable(true);
  await assert.rejects(()=>window.discover(contract.address),/unavailable/);
  secondary.unavailable(false);w=await window.discover(contract.address);
  await trialRelease(w,11000);
  assert.equal((await snapshot(contract.address)).utxos.length,0);
  assert.equal(paid+fees,103000);
  assert.equal((await snapshot(recipient)).utxos.reduce((n,r)=>n+r.value,0)-beforeTrial,paid);
  assert.equal((await snapshot(feeAddress)).utxos.reduce((n,r)=>n+r.value,0),1000);
  assert.ok(rawFallbacks>0);
  console.log('PASS provisional regtest windows: pending deposit later claimed, common omission survives zero view, disagreement/outage stops, restored deposit recovered, 5 inputs total; net '+paid+' sats, fees '+fees+' sats; no second setup fee');
  // Phase 6D: one private scan for three independent addresses, including
  // an empty one. The authoritative set comes from Core, NOT either index.
  const secondCampaign=engine.createContract({date,network:'regtest',medianTimePast:maturity-86400,nowMs:(maturity-86400)*1000});
  const emptyCampaign=engine.createContract({date,network:'regtest',medianTimePast:maturity-86400,nowMs:(maturity-86400)*1000});
  const batchAddresses=[contract.address,secondCampaign.contract.address,emptyCampaign.contract.address];
  const missing=register(send(contract.address,15000));
  register(send(contract.address,27000));register(send(secondCampaign.contract.address,19000));
  mine(1);await syncIndex();
  register(send(contract.address,7000)); // pending at scan anchor
  primary.omit(missing);secondary.omit(missing);
  const reported=await window.discover(contract.address);
  assert.equal(reported.utxos.reduce((n,r)=>n+r.value,0),27000);
  assert.equal(reported.complete,false);
  // Even if the primary raw provider is down, the confirmed outpoint
  // list still originates from Core. Simulate pruned raw parent retrieval.
  primary.unavailable(true);let scans=0;const rawRequests=[];
  const scanFirst=createPrivateRegtestScanFirst({network:'regtest',operatorApprovedScan:true,operatorApprovedRawFallback:true,
    rpc:(method,...args)=>{
      if(method==='scantxoutset'&&args[0]==='start'){scans++;assert.equal(args[1].length,3);}
      if(method==='getrawtransaction'&&args.length===3)throw Error('Simulated pruned parent');
      return rpc(method,...args);
    },fetcher:(url,opts)=>{
      const u=new URL(url);assert.match(u.pathname,/^\/api\/tx\/[0-9a-f]{64}\/hex$/);rawRequests.push(u.hostname);
      return (u.hostname==='mempool.space'?primary:secondary).fetcher(url,opts);
    }});
  const getBatch=()=>scanFirst.discoverBatch(batchAddresses);
  const totals=ss=>ss.map(s=>s.utxos.reduce((n,r)=>n+r.value,0));
  let batch=await getBatch();
  assert.equal(scans,1);assert.deepEqual(totals(batch),[42000,19000,0]);
  assert.ok(batch.every(s=>s.complete===false&&s.confirmedComplete===true&&s.pendingCoverage==='not-checked'));
  assert.ok(batch[0].utxos.some(r=>r.txid===missing));
  assert.ok(rawRequests.includes('mempool.space')&&rawRequests.includes('blockstream.info'));
  assert.equal((await snapshot(contract.address)).utxos.filter(r=>!r.confirmed).reduce((n,r)=>n+r.value,0),7000);
  const bReview=(c,s)=>engine.reviewRelease({contract:c,snapshot:s,destination:recipient,feeRate:2,maxTotalFeeSats:5000,allowConfirmedOnly:true});
  assert.throws(()=>review(batch[0])); // normal complete gate unaffected
  const a1=bReview(contract,batch[0]),a2=bReview(secondCampaign.contract,batch[1]);
  batch=await getBatch();assert.equal(scans,2);
  const tx1=engine.signReviewedRelease({recovery:imported,snapshot:batch[0],approvedReview:a1,allowConfirmedOnly:true});
  const tx2=engine.signReviewedRelease({recovery:secondCampaign.recovery,snapshot:batch[1],approvedReview:a2,allowConfirmedOnly:true});
  assert.equal(tx1.inputSats,42000);assert.equal(tx2.inputSats,19000);
  const beforeBatch=(await snapshot(recipient)).utxos.reduce((n,r)=>n+r.value,0);
  async function sendApproved(tx){
    const p=await preflightSignedTransaction({rpc,network:'regtest',hex:tx.hex,expectedTxid:tx.txid});
    assert.equal(p.allowed,true);assert.equal(p.feeSats,tx.feeSats);
    register(rpc('sendrawtransaction',tx.hex));
  }
  await sendApproved(tx1);await sendApproved(tx2);
  // A confirmed entry spent in mempool does not become a false zero.
  await assert.rejects(()=>getBatch(),/pending spend/);
  mine(1);await syncIndex();
  batch=await getBatch();assert.deepEqual(totals(batch),[7000,0,0]);
  const laterApproval=bReview(contract,batch[0]),freshBatch=await getBatch();
  const later=engine.signReviewedRelease({recovery:imported,snapshot:freshBatch[0],approvedReview:laterApproval,allowConfirmedOnly:true});
  await sendApproved(later);mine(1);await syncIndex();
  assert.deepEqual(totals(await getBatch()),[0,0,0]);
  const scanNet=tx1.outputSats+tx2.outputSats+later.outputSats,scanFees=tx1.feeSats+tx2.feeSats+later.feeSats;
  assert.equal(scanNet+scanFees,68000);
  assert.equal((await snapshot(recipient)).utxos.reduce((n,r)=>n+r.value,0)-beforeBatch,scanNet);
  assert.equal((await snapshot(feeAddress)).utxos.reduce((n,r)=>n+r.value,0),1000);
  assert.equal((await snapshot(contract.address)).utxos.length,0);
  assert.equal((await snapshot(secondCampaign.contract.address)).utxos.length,0);
  primary.unavailable(false);primary.omit(null);secondary.omit(null);
  console.log('PASS scan-first regtest: one Core scan for three addresses, common omitted 15,000 sats independently discovered, primary raw outage tolerated, pending spend rejected and later confirmed donation recovered; gross 68,000 sats, net '+scanNet+', fees '+scanFees+'; no repeat service fee');
  console.log('PASS isolated Bitcoin Core regtest lifecycle');
} finally {
  // Do not delete an active node's data directory. Only remove directory
  // after confirmed shutdown (or a failed launch).
  if(started) {
    try {rpc('stop');}
    catch(_) {console.error('Isolated regtest stop failed; temporary directory retained');process.exitCode=1;started=false; }
    if(started) {
      const {existsSync}=await import('node:fs');
      const pid=join(datadir,'regtest','bitcoind.pid');
      for(let i=0;i<100&&existsSync(pid);i++) await new Promise(r=>setTimeout(r,100));
      if(!existsSync(pid)) rmSync(datadir,{recursive:true,force:true});
      else {console.error('Regtest shutdown not confirmed; temporary directory retained');process.exitCode=1;}
    }
  } else {rmSync(datadir,{recursive:true,force:true});}
}
