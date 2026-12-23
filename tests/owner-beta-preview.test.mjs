import test from 'node:test';
import assert from 'node:assert/strict';
import {ownerBetaPreview} from '../tools/serve-owner-beta-preview.mjs';
import {createContract,fundingAddress,reviewCorroboratedMainnetInitialFunding,signCorroboratedMainnetInitialFunding} from '../src/contract-engine.mjs';
test('owner website preview is loopback fixture only; simulate and confirm funding without a live transport',async()=>{
  const {server,stop}=ownerBetaPreview();
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:'+server.address().port;
  const post=(op,body,from=origin)=>fetch(origin+'/api/'+op,{method:'POST',headers:{origin:from,'content-type':'application/json'},body:JSON.stringify(body)});
  try{
    const page=await fetch(origin+'/web/index.html');
    assert.equal(page.status,200);
    assert.match(await page.text(),/data-mainnet-rehearsal="fixture-only"/);
    assert.match(page.headers.get('content-security-policy'),/connect-src 'self'/);
    assert.equal((await fetch(origin+'/tools/serve-owner-beta-preview.mjs')).status,404);
    assert.equal((await post('tip',{},'https://example.invalid')).status,403);
    assert.equal((await post('getblockchaininfo',{})).status,404);
    assert.equal((await post('tip',{secret:'never accepted'})).status,400);
    const tip=await (await post('tip',{})).json();
    assert.equal(tip.rehearsal,true);
    const date=new Date(Date.now()+86400000).toISOString().slice(0,10);
    const {recovery}=createContract({date,network:'mainnet',medianTimePast:tip.medianTimePast});
    const snapshot=await (await post('funding-window',{address:fundingAddress(recovery)})).json();
    assert.equal(snapshot.rehearsal,true);
    const review=reviewCorroboratedMainnetInitialFunding({recovery,snapshot,contributionSats:10000,feeRate:2,maxTotalFeeSats:10000});
    const signed=signCorroboratedMainnetInitialFunding({recovery,snapshot,approvedReview:review,acknowledgeIncompleteCoverage:true});
    const body={hex:signed.hex,txid:signed.txid,feeSats:signed.feeSats};
    assert.notEqual((await post('broadcast',{...body,approved:true})).status,200);
    assert.equal((await post('preflight',body)).status,200);
    const sent=await (await post('broadcast',{...body,approved:true})).json();
    assert.equal(sent.rehearsal,true);assert.equal(sent.accepted,true);
    const receipt=await (await post('receipt',{txid:signed.txid})).json();
    assert.equal(receipt.rehearsal,true);assert.equal(receipt.txid,signed.txid);
    assert.equal(receipt.coverage,'exact-confirmed-outpoint');
    stop();assert.equal((await post('tip',{})).status,503);
  }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
