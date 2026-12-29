// Browser fixture: the parent retains synthetic backup data only in browser.
// Node test orchestrator receives public addresses/phase markers, no secrets.
const result=document.getElementById('result'),frame=document.getElementById('app');
let phase='initialization';
const wait=async(fn,message)=>{for(let i=0;i<400;i++){if(fn())return;await new Promise(r=>setTimeout(r,50));}throw Error(typeof message==='function'?message():message);};
const pause=()=>new Promise(r=>setTimeout(r,250));
const ok=(v,m)=>{if(!v)throw Error(m);};
async function nodeAction(marker,address=''){
  result.dataset.address=address;result.dataset.ready='';result.textContent='WAIT: '+marker;
  await wait(()=>result.dataset.ready===marker,'Node test action timed out');await pause();
}
try{
  await wait(()=>frame.contentDocument?.getElementById('date')?.min,'Application not ready');
  const w=frame.contentWindow,d=frame.contentDocument,$=id=>d.getElementById(id);
  const click=id=>$(id).click(),status=()=>$('status').textContent;
  const ready=async(prefix)=>{await wait(()=>status().startsWith(prefix),()=>status());await pause();};
  const set=(id,v)=>{$(id).value=v;$(id).dispatchEvent(new w.Event('input'));};
  const check=id=>{$(id).checked=true;$(id).dispatchEvent(new w.Event('change'));};
  const select=(id,data)=>{const dt=new w.DataTransfer();dt.items.add(new w.File([JSON.stringify(data)],id+'.json',{type:'application/json'}));$(id).files=dt.files;$(id).dispatchEvent(new w.Event('change'));};
  const readLink=async id=>(await fetch($(id).href)).json();
  ok(d.body.dataset.connected==='regtest','Not connected regtest');
  const scoped=d.body.dataset.releaseWindow==='regtest',candidate=d.body.dataset.productionCandidate==='regtest';
  phase='create and verify private backup';
  set('title','Synthetic connected fundraiser');set('beneficiary','Synthetic beneficiary');set('story','Synthetic story, never transmitted.');set('date','2030-01-01');
  check('permission');click('generate');await ready('Contract created locally.');
  const recovery=await readLink('backupDownload');ok(recovery.network==='regtest','Wrong network');select('backupCheck',recovery);check('savedPrivate');click('verifyBackup');await ready('Private backup verified.');
  const funding=$('fundAddress').textContent;
  phase='fund real regtest address';
  await nodeAction('fund',funding);
  click('reviewFund');await ready('Review all amounts');check('fundApprove');
  if(candidate){
    ok(!$('fundCoverageWarning').hidden&&$('signFund').disabled,'Missing funding coverage approval');
    ok(JSON.parse($('fundReview').textContent).inputSats===30000,'Initial omitted view mismatch');
    check('fundCoverageApprove');await nodeAction('funding-reveal',funding);
    click('signFund');await ready('Signing failed');ok($('signFund').disabled&&!$('fundCoverageApprove').checked&&!$('fundApprove').checked,'Stale funding approval retained');
    click('reviewFund');await ready('Review all amounts');ok(JSON.parse($('fundReview').textContent).inputSats===33000,'Revealed funding not included');
    check('fundCoverageApprove');check('fundApprove');
  }
  ok(!$('signFund').disabled,'Connected approval not enabled');
  click('signFund');await ready('Signed locally, not broadcast.');ok($('broadcastFund').disabled,'Broadcast enabled without node preflight');
  const initial=await readLink('fundExport');ok(initial.contractSats===10000&&initial.setupFeeSats===1000,'Initial fee mismatch');
  click('preflightFund');await ready('Node accepted the funding preflight');click('broadcastFund');await ready('Test funding broadcast accepted.');
  phase='confirmed receipt';
  // The node has not mined funding yet. Public sharing must remain gated.
  click('verifyReceipt');await ready('Initial funding is not confirmed');ok($('sharePanel').hidden,'Unconfirmed funding enabled public export');
  await nodeAction('confirm-funding',recovery.address);
  click('verifyReceipt');await ready(candidate?'Exact initial output confirmed':'Initial contribution and one-time fee verified');ok(!$('sharePanel').hidden,'Public export missing');
  const poster=$('publicText').value;ok(poster.includes(recovery.address)&&!poster.includes(recovery.words),'Public content mismatch');
  // Capture actual public export locally; no public poster goes to relay.
  const caps={},orig=w.HTMLAnchorElement.prototype.click;w.HTMLAnchorElement.prototype.click=function(){caps[this.download]=this.href;};
  click('savePNG');await wait(()=>caps['fundraiser-public-regtest.png'],'PNG not generated');
  const png=await (await fetch(caps['fundraiser-public-regtest.png'])).arrayBuffer();ok(png.byteLength>5000,'PNG too small');
  w.HTMLAnchorElement.prototype.click=orig;check('savedPublic');click('finish');await ready('Fundraiser session cleared');
  phase='additional donations';
  await nodeAction('donate',recovery.address);
  click('releaseTab');$('paperWords').closest('details').open=true;set('paperWords',recovery.words);set('paperDate',recovery.date);set('paperAddress',recovery.address);
  click('loadPaper');await ready('Regtest recovery verified.');ok(!$('paperWords').value,'Private words field not cleared');
  ok(result.dataset.recipient,'Test recipient unavailable');set('destination',result.dataset.recipient);
  click('reviewRelease');await ready('Not mature');check('releaseApprove');ok($('signRelease').disabled,'Early signing enabled');
  await nodeAction('mature',recovery.address);
  if(scoped){
    phase='scope outage and disagreement';
    frame.width='390';await pause(); // Exercise actual narrow iframe layout.
    ok(!$('coverageWarning').hidden&&$('coverageWarning').textContent.includes('Other deposits may exist'),'Missing scope warning');
    click('reviewRelease');await ready('Unable to verify a batch');ok($('signRelease').disabled&&$('coverageSummary').hidden,'Outage allowed sign or showed stale tally');
    await nodeAction('restore-availability',recovery.address);
    click('reviewRelease');await ready('Unable to verify a batch');ok($('signRelease').disabled&&$('releaseReview').textContent==='','Disagreement allowed sign');
    await nodeAction('restore-agreement',recovery.address);
    phase='verified batch and approval';
    click('reviewRelease');await ready('Review exact destination');
    const r=JSON.parse($('releaseReview').textContent);
    ok(r.completeness==='not-proven'&&r.verifiedConfirmedSats===37000&&r.reportedConfirmedCount===3&&r.reportedPendingCount===1&&r.unverifiedReportedConfirmedCount===1,'Scope counts incorrect');
    ok($('coverageGross').textContent.includes('37,000')&&$('coverageFees').textContent.includes('740')&&$('coverageNet').textContent.includes('36,260'),'Incorrect displayed batch amounts');
    ok(!$('coverageApproveLabel').hidden&&d.documentElement.scrollWidth<=d.documentElement.clientWidth,'Coverage not usable at narrow viewport');
    check('releaseApprove');ok($('signRelease').disabled,'Missing coverage acknowledgment accepted');
    check('coverageApprove');ok(!$('signRelease').disabled,'Two approvals not enabled');
    await nodeAction('changed-review',recovery.address);
    click('signRelease');await ready('Release signing failed');ok($('signRelease').disabled&&$('releaseSigned').hidden&&!$('coverageApprove').checked&&$('coverageSummary').hidden,'Stale scope not invalidated');
    await nodeAction('restore-hidden',recovery.address);
    // Return for the next batch by finishing and reopening the saved private
    // package. No private state or signing approval is retained by the app.
    async function claimWindow(i,gross){
      phase='claim window '+i;
      click('reviewRelease');await ready('Review exact destination');
      const review=JSON.parse($('releaseReview').textContent);
      ok(review.firstBatch.inputSats===gross&&review.completeness==='not-proven','Unexpected verified input total');
      ok(!$('releaseApprove').checked&&!$('coverageApprove').checked&&$('signRelease').disabled,'Approval was retained');
      check('coverageApprove');ok($('signRelease').disabled,'Coverage acknowledgment bypassed normal approval');
      check('releaseApprove');click('signRelease');await ready('Signed locally, not broadcast.');
      ok($('broadcastRelease').disabled&&!$('paperWords').value&&!$('releaseFile').value,'Preflight or private cleanup gate failed');
      const release=await readLink('releaseExport');ok(release.inputSats===gross&&release.outputSats+release.feeSats===gross,'Wrong scoped release amounts');
      click('preflightRelease');await ready('Node accepted the release preflight');click('broadcastRelease');
      await ready('Test release broadcast accepted. Not yet confirmed.');ok($('coverageNext').textContent.includes('zero result'),'Missing follow-up warning');
      result.dataset.receipt=String(release.outputSats);result.dataset.gross=String(release.inputSats);result.dataset.fee=String(release.feeSats);result.dataset.txid=release.txid;
      await nodeAction('confirm-window-'+i,recovery.address);
      check('savedRelease');click('finishRelease');await ready('Release session cleared');
      ok(!w.localStorage.length&&!w.sessionStorage.length&&!$('releaseExport').hasAttribute('href')&&!$('coverageApprove').checked&&$('coverageSummary').hidden&&$('coverageWarning').hidden&&!$('paperWords').value,'Session cleanup failed');
    }
    async function reopen(){
      select('releaseFile',recovery);click('loadRelease');await ready('Regtest recovery verified.');
      set('destination',result.dataset.recipient);ok(!$('coverageWarning').hidden,'Warning lost after reload');
    }
    await claimWindow(1,37000);await reopen();await claimWindow(2,27000);await reopen();
    phase='common omission zero view';
    click('reviewRelease');await ready('No eligible verified batch found. Other deposits may exist');
    ok($('signRelease').disabled&&$('coverageApproveLabel').hidden&&JSON.parse($('releaseReview').textContent).verifiedOutputCount===0&&!$('coverageWarning').hidden,'Zero incorrectly treated as exhausted or claimable');
    await nodeAction('reveal-omission',recovery.address);
    await claimWindow(3,30000);
    result.textContent='PASS: scoped browser release with narrow layout, outage/disagreement, stale review, two approvals, pending exclusion, zero-view warning, three confirmed batches and cleanup';
  }else{
  click('reviewRelease');await ready('Review exact destination');const review=JSON.parse($('releaseReview').textContent);
  ok(review.confirmedSats===65000&&review.firstBatch.inputs.length===3,'Not all deposits discovered');
  check('releaseApprove');click('signRelease');await ready('Signed locally, not broadcast.');ok($('broadcastRelease').disabled,'Release broadcast enabled without preflight');
  const release=await readLink('releaseExport');ok(release.inputSats===65000&&release.outputSats+release.feeSats===65000,'Release amount mismatch');
  click('preflightRelease');await ready('Node accepted the release preflight');click('broadcastRelease');await ready('Test release broadcast accepted.');
  phase='verify net receipt';
  result.dataset.receipt=String(release.outputSats);result.dataset.txid=release.txid;
  await nodeAction('confirm-release',recovery.address);check('savedRelease');click('finishRelease');await ready('Release session cleared');
  ok(!w.localStorage.length&&!w.sessionStorage.length&&!$('releaseExport').hasAttribute('href'),'Session cleanup failed');
  result.textContent='PASS: connected browser signed locally, Core preflight and explicit broadcast, confirmation gate, three-output mature sweep and cleanup';
  }
}catch(e){result.textContent='FAIL: '+phase+' — '+e.message;}
