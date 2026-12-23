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
  set('title','Synthetic mainnet rehearsal');set('beneficiary','Fixture only');
  set('story',('A synthetic campaign story. Never donate real Bitcoin. ').repeat(20).slice(0,600));
  set('target','100000');ok($('target').value==='100,000','Target grouping');
  set('beneficiaryLink','https://example.com/beneficiary');set('reference1','https://example.org/first');set('reference2','https://example.net/second');
  const photo=d.createElement('canvas');photo.width=1000;photo.height=650;photo.getContext('2d').fillStyle='#d98223';photo.getContext('2d').fillRect(0,0,1000,650);
  const image=await new Promise(r=>photo.toBlob(r,'image/png'));
  const dt=new w.DataTransfer();dt.items.add(new w.File([image],'synthetic.png',{type:'image/png'}));$('photo').files=dt.files;
  const releaseDate=$('date').min;set('date',releaseDate);
  check('permission');click('generate');await ready('Write down your recovery words');
  const words=[...$('recoveryWords').children].map(x=>x.textContent).join(' '),address=$('contractAddress').textContent;
  ok(words.split(' ').length===12&&$('legacyBackup').hidden&&!$('backupDownload').hasAttribute('href')&&!$('cardDownload').hasAttribute('href'),'Recovery display or private download boundary');
  click('paperContinue');await ready('Ready for simulated payment');
  ok(!$('recoveryWords').children.length&&$('legacyFunding').hidden&&$('initialQR').hidden&&$('initialQR').width===0,'Recovery words or real funding QR exposed');
  phase='funding approval and submission';
  ok($('retailTotal').textContent.includes('10,000 sats')&&$('retailTotal').textContent.includes('1,000 sats')&&$('retailTotal').textContent.includes('11,390 sats'),'Exact payment summary missing');
  click('simulatePay');await ready('Payment submitted. Waiting for confirmation');
  ok($('simulatePay').disabled&&$('simulatePay').hidden,'Repeated submission enabled');
  await action('confirm-funding',address);
  click('checkSimReceipt');await ready('Exact initial output confirmed');
  ok($('publicText').value.includes('MAINNET-SHAPED SIMULATION')&&!$('publicText').value.includes(address)&&$('publicText').value.includes('example.invalid'),'Public preview leaked usable address');
  const poster=$('poster'),ctx=poster.getContext('2d');
  ok(poster.width===1240&&poster.height<=2100,'Photo poster did not use compact layout');
  const pixels=ctx.getImageData(0,0,poster.width,poster.height).data;
  let colored=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i]===217&&pixels[i+1]===130&&pixels[i+2]===35)colored++;
  ok(colored>10000,'Photo missing from poster');
  let savedPDF;const originalClick=w.HTMLAnchorElement.prototype.click;
  w.HTMLAnchorElement.prototype.click=function(){if(this.download==='fundraiser-MAINNET-SIMULATION.pdf')savedPDF=this.href;return originalClick.call(this);};
  click('savePDF');await ready('Public PDF download requested.');
  const pdf=await (await fetch(savedPDF)).text();ok(pdf.includes('/Count 1 /Kids')&&pdf.includes('/MediaBox [0 0 612 792]'),'Single printable PDF page missing');
  w.HTMLAnchorElement.prototype.click=originalClick;
  ok($('legacyText').hidden&&$('copyText').hidden,'Redundant text sharing exposed');check('savedPublic');click('finish');await ready('Fundraiser session cleared.');
  phase='release before maturity';
  click('releaseTab');set('paperDate',releaseDate);set('paperAddress',address);set('paperWords',words);click('loadPaper');await ready('Simulated mainnet recovery verified.');
  // Fixture destination is the derived mainnet-format funding address of the synthetic package, not a real wallet.
  const b=w.btcSigner;const destination=b.p2wpkh(b.hex.decode('0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798'),b.NETWORK).address;
  set('destination',destination);click('reviewRelease');await ready('Not mature');check('releaseApprove');ok($('signRelease').disabled,'Premature release allowed');
  phase='mature and accumulate';
  await action('mature',address,releaseDate);
  click('reviewRelease');await ready('Review exact destination');const review=JSON.parse($('releaseReview').textContent);
  ok(review.firstBatch.inputSats===60000&&review.firstBatch.inputs.length===3,'Initial plus two deposits not collected');
  check('releaseApprove');ok($('signRelease').disabled,'Coverage approval missing');check('coverageApprove');
  click('signRelease');await ready('Signed locally, not broadcast.');const release=JSON.parse($('releaseTx').textContent);ok(!$('releaseExport').hasAttribute('href'),'Private signed release download exposed');
  ok(release.inputSats===60000&&release.outputSats+release.feeSats===60000,'Release accounting mismatch');
  ok($('releaseApproval').hidden&&!$('broadcastRelease').disabled&&$('preflightRelease').hidden,'Separate release submission approval missing');click('broadcastRelease');await ready('Simulated release accepted.');
  result.dataset.txid=release.txid;result.dataset.net=String(release.outputSats);await action('confirm-release',address);
  check('savedRelease');click('finishRelease');await ready('Release session cleared.');
  ok(!$('releaseExport').hasAttribute('href')&&!$('paperWords').value&&!$('releaseFile').value&&!w.localStorage.length&&!w.sessionStorage.length,'Session data retained');
  result.textContent='PASS: mainnet-shaped browser lifecycle, simulated confirmed setup + two deposits, no live funding QR, maturity/approval/preflight gates, exact receipt and cleanup';
}catch(e){result.textContent='FAIL: '+phase+' — '+e.message;}
