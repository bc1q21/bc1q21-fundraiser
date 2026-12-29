import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {request} from 'node:http';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {ownerReadParams,createOwnerWebCoreReader} from '../server/owner-web-core-reader.mjs';
import {ownerWebControl} from '../tools/run-owner-web-reader.mjs';
import {createMainnetSimulationFixture} from './mainnet-simulation-fixture.mjs';
import {createMainnetReadOnlyCandidate} from '../server/mainnet-readonly-candidate.mjs';
import {createContract,fundingAddress,reviewCorroboratedMainnetInitialFunding,reviewCorroboratedMainnetRelease,signCorroboratedMainnetInitialFunding,signCorroboratedMainnetRelease} from '../src/contract-engine.mjs';
import {createOwnerWebGateway} from '../server/owner-web-gateway.mjs';
import {createOwnerWebClient} from '../web/owner-web-client.mjs';
import {ownerFeeEstimate} from '../server/owner-web-fees.mjs';
import {OWNER_MODE,OWNER_ORIGIN,ownerFundingQuote,parseOwnerClaimLink,ownerClaimLink,assertExactFundingReview,assertOwnerReleaseReview} from '../src/owner-web-policy.mjs';
const SECRET='ab'.repeat(32),AUTH='Basic '+Buffer.from('owner:'+SECRET).toString('base64');
const DIGEST=createHash('sha256').update(SECRET,'ascii').digest('hex'),HOST=new URL(OWNER_ORIGIN).host;
const TIP={network:'mainnet',hash:'11'.repeat(32),height:981300,medianTimePast:Math.floor(Date.now()/1000)-100};
const quote=()=>{const now=Date.now();return {network:'mainnet',source:'two-public-estimates',rate:2,issuedMs:now,expiresMs:now+60000};};
test('owner gateway rejects unauthenticated assets, cross-origin API, writes and arbitrary paths',async()=>{
  let calls=0,enabled=true,synthetic=false;
  const server=createOwnerWebGateway({operatorApproved:true,tokenDigest:DIGEST,enabled:()=>enabled,
    feeQuote:async()=>quote(),read:{execute:async(op,body)=>{calls++;assert.equal(op,'tip');assert.deepEqual(body,{});return {status:200,body:synthetic?{...TIP,rehearsal:true}:TIP};}}});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const port=server.address().port;
  const call=(path,{auth=AUTH,host=HOST,origin=OWNER_ORIGIN,site='same-origin',method='GET',body='{}'}={})=>
    new Promise((resolve,reject)=>{
      const headers={host,'sec-fetch-site':site};if(auth)headers.authorization=auth;
      if(method==='POST')Object.assign(headers,{origin,'content-type':'application/json','content-length':Buffer.byteLength(body)});
      const req=request({host:'127.0.0.1',port,path,method,headers},r=>{let raw='';r.on('data',c=>raw+=c);r.on('end',()=>resolve({status:r.statusCode,headers:r.headers,raw}));});
      req.on('error',reject);req.end(method==='POST'?body:undefined);
    });
  try{
    for(const path of ['/web/index.html','/web/fundraiser.mjs','/vendor/btc-signer.js','/api/tip']){
      assert.equal((await call(path,{auth:''})).status,401);
      assert.equal((await call(path,{auth:'Basic '+Buffer.from('owner:wrong').toString('base64')})).status,401);
    }
    assert.equal((await call('/web/index.html',{host:'www.bc1q21.com'})).status,403);
    const page=await call('/web/index.html');
    assert.equal(page.status,200);assert.match(page.raw,/data-owner-web-readonly/);assert.match(page.raw,/Payments and recovery-word entry are not enabled/);
    assert.doesNotMatch(page.raw,/<script type="module" src="\.\/fundraiser\.mjs"/);
    assert.equal((await call('/web/fundraiser.mjs')).status,404);
    assert.equal((await call('/vendor/btc-signer.js')).status,404);
    assert.match(page.headers['cache-control'],/no-store/);assert.match(page.headers['content-security-policy'],/frame-ancestors 'none'/);
    assert.equal(page.headers['x-frame-options'],'DENY');
    assert.equal((await call('/tools/run-private-pilot.mjs')).status,404);
    assert.equal((await call('/web/index.html?utm_source=chatgpt.com')).status,404);
    for(const op of ['preflight','broadcast','simulate-maturity','simulate-payment','sendrawtransaction','getblockchaininfo','snapshot'])
      assert.equal((await call('/api/'+op,{method:'POST'})).status,404);
    assert.equal((await call('/api/tip',{method:'POST',origin:'https://www.bc1q21.com'})).status,403);
    assert.equal((await call('/api/tip',{method:'POST',site:'same-site'})).status,403);
    assert.equal((await call('/api/tip',{method:'POST',body:'{"words":"test"}'})).status,400);
    assert.equal(calls,0);
    const cap=await call('/api/capabilities',{method:'POST'});assert.equal(cap.status,200);assert.deepEqual(JSON.parse(cap.raw),{mode:OWNER_MODE,data:{network:'mainnet',paymentsEnabled:false}});
    const tip=await call('/api/tip',{method:'POST'});assert.equal(tip.status,200);assert.deepEqual(JSON.parse(tip.raw),{mode:OWNER_MODE,data:TIP});
    synthetic=true;assert.equal((await call('/api/tip',{method:'POST'})).status,503);
    enabled=false;assert.equal((await call('/api/tip',{method:'POST'})).status,503);assert.equal((await call('/web/index.html')).status,503);
  }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
test('browser rejects fixtures, unexpected capabilities and wrong origin; requests public fields only',async()=>{
  assert.throws(()=>createOwnerWebClient({origin:'http://127.0.0.1:18765'}));
  let body={mode:OWNER_MODE,data:{network:'mainnet',paymentsEnabled:false}};
  const client=createOwnerWebClient({origin:OWNER_ORIGIN,fetcher:async(url,opts)=>{
    assert.ok(url.startsWith(OWNER_ORIGIN+'/api/'));assert.equal(opts.credentials,'same-origin');assert.equal(opts.redirect,'error');
    assert.equal(opts.body,'{}');return new Response(JSON.stringify(body),{headers:{'content-type':'application/json'}});
  }});
  assert.equal((await client.capabilities()).paymentsEnabled,false);
  assert.equal(client.broadcast,undefined);assert.equal(client.simulatePayment,undefined);
  body={mode:OWNER_MODE,data:{network:'mainnet',paymentsEnabled:false,rehearsal:true}};await assert.rejects(client.capabilities());
  body={mode:'fixture',data:{network:'mainnet',paymentsEnabled:false}};await assert.rejects(client.capabilities());
  body={mode:OWNER_MODE,data:{network:'mainnet',paymentsEnabled:true}};await assert.rejects(client.capabilities());
});
test('two fresh anonymous fee estimates, explicit ceiling, no fallback on error/disagreement',async()=>{
  const now=Date.now(),seen=[];
  const load=async(url,opts)=>{seen.push(url);assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');
    return new Response(JSON.stringify(url.includes('mempool.space')?{halfHourFee:2,minimumFee:1}:{'3':2.1}),{headers:{'content-type':'application/json'}});};
  const q=await ownerFeeEstimate({fetcher:load,now:()=>now,enabled:()=>true});
  assert.equal(q.rate,3);assert.equal(q.expiresMs,now+60000);assert.equal(seen.length,2);
  assert.equal(ownerFundingQuote(10000,q,now).total,11585);
  assert.throws(()=>ownerFundingQuote(10000,q,now+60000));assert.throws(()=>ownerFundingQuote(9999,q,now));assert.throws(()=>ownerFundingQuote(20001,q,now));
  for(const other of [0,500,1001,undefined])await assert.rejects(ownerFeeEstimate({now:()=>now,enabled:()=>true,fetcher:async url=>
    new Response(JSON.stringify(url.includes('mempool.space')?{halfHourFee:2,minimumFee:1}:{'3':other}),{headers:{'content-type':'application/json'}})}));
  await assert.rejects(ownerFeeEstimate({now:()=>now,enabled:()=>true,fetcher:()=>Promise.reject(Error('offline'))}));
});
test('pilot exact funding stops on excess, partial, unconfirmed, omitted or multiple inputs',()=>{
  const now=Date.now(),q=ownerFundingQuote(10000,{network:'mainnet',source:'two-public-estimates',rate:2,issuedMs:now,expiresMs:now+60000},now);
  const r={network:'mainnet',coverage:'verified-known-outputs',contributionSats:10000,setupFeeSats:1000,feeRate:2,minerFeeSats:390,inputSats:11390,changeSats:0,inputs:[{value:11390}],pending:[],zeroValue:[],reportedConfirmedCount:1,reportedPendingCount:0,unverifiedReportedConfirmedCount:0,verifiedOutputCount:1,outputs:[{},{}]};
  assert.equal(assertExactFundingReview(q,r),r);
  for(const diff of [{inputSats:11389},{changeSats:1000},{inputs:[{value:10000},{value:1390}]},{reportedPendingCount:1},{unverifiedReportedConfirmedCount:1},{outputs:[{},{},{}]},{minerFeeSats:391}])assert.throws(()=>assertExactFundingReview(q,{...r,...diff}));
});
test('claim URLs keep only the public date/address in a stable HTTPS fragment; release caps and maturity',()=>{
  const date='2030-01-01',address='3'+'a'.repeat(33),link=ownerClaimLink({network:'mainnet',date,address});
  assert.equal(parseOwnerClaimLink(link).address,address);assert.equal(parseOwnerClaimLink(link).date,date);
  for(const bad of [link.replace(OWNER_ORIGIN,'http://127.0.0.1:18765'),link.replace(OWNER_ORIGIN,'https://www.bc1q21.com'),link.replace('/web/index.html','/web/index.html?secret=1'),link+'&words=secret',link.replace(date,'2030-02-31')])assert.throws(()=>parseOwnerClaimLink(bad));
  const lock=Date.parse(date+'T00:00:00Z')/1000,now=(lock+1000)*1000;
  const r={network:'mainnet',coverage:'verified-known-outputs',mature:true,scopeMedianTimePast:lock+1,confirmedSats:10000,unverifiedReportedConfirmedCount:0,reportedConfirmedCount:1,verifiedOutputCount:1,deferred:[],batches:[{inputSats:10000,feeSats:630,outputSats:9370,inputs:[{}]}]};
  assert.equal(assertOwnerReleaseReview(r,lock,now).outputSats,9370);
  assert.throws(()=>assertOwnerReleaseReview(r,lock,lock*1000));assert.throws(()=>assertOwnerReleaseReview({...r,scopeMedianTimePast:lock},lock,now));
  assert.throws(()=>assertOwnerReleaseReview({...r,batches:[{...r.batches[0],inputSats:100001}]},lock,now));
});

test('separate service requires owner permit, permanently stops on revocation, and has no write capability',async()=>{
  let present=true,mode=0o444;
  const control=ownerWebControl(path=>{
    if(path.endsWith('/permit-read')){
      if(!present)throw Error('absent');
      return {uid:0,gid:0,mode,nlink:1,size:0,isFile:()=>true};
    }
    return {uid:0,gid:0,mode:0o755,isDirectory:()=>true};
  });
  assert.equal(control(),true);mode=0o644;assert.equal(control(),false);mode=0o444;assert.equal(control(),false);
  const id='ab'.repeat(32);
  for(const [method,args] of [['sendrawtransaction',['00',0.01,0]],['testmempoolaccept',[['00'],0.01]],['getnetworkinfo',[]],['getrawtransaction',[id,1,id]],['gettxout',[id,0,false]],['getblockchaininfo',['secret']]])assert.equal(ownerReadParams(method,args),false);
  for(const [method,args] of [['getchainstates',[]],['getblockhash',[1]],['getrawtransaction',[id,0,id]],['gettxout',[id,0,true]],['decoderawtransaction',['00']]])assert.equal(ownerReadParams(method,args),true);
  await assert.rejects(createOwnerWebCoreReader({operatorApproved:false,enabled:()=>true}));
  await assert.rejects(createOwnerWebCoreReader({operatorApproved:true,enabled:()=>false}));
  const child=spawnSync(process.execPath,['tools/run-owner-web-reader.mjs','--owner-approved-private-web-read-only'],{cwd:new URL('../',import.meta.url),env:{PATH:process.env.PATH},encoding:'utf8',timeout:5000});
  assert.equal(child.status,1);assert.equal(child.stdout,'');assert.match(child.stderr,/^Owner web reader stopped\n$/);
  const unit=readFileSync(new URL('../infrastructure/production-candidate/bc1q21-fundraiser-web-reader.service.review',import.meta.url),'utf8');
  assert.match(unit,/^# REVIEW ONLY/);assert.match(unit,/User=bc1q21-fundraiser-web/);assert.match(unit,/LoadCredential=core-reader:/);
  assert.doesNotMatch(unit,/LoadCredential=.*submitter|\[Install\]|ExecStart=.*pilot|ReadWritePaths=/);
});
test('exact funding/release policy agrees with actual engine reviews, without submitting',async()=>{
  const f=createMainnetSimulationFixture({automaticDeposit:false});
  const date=new Date(Date.now()+86400000).toISOString().slice(0,10);
  const {contract,recovery}=createContract({date,network:'mainnet',medianTimePast:Math.floor(Date.now()/1000)-60});
  const candidate=createMainnetReadOnlyCandidate({network:'mainnet',operatorApproved:true,rpc:f.rpc,enabled:f.enabled,fetcher:f.fetcher,wallClock:f.wallClock});
  const funding=fundingAddress(recovery);
  const q=ownerFundingQuote(10000,quote());
  f.fakeDeposit(funding,q.total);
  const fundingSnapshot=(await candidate.execute('funding-window',{address:funding})).body;
  const review=reviewCorroboratedMainnetInitialFunding({recovery,snapshot:fundingSnapshot,contributionSats:q.contribution,feeRate:q.rate,maxTotalFeeSats:2000});
  assertExactFundingReview(q,review);
  const tx=signCorroboratedMainnetInitialFunding({recovery,snapshot:fundingSnapshot,approvedReview:review,acknowledgeIncompleteCoverage:true});
  assert.equal(tx.feeSats,q.fee);
  f.fakeDeposit(contract.address,10000);f.mature(contract.address,date);
  const releaseSnapshot=(await candidate.execute('release-window',{address:contract.address})).body;
  const destination=globalThis.btcSigner.p2wpkh(globalThis.btcSigner.hex.decode(contract.publicKey),globalThis.btcSigner.NETWORK).address;
  const claimReview=reviewCorroboratedMainnetRelease({contract,snapshot:releaseSnapshot,destination,feeRate:2,maxTotalFeeSats:2000});
  const batch=assertOwnerReleaseReview(claimReview,contract.locktime,f.wallClock());
  const claim=signCorroboratedMainnetRelease({recovery,snapshot:releaseSnapshot,approvedReview:claimReview,acknowledgeIncompleteCoverage:true});
  assert.equal(claim.outputSats,batch.outputSats);assert.equal(claim.feeSats,batch.feeSats);assert.equal(claim.inputSats,60000);
  assert.deepEqual(f.submitted,[]);assert.ok(!f.calls.includes('testmempoolaccept')&&!f.calls.includes('sendrawtransaction'));
});
