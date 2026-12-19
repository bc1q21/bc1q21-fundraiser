// Synthetic backup retained only within this isolated browser profile.
const result=document.getElementById('result'),frame=document.getElementById('app');
let phase='init';
const wait=async(fn,m)=>{for(let i=0;i<400;i++){if(fn())return;await new Promise(r=>setTimeout(r,50));}throw Error(typeof m==='function'?m():m);};
const ok=(v,m)=>{if(!v)throw Error(m);};
async function action(marker,address='',date=''){
  result.dataset.address=address;result.dataset.date=date;result.dataset.ready='';result.textContent='WAIT: '+marker;
  await wait(()=>result.dataset.ready===marker,'Fixture action timed out');
}
try{
  await wait(()=>frame.contentDocument?.getElementById('date')?.min,'Application not ready');
  const w=frame.contentWindow,d=frame.contentDocument,$=id=>d.getElementById(id);
  const click=id=>$(id).click(),check=id=>{$(id).checked=true;$(id).dispatchEvent(new w.Event('change'));};
  const set=(id,v)=>{$(id).value=v;$(id).dispatchEvent(new w.Event('input'));};
  const select=(id,data)=>{const dt=new w.DataTransfer();dt.items.add(new w.File([JSON.stringify(data)],id+'.json',{type:'application/json'}));$(id).files=dt.files;$(id).dispatchEvent(new w.Event('change'));};
  const readLink=async id=>(await fetch($(id).href)).json();
  const ready=async prefix=>wait(()=>$('status').textContent.startsWith(prefix),()=> $('status').textContent);
  ok(d.body.dataset.mainnetRehearsal==='fixture-only'&&$('testNotice').textContent.includes('DO NOT SEND REAL BITCOIN'),'Simulation marker missing');
  phase='create and backup';
  set('title','Synthetic mainnet rehearsal');set('beneficiary','Fixture only');set('story','Simulation only. Never donate.');const releaseDate=$('date').min;set('date',releaseDate);
  check('permission');click('generate');await ready('Contract created locally.');
  const recovery=await readLink('backupDownload');ok(recovery.network==='mainnet'&&recovery.rehearsal===true,'Incorrect simulation backup');
  select('backupCheck',recovery);check('savedPrivate');click('verifyBackup');await ready('Private backup verified.');
  ok($('initialQR').hidden&&$('initialQR').width===0,'Real funding QR exposed');
  phase='funding approval and submission';
  click('reviewFund');await ready('Review all amounts');check('fundApprove');ok($('signFund').disabled,'Coverage approval missing');
  check('fundCoverageApprove');click('signFund');await ready('Signed locally, not broadcast.');
  const initial=await readLink('fundExport');ok(initial.network==='mainnet'&&initial.rehearsal&&initial.setupFeeSats===1000&&initial.contractSats===10000,'Funding terms changed');
  ok($('broadcastFund').disabled,'Preflight bypass');click('preflightFund');await ready('Node accepted the funding preflight');click('broadcastFund');await ready('Simulated funding accepted.');
  click('verifyReceipt');await ready('Initial funding is not confirmed');
  await action('confirm-funding',recovery.address);
  click('verifyReceipt');await ready('Exact initial output confirmed');
  ok($('publicText').value.includes('MAINNET-SHAPED SIMULATION')&&!$('publicText').value.includes(recovery.address)&&$('publicText').value.includes('example.invalid'),'Public preview leaked usable address');
  click('saveText');await ready('Public text download requested.');check('savedPublic');click('finish');await ready('Fundraiser session cleared.');
  phase='release before maturity';
  click('releaseTab');select('releaseFile',recovery);click('loadRelease');await ready('Simulated mainnet recovery verified.');
  // Fixture destination is the derived mainnet-format funding address of the synthetic package, not a real wallet.
  const b=w.btcSigner;const destination=b.p2wpkh(b.hex.decode(recovery.publicKey),b.NETWORK).address;
  set('destination',destination);click('reviewRelease');await ready('Not mature');check('releaseApprove');ok($('signRelease').disabled,'Premature release allowed');
  phase='mature and accumulate';
  await action('mature',recovery.address,releaseDate);
  click('reviewRelease');await ready('Review exact destination');const review=JSON.parse($('releaseReview').textContent);
  ok(review.firstBatch.inputSats===60000&&review.firstBatch.inputs.length===3,'Initial plus two deposits not collected');
  check('releaseApprove');ok($('signRelease').disabled,'Coverage approval missing');check('coverageApprove');
  click('signRelease');await ready('Signed locally, not broadcast.');const release=await readLink('releaseExport');
  ok(release.inputSats===60000&&release.outputSats+release.feeSats===60000&&release.rehearsal,'Release accounting mismatch');
  ok($('broadcastRelease').disabled,'Preflight bypass');click('preflightRelease');await ready('Node accepted the release preflight');click('broadcastRelease');await ready('Simulated release accepted.');
  result.dataset.txid=release.txid;result.dataset.net=String(release.outputSats);await action('confirm-release',recovery.address);
  check('savedRelease');click('finishRelease');await ready('Release session cleared.');
  ok(!$('releaseExport').hasAttribute('href')&&!$('paperWords').value&&!$('releaseFile').value&&!w.localStorage.length&&!w.sessionStorage.length,'Session data retained');
  result.textContent='PASS: mainnet-shaped browser lifecycle, simulated confirmed setup + two deposits, no live funding QR, maturity/approval/preflight gates, exact receipt and cleanup';
}catch(e){result.textContent='FAIL: '+phase+' — '+e.message;}
