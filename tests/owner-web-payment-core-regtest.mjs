// Actual Core acceptance and mining for the exact owner-web coordinator.
// This adapter exists ONLY in this disposable regtest process. Mainnet
// address encodings are translated to regtest encodings of identical
// scripts; the test-only shape adapter relabels a validated regtest tip
// for the unchanged production coordinator. No real mainnet RPC or index.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,mkdirSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {createMempoolFixture} from './mempool-fixture.mjs';
import {createMainnetReadOnlyCandidate} from '../server/owner-web-read-candidate.mjs';
import {createOwnerPaymentService} from '../server/owner-web-payment.mjs';
import {createOwnerPaymentJournal,createPublicPaymentJournal,ownerApprovalMatches} from '../server/owner-web-approval.mjs';
import {parseOwnerIntent} from '../server/owner-web-intent.mjs';
import {ownerPaymentProof,verifyOwnerConfirmedPayment} from '../server/owner-web-reconciliation.mjs';
globalThis.window=globalThis;
const {createContract,fundingAddress,retailReleaseAddress,recoverContract,reviewCorroboratedMainnetInitialFunding,signCorroboratedMainnetInitialFunding,reviewCorroboratedMainnetRelease,signCorroboratedMainnetRelease}=await import('../src/contract-engine.mjs');
const btc=globalThis.btcSigner, reg={...btc.TEST_NETWORK,bech32:'bcrt'};
const translate=a=>btc.Address(reg).encode(btc.Address(btc.NETWORK).decode(a));
const root=mkdtempSync(join(tmpdir(),'owner-payment-core-regtest-')),journalDir=join(root,'journal'),datadir=join(root,'node');
mkdirSync(journalDir,{mode:0o700});mkdirSync(datadir,{mode:0o700});
const port=await new Promise((ok,err)=>{const s=createServer();s.once('error',err);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>ok(p));});});
const base=['-regtest','-datadir='+datadir,'-rpcport='+port];
const cli=process.env.BITCOIN_CLI||'bitcoin-cli',daemon=process.env.BITCOIND||'bitcoind';
function rpc(method,...args){
  try{const s=execFileSync(cli,[...base,'-stdin',method],{input:args.map(x=>typeof x==='string'?x:JSON.stringify(x)).join('\n')+(args.length?'\n':''),
    encoding:'utf8',timeout:15000,stdio:['pipe','pipe','pipe']}).trim();if(!s)return null;try{return JSON.parse(s);}catch{return s;}}
  catch{throw Error('Isolated regtest RPC failed: '+method);}
}
function wallet(method,...args){return rpc(method,...args);}
const publicMode=process.env.PUBLIC_FUNDRAISER==="1";
const automatic=publicMode||process.env.AUTOMATIC_OWNER_WEB==="1";
let started=false,mock=Math.floor(Date.now()/1000),approval=null;
const now=()=>mock*1000;
const shape=async(method,...p)=>{
  if(method==='getblockchaininfo'){const info=rpc(method);assert.equal(info.chain,'regtest');return {...info,chain:'main'};}
  if(method==='validateaddress'){const r=rpc(method,translate(p[0]));assert.equal(r.isvalid,true);return {...r,address:p[0]};}
  assert.ok(['getchainstates','getblockhash','gettxout','getrawtransaction','decoderawtransaction','testmempoolaccept','sendrawtransaction'].includes(method));
  return rpc(method,...p);
};
async function syncIndex(){for(let i=0;i<100;i++){const x=rpc('getindexinfo')?.txindex;if(x?.synced&&x.best_block_height===rpc('getblockcount'))return;await new Promise(r=>setTimeout(r,100));}throw Error('Isolated index not synced');}
const packet=(kind,contract,r,tx)=>({kind,hex:tx.hex,txid:tx.txid,feeSats:tx.feeSats,source:kind==='funding'?r.funding:r.contractAddress,
  date:contract.date,publicKey:contract.publicKey,destination:kind==='funding'?contract.address:r.destination,rate:r.feeRate,inputSats:tx.inputSats,
  tip:r.scopeTipHash,height:r.chainHeight,mtp:r.scopeMedianTimePast});
try{
  execFileSync(daemon,[...base,'-daemonwait','-server=1','-txindex=1','-listen=0','-connect=0','-dnsseed=0','-discover=0','-rpcbind=127.0.0.1','-fallbackfee=0.00002','-persistmempool=0'],{timeout:60000,stdio:['ignore','pipe','pipe']});
  started=true;assert.equal(rpc('getblockchaininfo').chain,'regtest');
  rpc('createwallet','synthetic-funder');const miner=wallet('getnewaddress','','bech32');
  rpc('setmocktime',mock);rpc('generatetoaddress',101,miner);await syncIndex();
  const date=process.env.FUNDRAISER_TEST_DATE||new Date(now()+86400000).toISOString().slice(0,10),tip=rpc('getblockchaininfo');
  const {contract,recovery}=createContract({date,network:'mainnet',medianTimePast:tip.mediantime,nowMs:now()});
  const idx={
    'mempool.space':createMempoolFixture(rpc,'https://mempool.space'),
    'blockstream.info':createMempoolFixture(rpc,'https://blockstream.info')
  };
  const fetcher=async(url,opts)=>{
    const u=new URL(url),fixture=idx[u.hostname];assert.ok(fixture);
    const a=/^\/api\/address\/([A-Za-z0-9]+)(\/utxo)?$/.exec(u.pathname);
    if(a)u.pathname='/api/address/'+translate(a[1])+(a[2]||'');
    const result=await fixture.fetcher(u.href,opts);
    if(a&&!a[2]){const j=await result.json();return new Response(JSON.stringify({...j,address:a[1]}),{headers:{'content-type':'application/json'}});}
    return result;
  };
  const read=createMainnetReadOnlyCandidate({network:'mainnet',operatorApproved:true,rpc:shape,fetcher,enabled:()=>true,wallClock:now,maxLookups:10,maxOther:40,allowPendingFunding:automatic,publicMode});
  const make=()=>createOwnerPaymentService({operatorApproved:true,read,writer:{rpc:(_i,m,...args)=>shape(m,...args),submit:async(i,before)=>{assert.equal(before(),true);return shape('sendrawtransaction',i.packet.hex,0.01,0);}},
    journal:publicMode?createPublicPaymentJournal(journalDir):createOwnerPaymentJournal(journalDir,{automatic}),approval:(i,n)=>automatic||ownerApprovalMatches(approval,i,n),enabled:()=>true,clock:now,allowPendingFunding:automatic,publicMode});
  const funder=fundingAddress(recovery),fundid=wallet('sendtoaddress',translate(funder),publicMode?'0.00204900':'0.00011390');
  for(const x of Object.values(idx))x.add(fundid);
  if(!automatic){rpc('generatetoaddress',1,miner);await syncIndex();}
  const snap=(await read.execute('funding-window',{address:funder})).body;
  if(automatic)assert.equal(snap.utxos[0].confirmations,0);
  const opts=publicMode?{feeRate:20,maxTotalFeeSats:2100000000000000}:{feeRate:2,maxTotalFeeSats:2000},fundReview=reviewCorroboratedMainnetInitialFunding({recovery,snapshot:snap,contributionSats:publicMode?200000:10000,...opts,allowPendingFunding:automatic});
  const fund=signCorroboratedMainnetInitialFunding({recovery,snapshot:snap,approvedReview:fundReview,acknowledgeIncompleteCoverage:true,allowPendingFunding:automatic});
  async function perform(p){
    const s=make(),i=parseOwnerIntent(p,{publicMode});
    assert.equal((await s.execute('review-intent',p)).status,200);
    if(!automatic)assert.equal((await s.execute('submit-intent',p)).status,403);
    if(!automatic)approval={purpose:'bc1q21-owner-web-payment-v1',txid:p.txid,digest:i.digest,issuedMs:now(),expiresMs:now()+300000};
    const result=await s.execute('submit-intent',p);assert.equal(result.status,200,JSON.stringify(result));
    assert.equal((await make().execute('submit-intent',p)).status,503);
    if(publicMode){assert.ok(p.feeSats>2000);assert.ok(i.net>100000);assert.ok(rpc("getrawmempool").includes(p.txid));}
    else await assert.rejects(verifyOwnerConfirmedPayment(ownerPaymentProof(i),shape,{clock:now}));
    if(automatic&&p.kind==='funding'){
      const receipt=(await read.execute('receipt',{txid:p.txid})).body;
      assert.equal(receipt.confirmed,false);assert.equal(receipt.coverage,'exact-mempool-outpoint');assert.equal(receipt.value,i.net);
      assert.ok(rpc('getrawmempool').includes(p.txid));assert.ok(rpc('getrawmempool').includes(fundid));
    }
    for(const x of Object.values(idx))x.add(p.txid);
    rpc('generatetoaddress',1,miner);await syncIndex();
    if(publicMode){const o=rpc("gettxout",p.txid,0,true);assert.ok(o.confirmations>0);assert.equal(Math.round(o.value*1e8),i.net);assert.equal(o.scriptPubKey.hex,i.destinationScript);}
    else{const confirmed=await verifyOwnerConfirmedPayment(ownerPaymentProof(i),shape,{clock:now});assert.equal(confirmed.netSats,i.net);assert.equal(confirmed.confirmed,true);}
    if(!automatic)unlinkSync(join(journalDir,'unresolved.json'));approval=null; // synthetic journal only
    assert.equal((await make().execute('submit-intent',p)).status,503);
  }
  await perform(packet('funding',contract,fundReview,fund));
  if(process.env.FUNDRAISER_TEST_DATE){
    const before=(await read.execute('release-window',{address:contract.address})).body;
    const destination=retailReleaseAddress(recovery);
    const early=reviewCorroboratedMainnetRelease({contract,snapshot:before,destination,...opts});
    assert.equal(early.mature,false);
    // Test-only mature snapshot: never broadcast; independently prove Core rejects the early spend.
    const fake={...before,tip:{...before.tip,medianTimePast:contract.locktime+1}};
    const approvedReview=reviewCorroboratedMainnetRelease({contract,snapshot:fake,destination,...opts});
    const premature=signCorroboratedMainnetRelease({recovery,snapshot:fake,approvedReview,acknowledgeIncompleteCoverage:true});
    const [rejected]=rpc('testmempoolaccept',[premature.hex]);
    assert.equal(rejected.allowed,false);assert.match(rejected['reject-reason'],/non-final|locktime/i);
    assert.deepEqual(recoverContract(JSON.parse(JSON.stringify(recovery))),contract);
    console.log('PASS: Core rejected early release and recovery reconstructed '+date);
  }
  mock=Math.floor(Date.parse(date+'T00:00:00Z')/1000)+3600;
  rpc('setmocktime',mock);rpc('generatetoaddress',12,miner);await syncIndex();
  const window=(await read.execute('release-window',{address:contract.address})).body;
  const review=reviewCorroboratedMainnetRelease({contract,snapshot:window,destination:retailReleaseAddress(recovery),...opts});
  const claim=signCorroboratedMainnetRelease({recovery,snapshot:window,approvedReview:review,acknowledgeIncompleteCoverage:true});
  await perform(packet('release',contract,review,claim));
  if(process.env.FUNDRAISER_TEST_DATE)console.log('PASS: exact public fundraiser created, matured, released and mined for '+date);
  console.log(publicMode?'PASS: public funding and release over former monetary ceilings accepted by isolated Core':automatic?'PASS: real isolated Core unconfirmed parent and child accepted before mining, automatic release, independent reconciliation and no replay':'PASS: exact owner-web coordinator authorized actual isolated Core funding and release, independent confirmation and no replay');
}finally{if(started)try{rpc('stop');}catch{};for(let i=0;i<30;i++){try{rpc('getblockchaininfo');}catch{break;}await new Promise(r=>setTimeout(r,100));}rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
