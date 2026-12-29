import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,unlinkSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {request} from 'node:http';
import {createHash} from 'node:crypto';
import {createMainnetSimulationFixture} from './mainnet-simulation-fixture.mjs';
import {createMainnetReadOnlyCandidate} from '../server/mainnet-readonly-candidate.mjs';
import {parseOwnerIntent,verifyOwnerIntent,ownerIntentSummary} from '../server/owner-web-intent.mjs';
import {createOwnerPaymentService} from '../server/owner-web-payment.mjs';
import {createOwnerPaymentJournal,ownerApprovalMatches} from '../server/owner-web-approval.mjs';
import {createOwnerWebGateway} from '../server/owner-web-gateway.mjs';
import {createOwnerWebClient} from '../web/owner-web-client.mjs';
import {OWNER_ORIGIN,OWNER_PAYMENT_MODE} from '../src/owner-web-policy.mjs';
import {createContract,fundingAddress,retailReleaseAddress,reviewCorroboratedMainnetInitialFunding,signCorroboratedMainnetInitialFunding,reviewCorroboratedMainnetRelease,signCorroboratedMainnetRelease} from '../src/contract-engine.mjs';
import {verifyExactMainnetFundingReceipt} from '../web/mainnet-workflow.mjs';
const date=new Date(Date.now()+86400000).toISOString().slice(0,10);
const packet=(kind,contract,r,tx)=>({kind,hex:tx.hex,txid:tx.txid,feeSats:tx.feeSats,source:kind==='funding'?r.funding:r.contractAddress,
  date:contract.date,publicKey:contract.publicKey,destination:kind==='funding'?contract.address:r.destination,rate:r.feeRate,inputSats:tx.inputSats,
  tip:r.scopeTipHash,height:r.chainHeight,mtp:r.scopeMedianTimePast});
async function setup(kind='funding'){
  const f=createMainnetSimulationFixture({automaticDeposit:false}),{recovery,contract}=createContract({date,network:'mainnet',medianTimePast:Math.floor(Date.now()/1000)-60});
  const source=fundingAddress(recovery),read=createMainnetReadOnlyCandidate({network:'mainnet',operatorApproved:true,rpc:f.rpc,fetcher:f.fetcher,enabled:f.enabled,wallClock:f.wallClock,maxLookups:10,maxOther:40});
  const opts={feeRate:2,maxTotalFeeSats:2000};
  let signed,p;
  if(kind==='funding'){
    f.fakeDeposit(source,11390);const snap=(await read.execute('funding-window',{address:source})).body;
    const r=reviewCorroboratedMainnetInitialFunding({recovery,snapshot:snap,contributionSats:10000,...opts});
    signed=signCorroboratedMainnetInitialFunding({recovery,snapshot:snap,approvedReview:r,acknowledgeIncompleteCoverage:true});p=packet(kind,contract,r,signed);
  }else{
    f.fakeDeposit(contract.address,10000);f.mature(contract.address,date);
    const snap=(await read.execute('release-window',{address:contract.address})).body;
    const r=reviewCorroboratedMainnetRelease({contract,snapshot:snap,destination:retailReleaseAddress(recovery),...opts});
    signed=signCorroboratedMainnetRelease({recovery,snapshot:snap,approvedReview:r,acknowledgeIncompleteCoverage:true});p=packet(kind,contract,r,signed);
  }
  return {f,read,p,signed,recovery,contract};
}
function harness(t,setup){
  const {f,read}=setup,dir=mkdtempSync(join(tmpdir(),'fundraiser-web-journal-'));chmodSync(dir,0o700);
  t.after(()=>rmSync(dir,{recursive:true,force:true}));let approved=null;
  const journal=createOwnerPaymentJournal(dir),writer={rpc:(_i,m,...args)=>f.rpc(m,...args),submit:async(i,before)=>{assert.equal(before(),true);assert.equal(journal.ready(),false);return f.rpc('sendrawtransaction',i.packet.hex,0.01,0);}};
  const make=()=>createOwnerPaymentService({operatorApproved:true,read,writer,approval:(i,n)=>ownerApprovalMatches(approved,i,n),journal:createOwnerPaymentJournal(dir),enabled:f.enabled,clock:f.wallClock});
  return {service:make(),make,dir,approve(p){const i=parseOwnerIntent(p),n=f.wallClock();approved={purpose:'bc1q21-owner-web-payment-v1',digest:i.digest,txid:p.txid,issuedMs:n,expiresMs:n+300000};return approved;}};
}
for(const kind of ['funding','release'])test('exact '+kind+' intent, independent Core verification, explicit root approval, durable no replay',async t=>{
  const s=await setup(kind),{f,p,read}=s,h=harness(t,s),i=parseOwnerIntent(p);
  assert.equal((await verifyOwnerIntent(i,read,f.wallClock())).digest,i.digest);
  assert.equal((await h.service.execute('review-intent',p)).body.digest,i.digest);
  assert.equal((await h.service.execute('submit-intent',p)).status,403);assert.deepEqual(f.submitted,[]);
  h.approve(p);
  const r=await h.service.execute('submit-intent',p);assert.equal(r.status,200,JSON.stringify(r));assert.equal(r.body.txid,p.txid);
  assert.deepEqual(f.submitted,[p.txid]);
  const marker=JSON.parse(readFileSync(join(h.dir,'unresolved.json'),'utf8'));assert.equal(marker.digest,i.digest);assert.equal(marker.txid,p.txid);assert.equal(Object.hasOwn(marker,'hex'),false);
  assert.equal((await h.make().execute('submit-intent',p)).status,503);
  // Even after independent owner reconciliation removes the global marker,
  // the same transaction remains permanently consumed.
  unlinkSync(join(h.dir,'unresolved.json'));assert.equal((await h.make().execute('submit-intent',p)).status,503);
  assert.deepEqual(f.submitted,[p.txid]);
  f.confirm();
  if(kind==='funding'){const snap=(await read.execute('receipt',{txid:p.txid})).body;assert.equal(verifyExactMainnetFundingReceipt({recovery:s.recovery,signed:s.signed,snapshot:snap,contribution:10000}).contributionSats,10000);}
});
test('changed or expired approvals, fee/output mutations, extra inputs and uncertain send stop',async t=>{
  const s=await setup(),{f,p}=s,h=harness(t,s),i=parseOwnerIntent(p);
  const a=h.approve(p);
  assert.equal(ownerApprovalMatches(a,i,a.expiresMs),false);
  assert.equal(ownerApprovalMatches({...a,purpose:'bc1q21-mainnet-one-shot-v2'},i,f.wallClock()),false);
  for(const bad of [{feeSats:391},{destination:p.source},{inputSats:11391},{publicKey:'03'+'00'.repeat(32)},{words:'not accepted'},{source:retailReleaseAddress(s.recovery)},{hex:p.hex.slice(0,-2)+'01'}])assert.throws(()=>parseOwnerIntent({...p,...bad}));
  const changed={...p,height:p.height+1};assert.equal((await h.service.execute('submit-intent',changed)).status,403);
  f.uncertain();assert.equal((await h.service.execute('submit-intent',p)).body.outcome,'uncertain');assert.equal(f.submitted.length,1);
  assert.equal((await h.make().execute('submit-intent',p)).status,503);
  assert.equal(f.submitted.length,1);
});
test('payment gateway exposes only explicit pilot assets, authentic public intent and no simulation routes',async t=>{
  const s=await setup(),h=harness(t,s),secret='ab'.repeat(32),auth='Basic '+Buffer.from('owner:'+secret).toString('base64');
  const gateway=createOwnerWebGateway({operatorApproved:true,tokenDigest:createHash('sha256').update(secret).digest('hex'),read:s.read,feeQuote:async()=>({}),enabled:s.f.enabled,paymentPilot:true,payments:h.service});
  await new Promise(r=>gateway.listen(0,'127.0.0.1',r));t.after(()=>{gateway.closeAllConnections();gateway.close();});
  const origin='http://127.0.0.1:'+gateway.address().port;
  const headers={Host:new URL(OWNER_ORIGIN).host,Authorization:auth,Origin:OWNER_ORIGIN,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'};
  const wire=(path,opts={})=>new Promise((resolve,reject)=>{
    const h={...headers,...opts.headers};if(opts.body)h['Content-Length']=Buffer.byteLength(opts.body);
    const req=request(origin+path,{method:opts.method||'GET',headers:h},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve(new Response(Buffer.concat(chunks),{status:res.statusCode,headers:res.headers})));});
    req.on('error',reject);req.end(opts.body);
  });
  const fetcher=async(url,opts)=>wire(new URL(url).pathname,opts);
  const client=createOwnerWebClient({paymentPilot:true,origin:OWNER_ORIGIN,fetcher});
  const page=await wire('/web/index.html');assert.equal(page.status,200);const html=await page.text();
  assert.match(html,/data-owner-payment-pilot/);assert.doesNotMatch(html,/simulatePayment|simulateMaturity|backupDownload|private-recovery.json/);
  assert.equal((await wire('/web/fundraiser.mjs')).status,404);
  assert.equal((await wire('/web/owner-web-payment-ui.mjs',{headers:{Authorization:''}})).status,401);
  assert.equal((await client.capabilities()).paymentsEnabled,true);
  assert.equal((await client.reviewIntent(s.p)).outcome,'reviewed');assert.equal((await client.submitIntent(s.p)).outcome,'authorization-required');
  h.approve(s.p);assert.equal((await client.submitIntent(s.p)).outcome,'accepted');
  assert.equal((await client.capabilities()).paymentsEnabled,false);
  for(const op of ['simulate-payment','simulate-maturity','broadcast','preflight','sendrawtransaction'])assert.equal((await wire('/api/'+op,{method:'POST',body:'{}'})).status,404);
});
test('late donation is a distinct exact claim; same words independently derive funding and receiving wallets',async t=>{
  const s=await setup('release'),{f,p,read,recovery,contract}=s,h=harness(t,s);
  const {HDKey}=await import('../vendor/bip32.bundle.js'),{bip39}=await import('../vendor/bip39.bundle.js');
  const seed=bip39.mnemonicToSeedSync(recovery.words),master=HDKey.fromMasterSeed(seed);
  const k0=master.derive("m/84'/0'/0'/0/0"),k1=master.derive("m/84'/0'/0'/0/1"),b=globalThis.btcSigner;
  try{assert.equal(b.p2wpkh(k0.publicKey,b.NETWORK).address,fundingAddress(recovery));assert.equal(b.p2wpkh(k1.publicKey,b.NETWORK).address,p.destination);}
  finally{seed.fill(0);k0.wipePrivateData();k1.wipePrivateData();master.wipePrivateData();}
  h.approve(p);assert.equal((await h.service.execute('submit-intent',p)).status,200);f.confirm();
  unlinkSync(join(h.dir,'unresolved.json'));
  f.fakeDeposit(contract.address,8000);
  const snap=(await read.execute('release-window',{address:contract.address})).body;
  const r=reviewCorroboratedMainnetRelease({contract,snapshot:snap,destination:retailReleaseAddress(recovery),feeRate:2,maxTotalFeeSats:2000});
  const tx=signCorroboratedMainnetRelease({recovery,snapshot:snap,approvedReview:r,acknowledgeIncompleteCoverage:true});
  const late=packet('release',contract,r,tx);assert.notEqual(late.txid,p.txid);
  h.approve(late);assert.equal((await h.make().execute('submit-intent',late)).status,200);
  assert.equal(f.submitted.length,2);assert.equal(tx.inputSats,8000);
});
test('wrong amount fails exact funding gate; independent offline recovery of temporary wallet uses no new setup fee',async()=>{
  const f=createMainnetSimulationFixture({automaticDeposit:false}),{contract,recovery}=createContract({date,network:'mainnet',medianTimePast:Math.floor(Date.now()/1000)-60});
  const address=fundingAddress(recovery),read=createMainnetReadOnlyCandidate({network:'mainnet',operatorApproved:true,rpc:f.rpc,fetcher:f.fetcher,enabled:f.enabled,wallClock:f.wallClock});
  f.fakeDeposit(address,20000);
  const window=(await read.execute('funding-window',{address})).body;
  const r=reviewCorroboratedMainnetInitialFunding({recovery,snapshot:window,contributionSats:10000,feeRate:2,maxTotalFeeSats:2000});
  const {assertExactFundingReview}=await import('../src/owner-web-policy.mjs');
  assert.throws(()=>assertExactFundingReview({contribution:10000,setup:1000,rate:2,fee:390,total:11390},r));
  // Fixture's independently provided confirmed-only snapshot is NOT a
  // relabeling of an untrusted index in production. Test-only fixture rows.
  const snapshot={...window,complete:false,confirmedComplete:true,coverage:'confirmed-only',completenessSource:'operator-core-confirmed-scan',pendingCoverage:'not-checked'};
  const {reviewFundingChange,signReviewedFundingChange}=await import('../src/contract-engine.mjs');
  const opts={recovery,snapshot,destination:retailReleaseAddress(recovery),feeRate:2,maxTotalFeeSats:2000,allowConfirmedOnly:true};
  const rr=reviewFundingChange(opts),tx=signReviewedFundingChange({...opts,approvedReview:rr});
  assert.equal(tx.inputSats,20000);assert.equal(tx.setupFeeSats,0);assert.equal(tx.feeSats+tx.outputSats,20000);assert.deepEqual(f.submitted,[]);
});
test('private payment assets pin local entry and retain approved original preview; writer entrypoints require systemd or interactive root',async()=>{
  const html=readFileSync(new URL('../web/owner-web-payment.html',import.meta.url),'utf8');
  const ui=readFileSync(new URL('../web/owner-web-payment-ui.mjs',import.meta.url),'utf8');
  assert.match(html,new RegExp('sha384-'+createHash('sha384').update(ui).digest('base64').replace(/[+]/g,'\\+')));
  assert.doesNotMatch(ui,/localStorage|sessionStorage|indexedDB|simulatePayment|simulateMaturity|backupDownload|node-client\.mjs/);
  const {spawnSync}=await import('node:child_process');
  for(const [file,arg] of [['tools/run-owner-web-writer.mjs','--owner-approved-private-web-writer'],['tools/approve-owner-web-payment.mjs','--owner-approved-exact-web-payment']]){
    const r=spawnSync(process.execPath,[file,arg],{cwd:new URL('../',import.meta.url),env:{PATH:process.env.PATH},encoding:'utf8',timeout:5000});
    assert.equal(r.status,1);assert.equal(r.stdout,'');
  }
});

test('automatic release distinguishes definite pre-dispatch refusal from uncertain dispatch',async t=>{
  const s=await setup('release'),secret='ab'.repeat(32),auth='Basic '+Buffer.from('owner:'+secret).toString('base64');
  let outcome='not-submitted';
  const gateway=createOwnerWebGateway({operatorApproved:true,tokenDigest:createHash('sha256').update(secret).digest('hex'),
    read:s.read,feeQuote:async()=>({}),enabled:s.f.enabled,paymentPilot:true,automatic:true,
    payments:{ready:()=>true,execute:async()=>({status:503,body:{network:'mainnet',outcome}})}});
  await new Promise(r=>gateway.listen(0,'127.0.0.1',r));t.after(()=>{gateway.closeAllConnections();gateway.close();});
  const client=createOwnerWebClient({origin:OWNER_ORIGIN,paymentPilot:true,fetcher:(url,opts)=>new Promise((resolve,reject)=>{
    const headers={Host:new URL(OWNER_ORIGIN).host,Authorization:auth,Origin:OWNER_ORIGIN,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json','Content-Length':Buffer.byteLength(opts.body)};
    const req=request('http://127.0.0.1:'+gateway.address().port+new URL(url).pathname,{method:opts.method,headers},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve(new Response(Buffer.concat(chunks),{status:res.statusCode,headers:res.headers})));});
    req.on('error',reject);req.end(opts.body);
  })});
  assert.equal((await client.submitIntent(s.p)).outcome,'not-submitted');
  outcome='uncertain';await assert.rejects(()=>client.submitIntent(s.p));
  outcome='blocked';await assert.rejects(()=>client.submitIntent(s.p));
  assert.deepEqual(s.f.submitted,[]);
});
