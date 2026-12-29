// Actual headless browser with canonical HTTPS origin fulfilled from an
// entirely synthetic local gateway via DevTools interception. DNS blocked,
// no live endpoint, wallet, credentials or real broadcast. No secret dumps.
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm,unlink,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {request} from 'node:http';
import {createMainnetSimulationFixture} from './mainnet-simulation-fixture.mjs';
import {createMainnetReadOnlyCandidate} from '../server/owner-web-read-candidate.mjs';
import {createOwnerWebGateway} from '../server/owner-web-gateway.mjs';
import {createOwnerPaymentService} from '../server/owner-web-payment.mjs';
import {createOwnerPaymentJournal,createPublicPaymentJournal,ownerApprovalMatches} from '../server/owner-web-approval.mjs';
import {OWNER_ORIGIN} from '../src/owner-web-policy.mjs';
const delay=ms=>new Promise(r=>setTimeout(r,ms)),dir=await mkdtemp(join(tmpdir(),'owner-web-browser-'));
const journalDir=join(dir,'journal');await mkdir(journalDir,{mode:0o700});
const publicMode=process.env.PUBLIC_FUNDRAISER==="1";
const automatic=publicMode||process.env.AUTOMATIC_OWNER_WEB==="1";
const f=createMainnetSimulationFixture({automaticDeposit:false,allowPendingFunding:automatic});
const read=createMainnetReadOnlyCandidate({network:'mainnet',operatorApproved:true,rpc:f.rpc,fetcher:f.fetcher,enabled:f.enabled,wallClock:f.wallClock,maxLookups:10,maxOther:40,allowPendingFunding:automatic,publicMode});
const writer={rpc:(_i,m,...args)=>f.rpc(m,...args),submit:(i,before)=>{before();return f.rpc('sendrawtransaction',i.packet.hex,0.01,0);}};
let approval=null;
const payments=createOwnerPaymentService({operatorApproved:true,read,writer,approval:(i,n)=>automatic||ownerApprovalMatches(approval,i,n),journal:publicMode?createPublicPaymentJournal(journalDir):createOwnerPaymentJournal(journalDir,{automatic}),enabled:f.enabled,clock:f.wallClock,allowPendingFunding:automatic,publicMode});
const secret='ab'.repeat(32),auth='Basic '+Buffer.from('owner:'+secret).toString('base64');
const gateway=createOwnerWebGateway({operatorApproved:true,tokenDigest:createHash('sha256').update(secret).digest('hex'),read,enabled:f.enabled,paymentPilot:true,payments,automatic,publicMode,clock:f.wallClock,
  feeQuote:async()=>{const now=f.wallClock();return {network:'mainnet',source:'two-public-estimates',rate:2,issuedMs:now,expiresMs:now+60000};}});
await new Promise(r=>gateway.listen(0,'127.0.0.1',r));
const chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--disable-sync','--no-first-run',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1','--user-data-dir='+join(dir,'profile'),'about:blank'],{stdio:'ignore'});
let ws,failed=false,violation=false;chrome.on('error',()=>failed=true);
const count={};
try{
  let port;for(let n=0;n<100;n++){if(failed||chrome.exitCode!==null)throw Error('Chrome unavailable');try{port=Number((await readFile(join(dir,'profile','DevToolsActivePort'),'utf8')).split('\n')[0]);if(port)break;}catch{}await delay(100);}
  if(!port)throw Error('Browser startup failed');
  const target=(await(await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(t=>t.type==='page');
  ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
  const pending=new Map();let seq=0;
  const cmd=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
  async function intercept(p){
    const u=new URL(p.request.url);
    if(u.origin!==OWNER_ORIGIN){if(u.protocol!=='data:'&&u.protocol!=='blob:')violation=true;await cmd('Fetch.failRequest',{requestId:p.requestId,errorReason:'BlockedByClient'});return;}
    const body=p.request.postData||'',path=u.pathname+u.search;
    if(path.startsWith('/api/')){
      const op=path.slice(5);count[op]=(count[op]||0)+1;
      const fields={capabilities:[],tip:[],'fee-quote':[],'funding-window':['address'],'release-window':['address'],receipt:['txid'],
        'review-intent':['kind','hex','txid','feeSats','source','date','publicKey','destination','rate','inputSats','tip','height','mtp'],
        'submit-intent':['kind','hex','txid','feeSats','source','date','publicKey','destination','rate','inputSats','tip','height','mtp']}[op];
      const data=JSON.parse(body);if(!fields||p.request.method!=='POST'||Object.keys(data).length!==fields.length||!fields.every(k=>Object.hasOwn(data,k)))throw Error('Unexpected public schema');
    }
    const h={Host:new URL(OWNER_ORIGIN).host,Authorization:auth,'Sec-Fetch-Site':'same-origin'};
    if(p.request.method==='POST')Object.assign(h,{Origin:OWNER_ORIGIN,'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)});
    const result=await new Promise((resolve,reject)=>{const req=request({host:'127.0.0.1',port:gateway.address().port,path,method:p.request.method,headers:h},res=>{
      const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({code:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}));res.on('error',reject);});req.on('error',reject);req.end(body||undefined);});
    const headers=Object.entries(result.headers).filter(([k])=>!['connection','transfer-encoding','content-length','keep-alive'].includes(k)).map(([name,value])=>({name,value:String(value)}));
    await cmd('Fetch.fulfillRequest',{requestId:p.requestId,responseCode:result.code,responseHeaders:headers,body:result.body.toString('base64')});
  }
  ws.onmessage=e=>{const d=JSON.parse(e.data),p=pending.get(d.id);if(p){pending.delete(d.id);d.error?p.reject(Error('DevTools error')):p.resolve(d.result);return;}
    if(d.method==='Fetch.requestPaused')intercept(d.params).catch(()=>{violation=true;cmd('Fetch.failRequest',{requestId:d.params.requestId,errorReason:'Failed'}).catch(()=>{});});};
  await cmd('Page.enable');await cmd('Fetch.enable',{patterns:[{urlPattern:'*'}]});
  await cmd('Page.navigate',{url:OWNER_ORIGIN+'/web/index.html'});
  const ev=async expression=>{const r=await cmd('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error('Browser evaluation failed');return r.result.value;};
  const wait=async expr=>{for(let n=0;n<(automatic?450:200);n++){if(violation)throw Error('Unexpected browser request');try{if(await ev(expr))return;}catch{}await delay(100);}throw Error('Private owner UI step timed out');};
  const click=async id=>ev('document.getElementById('+JSON.stringify(id)+').click()');
  const visible=id=>'document.getElementById('+JSON.stringify(id)+')?.hidden===false';
  if(publicMode){
    const gateReady='!document.getElementById("fundraiserDisclaimer")?.hidden&&!document.getElementById("fundraiserDisclaimerAccepted")?.disabled';
    await wait(gateReady);
    const locked='document.getElementById("creation").hidden&&document.getElementById("creation").inert&&document.getElementById("generate").disabled&&!document.getElementById("fundraiserDisclaimerAccepted").checked&&document.getElementById("fundraiserDisclaimerContinue").disabled';
    if(!(await ev(locked))||Object.keys(count).length!==0)throw Error('Disclaimer did not lock creation before acceptance');
    await click('fundraiserDisclaimerContinue');await click('previewPoster');await click('generate');
    if(!(await ev(locked))||Object.keys(count).length!==0||f.submitted.length!==0)throw Error('Unaccepted disclaimer permitted creation or API');
    const legal=await ev(`(()=>{const d=document.querySelector('.fundraiser-disclaimer-document'),a=document.getElementById('fundraiserDisclaimerDownload');return {text:d.textContent,scroll:d.scrollHeight>d.clientHeight,pdf:atob(a.href.split(',')[1]).startsWith('%PDF-'),download:a.download};})()`);
    if(!legal.text.includes('Fundraiser Organizer Responsibilities')||!legal.text.includes('Donations and Beneficiaries')||!legal.scroll||!legal.pdf||!legal.download.endsWith('.pdf'))throw Error('Complete legal document/PDF missing');
    await cmd('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:dir});
    await click('fundraiserDisclaimerDownload');
    const expectedLegal=await readFile(new URL('../docs/bc1q21_Fundraiser_Liability_Disclaimer.pdf',import.meta.url));
    let downloadedLegal=null;
    for(let i=0;i<50;i++){try{downloadedLegal=await readFile(join(dir,'bc1q21_Fundraiser_Liability_Disclaimer.pdf'));if(downloadedLegal.equals(expectedLegal))break;}catch{}await delay(100);}
    if(!downloadedLegal?.equals(expectedLegal))throw Error('Saved disclaimer PDF did not match the accepted document');
    await cmd('Emulation.setDeviceMetricsOverride',{width:375,height:667,deviceScaleFactor:1,mobile:true});
    if(!(await ev('document.documentElement.scrollWidth<=375&&document.querySelector(".fundraiser-disclaimer-document").clientWidth>0')))throw Error('Mobile disclaimer overflow');
    await cmd('Emulation.clearDeviceMetricsOverride');
    await click('fundraiserDisclaimerAccepted');
    if(await ev('document.getElementById("fundraiserDisclaimerContinue").disabled'))throw Error('Checked disclaimer did not enable Continue');
    await click('fundraiserDisclaimerAccepted');
    if(!(await ev(locked)))throw Error('Unchecked disclaimer did not disable Continue');
    await click('fundraiserDisclaimerAccepted');await click('fundraiserDisclaimerContinue');
    await wait('document.getElementById("fundraiserDisclaimer").hidden&&!document.getElementById("creation").hidden&&!document.getElementById("creation").inert');
    if(await ev('localStorage.length+sessionStorage.length'))throw Error('Disclaimer stored acceptance');
    // New creation page requires a fresh explicit acceptance.
    await cmd('Page.reload');await wait(gateReady);
    if(!(await ev(locked)))throw Error('Disclaimer acceptance survived a new creation session');
    await click('fundraiserDisclaimerAccepted');await click('fundraiserDisclaimerContinue');
    console.log('PASS: creator disclaimer gate, full local PDF, mobile layout, checkbox and fresh-session acceptance');
  }
  await wait('document.getElementById("generate")?.disabled===false');
  if(publicMode&&!(await ev('document.body.hasAttribute("data-public-fundraiser")&&!document.getElementById("fundAuthorization")&&!document.getElementById("releaseAuthorization")')))throw Error('Public layout unavailable');
  const date=new Date(Date.now()+86400000).toISOString().slice(0,10);
  await ev('(()=>{for(const [id,v] of Object.entries('+JSON.stringify({title:'Synthetic test',beneficiary:'Synthetic beneficiary',story:'Synthetic test only.',date,target:'100000'})+'))document.getElementById(id).value=v;document.getElementById("permission").checked=true;})()');
  if(publicMode){
    const apiBefore=JSON.stringify(count);
    // Preview permits local editing before the sharing acknowledgement or deposit.
    await ev('document.getElementById("permission").checked=false;document.getElementById("firstContribution").value="";');
    await ev(`(()=>{const c=document.createElement('canvas');c.width=100;c.height=80;const g=c.getContext('2d');g.fillStyle='#19a75c';g.fillRect(0,0,100,80);const b=atob(c.toDataURL('image/png').split(',')[1]);const d=new DataTransfer();d.items.add(new File([Uint8Array.from(b,x=>x.charCodeAt(0))],'synthetic.png',{type:'image/png'}));document.getElementById('photo').files=d.files;})()`);
    await ev(`(()=>{const orig=CanvasRenderingContext2D.prototype.fillText;window.storyProbe=[];window.restoreStoryProbe=()=>{CanvasRenderingContext2D.prototype.fillText=orig;delete window.storyProbe;delete window.restoreStoryProbe;};CanvasRenderingContext2D.prototype.fillText=function(t,x,y,...args){if(this.canvas.id==='draftPoster'&&this.fillStyle==='#293e48')window.storyProbe.push({t,size:Number(this.font.split('px')[0].split(' ').at(-1))});return orig.call(this,t,x,y,...args);};})()`);
    await click('previewPoster');await wait('document.getElementById("posterPreviewDialog").open');
    const shortStory=await ev('window.storyProbe');
    if(!shortStory.length||shortStory.some(r=>!Number.isFinite(r.size)))throw Error('Story font not measured');
    const first=await ev(`(()=>{const c=document.getElementById('draftPoster'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let photo=false;for(let i=0;i<d.length;i+=4){if(d[i]===25&&d[i+1]===167&&d[i+2]===92){photo=true;break;}}return {width:c.width,height:c.height,photo,bytes:c.toDataURL(),stage:document.getElementById('details').hidden,words:document.getElementById('recoveryWords').children.length,contract:document.getElementById('contractAddress').textContent,fund:document.getElementById('fundAddress').textContent};})()`);
    if(first.width!==1240||first.height!==Math.round(1240*11/8.5)||!first.photo||first.stage||first.words||first.contract||first.fund)throw Error('Draft poster has wrong layout or premature payment state');
    await click('closePosterPreview');await wait('!document.getElementById("posterPreviewDialog").open&&document.getElementById("draftPoster").width===0');
    if(!(await ev('document.getElementById("title").value==="Synthetic test"&&document.getElementById("photo").files.length===1&&!document.getElementById("permission").checked&&document.getElementById("firstContribution").value===""')))throw Error('Preview did not preserve the form');
    const longStory=('Every gift helps a family recover and rebuild their home. '.repeat(11)).slice(0,600);
    await ev('window.storyProbe=[];document.getElementById("story").value='+JSON.stringify(longStory)+';');
    await click('previewPoster');await wait('document.getElementById("posterPreviewDialog").open');
    const longRows=await ev('window.storyProbe');
    if(!longRows.length||!(shortStory[0].size>longRows[0].size)||longRows.map(r=>r.t).join('').replace(/^The story: /,'').replace(/\s/gu,'')!==longStory.replace(/\s/gu,''))throw Error('Adaptive story font or full text failed');
    await ev('window.restoreStoryProbe()');
    await click('closePosterPreview');await wait('!document.getElementById("posterPreviewDialog").open&&document.getElementById("draftPoster").width===0');
    await ev('document.getElementById("story").value="Edited synthetic story after preview.";');
    await click('previewPoster');await wait('document.getElementById("posterPreviewDialog").open');
    if((await ev('document.getElementById("draftPoster").toDataURL()'))===first.bytes)throw Error('Preview ignored changed story');
    await click('closePosterPreview');await wait('!document.getElementById("posterPreviewDialog").open&&document.getElementById("draftPoster").width===0');
    if(JSON.stringify(count)!==apiBefore||f.submitted.length!==0||await ev('localStorage.length+sessionStorage.length'))throw Error('Preview used API, spend or storage');
    await ev('document.getElementById("permission").checked=true;document.getElementById("firstContribution").value="10,000";');
    console.log('PASS: local draft poster, selected photo, edit/repreview, no keys or API requests before funding');
  }
  if(automatic){
    await ev('document.getElementById("beneficiaryLink").value="example.org";document.getElementById("target").value="2,000000";');
    await click('generate');await wait('document.getElementById("target").getAttribute("aria-invalid")==="true"');
    await ev('(()=>{const e=document.getElementById("target");e.focus();e.value="20000";e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}));e.blur();})()');
    if(await ev('document.getElementById("target").value')!=='20,000')throw Error('Incorrect grouped input');
  }
  if(publicMode){
    // Synthetic second photo and a narrow probe of the archival canvas only.
    await ev(`(()=>{const f=document.getElementById('photo'),d=new DataTransfer();for(const item of f.files)d.items.add(item);const c=document.createElement('canvas');c.width=80;c.height=100;const g=c.getContext('2d');g.fillStyle='#c87a31';g.fillRect(0,0,80,100);const b=atob(c.toDataURL('image/png').split(',')[1]);d.items.add(new File([Uint8Array.from(b,x=>x.charCodeAt(0))],'synthetic-second.png',{type:'image/png'}));f.files=d.files;const orig=CanvasRenderingContext2D.prototype.fillText;window.claimProbe=[];window.restoreClaimProbe=()=>{CanvasRenderingContext2D.prototype.fillText=orig;delete window.claimProbe;delete window.restoreClaimProbe;};CanvasRenderingContext2D.prototype.fillText=function(t,x,y,...args){if(this.canvas.id==='claimCard')window.claimProbe.push(t);return orig.call(this,t,x,y,...args);};})()`);
  }
  await click('generate');await wait(visible('backupPanel'));
  const words=await ev('[...document.querySelectorAll("#recoveryWords li span")].map(e=>e.textContent).join(" ")');
  const address=await ev('document.getElementById("contractAddress").textContent');
  if(words.split(' ').length!==12)throw Error('Missing synthetic words');
  if(publicMode){
    const probe=await ev(`(()=>{const c=document.getElementById('claimCard'),pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let green=false,orange=false;for(let i=0;i<pixels.length;i+=4){if(pixels[i]===25&&pixels[i+1]===167&&pixels[i+2]===92)green=true;if(pixels[i]===200&&pixels[i+1]===122&&pixels[i+2]===49)orange=true;if(green&&orange)break;}return {rows:window.claimProbe,green,orange,width:c.width,height:c.height};})()`);
    const printed=probe.rows.join(' ');
    if(!probe.green||!probe.orange||probe.width!==1240||probe.height!==Math.round(1240*11/8.5)||!printed.includes('Synthetic test')||!printed.includes('Synthetic beneficiary')||!printed.includes(date+' · 00:00 UTC')||!printed.includes(address)||printed.includes(words)||probe.rows.filter(t=>/^\d+\.$/.test(t)).join(',')!==Array.from({length:12},(_,i)=>String(i+1)+'.').join(','))throw Error('Archival claim card identity, photos, blank words or recovery details failed');
    await ev('window.restoreClaimProbe()');
  }
  await click('paperContinue');await click('recoveryYes');await wait(visible('fundPanel'));
  if(await ev('document.getElementById("recoveryWords").children.length')!==0)throw Error('Words retained in DOM');
  const funding=await ev('document.getElementById("fundAddress").textContent');
  const deposit=f.fakeDeposit(funding,11390,!automatic);
  const authorize=async id=>{const r=JSON.parse(await ev('document.getElementById('+JSON.stringify(id)+').textContent'));const n=f.wallClock();approval={purpose:'bc1q21-owner-web-payment-v1',txid:r.txid,digest:r.digest,issuedMs:n,expiresMs:n+300000};};
  if(automatic){
    if((await f.output(deposit,0)).confirmations!==0)throw Error('Fixture deposit already confirmed');
    await wait(visible('depositProgress'));
    // No manual check, no authorization, no mining or confirmation.
    await wait(visible('fundPaid'));
    if(await ev(visible('fundAuthorization')))throw Error('Manual authorization shown');
    if((await f.output(f.submitted[0],0)).confirmations!==0)throw Error('Fundraiser mined before ready');
    if(!(await ev('document.getElementById("fundPaid").textContent.includes("pending")')))throw Error('Missing pending status');
  }else{
    await click('checkDeposit');await wait(visible('fundAuthorization'));
    await authorize('fundApprovalInfo');await click('submitFund');await wait('document.getElementById("status").textContent.startsWith("Payment submitted")');
    f.confirm();await click('checkReceipt');await wait(visible('fundPaid'));
  }
  await click('fundContinue');await wait(visible('sharePanel'));await click('posterContinue');await wait(visible('beneficiaryHandoff'));
  const claim=await ev('document.getElementById("claimLink").value');if(!claim.startsWith(OWNER_ORIGIN+'/web/index.html#claim-v1='))throw Error('Invalid public claim link');
  if(publicMode){
    const beforeExport=JSON.stringify(count);
    await click('saveClaimCard');
    let card=null;for(let i=0;i<50;i++){try{card=await readFile(join(dir,'fundraiser-beneficiary-claim.pdf'));if(card.toString('latin1').endsWith('%%EOF\n'))break;}catch{}await delay(100);}
    const body=card?.toString('latin1')||'',encoded=Buffer.from(claim).toString('hex');
    if(!body.startsWith('%PDF-')||!body.includes('/MediaBox [0 0 612 792]')||body.split(encoded).length-1!==2||body.includes(words)||JSON.stringify(count)!==beforeExport)throw Error('Private card PDF or exact claim-link annotations failed');
    console.log('PASS: archival beneficiary card identity, two photos, blank paper backup, exact clickable local PDF');
  }
  if(await ev('localStorage.length+sessionStorage.length')!==0)throw Error('Browser storage used');
  if(!automatic)await unlink(join(journalDir,'unresolved.json'));approval=null;await delay(10100);f.mature(address,date);
  // Fake wall clock is injected ONLY in this disposable synthetic browser.
  await cmd('Page.addScriptToEvaluateOnNewDocument',{source:'Date.now=()=>'+f.wallClock()+';'});
  // A fragment-only navigation does not start a fresh beneficiary document.
  // Explicitly leave the organizer page, then navigate to the claim link.
  await cmd('Page.navigate',{url:'about:blank'});await wait('location.href==="about:blank"');
  await cmd('Page.navigate',{url:claim});await wait(visible('claimEntry')+' && document.getElementById("claimContext").textContent.includes("Release date")');
  if(publicMode&&!(await ev('document.getElementById("fundraiserDisclaimer").hidden&&document.getElementById("creation").hidden')))throw Error('Direct beneficiary claim was obstructed by creator gate');
  if(!(await ev('document.getElementById("loadPaper").disabled')))throw Error('Empty phrase enabled Continue');
  const enterWords=async phrase=>ev('(()=>{const e=document.getElementById("paperWords");e.value='+JSON.stringify(phrase)+';e.dispatchEvent(new Event("input",{bubbles:true}));})()');
  await enterWords(words.split(' ').slice(0,11).join(' '));
  if(!(await ev('document.getElementById("loadPaper").disabled')))throw Error('Eleven words enabled Continue');
  await enterWords(words);
  if(await ev('document.getElementById("loadPaper").disabled'))throw Error('Twelve words did not enable Continue');
  await click('loadPaper');await wait(visible('releasePaymentSummary'));
  if(automatic){
    // Require another review if a genuine new donation changes the approved amount.
    f.fakeDeposit(address,3000);
    await click('loadPaper');
    await wait('document.getElementById("status").textContent.includes("release information has been updated")');
    if(f.submitted.length!==1||!(await ev('document.getElementById("releasePaymentSummary").textContent.includes("63,000 sats")'))||
      !(await ev('document.getElementById("paperWords").value.length>0')))throw Error('Changed amount was not reviewed safely');
    // A new block alone must not invalidate those same approved economic terms.
    f.advanceBlock();
  }
  await click('loadPaper');
  if(!automatic){await wait(visible('releaseAuthorization'));await authorize('releaseApprovalInfo');await click('submitRelease');}
  await wait(visible('previewClaimResult'));
  if(await ev('document.getElementById("paperWords").value.length')!==0||automatic&&await ev(visible('releaseAuthorization')))throw Error('Unexpected release UI');
  if(f.submitted.length!==2||count['submit-intent']!==2||violation)throw Error('Unexpected submission/network trace');
  if(await ev('localStorage.length+sessionStorage.length')!==0)throw Error('Browser storage used');
  console.log('PASS: isolated '+(publicMode?'public Fundraiser':'private owner')+' browser funding, poster, claim card, beneficiary release and public-only request schemas');
}finally{ws?.close();chrome.kill('SIGTERM');await delay(300);if(chrome.exitCode===null)chrome.kill('SIGKILL');gateway.closeAllConnections();gateway.close();await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
