import {createContract,fundingAddress,retailReleaseAddress,reviewInitialFunding,signReviewedInitialFunding,reviewRelease,signReviewedRelease,reviewCorroboratedRegtestRelease,signCorroboratedRegtestRelease,reviewCorroboratedRegtestInitialFunding,signCorroboratedRegtestInitialFunding,reviewCorroboratedMainnetRelease,signCorroboratedMainnetRelease,reviewCorroboratedMainnetInitialFunding,signCorroboratedMainnetInitialFunding} from '../src/contract-engine.mjs';
import {campaignData,publicMaterial,shareText,sanitizePhoto,renderPoster,rasterPDF,drawQR,satsNumber,parsePreviewClaimLink,previewClaimLink,renderPreviewClaimCard} from './materials.mjs';
import {TEST_NETWORK,testFeeAddress,checkPrivatePackage,verifySavedPackage,privateCard,verifyFundingReceipt,verifyExactRegtestFundingReceipt,recoverPaper} from './workflow.mjs';

const $=id=>document.getElementById(id),value=id=>$(id).value;
const show=(id,on)=>{$(id).hidden=!on;};
const status=s=>{$('status').textContent=s;};
const json=o=>JSON.stringify(o,null,2);
const fmt=n=>satsNumber(n).toLocaleString('en-US')+' sats';
const amount=id=>satsNumber(value(id));
// Keep grouped numbers readable while typing, never silently accept a
// malformed pasted amount, fraction, sign or exponent.
for(const id of ['target','firstContribution','contribution','fundMax','releaseMax']){
  const e=$(id);
  e.addEventListener('input',event=>{
    const raw=e.value;
    if(!raw)return;
    try{
      const n=satsNumber(event.inputType==='insertFromPaste'?raw:raw.replaceAll(',',''));
      const right=raw.slice(e.selectionStart??raw.length).replaceAll(',','').length;
      e.value=n.toLocaleString('en-US');
      let pos=e.value.length,left=right;
      while(pos>0&&left>0){if(e.value[--pos]!==',')left--;}
      e.setSelectionRange(pos,pos);
    }catch{} // Invalid text is rejected on review; never coerced to another amount.
  });
}
function payment(id,rows){
  const box=$(id);box.replaceChildren();
  for(const [label,number] of rows){
    const row=document.createElement('div'),a=document.createElement('span'),b=document.createElement('strong');
    a.textContent=label;b.textContent=number;row.append(a,b);box.append(row);
  }
  show(id,true);
}
function addressRow(label,address){
  // Unshortened address is shown for exact user approval.
  return [label,address];
}
function fundingSummary(r){
  const contribution=r.contributionSats??r.contractSats,miner=r.minerFeeSats??r.feeSats;
  payment('paymentSummary',[
    addressRow('Fundraiser address',r.contractAddress??contract.address),
    ['Verified funds available',fmt(r.inputSats)],['Your contribution',fmt(contribution)],
    ['One-time bc1q21 setup fee',fmt(r.setupFeeSats)],['Bitcoin mining fee',fmt(miner)],
    ['Change retained in temporary wallet',fmt(r.changeSats)],
    ['Total used for fundraiser and fees',fmt(contribution+r.setupFeeSats+miner)]
  ]);
}
function releaseSummary(r,b){
  if(!b){show('releasePaymentSummary',false);return;}
  payment('releasePaymentSummary',mainnetRehearsal?[
    addressRow('Receiving wallet address',r.destination),['Fundraiser amount available',fmt(b.inputSats)],
    ['Bitcoin mining fee',fmt(b.feeSats)],['Your wallet will receive',fmt(b.outputSats)]
  ]:[addressRow('Receiving address',r.destination),
    ['Verified amount available in this payment',fmt(b.inputSats)],['Bitcoin mining fee',fmt(b.feeSats)],
    ['Additional bc1q21 fee',fmt(0)],['Your wallet receives',fmt(b.outputSats)]]);
}
import {createNodeClient} from './node-client.mjs';
const mainnetRehearsal=document.body.dataset.mainnetRehearsal==='fixture-only'&&location.protocol==='http:'&&location.hostname==='127.0.0.1';
const mainnet=mainnetRehearsal?await import('./mainnet-workflow.mjs'):null;
const fee=mainnetRehearsal?(await import('../src/mainnet-policy.mjs')).MAINNET_SETUP_FEE_ADDRESS:testFeeAddress();
const network=mainnetRehearsal?'mainnet':TEST_NETWORK;
const connected=mainnetRehearsal||document.body.dataset.connected==='regtest';
const scopedRelease=mainnetRehearsal||(connected&&document.body.dataset.releaseWindow==='regtest');
const candidate=mainnetRehearsal||(connected&&scopedRelease&&document.body.dataset.productionCandidate==='regtest');
let sessionAbort=new AbortController();
const node=createNodeClient({signal:()=>sessionAbort.signal,productionCandidate:candidate,mainnetRehearsal});
let fundChecked=false,releaseChecked=false,releaseTx=null;
const getSnapshot=(id,address)=>connected?node.snapshot(address):readFile(id);
const getFundingSnapshot=(id,address)=>candidate?node.fundingWindow(address):getSnapshot(id,address);
const getReleaseSnapshot=(id,address)=>scopedRelease?node.releaseWindow(address):getSnapshot(id,address);
if(!connected){for(const id of ['fundExport','releaseExport']){const d=$(id).closest('details');d.open=true;d.querySelector('summary').textContent='Save signed transaction for your node';}}
if(connected){
  $('testNotice').textContent='Connected development · isolated Bitcoin regtest only. No real Bitcoin or campaign hosting.';
  document.querySelectorAll('.manual-snapshot').forEach(e=>{e.hidden=true;});
  $('fundSignedHelp').textContent='Signed locally, not broadcast. Save the signed test transaction, check it with the node, then explicitly broadcast. After confirmation, verify the initial funding.';
  $('releaseSignedHelp').textContent='Signed locally, not broadcast. Check and explicitly broadcast on the isolated node. Keep your private recovery package for subsequent claims.';
}
if(mainnetRehearsal){
  $('testNotice').textContent='MAINNET-SHAPED SIMULATION ONLY — DO NOT SEND REAL BITCOIN. All node responses are synthetic.';
  document.documentElement.classList.add('customer-preview');
  show('workflowNav',false);show('step5',true);
  for(let i=1;i<=5;i++)$('step'+i).querySelector('.step-number').textContent=String(i);
  $('generate').textContent='Continue';$('generate').className='btn-primary';
  show('createBack',true);$('createBack').disabled=false;$('createBack').nextElementSibling.hidden=false;
  show('legacyFinish',false);show('posterNavigation',true);
  $('broadcastFund').textContent='Confirm simulated payment';$('broadcastRelease').textContent='Confirm simulated release';
  $('preflightFund').hidden=true;$('preflightRelease').hidden=true;
  $('fundSignedHelp').textContent='Review the exact payment above. Confirm to simulate the payment; no real Bitcoin will be sent.';
  $('releaseSignedHelp').textContent='Confirm to simulate sending this payment to the receiving wallet. No real Bitcoin will be sent.';

  $('fundAddress').previousElementSibling.textContent='Simulated mainnet-format address — do not fund';
  $('destination').parentElement.firstChild.textContent='Simulated receiving address (mainnet native SegWit)';
  $('initialQR').hidden=true;
  show('legacyBackup',false);show('paperBackup',true);show('firstContributionLabel',true);
  show('legacyFunding',false);show('retailPayment',true);
  show('legacyRelease',false);$('paperRelease').open=true;
  $('paperRelease').querySelector('summary').textContent='Enter your recovery words';
  $('backupPanel').querySelector('h2').textContent='Your 12 secret recovery words';
  const recoveryNotice=$('backupPanel').querySelector('.warning');recoveryNotice.className='callout small';
  recoveryNotice.textContent='These 12 words are the key to your fundraiser’s Bitcoin. You’ll need them to claim the funds after the release date. They are generated in your browser and are never sent to bc1q21. Simulation only — never use real recovery words.';
  $('sharePanel').querySelector('p').textContent='Download or share your public poster. Keep the 12 secret recovery words private between you and the beneficiary.';
  show('copyText',false);show('legacyText',false);
  show('sharePoster',false);
  $('release').querySelector('.intro h1').textContent='Your fundraiser gift';
  $('release').querySelector('.intro>p:last-child').textContent='People have come together to support you. Once your fundraiser’s release date has been reached, you can claim the Bitcoin raised for you.';
  $('releasePanelTitle').textContent='Claim your fundraiser gift';
  $('paperRelease').querySelector('summary').hidden=true;
  show('walletSetup',true);$('paperInstructions').textContent='Once your wallet is ready, enter the same 12 secret recovery words below, in the correct order, with a space between each word. Then click Continue.';
  $('paperWords').parentElement.firstChild.textContent='12 secret recovery words';
  // Retail's visible multiline field makes a mistyped word easy to find.
  // Do not change the diagnostic password field outside this preview.
  const visibleWords=document.createElement('textarea');
  for(const a of $('paperWords').attributes)if(a.name!=='type')visibleWords.setAttribute(a.name,a.value);
  visibleWords.rows=3; $('paperWords').replaceWith(visibleWords);
  const claimActions=$('loadPaper').parentElement;
  claimActions.before($('claimLocked'),$('releasePaymentSummary'),$('coverageWarning'));
  $('coverageWarning').textContent='Click Continue to send the amount shown to your wallet. Other donations may remain or become available later.';
  $('manualClaim').append($('paperContractFields'));
  $('destination').parentElement.firstChild.textContent='Receiving Bitcoin wallet address (simulation only)';
  $('destination').readOnly=true;show('walletFields',false);
  for(const [back,next] of [['claimBack','loadPaper'],['walletBack','reviewRelease'],['reviewBack','signRelease'],['releaseFinishBack','finishRelease']]){
    show(back,true);$(back).nextElementSibling.hidden=false;$(next).className='btn-primary';$(next).textContent=next==='finishRelease'?'Finish':'Continue';
  }
  $('broadcastRelease').className='btn-primary';$('broadcastRelease').textContent='Simulate release';
  $('releaseSignedHelp').textContent='The payment is prepared locally. Confirm to simulate sending Bitcoin to the receiving wallet.';
  $('releaseApprove').parentElement.lastChild.textContent=' I approve the receiving address and amounts.';


  $('coverageApprove').parentElement.lastChild.textContent=' I understand other deposits may remain. I will keep my recovery words and check again later.';
  $('savedRelease').parentElement.lastChild.textContent=' I kept my recovery words. ';
  $('coverageNext').textContent='A payment may take time to confirm. Keep your recovery words in case other deposits arrive.';

}
let epoch=0,busy=false,returningHome=false,active='creation',stage=1,recovery=null,contract=null,campaign=null,photos=[],draft=null;
let simulationQuote=null,simulationAttempted=false,simulationVerified=false;
let claimTimer=null,claimAttempted=false,claimStatusExpected=null;
let fundingReview=null,fundingTx=null,claimReview=null,posterLinks=[],publicData=null;
let shareFile=null,claimCardLinks=[],claimLinkValue='',claimMeta=null,handoffSaved=false,releaseAcknowledged=false;let exportsSaved=new Set();const urls=new Map();
const inputs=['claimLookupLink','title','beneficiary','story','date','target','photo','beneficiaryLink','reference1','reference2','permission','firstContribution','backupCheck','savedPrivate','contribution','fundRate','fundMax','fundSnapshot','fundFresh','fundApprove','fundCoverageApprove','receipt','savedPublic','releaseFile','paperWords','paperDate','paperAddress','destination','releaseRate','releaseMax','releaseSnapshot','releaseFresh','releaseApprove','coverageApprove','savedRelease'];
const fundFields=['contribution','fundRate','fundMax','fundSnapshot','reviewFund','fundFresh','fundApprove','fundCoverageApprove'];
const releaseFields=['releaseFile','loadRelease','paperWords','paperDate','paperAddress','loadPaper','destination','releaseRate','releaseMax','releaseSnapshot','reviewRelease','releaseFresh','releaseApprove','coverageApprove'];
function revoke(id){const url=urls.get(id);if(url)URL.revokeObjectURL(url);urls.delete(id);if($(id))$(id).removeAttribute('href');}
function urlFor(id,blob){revoke(id);const u=URL.createObjectURL(blob);urls.set(id,u);return u;}
function makeLink(id,blob){$(id).href=urlFor(id,blob);}
function launchDownload(id,blob,filename){
  const a=document.createElement('a');a.href=urlFor(id,blob);a.download=filename;a.click();
  // Keep a short-lived URL until completion or explicit clear; no auto clipboard.
}
const makeJson=o=>new Blob([json(o)],{type:'application/json'});
const makeText=s=>new Blob([s],{type:'text/plain;charset=utf-8'});
const showStep=n=>{stage=n;for(let i=1;i<=(mainnetRehearsal?5:4);i++){const step=$('step'+i);step.classList.toggle('active',i===n);step.classList.toggle('done',i<n);if(i===n)step.setAttribute('aria-current','step');else step.removeAttribute('aria-current');}
  if(mainnetRehearsal)show('creationIntro',n===1);
  ['details','backupPanel','fundPanel','sharePanel','beneficiaryHandoff'].forEach((id,i)=>show(id,i===n-1));
  if(mainnetRehearsal)window.scrollTo(0,0);};
function invalidateFund(){$('fundCoverageApprove').checked=false;$('fundCoverageApprove').disabled=true;show('fundCoverageApproveLabel',false);fundingReview=null;$('fundReview').textContent='';show('paymentSummary',false);show('fundDetails',false);show('fundApproval',false);show('reviewFund',true);$('fundApprove').checked=false;$('fundFresh').value='';$('signFund').disabled=true;}
function invalidateClaim(){
  claimReview=null;if(mainnetRehearsal){show('walletFields',false);show('reviewReleaseNav',true);} $('releaseReview').textContent='';show('releasePaymentSummary',false);show('releaseDetails',false);show('releaseApproval',false);show('reviewRelease',true);$('releaseApprove').checked=false;$('releaseFresh').value='';$('signRelease').disabled=true;
  $('coverageApprove').checked=false;$('coverageApprove').disabled=true;show('coverageApproveLabel',false);show('coverageSummary',false);
  for(const id of ['coverageGross','coverageFees','coverageNet','coverageCounts','coverageDeferred'])$(id).textContent='';
}
const detailFields=['title','beneficiary','story','date','target','beneficiaryLink','reference1','reference2'];
function disposePhotos(list){for(const item of list){if(item){item.width=0;item.height=0;}}}
function showRetainedPhotos(){show('retainedPhotos',mainnetRehearsal&&photos.length>0);$('photoCount').textContent=photos.length?photos.length+' saved photo'+(photos.length===1?'':'s')+' for this session.':'';}
$('removePhotos').onclick=()=>{if(stage!==1||busy)return;disposePhotos(photos);photos=[];$('photo').value='';showRetainedPhotos();};
function clear(to=active,leaving=false){
  returningHome=leaving;
  // Never expose a reset creation or claim screen while navigating home.
  if(leaving){show('creation',false);show('release',false);}
  clearTimeout(claimTimer);claimTimer=null;claimAttempted=false;claimStatusExpected=null;
  epoch++;sessionAbort.abort();sessionAbort=new AbortController();busy=false;$('creation').inert=false;$('release').inert=false;
  for(const id of [...urls.keys()])revoke(id);
  document.querySelectorAll('details').forEach(e=>e.open=false);
  if(!connected){for(const id of ['fundExport','releaseExport']){const d=$(id).closest('details');d.open=true;d.querySelector('summary').textContent='Save signed transaction for your node';}}
  recovery=null;contract=null;campaign=null;claimCardLinks=[];claimLinkValue='';claimMeta=null;handoffSaved=false;releaseAcknowledged=false;simulationQuote=null;simulationAttempted=false;simulationVerified=false;draft=null;
  $('recoveryConfirmation').close();$('finishConfirmation').close();$('fundBack').disabled=false;$('fundContinue').disabled=true;show('simulationPaid',false);
  $('recoveryWords').replaceChildren();$('retailTotal').replaceChildren();$('simulatePay').disabled=false;show('simulatePay',true);show('checkSimReceipt',false);if(mainnetRehearsal){$('paperRelease').open=true;show('sharePoster',false);}fundingReview=null;fundingTx=null;claimReview=null;releaseTx=null;fundChecked=false;releaseChecked=false;posterLinks=[];publicData=null;exportsSaved.clear();shareFile=null;
  disposePhotos(photos);photos=[];showRetainedPhotos();
  $('claimCard').width=0;$('claimCard').height=0;$('claimLink').value='';show('beneficiaryHandoff',false);
  $('poster').width=0;$('poster').height=0;$('initialQR').width=0;$('initialQR').height=0;
  for(const id of inputs){const e=$(id);if(e.type==='checkbox')e.checked=false;else e.value='';}
  for(const [id,v] of Object.entries({firstContribution:'10,000',contribution:'10,000',fundRate:2,fundMax:'10,000',releaseRate:2,releaseMax:'10,000'}))$(id).value=v;
  for(const id of ['contractAddress','contractDate','fundAddress','fundReview','fundTx','releaseContract','releaseReview','releaseTx'])$(id).textContent='';
  $('publicText').value='';for(const id of [...fundFields,...releaseFields])$(id).disabled=false;
  invalidateFund();show('fundCoverageWarning',false);invalidateClaim();for(const id of ['broadcastFund','broadcastRelease'])$(id).disabled=true;for(const id of ['preflightFund','preflightRelease'])$(id).disabled=false;show('fundRelay',false);show('releaseRelay',false);show('fundSigned',false);$('fundComplete').textContent='Payment prepared locally. Nothing has been sent yet.';$('releaseComplete').textContent='Release prepared locally. Nothing has been sent yet.';show('verifyReceipt',!mainnetRehearsal);show('changeNotice',false);$('changeNotice').textContent='';show('releaseControls',false);show('releaseSigned',false);show('coverageWarning',false);show('coverageNext',false);show('cancel',false);
  active=to;show('creation',!leaving&&to==='creation');show('release',!leaving&&to==='release');$('createTab').classList.toggle('current',to==='creation');$('releaseTab').classList.toggle('current',to==='release');showStep(1);
  if(mainnetRehearsal){
    $('releasePanelTitle').textContent='Claim your fundraiser gift';show('previewClaimResult',false);show('checkClaimStatus',false);show('previewClaimLateDonations',false);show('previewClaimThanks',false);$('previewClaimNotice').textContent='';$('previewClaimAmount').textContent='';$('previewClaimGuidance').textContent='';$('loadPaper').disabled=false;show('claimLookup',true);show('claimContext',false);$('claimContext').textContent='';show('paperRelease',false);show('claimLocked',false);
    show('paperContractFields',true);show('simulateMaturity',false);show('recheckMaturity',true);$('simulateMaturity').disabled=false;
    show('finishRelease',false);$('finishRelease').disabled=true;show('releaseFinishBack',false);$('savedRelease').parentElement.hidden=false;show('releaseSignedHelp',true);
    $('release').querySelector('.intro').hidden=false;$('manualClaim').open=false;
  }
  $('date').min=new Date(Date.now()+86400000).toISOString().slice(0,10);status('');
}
function hasSession(){return recovery||contract||campaign||photos.length||draft||fundingTx||claimReview||claimMeta||detailFields.some(id=>$(id).value)||$('permission').checked||value('firstContribution')!=='10,000'||['photo','releaseFile','paperWords'].some(id=>$(id).value);}
function switchTo(to){if(mainnetRehearsal||busy)return;if(to===active)return;if(hasSession()&&!confirm('Clear this session? Keep your recovery information, especially if funds were sent.'))return;clear(to);}
function goHome(){
  if(returningHome)return;
  clear('creation',true);status('Fundraiser session cleared. Returning to bc1q21…');
  const link=document.createElement('a');link.href='https://www.bc1q21.com/';link.rel='noreferrer';link.click();
}
$('createBack').onclick=()=>{if(!mainnetRehearsal||busy||stage!==1)return;if(hasSession()&&!confirm('Return to the bc1q21 homepage and discard these unsaved details?'))return;goHome();};
$('createTab').onclick=()=>switchTo('creation');$('releaseTab').onclick=()=>switchTo('release');
$('cancel').onclick=()=>{if(confirm('Clear this session? Unsaved campaign and recovery data will be lost. Keep your recovery words, especially if funds were sent.')){clear();status('Session cleared. Keep your recovery information.');}};
addEventListener('pagehide',()=>clear(active,returningHome));
addEventListener('pageshow',e=>{if(e.persisted)clear();});
addEventListener('beforeunload',e=>{if(recovery&&stage!==1){e.preventDefault();e.returnValue='';}});
async function readFile(id,max=128000000){
  const file=$(id).files[0];if(!file||file.size>max)throw Error('Missing or oversized file');
  const data=JSON.parse(await file.text());
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error('Invalid JSON');
  return data;
}
function run(fn,message){return async()=>{
  if(busy)return;busy=true;const token=epoch;const section=$(active);section.inert=true;
  try{await fn(()=>{if(token!==epoch)throw Error('Session ended');});}
  catch{if(token===epoch)status(message);}
  finally{if(token===epoch){busy=false;section.inert=false;}}
};}
function bind(id,fn,message){$(id).onclick=run(fn,message);}
function checkLive(){if(!globalThis.isSecureContext)throw Error('Secure local context required');}
bind('generate',async guard=>{
  checkLive();if(!$('permission').checked)throw Error('Consent needed');
  if(mainnetRehearsal){const contribution=amount('firstContribution');if(contribution<10000||contribution+1390>100000000)throw Error('Choose a simulated contribution between 10,000 and 99,998,610 sats.');simulationQuote={contribution,rate:2,fee:390,setup:1000,total:contribution+1390};}
  if(stage!==1||simulationAttempted)throw Error('Invalid stage');
  const raw=Object.fromEntries(detailFields.map(id=>[id,value(id)]));
  const c=campaignData(raw);
  const brand=$('retailLogo');
  await brand.decode();guard();
  if(brand.naturalWidth!==375||brand.naturalHeight!==211)throw Error('Official brand image unavailable');
  const files=[...$('photo').files];
  if(files.length>2){status('Choose up to two photographs.');return;}
  const reuse=mainnetRehearsal&&!files.length&&photos.length>0;
  const incoming=reuse?photos:[];
  if(!reuse){try{for(const file of files){incoming.push(await sanitizePhoto(file));guard();}}catch(e){disposePhotos(incoming);throw e;}}
  const discardIncoming=()=>{if(!reuse)disposePhotos(incoming);};
  // Wall clock is provisional only; funding snapshot supplies chain MTP.
  const now=Date.now();let created;try{const mtp=connected?(await node.tip()).medianTimePast:Math.floor(now/1000);guard();created=createContract({date:c.date,network,medianTimePast:mtp,nowMs:now});}catch(e){discardIncoming();throw e;}
  let material,links,newClaimLink='',newClaimCardLinks=[];
  try{material=publicMaterial(c,created.contract,{rehearsal:mainnetRehearsal});links=renderPoster($('poster'),material,incoming,brand);
    if(mainnetRehearsal){newClaimLink=previewClaimLink(location.origin,created.contract);newClaimCardLinks=renderPreviewClaimCard($('claimCard'),newClaimLink,brand);}
  }
  catch{discardIncoming();$('poster').width=0;$('poster').height=0;$('claimCard').width=0;$('claimCard').height=0;status('Your poster does not fit one page. Shorten the story or links, or choose different photos. No funds have been sent.');return;}
  {campaign=c;if(!reuse)disposePhotos(photos);photos=incoming;draft=mainnetRehearsal?{...raw,permission:true,firstContribution:value('firstContribution')}:null;contract=created.contract;recovery=mainnetRehearsal?{...created.recovery,rehearsal:true}:created.recovery;publicData=material;posterLinks=links;claimLinkValue=newClaimLink;claimCardLinks=newClaimCardLinks;}
  $('photo').value='';showRetainedPhotos();$('contractAddress').textContent=contract.address;$('contractDate').textContent=contract.date+' · 00:00 UTC';
  if(mainnetRehearsal){
    displayRecoveryWords();
  }else{makeLink('backupDownload',makeJson(recovery));makeLink('cardDownload',makeText(privateCard(recovery)));}
  // Details are held only in the local session; clear original form fields.
  for(const id of detailFields)$(id).value='';
  $('permission').checked=false;showStep(2);show('cancel',true);status(mainnetRehearsal?'Write down your recovery words before continuing.':'Contract created locally. Save and verify the private recovery files before funding.');
},'Unable to create. Check the required fields, future date, HTTPS links, photograph and publication permission.');
bind('verifyBackup',async guard=>{
  if(mainnetRehearsal||stage!==2||!recovery||!$('savedPrivate').checked)throw Error('Backup confirmation needed');
  const backup=await readFile('backupCheck',65536);guard();(mainnetRehearsal?mainnet.verifyMainnetRehearsalBackup:verifySavedPackage)(backup,recovery);
  $('backupCheck').value='';revoke('backupDownload');revoke('cardDownload');$('fundAddress').textContent=fundingAddress(recovery);if(!mainnetRehearsal){$('initialQR').width=246;$('initialQR').height=246;drawQR($('initialQR').getContext('2d'),'bitcoin:'+fundingAddress(recovery),0,0,246);}
  showStep(3);show('fundCoverageWarning',candidate);status(mainnetRehearsal?'Private backup verified. Simulated funding only; do not send Bitcoin.':'Private backup verified. Use only test Bitcoin from your isolated regtest node.');
},'Backup did not match, or confirmation is missing. Retain the original private recovery information.');
function displayRecoveryWords(){
  $('recoveryWords').replaceChildren(...recovery.words.split(' ').map((word,i)=>{const li=document.createElement('li'),number=document.createElement('b'),text=document.createElement('span');number.textContent=String(i+1);text.textContent=word;li.append(number,text);return li;}));
}
$('paperBack').onclick=()=>{
  if(!mainnetRehearsal||busy||stage!==2||simulationAttempted||!draft)return;
  $('recoveryConfirmation').close();$('recoveryWords').replaceChildren();recovery=null;contract=null;campaign=null;publicData=null;posterLinks=[];claimLinkValue='';claimCardLinks=[];$('claimCard').width=0;$('claimCard').height=0;simulationQuote=null;
  $('contractAddress').textContent='';$('contractDate').textContent='';$('poster').width=0;$('poster').height=0;
  for(const id of detailFields)$(id).value=draft[id];$('permission').checked=draft.permission;$('firstContribution').value=draft.firstContribution;
  showRetainedPhotos();showStep(1);status('Edit your fundraiser. A new set of recovery words will be created when you continue. No payment has been made.');
};
$('paperContinue').onclick=()=>{if(!busy&&mainnetRehearsal&&stage===2&&recovery&&simulationQuote&&!simulationAttempted)$('recoveryConfirmation').showModal();};
$('recoveryNo').onclick=()=>$('recoveryConfirmation').close();
bind('recoveryYes',async guard=>{
  if(!$('recoveryConfirmation').open)throw Error('Recovery confirmation required');
  $('recoveryConfirmation').close();
  if(!mainnetRehearsal||stage!==2||!recovery||!simulationQuote)throw Error('Paper recovery required');
  guard();$('recoveryWords').replaceChildren();
  const q=simulationQuote;
  payment('retailTotal',[['Your contribution',fmt(q.contribution)],['One-time bc1q21 setup fee',fmt(q.setup)],['Estimated mining fee',fmt(q.fee)],['Total to deposit',fmt(q.total)]]);
  drawQR($('simulationQR').getContext('2d'),'https://example.invalid/rehearsal/no-payment',0,0,330);
  $('fundBack').disabled=false;$('fundContinue').disabled=true;showStep(3);status('Ready for simulated payment.');
},'Recovery confirmation failed.');
$('fundBack').onclick=()=>{
  if(!mainnetRehearsal||busy||stage!==3||simulationAttempted||!recovery)return;
  displayRecoveryWords();showStep(2);status('Write down your recovery words before continuing.');
};
bind('fundContinue',async guard=>{
  if(!mainnetRehearsal||stage!==3||!simulationVerified||!simulationAttempted||recovery)throw Error('Verified payment required');
  await showPoster(guard);
},'Unable to display your poster. Payment was already confirmed; do not pay again.');
bind('simulatePay',async guard=>{
  if(!mainnetRehearsal||stage!==3||!recovery||!simulationQuote||simulationAttempted)throw Error('Payment already attempted');
  const q=simulationQuote,addr=fundingAddress(recovery);
  simulationAttempted=true;$('simulatePay').disabled=true;$('fundBack').disabled=true;
  status('Checking simulated payment…');
  await node.simulatePayment(addr,q.total);guard();
  const snapshot=await node.fundingWindow(addr);guard();
  fundingReview=reviewCorroboratedMainnetInitialFunding({recovery,snapshot,feeAddress:fee,contributionSats:q.contribution,feeRate:q.rate,maxTotalFeeSats:q.fee});
  if(fundingReview.contributionSats!==q.contribution||fundingReview.setupFeeSats!==q.setup||fundingReview.minerFeeSats!==q.fee||
    fundingReview.changeSats!==0||fundingReview.inputSats!==q.total||fundingReview.inputs.length!==1)throw Error('Quote or exact deposit differs');
  const fresh=await node.fundingWindow(addr);guard();
  fundingTx=signCorroboratedMainnetInitialFunding({recovery,snapshot:fresh,approvedReview:fundingReview,configuredFeeAddress:fee,acknowledgeIncompleteCoverage:true});
  if(fundingTx.contractSats!==q.contribution||fundingTx.setupFeeSats!==q.setup||fundingTx.feeSats!==q.fee||fundingTx.changeSats!==0)throw Error('Signed terms differ');
  await node.preflight(fundingTx);guard();
  // From this point a failed acknowledgement can also be an uncertain submission.
  // Read-only receipt checks remain available; never repeat a send.
  show('checkSimReceipt',true);
  await node.broadcast(fundingTx);guard();
  show('simulatePay',false);show('checkSimReceipt',true);
  try{await confirmFunding(guard);}catch{guard();status('Payment submitted. Waiting for confirmation. Check confirmation only.');}
},'Simulated payment stopped or uncertain. No retry. Keep the recovery words and do not start another payment.');
bind('checkSimReceipt',confirmFunding,'Confirmation not established. Keep your recovery words and check again later.');
for(const id of ['contribution','fundRate','fundMax','fundSnapshot'])$(id).addEventListener(id==='fundSnapshot'?'change':'input',invalidateFund);
const fundEnable=()=>{$('signFund').disabled=!(fundingReview&&!fundingTx&&$('fundApprove').checked&&(!candidate||$('fundCoverageApprove').checked)&&(connected||$('fundFresh').files[0]));};
$('fundCoverageApprove').onchange=fundEnable;$('fundApprove').onchange=fundEnable;$('fundFresh').onchange=fundEnable;
bind('reviewFund',async guard=>{
  if(mainnetRehearsal||stage!==3||!recovery||fundingTx)throw Error('Invalid stage');invalidateFund();
  const snapshot=await getFundingSnapshot('fundSnapshot',fundingAddress(recovery));guard();
  fundingReview=(mainnetRehearsal?reviewCorroboratedMainnetInitialFunding:candidate?reviewCorroboratedRegtestInitialFunding:reviewInitialFunding)({recovery,snapshot,feeAddress:fee,contributionSats:amount('contribution'),feeRate:Number(value('fundRate')),maxTotalFeeSats:amount('fundMax')});
  if(candidate){show('fundCoverageApproveLabel',true);$('fundCoverageApprove').disabled=false;}
  fundingSummary(fundingReview);show('fundDetails',true);show('fundApproval',true);
  $('fundReview').textContent=json(fundingReview);status(connected?'Review all amounts and the fundraiser address. The deposit will be checked again before signing.':'Review all amounts and the fundraiser address. Import a fresh snapshot before signing.');
},'Unable to review funding. Check the confirmed snapshot, minimum contribution and fee limits.');
bind('signFund',async guard=>{
  if(mainnetRehearsal||stage!==3||!fundingReview||fundingTx||!$('fundApprove').checked||(candidate&&!$('fundCoverageApprove').checked))throw Error('Review needed');
  let snapshot;try{snapshot=await getFundingSnapshot('fundFresh',fundingAddress(recovery));guard();}catch(e){if(candidate){guard();invalidateFund();}throw e;}
  if(amount('contribution')!==fundingReview.contributionSats||Number(value('fundRate'))!==fundingReview.feeRate||amount('fundMax')!==fundingReview.maxTotalFeeSats)throw Error('Changed terms');
  try{fundingTx=(mainnetRehearsal?signCorroboratedMainnetInitialFunding:candidate?signCorroboratedRegtestInitialFunding:signReviewedInitialFunding)({recovery,snapshot,approvedReview:fundingReview,configuredFeeAddress:fee,acknowledgeIncompleteCoverage:$('fundCoverageApprove').checked});}catch(e){if(candidate)invalidateFund();throw e;}
  makeLink('fundExport',makeJson({network,...(mainnetRehearsal?{rehearsal:true}:{}),...fundingTx}));$('fundTx').textContent=json({...fundingTx,hex:'[in signed JSON file]'});
  $('fundSnapshot').value='';$('fundFresh').value='';$('fundApprove').checked=false;$('signFund').disabled=true;
  for(const id of fundFields)$(id).disabled=true;
  fundingSummary(fundingTx);show('fundApproval',false);show('reviewFund',false);show('fundSigned',true);show('fundRelay',connected);if(mainnetRehearsal)$('broadcastFund').disabled=false;status(mainnetRehearsal?'Signed locally, not broadcast. Confirm the simulated payment to continue.':connected?'Signed locally, not broadcast. Check the transaction, then separately approve broadcast.':'Signed locally, not broadcast. Use the saved transaction with your isolated Bitcoin Core node.');
},'Signing failed or the snapshot changed. Review again before signing.');
async function confirmFunding(guard){
  if(stage!==3||!fundingTx||!fundingReview)throw Error('Funding required');
  const snapshot=await (candidate?node.receipt(fundingTx.txid):getSnapshot('receipt',contract.address));guard();
  (mainnetRehearsal?mainnet.verifyExactMainnetFundingReceipt:candidate?verifyExactRegtestFundingReceipt:verifyFundingReceipt)({recovery,contract,signed:fundingTx,snapshot,contribution:fundingReview.contributionSats,feeAddress:fee});
  const change=fundingTx.changeSats;
  if(change>0){$('changeNotice').textContent='Your change: '+fmt(change)+' returned to your unlocked temporary funding address, not the fundraiser. Recover unused Bitcoin with the independent recovery tool before giving the beneficiary your recovery words. No additional bc1q21 fee applies.';show('changeNotice',true);}
  $('receipt').value='';revoke('fundExport');fundingTx=null;fundingReview=null;recovery=null;fundChecked=false;
  if(mainnetRehearsal){
    simulationVerified=true;show('simulatePay',false);show('checkSimReceipt',false);show('simulationPaid',true);$('fundContinue').disabled=false;
    draft=null;disposePhotos(photos);photos=[];showRetainedPhotos();
    status('Exact initial output confirmed. Continue to your fundraiser poster.');return;
  }
  await showPoster(guard);
}
async function showPoster(guard){
  $('publicText').value=shareText(publicData);showStep(4);
  if(mainnetRehearsal)$('claimLink').value=claimLinkValue;
  if(mainnetRehearsal&&typeof navigator.share==='function'&&typeof navigator.canShare==='function'){
    try{const blob=await canvasBlob('image/png');guard();const file=new File([blob],'fundraiser-MAINNET-SIMULATION.png',{type:'image/png'});if(navigator.canShare({files:[file]})){shareFile=file;show('sharePoster',true);}else show('sharePoster',false);}catch{guard();show('sharePoster',false);}
  }
status(candidate?'Exact initial output confirmed and unspent; the signed transaction includes the one-time fee. Review and save the public materials.':'Initial contribution and one-time fee verified against the supplied confirmed snapshot. Review and save the public materials.');
}
bind('verifyReceipt',confirmFunding,'Initial funding is not confirmed or the exact transaction / fee does not match. Keep your private backup and check confirmation again.');
// Export the identical preview. Save acknowledgements are user assertions;
// browser APIs do not prove the destination file survived OS-level storage.
function canvasBlob(type,quality,id='poster'){return new Promise((resolve,reject)=>$(id).toBlob(blob=>blob?resolve(blob):reject(Error('Export failed')),type,quality));}
bind('savePNG',async guard=>{if(stage!==4)throw Error('Not funded');const blob=await canvasBlob('image/png');guard();launchDownload('png',blob,(mainnetRehearsal?'fundraiser-MAINNET-SIMULATION.png':'fundraiser-public-regtest.png'));exportsSaved.add('png');status('Public PNG download requested. Confirm the saved file opens.');},'Could not export PNG.');
bind('savePDF',async guard=>{if(stage!==4)throw Error('Not funded');const jpeg=await canvasBlob('image/jpeg',0.98);guard();const bytes=new Uint8Array(await jpeg.arrayBuffer());guard();const pdf=rasterPDF(bytes,$('poster').width,$('poster').height,posterLinks);launchDownload('pdf',pdf,(mainnetRehearsal?'fundraiser-MAINNET-SIMULATION.pdf':'fundraiser-public-regtest.pdf'));exportsSaved.add('pdf');status('Public PDF download requested. Confirm it opens and the links work.');},'Could not export PDF.');
bind('saveText',async guard=>{if(mainnetRehearsal||stage!==4)throw Error('Not funded');guard();launchDownload('text',makeText(shareText(publicData)),(mainnetRehearsal?'fundraiser-MAINNET-SIMULATION.txt':'fundraiser-public-regtest.txt'));exportsSaved.add('text');status('Public text download requested.');},'Could not export text.');
$('copyText').onclick=async()=>{if(mainnetRehearsal||stage!==4||busy)return;const token=epoch;try{await navigator.clipboard.writeText(shareText(publicData));if(token===epoch){exportsSaved.add('text');status('Public text copied. No private information was copied.');}}catch{if(token===epoch){$('publicText').closest('details').open=true;$('publicText').select();status('Copy the selected public text manually, or save the text file.');}}};
$('sharePoster').onclick=async()=>{if(stage!==4||busy||!shareFile)return;const token=epoch;try{await navigator.share({files:[shareFile]});if(token===epoch){exportsSaved.add('shared');status('Sharing menu completed.');}}catch{if(token===epoch)status('Sharing not completed. You can download the poster instead.');}};
$('copyClaim').onclick=async()=>{
  if(!mainnetRehearsal||stage!==5||busy||!simulationVerified||!claimLinkValue)return;
  const token=epoch;
  try{await navigator.clipboard.writeText(claimLinkValue);if(token===epoch){handoffSaved=true;status('Beneficiary claim link copied. Give the recovery words separately.');}}
  catch{if(token===epoch){$('claimLink').select();status('Copy the selected link manually, or download the claim card.');}}
};
bind('saveClaimCard',async guard=>{
  if(!mainnetRehearsal||stage!==5||!simulationVerified||!claimLinkValue)throw Error('No claim card');
  const jpeg=await canvasBlob('image/jpeg',.98,'claimCard');guard();const bytes=new Uint8Array(await jpeg.arrayBuffer());guard();
  const pdf=rasterPDF(bytes,$('claimCard').width,$('claimCard').height,claimCardLinks);
  launchDownload('claimPDF',pdf,'fundraiser-beneficiary-claim-SIMULATION.pdf');handoffSaved=true;
  status('Beneficiary claim card download requested. Keep the recovery words separate.');
},'Unable to download claim card. Copy the claim link instead.');
// In the owner preview, the confirmed funding step is read-only when revisited.
function fundedCreationAt(n){return mainnetRehearsal&&active==='creation'&&!busy&&stage===n&&simulationVerified&&simulationAttempted&&!recovery&&Boolean(publicData&&claimLinkValue);}
$('posterBack').onclick=()=>{if(!fundedCreationAt(4))return;showStep(3);status('Payment confirmed. Continue to your fundraiser poster.');};
$('posterContinue').onclick=()=>{if(!fundedCreationAt(4))return;showStep(5);status('Save the claim card or copy the claim link for your beneficiary.');};
$('finishBack').onclick=()=>{if(!fundedCreationAt(5))return;showStep(4);status('Your fundraiser poster is ready.');};
$('finishHandoff').onclick=()=>{if(fundedCreationAt(5)&&!$('finishConfirmation').open)$('finishConfirmation').showModal();};
$('finishNo').onclick=()=>$('finishConfirmation').close();
$('finishYes').onclick=()=>{
  if(!fundedCreationAt(5)||!$('finishConfirmation').open)return;
  $('finishConfirmation').close();
  if(!exportsSaved.size){showStep(4);status('Download or share your poster before finishing.');return;}
  if(!handoffSaved){status('Save the beneficiary claim card or copy the claim link before finishing.');return;}
  goHome();
};
$('finish').onclick=()=>{if(mainnetRehearsal||stage!==4||!$('savedPublic').checked||!exportsSaved.size){status('Save and check at least one public export, then confirm your backup is retained.');return;}clear('creation');status('Fundraiser session cleared. Your downloaded files remain under your control.');};

function displayClaimEntry(meta){
  claimMeta=meta;show('claimLookup',false);show('claimContext',true);$('claimContext').textContent='Release date: '+meta.date+' · 00:00 UTC';
  $('paperDate').value=meta.date;$('paperAddress').value=meta.address;show('paperContractFields',false);
  show('paperRelease',true);$('paperRelease').open=true;show('claimLocked',false);show('releaseControls',false);
}
function openPreviewClaim(raw){
  const meta=parsePreviewClaimLink(raw,location.origin);clear('release');displayClaimEntry(meta);status('Enter your 12 secret recovery words.');
}
$('openClaimLink').onclick=()=>{if(!mainnetRehearsal||busy)return;try{openPreviewClaim(value('claimLookupLink'));}catch{status('This claim link is not valid for the current private preview.');}};
$('manualClaim').ontoggle=()=>{if(mainnetRehearsal&&active==='release'&&!claimMeta&&!recovery){show('paperRelease',$('manualClaim').open);$('paperRelease').open=true;}};
function readClaimFragment(){
  if(!mainnetRehearsal||!location.hash||busy)return;
  const raw=location.href;
  // Remove the public fragment from the current history entry after loading.
  // No private recovery material is ever part of a URL.
  history.replaceState(null,'',location.pathname);
  if(hasSession()&&!confirm('Open the beneficiary claim and clear the current session?'))return;
  try{openPreviewClaim(raw);}catch{clear('release');status('Invalid beneficiary claim link. Open the original link or use manual recovery.');}
}
// Preview only: validate the words and prepare an exact quote on the same
// screen. Typing, verifying or moving the fixture clock never submits.
async function refreshClaimMaturity(guard){
  if(!mainnetRehearsal||!contract||!recovery||claimAttempted)throw Error('Recovery required');
  invalidateClaim();show('coverageWarning',false);$('loadPaper').disabled=true;show('recheckMaturity',true);
  const snapshot=await node.releaseWindow(contract.address);guard();
  const mtp=snapshot.tip?.medianTimePast;
  if(!Number.isSafeInteger(mtp))throw Error('Release status unavailable');
  const mature=mtp>contract.locktime,hasOutputs=snapshot.utxos.some(o=>o.confirmed===true&&o.unspent===true&&o.value>0);
  if(mature&&hasOutputs){
    claimReview=reviewCorroboratedMainnetRelease({contract,snapshot,destination:releaseDestination(),feeRate:2,maxTotalFeeSats:10000});
    const batch=claimReview.batches[0];
    if(claimReview.mature&&batch){
      show('claimLocked',false);releaseSummary(claimReview,batch);show('coverageWarning',true);$('loadPaper').disabled=false;
      status('Ready to claim. Click Continue to release the verified Bitcoin.');return;
    }
    claimReview=null;
  }
  show('claimLocked',true);show('simulateMaturity',!mature&&hasOutputs&&!$('simulateMaturity').disabled);
  show('recheckMaturity',mature);
  const dateReached=Date.now()>=contract.locktime*1000;
  $('claimLocked').querySelector('strong').textContent=!mature?(hasOutputs?'Your gift is safely waiting for you.':'Your gift is not yet available.'):'No verified Bitcoin available to release right now.';
  $('claimLocked').querySelector('p').textContent=!mature?(dateReached?'Your release date has arrived, but the Bitcoin network has not unlocked your gift yet. Please try again shortly.':'Your release date has not yet been reached. Please return on or after the release date shown above to claim your Bitcoin.'):'Other deposits may remain. Keep your claim link and recovery words and check again later.';
  // Avoid duplicating the inline message below the navigation buttons.
  status('');
}
async function preparePreviewClaim(guard){
  checkLive();if(!mainnetRehearsal||active!=='release'||claimAttempted||$('paperRelease').hidden)return;
  discardPrivate();
  let candidate;
  try{candidate=mainnet.recoverMainnetPaper({words:value('paperWords'),date:value('paperDate'),address:value('paperAddress')});}
  catch{guard();$('loadPaper').disabled=false;status('Could not verify your recovery words. Check spelling, order and spacing, and your original claim link. You can correct the words above.');return;}
  guard();
  recovery={...candidate,rehearsal:true};contract=mainnet.checkMainnetPrivatePackage(recovery);
  claimMeta={date:candidate.date,address:candidate.address};
  show('claimContext',true);$('claimContext').textContent='Release date: '+contract.date+' · 00:00 UTC';
  show('claimLocked',true);show('simulateMaturity',false);show('recheckMaturity',true);
  $('claimLocked').querySelector('strong').textContent='Checking release eligibility…';
  $('claimLocked').querySelector('p').textContent='Checking the verified deposits for your fundraiser.';
  status('Checking your fundraiser…');
  await refreshClaimMaturity(guard);
}
const prepareClaimError='Unable to verify your fundraiser right now. Your Bitcoin has not been released. Check again later.';
const schedulePreviewClaim=()=>{
  clearTimeout(claimTimer);claimTimer=null;
  if(!mainnetRehearsal||active!=='release'||claimAttempted||$('paperRelease').hidden)return;
  $('loadPaper').disabled=false;
  if(value('paperWords').trim().split(/\s+/).length===12&&value('paperDate')&&value('paperAddress')){
    $('loadPaper').disabled=true;status('Checking your recovery words…');
    const token=epoch;
    claimTimer=setTimeout(()=>{claimTimer=null;if(token===epoch&&!busy)run(preparePreviewClaim,prepareClaimError)();},400);
  }
};
bind('simulateMaturity',async guard=>{
  if(!mainnetRehearsal||!contract||!recovery||claimAttempted||$('simulateMaturity').disabled)throw Error('Invalid simulation');
  $('simulateMaturity').disabled=true;show('recheckMaturity',true);await node.simulateMaturity(contract.address,contract.date);guard();await refreshClaimMaturity(guard);
},'Simulation stopped or uncertain. Check the release status again; do not repeat the simulation.');
bind('recheckMaturity',refreshClaimMaturity,prepareClaimError);
const pendingWalletGuidance='In your BlueWallet, or whichever Bitcoin wallet you have chosen, your funds may appear as pending until the transaction is confirmed. Confirmation may take a few minutes, several hours, or occasionally longer.';
function showPreviewClaimResult(title,message,accepted=false){
  show('claimLookup',false);show('paperRelease',false);show('releaseControls',false);show('claimContext',false);show('releaseSigned',false);show('cancel',false);
  $('release').querySelector('.intro').hidden=true;
  $('releasePanelTitle').textContent=accepted?'Your fundraiser gift is on its way':'Your fundraiser release';
  $('previewClaimNotice').className=accepted?'callout success':'callout';
  $('previewClaimNotice').textContent=title;
  $('previewClaimAmount').textContent=accepted?'Sent to your wallet: '+fmt(releaseTx.outputSats):'';
  $('previewClaimGuidance').textContent=message;
  show('previewClaimLateDonations',accepted);show('previewClaimThanks',accepted);show('checkClaimStatus',Boolean(claimStatusExpected));show('previewClaimResult',true);window.scrollTo(0,0);
}
async function claimPreview(guard){
  clearTimeout(claimTimer);claimTimer=null;
  if(!mainnetRehearsal||active!=='release'||claimAttempted||$('paperRelease').hidden)return;
  if(!claimReview||!recovery||!contract){await preparePreviewClaim(guard);return;}
  // The single Continue click approves the exact visible quote, including
  // its incomplete coverage notice. Recheck it before any local signature.
  if(!claimReview.mature||claimReview.batches.length!==1||$('releasePaymentSummary').hidden||$('coverageWarning').hidden)throw Error('No visible eligible quote');
  $('loadPaper').disabled=true;status('Preparing your Bitcoin release…');
  const approved=claimReview;
  let tx;
  try{
    const snap=await node.releaseWindow(contract.address);guard();
    if(retailReleaseAddress(recovery)!==approved.destination)throw Error('Receiving wallet changed');
    tx=signCorroboratedMainnetRelease({recovery,snapshot:snap,approvedReview:approved,acknowledgeIncompleteCoverage:true});
  }catch{
    guard();invalidateClaim();show('coverageWarning',false);
    $('loadPaper').disabled=false;status('The release could not be verified or the amounts changed. Nothing was sent. Click Continue to check again.');return;
  }
  // No auto-retry after signing, preflight or submission uncertainty.
  claimAttempted=true;releaseTx=tx;
  const b=globalThis.btcSigner,parsed=b.Transaction.fromRaw(b.hex.decode(tx.hex));
  claimStatusExpected={txid:tx.txid,value:tx.outputSats,scriptPubKey:b.hex.encode(parsed.getOutput(0).script)};
  recovery=null;contract=null;claimReview=null;$('paperWords').value='';$('paperDate').value='';$('paperAddress').value='';
  show('releasePaymentSummary',false);show('coverageWarning',false);
  try{await node.preflight(tx);guard();}
  catch{guard();claimStatusExpected=null;releaseTx=null;showPreviewClaimResult('Release not submitted.','The transaction check failed. Nothing was sent. Keep your claim link and words and check again later.');status('Release check failed. Nothing was submitted.');return;}
  try{await node.broadcast(tx);guard();}
  catch{guard();showPreviewClaimResult('Submission could not be confirmed.','Do not submit again. Check status or your receiving wallet before trying again.');status('Submission uncertain. Check status before retrying.');return;}
  releaseAcknowledged=true;
  showPreviewClaimResult('Simulated release submitted — waiting for confirmation.',pendingWalletGuidance,true);
  status('Simulated release accepted. No Bitcoin was broadcast.');
}
bind('checkClaimStatus',async guard=>{
  if(!mainnetRehearsal||!claimStatusExpected||!claimAttempted)return;
  const r=await node.simulatedReleaseStatus(claimStatusExpected.txid);guard();
  if(r.value!==claimStatusExpected.value||r.scriptPubKey!==claimStatusExpected.scriptPubKey)throw Error('Exact output mismatch');
  releaseAcknowledged=true;
  showPreviewClaimResult(r.confirmed?'Simulated payment confirmed.':'Simulated payment pending confirmation.',r.confirmed?'This simulated transaction is confirmed. No real Bitcoin was broadcast.':pendingWalletGuidance,true);
  status(r.confirmed?'Simulated confirmation verified.':'Simulated payment pending.');
},'Unable to verify confirmation right now. Check again later; do not submit again.');
$('previewClaimFinish').onclick=()=>{if(mainnetRehearsal&&!busy&&claimAttempted&&!$('previewClaimResult').hidden)goHome();};
function backToClaimWords(){
  if(!mainnetRehearsal||busy||releaseTx)return;
  if(!claimMeta){clear('release');return;}
  const meta=claimMeta;clear('release');displayClaimEntry(meta);status('Enter your 12 secret recovery words.');
}
$('claimBack').onclick=()=>{if(!mainnetRehearsal||busy)return;clear('release');};
$('claimLookupBack').onclick=()=>{if(!mainnetRehearsal||busy||active!=='release'||$('claimLookup').hidden)return;goHome();};
$('walletBack').onclick=backToClaimWords;
$('reviewBack').onclick=backToClaimWords;
function loadPrivate(candidate){
  if(mainnetRehearsal&&candidate?.rehearsal!==true)throw Error('Synthetic backup required');
  const c=(mainnetRehearsal?mainnet.checkMainnetPrivatePackage:checkPrivatePackage)(candidate);invalidateClaim();recovery=candidate;contract=c;
  $('releaseFile').value='';for(const id of ['paperWords','paperDate','paperAddress'])$(id).value='';
  $('releaseContract').textContent=c.address+' · '+c.date+' UTC';show('releaseControls',true);show('coverageWarning',scopedRelease);show('cancel',true);
  status(mainnetRehearsal?'Simulated mainnet recovery verified. Check reported deposits.':scopedRelease?'Regtest recovery verified. Check for reported deposits and review a verified batch.':connected?'Regtest recovery verified. Review current deposits from the node.':'Regtest recovery verified. Import current public contract data.');
}
function discardPrivate(){if(mainnetRehearsal&&releaseTx)return;invalidateClaim();recovery=null;contract=null;show('releaseControls',false);show('coverageWarning',false);show('claimLocked',false);}
bind('loadRelease',async guard=>{
  checkLive();discardPrivate();if(mainnetRehearsal)throw Error('Use handwritten recovery words');const candidate=await readFile('releaseFile',65536);guard();loadPrivate(candidate);
},'Invalid recovery package or wrong network. Only the matching test network and backup are accepted here.');
bind('loadPaper',async guard=>{
  if(mainnetRehearsal){await claimPreview(guard);return;}
  checkLive();discardPrivate();const words=value('paperWords');$('paperWords').value='';
  const candidate=recoverPaper({words,date:value('paperDate'),address:value('paperAddress')});guard();loadPrivate(candidate);
},mainnetRehearsal?prepareClaimError:'Recovery words, UTC date or original contract address do not match. No signing occurred.');
$('releaseFile').addEventListener('change',discardPrivate);
for(const id of ['paperWords','paperDate','paperAddress'])$(id).addEventListener('input',()=>{discardPrivate();if(mainnetRehearsal){show('coverageWarning',false);if(active==='release'&&!claimAttempted){status('Enter your 12 secret recovery words.');schedulePreviewClaim();}}});
for(const id of ['destination','releaseRate','releaseMax','releaseSnapshot'])$(id).addEventListener(id==='releaseSnapshot'?'change':'input',invalidateClaim);
const releaseEnable=()=>{$('signRelease').disabled=!(claimReview?.mature&&claimReview.batches.length&&recovery&&$('releaseApprove').checked&&(!scopedRelease||$('coverageApprove').checked)&&(connected||$('releaseFresh').files[0]));};
$('releaseApprove').onchange=releaseEnable;$('coverageApprove').onchange=releaseEnable;$('releaseFresh').onchange=releaseEnable;
function releaseDestination(){
  return mainnetRehearsal?retailReleaseAddress(recovery):value('destination').trim();
}
function displayReleaseReview(snap){
  if(!recovery||!contract)throw Error('Recovery needed');
  claimReview=(mainnetRehearsal?reviewCorroboratedMainnetRelease:scopedRelease?reviewCorroboratedRegtestRelease:reviewRelease)({contract,snapshot:snap,destination:releaseDestination(),feeRate:Number(value('releaseRate')),maxTotalFeeSats:amount('releaseMax')});
  if(scopedRelease){
    const r=claimReview,b=r.batches[0],fmt=n=>n.toLocaleString('en-US');
    $('coverageGross').textContent='Eligible batch inputs: '+fmt(b?.inputSats??0)+' sats';
    $('coverageFees').textContent='Batch mining fee: '+fmt(b?.feeSats??0)+' sats';
    $('coverageNet').textContent='Net to receiving address: '+fmt(b?.outputSats??0)+' sats';
    $('coverageCounts').textContent='Explorers report '+fmt(r.reportedConfirmedCount)+' confirmed and '+fmt(r.reportedPendingCount)+' pending outputs. Independently checked '+fmt(r.verifiedOutputCount)+' confirmed outputs in this window; '+fmt(r.unverifiedReportedConfirmedCount)+' other reported confirmed outputs not checked. Pending deposits and any unreported deposits are not verified.';
    $('coverageDeferred').textContent='Verified outputs deferred in this window: '+fmt(r.deferred.length+r.pending.length)+' (locked, uneconomic or immature). This is not the fundraiser balance.';
    show('coverageSummary',true);
    show('coverageApproveLabel',Boolean(r.mature&&b));$('coverageApprove').disabled=!(r.mature&&b);
    $('releaseReview').textContent=json({contractAddress:r.contractAddress,destination:r.destination,coverage:r.coverage,completeness:r.completeness,
      reportedConfirmedCount:r.reportedConfirmedCount,reportedPendingCount:r.reportedPendingCount,verifiedOutputCount:r.verifiedOutputCount,
      unverifiedReportedConfirmedCount:r.unverifiedReportedConfirmedCount,verifiedConfirmedSats:r.confirmedSats,
      verifiedImmatureCoinbaseSats:r.pendingSats,mature:r.mature,deferred:r.deferred,immature:r.pending,
      totalMiningFees:r.totalFeeSats,totalNet:r.netSats,firstBatch:b||null});
    releaseSummary(r,r.mature?b:null);show('releaseDetails',!mainnetRehearsal);show('releaseApproval',Boolean(r.mature&&b));
    if(mainnetRehearsal){show('walletFields',false);show('reviewReleaseNav',!(r.mature&&b));$('releasePanelTitle').textContent=r.mature&&b?'Your Bitcoin is ready to claim':'Claim your fundraiser gift';}
    status(!r.mature?'Not mature according to the supplied chain median time.':!b?'No eligible verified batch found. Other deposits may exist; keep your recovery package and recheck.':'Review exact destination, amounts and coverage. Confirm both acknowledgements before signing this batch.');
  }else{
    $('releaseReview').textContent=json({contractAddress:claimReview.contractAddress,destination:claimReview.destination,confirmedSats:claimReview.confirmedSats,pendingSats:claimReview.pendingSats,mature:claimReview.mature,deferred:claimReview.deferred,batches:claimReview.batches.length,totalMiningFees:claimReview.totalFeeSats,totalNet:claimReview.netSats,firstBatch:claimReview.batches[0]||null});
    releaseSummary(claimReview,claimReview.mature?claimReview.batches[0]:null);show('releaseDetails',true);show('releaseApproval',Boolean(claimReview.mature&&claimReview.batches.length));
    status(!claimReview.mature?'Not mature according to the supplied chain median time.':!claimReview.batches.length?'No eligible economic inputs. Retain your backup for later deposits.':'Review exact destination, amounts, deferred outputs and first batch. Refresh the snapshot before signing.');
  }
}
bind('reviewRelease',async guard=>{
  if(mainnetRehearsal||!recovery||!contract)throw Error('Recovery needed');invalidateClaim();
  const snap=await getReleaseSnapshot('releaseSnapshot',contract.address);guard();
  displayReleaseReview(snap);
},scopedRelease?'Unable to verify a batch. The services may be unavailable or disagree. This is not a zero balance; retain your recovery package and retry after checking the destination and fee limits.':'Unable to review. Check the snapshot, destination and fee limits.');
bind('signRelease',async guard=>{
  if(mainnetRehearsal||!recovery||!claimReview||!$('releaseApprove').checked||(scopedRelease&&!$('coverageApprove').checked))throw Error('Approval needed');
  let snap;
  try{snap=await getReleaseSnapshot('releaseFresh',contract.address);guard();}
  catch(e){if(scopedRelease){guard();invalidateClaim();}throw e;}
  if(releaseDestination()!==claimReview.destination||Number(value('releaseRate'))!==claimReview.feeRate||amount('releaseMax')!==claimReview.maxTotalFeeSats)throw Error('Changed terms');
  let tx;
  try{tx=scopedRelease?(mainnetRehearsal?signCorroboratedMainnetRelease:signCorroboratedRegtestRelease)({recovery,snapshot:snap,approvedReview:claimReview,acknowledgeIncompleteCoverage:$('coverageApprove').checked}):signReviewedRelease({recovery,snapshot:snap,approvedReview:claimReview,batchIndex:0});}
  catch(e){if(scopedRelease)invalidateClaim();throw e;}
  releaseTx=tx;
  if(!mainnetRehearsal)makeLink('releaseExport',makeJson({network,...tx,destination:claimReview.destination}));else show('releaseExport',false);
  $('releaseTx').textContent=json({...tx,destination:claimReview.destination,hex:'[in signed JSON file]'});
  releaseSummary(claimReview,tx);show('releaseApproval',false);show('reviewRelease',false);if(mainnetRehearsal){show('reviewReleaseNav',false);show('walletFields',false);show('coverageWarning',false);}
  recovery=null;contract=null;claimReview=null;$('releaseFile').value='';$('paperWords').value='';$('releaseFresh').value='';$('releaseSnapshot').value='';$('releaseApprove').checked=false;$('coverageApprove').checked=false;$('signRelease').disabled=true;
  for(const id of releaseFields)$(id).disabled=true;
  show('releaseSigned',true);show('releaseRelay',connected);if(mainnetRehearsal){$('broadcastRelease').disabled=false;$('releaseExport').closest('details').hidden=true;$('savedRelease').parentElement.hidden=true;show('finishRelease',false);show('releaseFinishBack',false);}show('coverageNext',scopedRelease);status(mainnetRehearsal?'Signed locally, not broadcast. Confirm the simulated release to continue.':connected?'Signed locally, not broadcast. Check the transaction and separately approve broadcast.':'Signed locally, not broadcast. Save and preflight using your node. Reload the private package for any remaining deposits.');
},'Release signing failed. Recheck the latest snapshot and review again.');
// Explicit two-stage submission. Only the exact locally signed bytes and
// approved fee cross the boundary; an uncertain result never auto-retries.
bind('preflightFund',async guard=>{
  if(mainnetRehearsal||!connected||!fundingTx)throw Error('No signed funding');
  fundChecked=false;$('broadcastFund').disabled=true;await node.preflight(fundingTx);guard();
  fundChecked=true;$('broadcastFund').disabled=false;status('Node accepted the funding preflight. Broadcast only if you approve the exact transaction.');
},'Node preflight failed. Do not send again blindly; retain the signed transaction and private backup.');
bind('broadcastFund',async guard=>{
  if(mainnetRehearsal||!connected||!fundingTx||(!mainnetRehearsal&&!fundChecked)||$('broadcastFund').disabled)throw Error('Preflight required');
  fundChecked=false;$('broadcastFund').disabled=true;
  if(mainnetRehearsal){
    // Final user click is the explicit submission approval. Recheck exact
    // signed bytes immediately; never submit on rejection or retry a send.
    try{await node.preflight(fundingTx);guard();}catch(e){guard();$('fundComplete').textContent='Payment check failed. Nothing was submitted. Review or save the signed payment.';status('Payment check failed. Nothing was submitted.');return;}
    $('preflightFund').disabled=true;
    show('verifyReceipt',true);
  }
  await node.broadcast(fundingTx);guard();
  $('preflightFund').disabled=true;$('fundComplete').textContent='Payment submitted. Waiting for confirmation.';
  status(mainnetRehearsal?'Simulated funding accepted. Checking confirmation.':'Test funding broadcast accepted. Wait for confirmation, then verify initial funding.');
  if(mainnetRehearsal){
    try{await confirmFunding(guard);}
    catch{guard();status('Initial funding is not confirmed or did not match. Keep your recovery file and check confirmation again.');}
  }
},'Submission was rejected or uncertain. Keep the signed transaction; check the contract balance before retrying.');
bind('preflightRelease',async guard=>{
  if(mainnetRehearsal||!connected||!releaseTx)throw Error('No signed release');
  releaseChecked=false;$('broadcastRelease').disabled=true;await node.preflight(releaseTx);guard();
  releaseChecked=true;$('broadcastRelease').disabled=false;status('Node accepted the release preflight. Broadcast only if you approve the exact transaction.');
},'Node preflight failed. Retain the signed transaction and private backup; refresh before retrying.');
bind('broadcastRelease',async guard=>{
  if(mainnetRehearsal||!connected||!releaseTx||(!mainnetRehearsal&&!releaseChecked)||$('broadcastRelease').disabled)throw Error('Preflight required');
  releaseChecked=false;$('broadcastRelease').disabled=true;
  if(mainnetRehearsal){
    try{await node.preflight(releaseTx);guard();}catch(e){guard();$('releaseComplete').textContent='Release check failed. Nothing was submitted.';status('Release check failed. Nothing was submitted.');return;}
    $('preflightRelease').disabled=true;
  }
  await node.broadcast(releaseTx);guard();
  if(mainnetRehearsal){releaseAcknowledged=true;show('releaseRelay',false);show('releaseSignedHelp',false);$('savedRelease').parentElement.hidden=false;show('finishRelease',true);$('finishRelease').disabled=false;show('releaseFinishBack',true);}
  $('preflightRelease').disabled=true;$('releaseComplete').textContent='Release submitted. Check your receiving wallet for confirmation.';status(mainnetRehearsal?'Simulated release accepted. No Bitcoin was broadcast.':scopedRelease?'Test release broadcast accepted. Not yet confirmed. Verify receipt and return to check for further deposits.':'Test release broadcast accepted. Keep the recovery package and verify receipt on your isolated node.');
},'Submission was rejected or uncertain. Retain the signed transaction and check the latest node state before retrying.');
$('finishRelease').onclick=()=>{if(mainnetRehearsal)return;if(!$('savedRelease').checked){status(mainnetRehearsal?'Confirm you have kept your recovery words.':'Confirm the signed transaction and private recovery package are saved.');return;}if(mainnetRehearsal){goHome();return;}clear('release');status(mainnetRehearsal?'Release session cleared. Keep your recovery words for later deposits.':scopedRelease?'Release session cleared. Keep your original private recovery package; reload it to check for further deposits.':'Release session cleared. Keep your original private recovery package.');};
clear();
if(mainnetRehearsal){readClaimFragment();addEventListener('hashchange',readClaimFragment);}
