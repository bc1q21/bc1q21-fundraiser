// Runs actual application in a fresh synthetic browser session. All key
// material is generated in-memory; never printed or transmitted.
import {fundingAddress} from '../src/contract-engine.mjs';
const result=document.getElementById('result'),frame=document.getElementById('app');
let phase='load';
const ok=(v,m)=>{if(!v)throw Error(typeof m==='function'?m():m);};
const wait=async (fn,m)=>{for(let i=0;i<160;i++){if(fn())return;await new Promise(r=>setTimeout(r,50));}throw Error(typeof m==='function'?m():m);};
const net={...globalThis.btcSigner.TEST_NETWORK,bech32:'bcrt'},b=globalThis.btcSigner;
try{
  await wait(()=>frame.contentDocument?.getElementById('generate')&&frame.contentDocument.getElementById('date').min,'app not initialized');
  const w=frame.contentWindow,d=frame.contentDocument,$=id=>d.getElementById(id);
  const set=(id,value)=>{$(id).value=value;$(id).dispatchEvent(new w.Event('input'));};
  const check=id=>{$(id).checked=true;$(id).dispatchEvent(new w.Event('change'));};
  const select=(id,data,type='application/json')=>{
    const dt=new w.DataTransfer();dt.items.add(new w.File([type==='application/json'?JSON.stringify(data):data],id+(type==='application/json'?'.json':'.png'),{type}));
    $(id).files=dt.files;$(id).dispatchEvent(new w.Event('change'));
  };
  const status=()=> $('status').textContent;
  const click=id=>$(id).click();
  const readLink=async id=>await (await fetch($(id).href)).json();
  const txFor=(address,n,value)=>{const tx=new b.Transaction();tx.addInput({txid:new Uint8Array(32).fill(n),index:n});tx.addOutput({script:b.OutScript.encode(b.Address(net).decode(address)),amount:BigInt(value)});return {txid:tx.id,vout:0,value,rawHex:tx.hex,confirmed:true,confirmations:1,unspent:true};};
  const snap=(rows,mtp)=>({network:'regtest',fresh:true,complete:true,tip:{hash:'11'.repeat(32),medianTimePast:mtp},utxos:rows});
  phase='responsive initial view';
  await $('retailLogo').decode();
  const logo=$('retailLogo'),headerTitle=d.querySelector('header.brand h1,header .brand h1');
  ok(logo.naturalWidth===375&&logo.naturalHeight===211&&headerTitle?.textContent==='Fundraiser','official header missing');
  ok(w.getComputedStyle(headerTitle).color==='rgb(55, 91, 110)'&&w.getComputedStyle(headerTitle).fontWeight==='800','Retail header typography changed');
  const fits=()=>{const a=logo.getBoundingClientRect(),b=headerTitle.getBoundingClientRect();return a.width>0&&b.width>0&&a.right<=b.left&&b.right<=frame.clientWidth;};
  ok(fits(),'desktop header layout');ok(d.documentElement.scrollWidth<=frame.clientWidth+2,'desktop overflow');frame.width=390;await new Promise(r=>setTimeout(r,100));ok(d.documentElement.scrollWidth<=frame.clientWidth+2,'mobile overflow');ok(fits(),'mobile header layout');
  phase='campaign creation';
  set('title','Synthetic appeal');set('beneficiary','Synthetic beneficiary');set('story','Test story <script>literal text</script>.');set('date','2030-01-01');
  set('target','120000');set('beneficiaryLink','https://example.com/beneficiary');set('reference1','https://example.org/first');set('reference2','https://example.net/second');
  const picture=d.createElement('canvas');picture.width=80;picture.height=40;picture.getContext('2d').fillStyle='orange';picture.getContext('2d').fillRect(0,0,80,40);
  const image=await new Promise(r=>picture.toBlob(r,'image/png'));select('photo',image,'image/png');
  check('permission');click('generate');await wait(()=>!$('backupPanel').hidden||status().startsWith('Unable to create'),()=> 'creation failed: '+status());ok(!$('backupPanel').hidden,'creation failed: '+status());
  const recovery=await readLink('backupDownload');ok(recovery.network==='regtest'&&recovery.words.split(' ').length===12,'private backup');
  ok($('sharePanel').hidden,'public export available before funding');ok($('title').value===''&&!$('photo').files.length,'original story inputs not cleared');
  phase='backup gate';
  select('backupCheck',{...recovery,locktime:recovery.locktime-1});check('savedPrivate');click('verifyBackup');await wait(()=>status().startsWith('Backup did not match'),'bad backup not rejected');
  ok($('fundPanel').hidden,'funding allowed without backup');select('backupCheck',recovery);click('verifyBackup');await wait(()=>!$('fundPanel').hidden,'valid backup failed');
  ok(!$('backupDownload').hasAttribute('href'),'private Blob URL not revoked');
  phase='initial funding';
  const funding=fundingAddress(recovery), initial=snap([txFor(funding,5,30000)],recovery.locktime-86400);ok($('fundAddress').textContent===funding,'funding address mismatch');const fundingQR=$('initialQR'),pixels=fundingQR.getContext('2d').getImageData(0,0,fundingQR.width,fundingQR.height);const decodedFunding=globalThis.jsQR(pixels.data,pixels.width,pixels.height,{inversionAttempts:'dontInvert'});ok(decodedFunding?.data==='bitcoin:'+funding,'Initial funding QR mismatch');
  select('fundSnapshot',initial);click('reviewFund');await wait(()=>status().startsWith('Review all amounts'),()=> 'funding review failed: '+status());
  ok($('signFund').disabled,'initial signing enabled without approval');
  select('fundFresh',initial);check('fundApprove');ok(!$('signFund').disabled,'initial signing not enabled');click('signFund');await wait(()=>!$('fundSigned').hidden,()=> 'initial signing failed: '+status());
  const signed=await readLink('fundExport');ok(signed.setupFeeSats===1000&&signed.contractSats===10000,'incorrect funding terms');
  const signedRow={txid:signed.txid,vout:0,value:10000,rawHex:signed.hex,confirmed:true,confirmations:1,unspent:true};
  select('receipt',snap([{...signedRow,confirmed:false}],recovery.locktime-86400));click('verifyReceipt');await wait(()=>status().startsWith('Initial funding is not confirmed'),'unconfirmed funding not rejected');
  ok($('sharePanel').hidden,'unconfirmed funding allowed export');
  select('receipt',snap([signedRow],recovery.locktime-86400));click('verifyReceipt');await wait(()=>!$('sharePanel').hidden,()=> 'confirmed receipt failed: '+status());
  ok(!$('changeNotice').hidden&&$('changeNotice').textContent.includes(signed.changeSats.toLocaleString('en-US')+' sats')&&$('changeNotice').textContent.includes('unlocked temporary funding address'),'Missing exact change disclosure');
  phase='public exports';
  const publicText=$('publicText').value;
  ok(publicText.includes('bitcoin')||publicText.includes('Bitcoin'),'public text missing Bitcoin');
  ok(publicText.includes(recovery.address)&&publicText.includes('https://example.invalid/regtest/address/'+recovery.address),'address and tracking mismatch');
  ok(!publicText.includes(recovery.words)&&!publicText.includes(recovery.redeemScript),'private material leaked');
  ok(publicText.includes('<script>literal text</script>'),'story not rendered literally');
  ok($('poster').width===1240&&$('poster').height>900,'poster dimensions');
  ok(d.documentElement.scrollWidth<=frame.clientWidth+2,'mobile poster overflow');
  // Capture real generated Blob URLs, not a mocked exporter. Parent test
  // reads the synthetic files without external requests; test profile dies.
  const captures={};const orig=w.HTMLAnchorElement.prototype.click;w.HTMLAnchorElement.prototype.click=function(){captures[this.download]=this.href;orig.call(this);};
  click('savePNG');await wait(()=>captures['fundraiser-public-regtest.png'],()=> 'PNG export failed: '+status());
  const png=new Uint8Array(await (await fetch(captures['fundraiser-public-regtest.png'])).arrayBuffer());ok(png[0]===137&&png[1]===80&&png.length>5000,'PNG invalid');
  click('savePDF');await wait(()=>captures['fundraiser-public-regtest.pdf'],()=> 'PDF export failed: '+status());
  const pdfBytes=new Uint8Array(await (await fetch(captures['fundraiser-public-regtest.pdf'])).arrayBuffer());
  const pdf=new TextDecoder().decode(pdfBytes);ok(pdf.startsWith('%PDF-1.4')&&(pdf.match(/\/Subtype \/Link/g)||[]).length===7,'PDF link annotations invalid');
  ok(pdf.includes(Array.from(new TextEncoder().encode('https://bc1q21.com'),b=>b.toString(16).padStart(2,'0')).join('')),'fixed brand link missing');
  ok(!pdf.includes(recovery.words)&&!pdf.includes(recovery.redeemScript),'PDF private leak');
// Independently decode the actual exported PNG and the raster embedded in
// the generated PDF; jsQR is test-only, never loaded in application pages.
async function decodePair(blob){
  const bm=await createImageBitmap(blob);
  try{
    const canvas=document.createElement('canvas');canvas.width=bm.width;canvas.height=bm.height;
    const ctx=canvas.getContext('2d');ctx.drawImage(bm,0,0);
    const logoCanvas=document.createElement('canvas');logoCanvas.width=400;logoCanvas.height=360;
    const logoCtx=logoCanvas.getContext('2d');logoCtx.imageSmoothingEnabled=false;let footerTop=0;
    for(const density of [1,.90,.82,.74,.66,.58,.52,.46]){
      const logoW=Math.round(330*Math.max(.72,density)),logoH=Math.round(logoW*211/375);
      const y=canvas.height-Math.round(32*density)-logoH;
      logoCtx.fillStyle='#fff';logoCtx.fillRect(0,0,400,360);
      logoCtx.drawImage(canvas,62+295*logoW/375,y,80*logoW/375,72*logoH/211,0,0,400,360);
      const pixels=logoCtx.getImageData(0,0,400,360);
      if(globalThis.jsQR(pixels.data,pixels.width,pixels.height,{inversionAttempts:'dontInvert'})?.data==='https://bc1q21.com'){footerTop=y;break;}
    }
    ok(footerTop>0,'official website QR mismatch');
    const payloads=[];
    for(let half=0;half<2;half++){
      const x0=Math.floor(half*canvas.width/2),width=Math.floor(canvas.width/2),h=footerTop-24;
      const pixels=ctx.getImageData(x0,0,width,h),a=pixels.data;
      // Exclude the official branding footer (including its separate QR).
      // Synthetic poster uses black only for funding/tracking QR modules. Crop their dark
      // bounding region plus surrounding quiet zone; no encoder metadata.
      let left=width,top=h,right=-1,bottom=-1;
      for(let y=0;y<h;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4;if(a[i]<35&&a[i+1]<35&&a[i+2]<35){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}}
      ok(right>=left&&bottom>=top,'QR pixels missing');
      const pad=24,l=Math.max(0,left-pad),t=Math.max(0,top-pad),r=Math.min(width,right+pad+1),b=Math.min(h,bottom+pad+1);
      const crop=ctx.getImageData(x0+l,t,r-l,b-t);
      const qr=globalThis.jsQR(crop.data,crop.width,crop.height,{inversionAttempts:'dontInvert'});
      ok(!!qr,'Independent QR decode failed');payloads.push(qr.data);
    }
    return payloads;
  }finally{bm.close();}
}
const expected=['bitcoin:'+recovery.address,'https://example.invalid/regtest/address/'+recovery.address];
const actualPNG=await decodePair(new Blob([png],{type:'image/png'}));ok(JSON.stringify(actualPNG)===JSON.stringify(expected),'PNG QR payload mismatch');
const prefix=new TextEncoder().encode('stream\n');let streamAt=-1;
for(let n=0;n<pdfBytes.length-prefix.length;n++){if(prefix.every((v,i)=>pdfBytes[n+i]===v)){streamAt=n+prefix.length;break;}}
ok(streamAt>0,'PDF JPEG stream missing');
const header=new TextDecoder().decode(pdfBytes.slice(0,streamAt)),match=header.match(/\/Filter \/DCTDecode \/Length (\d+)/);
ok(!!match,'PDF JPEG length missing');
const pdfRaster=pdfBytes.slice(streamAt,streamAt+Number(match[1]));
const actualPDF=await decodePair(new Blob([pdfRaster],{type:'image/jpeg'}));ok(JSON.stringify(actualPDF)===JSON.stringify(expected),'PDF QR payload mismatch');
for(const url of expected){const hex=Array.from(new TextEncoder().encode(url),v=>v.toString(16).padStart(2,'0')).join('');ok(pdf.includes(hex),'PDF URI missing');}

  click('saveText');await wait(()=>captures['fundraiser-public-regtest.txt'],'text export failed');ok((await (await fetch(captures['fundraiser-public-regtest.txt'])).text())===publicText,'text export mismatch');w.HTMLAnchorElement.prototype.click=orig;
  check('savedPublic');click('finish');await wait(()=>!$('details').hidden,'finish failed');
  ok($('poster').width===0&&$('publicText').value===''&&!$('fundExport').hasAttribute('href')&&$('changeNotice').hidden&&!$('changeNotice').textContent,'cleanup failure');ok(w.localStorage.length===0&&w.sessionStorage.length===0,'persistent storage');
  phase='release';
  click('releaseTab');select('releaseFile',recovery);click('loadRelease');await wait(()=>!$('releaseControls').hidden,'release recovery failed');
  const destination=b.p2wpkh(b.hex.decode(recovery.publicKey),net).address;
  set('destination',destination);
  const deposits=[signedRow,txFor(recovery.address,6,25000),txFor(recovery.address,7,30000)];
  const early=snap(deposits,recovery.locktime);
  select('releaseSnapshot',early);click('reviewRelease');await wait(()=>status().startsWith('Not mature'),'premature review not rejected');
  select('releaseFresh',early);check('releaseApprove');ok($('signRelease').disabled,'premature signing enabled');
  const mature=snap(deposits,recovery.locktime+1);select('releaseSnapshot',mature);click('reviewRelease');await wait(()=>status().startsWith('Review exact destination'),()=> 'mature review failed: '+status());
  select('releaseFresh',mature);check('releaseApprove');click('signRelease');await wait(()=>!$('releaseSigned').hidden,()=> 'release signing failed: '+status());
  const claim=await readLink('releaseExport');ok(claim.inputSats===65000&&claim.outputSats+claim.feeSats===65000&&claim.destination===destination,'release accounting');
  check('savedRelease');click('finishRelease');ok($('releaseControls').hidden&&!$('releaseExport').hasAttribute('href')&&$('releaseFile').value==='','release cleanup');
  result.textContent='PASS: Fundraiser desktop/mobile, private backup gate, local funding, independently decoded PNG/PDF QRs, public text, mature multi-input release, cleanup';
}catch(e){result.textContent='FAIL: '+phase+' — '+e.message;}
