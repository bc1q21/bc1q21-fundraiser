// Distinct authenticated mainnet owner-pilot UI. Never import the fixture
// node client or simulation actions. Keys and campaign data remain local.
import {createContract,fundingAddress,retailReleaseAddress,reviewCorroboratedMainnetInitialFunding,signCorroboratedMainnetInitialFunding,reviewCorroboratedMainnetRelease,signCorroboratedMainnetRelease} from '../src/contract-engine.mjs';
import {MAINNET_SETUP_FEE_ADDRESS} from '../src/mainnet-policy.mjs';
import {OWNER_ORIGIN,paymentLimits,ownerFundingQuote,ownerClaimLink,parseOwnerClaimLink,assertExactFundingReview,assertOwnerReleaseReview,sameReleaseTerms} from '../src/owner-web-policy.mjs';
import {createOwnerWebClient} from './owner-web-client.mjs';
import {recoverMainnetPaper,checkMainnetPrivatePackage,verifyExactMainnetFundingReceipt} from './mainnet-workflow.mjs';
import {campaignData,publicMaterial,sanitizePhoto,renderPoster,rasterPDF,drawQR,satsNumber,safeLink} from './materials.mjs';
import {renderOwnerClaimCard} from './owner-web-materials.mjs';
const publicMode=document.body.hasAttribute('data-public-fundraiser'),limits=paymentLimits(publicMode);
const $=id=>document.getElementById(id),show=(id,on)=>{if($(id))$(id).hidden=!on;},status=s=>{$('status').textContent=s;};
const depositStatus=s=>{status(s);$('depositMessage').textContent=s;show('depositMessage',automatic);};
const fmt=n=>n.toLocaleString('en-US')+' sats',value=id=>$(id).value;
const HOME='https://www.bc1q21.com/';
for(const [id,kind] of [['copyFundIntent','funding'],['copyReleaseIntent','release']])if($(id))$(id).onclick=async()=>{if(!busy&&packet?.kind===kind&&!attempted)try{await navigator.clipboard.writeText(JSON.stringify(packet));status('Copied signed intent, not the recovery words. Paste only into the approved private VPS helper; anyone with the signed transaction could submit it. Never paste into chat.');}catch{status('Could not copy the signed intent. No payment was attempted.');}};
const fields=['title','beneficiary','story','date','target','beneficiaryLink','reference1','reference2'];
const panels=['details','backupPanel','fundPanel','sharePanel','beneficiaryHandoff'];
const downloads=new Set();
let epoch=0,busy=false,stage=1,controller=new AbortController(),recovery=null,contract=null,campaign=null,photos=[],draft=null;
let quote=null,signed=null,packet=null,review=null,claimMeta=null,claimReview=null,posterLinks=[],cardLinks=[],claimLink='',confirmed=false,attempted=false,exposed=false;
let claimFeeQuote=null,claimHasRemainder=false;
let mode='creation',shareFile=null,automatic=false,leaving=false,pollTimer=null,nextPoll=0;
let disclaimerAccepted=false;
function creationAllowed(){return !publicMode||disclaimerAccepted;}
function resetDisclaimer(){disclaimerAccepted=false;const box=$('fundraiserDisclaimerAccepted');if(box){box.checked=false;box.disabled=true;$('fundraiserDisclaimerContinue').disabled=true;show('fundraiserDisclaimer',false);$('creation').inert=true;}}
const stopPolling=()=>{clearInterval(pollTimer);pollTimer=null;show('depositProgress',false);};
function startPolling(){
  stopPolling();show('depositProgress',true);nextPoll=Date.now();pollTimer=setInterval(()=>{
    if(stage!==3||confirmed||leaving){stopPolling();return;}
    const remaining=Math.max(0,Math.ceil((nextPoll-Date.now())/1000));
    $('depositCountdown').textContent=busy?'Checking payment…':'Checking for payment in '+remaining+' seconds';
    if(!busy&&remaining===0){nextPoll=Date.now()+30000;$('checkDeposit').click();}
  },1000);
}
class FieldIssue extends Error{constructor(id,message){super(message);this.id=id;}}
function fieldCheck(id,fn){try{return fn();}catch(e){throw new FieldIssue(id,e.message||'Check this field.');}}
function markField(e){
  const el=$(e.id);const details=el.closest('details');if(details)details.open=true;
  el.setAttribute('aria-invalid','true');el.setCustomValidity(e.message);
  status(e.message);requestAnimationFrame(()=>{if(el.getAttribute('aria-invalid')==='true'){el.scrollIntoView({block:'center'});el.focus();el.reportValidity();}});
}
for(const id of [...fields,'photo','permission','firstContribution','paperWords'])$(id).addEventListener('input',()=>{
  $(id).removeAttribute('aria-invalid');$(id).setCustomValidity('');
});
const node=()=>createOwnerWebClient({paymentPilot:true,publicMode,signal:()=>controller.signal,allowPendingFunding:automatic});
function payment(id,rows){const box=$(id);box.replaceChildren();for(const [label,text] of rows){const row=document.createElement('div'),a=document.createElement('span'),b=document.createElement('strong');a.textContent=label;b.textContent=text;row.append(a,b);box.append(row);}show(id,true);}
function step(n){stage=n;panels.forEach((id,i)=>show(id,i===n-1));show('creationIntro',n===1);for(let i=1;i<=5;i++){$('step'+i).classList.toggle('active',i===n);$('step'+i).classList.toggle('done',i<n);}window.scrollTo(0,0);}
function clearPhotos(){for(const p of photos){p.width=0;p.height=0;}photos=[];}
function erase(){
  resetDisclaimer();stopPolling();epoch++;controller.abort();controller=new AbortController();busy=false;recovery=contract=campaign=draft=quote=signed=packet=review=claimMeta=claimReview=shareFile=null;confirmed=attempted=exposed=false;claimFeeQuote=null;claimHasRemainder=false;claimLink='';posterLinks=[];cardLinks=[];
  clearPhotos();for(const u of downloads)URL.revokeObjectURL(u);downloads.clear();
  for(const id of [...fields,'paperWords','photo','claimLink'])$(id).value='';
  $('permission').checked=false;$('firstContribution').value='10,000';
  for(const id of ['recoveryWords','fundAddress','contractAddress','contractDate','fundApprovalInfo','releaseApprovalInfo','claimContext','claimLocked','releasePaymentSummary','retailTotal','previewClaimAmount','previewClaimNotice','previewClaimGuidance','status'])$(id)?.replaceChildren();
  for(const id of ['poster','claimCard','fundQR']){$(id).width=0;$(id).height=0;}
  $('checkClaimStatus').removeAttribute('href');for(const id of ['recoveryConfirmation','finishConfirmation','posterPreviewDialog'])$(id)?.close();clearPosterPreview();
  show('creation',false);show('release',false);show('cancel',false);
}
function home(){leaving=true;stopPolling();location.replace(HOME);}
function run(id,fn,error){if(!$(id))return;$(id).onclick=async()=>{if(busy||(mode==='creation'&&!creationAllowed()))return;busy=true;const e=epoch,guard=()=>{if(e!==epoch)throw Error('Session ended');};
  $(mode).inert=true;try{await fn(guard);}catch(problem){if(e===epoch){if(problem instanceof FieldIssue){$(mode).inert=false;markField(problem);}else if(automatic&&stage===3&&mode==='creation')depositStatus(error);else status(error);}}finally{if(e===epoch){busy=false;$(mode).inert=false;}}};}
function secure(){if(!isSecureContext||location.origin!==OWNER_ORIGIN||!document.body.hasAttribute('data-owner-payment-pilot'))throw Error('Private HTTPS required');}
async function ready(guard){const cap=await node().capabilities();guard();automatic=cap.automaticPayments===true;if(!cap.paymentsEnabled||(publicMode&&!automatic))throw Error('Private writer not ready');}
function words(){const list=$('recoveryWords');list.replaceChildren(...recovery.words.split(' ').map((word,i)=>{const li=document.createElement('li'),n=document.createElement('b'),t=document.createElement('span');n.textContent=String(i+1);t.textContent=word;li.append(n,t);return li;}));}
function packetFor(kind,tx,r){return Object.freeze({kind,hex:tx.hex,txid:tx.txid,feeSats:tx.feeSats,source:kind==='funding'?r.funding:r.contractAddress,
  date:contract.date,publicKey:contract.publicKey,destination:kind==='funding'?contract.address:r.destination,rate:r.feeRate,inputSats:tx.inputSats,
  tip:r.scopeTipHash,height:r.chainHeight,mtp:r.scopeMedianTimePast});}
async function showApproval(kind,guard){
  const r=await node().reviewIntent(packet);guard();
  if(r.kind!==kind||r.source!==packet.source||r.destination!==packet.destination||r.date!==packet.date||
     r.inputSats!==packet.inputSats||r.feeSats!==packet.feeSats||r.tip!==packet.tip||r.height!==packet.height||
     r.mtp!==packet.mtp||r.netSats!==(kind==='funding'?signed.contractSats:signed.outputSats))throw Error('Intent mismatch');
  const prefix=kind==='funding'?'fund':'release';
  $(prefix+'ApprovalInfo').textContent=JSON.stringify({purpose:'bc1q21-owner-web-payment-v1',txid:r.txid,digest:r.digest,
    source:r.source,destination:r.destination,netSats:r.netSats,feeSats:r.feeSats,tip:r.tip},null,2);
  show(prefix+'Authorization',true);status('Waiting for private owner authorization. No transaction has been submitted.');
}
$('date').min=new Date(Date.now()+86400000).toISOString().slice(0,10);
// Edit plain digits; only insert grouping on blur so the caret never jumps.
for(const id of ['target','firstContribution']){
  $(id).addEventListener('focus',()=>{const e=$(id);try{if(e.value)e.value=String(satsNumber(e.value));}catch{}});
  const format=()=>{const e=$(id);try{if(e.value)e.value=satsNumber(e.value).toLocaleString('en-US');}catch{}};
  $(id).addEventListener('change',format);$(id).addEventListener('blur',format);
}
function validateCampaign({preview=false}={}){
  for(const [id,label] of [['title','fundraiser title'],['beneficiary','beneficiary or organization'],['story','fundraiser story']])
    fieldCheck(id,()=>{if(!value(id).trim())throw Error('Please enter your '+label+'.');});
  fieldCheck('date',()=>{if(!value('date')||!$('date').validity.valid)throw Error('Please choose a valid future release date.');});
  if(value('target'))fieldCheck('target',()=>{const n=satsNumber(value('target'));if(n<=0||n>2100000000000000)throw Error('Enter a valid positive target in sats.');});
  for(const id of ['beneficiaryLink','reference1','reference2'])fieldCheck(id,()=>safeLink(value(id)));
  if(!preview)fieldCheck('permission',()=>{if(!$('permission').checked)throw Error('Please confirm you have permission to share this information.');});
  if(!preview)fieldCheck('firstContribution',()=>{const n=satsNumber(value('firstContribution'));if(n<limits.contributionMin||n>limits.contributionMax)throw Error(publicMode?'Enter a contribution of at least 10,000 sats, within the Bitcoin supply.':'Enter an initial contribution of 10,000 to 20,000 sats.');});
  const input=Object.fromEntries(fields.map(k=>[k,value(k)]));
  // Identify invalid text (including invisible control characters) by field.
  for(const id of ['title','beneficiary','story'])fieldCheck(id,()=>campaignData({...input,title:'Title',beneficiary:'Beneficiary',story:'Story',[id]:input[id]}));
  return campaignData(input);
}
// A preview is ephemeral display only. No contract, recovery words, API
// requests, funding, export or persistent state are created by this action.
function clearPosterPreview(){
  const canvas=$('draftPoster');if(canvas){canvas.width=0;canvas.height=0;}
}
const previewDialog=$('posterPreviewDialog');
if(previewDialog){
  $('closePosterPreview').onclick=()=>previewDialog.close();
  previewDialog.addEventListener('close',()=>{clearPosterPreview();$('previewPoster').focus();});
}
run('previewPoster',async guard=>{
  if(!creationAllowed()||stage!==1||exposed)throw Error('Invalid preview');
  const c=validateCampaign({preview:true}),brand=$('retailLogo');
  const files=[...$('photo').files];if(files.length>2)throw new FieldIssue('photo','Choose no more than two photos.');
  const temporary=[];
  try{
    await brand.decode();guard();
    for(const file of files){
      let p;try{p=await sanitizePhoto(file);}catch(e){throw new FieldIssue('photo',e.message||'Choose a valid JPEG or PNG photo.');}
      temporary.push(p);guard();
    }
    try{renderPoster($('draftPoster'),c,files.length?temporary:photos,brand,{preview:true});}
    catch(e){clearPosterPreview();throw new FieldIssue('story',e.message||'Unable to preview the poster.');}
    // Modal is opened after temporarily removing the creation panel's inert
    // state; run() still serializes the action until its finally block.
    guard();$('creation').inert=false;status('');previewDialog.showModal();
  }finally{for(const p of temporary){p.width=0;p.height=0;}}
},'Unable to preview your poster. Please check your photos or try again.');
run('generate',async guard=>{
  secure();if(!creationAllowed()||stage!==1||exposed)throw Error('Invalid creation');
  const c=validateCampaign();await ready(guard);
  const brand=$('retailLogo');await brand.decode();guard();
  const files=[...$('photo').files];if(files.length>2)throw new FieldIssue('photo','Choose no more than two photos.');
  if(files.length){clearPhotos();for(const file of files){let p;try{p=await sanitizePhoto(file);}catch(e){clearPhotos();throw new FieldIssue('photo',e.message||'Choose a valid JPEG or PNG photo.');}try{guard();photos.push(p);}catch(e){p.width=0;p.height=0;throw e;}}}
  const tip=await node().tip();guard();const created=createContract({date:c.date,network:'mainnet',medianTimePast:tip.medianTimePast});
  const link=ownerClaimLink(created.contract);
  // Render and check both exports before any payable QR exists.
  posterLinks=renderPoster($('poster'),publicMaterial(c,created.contract),photos,brand);cardLinks=renderOwnerClaimCard($('claimCard'),link,brand,{publicMode,campaign:c,photos});
  campaign=c;contract=created.contract;recovery=created.recovery;claimLink=link;draft=Object.fromEntries(fields.map(k=>[k,value(k)]));
  $('contractAddress').textContent=contract.address;$('contractDate').textContent=contract.date+' · 00:00 UTC';$('photo').value='';
  for(const id of fields)$(id).value='';$('permission').checked=false;words();step(2);show('cancel',true);status('Write down your recovery words before continuing.');
},'Unable to create your fundraiser right now. Please check the fields or try again shortly. Nothing has been sent.');
$('paperBack').onclick=()=>{if(busy||stage!==2||exposed)return;$('recoveryWords').replaceChildren();recovery=contract=campaign=null;for(const id of fields)$(id).value=draft[id];$('permission').checked=true;step(1);status('Edit your fundraiser. No payment address has been shown.');};
$('removePhotos').onclick=()=>{if(stage===1&&!busy){clearPhotos();$('photo').value='';show('retainedPhotos',false);}};
$('paperContinue').onclick=()=>{if(!busy&&stage===2&&recovery)$('recoveryConfirmation').showModal();};
$('recoveryNo').onclick=()=>$('recoveryConfirmation').close();
run('recoveryYes',async guard=>{
  if(stage!==2||!recovery||!$('recoveryConfirmation').open)throw Error('No confirmation');
  $('recoveryConfirmation').close();await ready(guard);
  quote=ownerFundingQuote(satsNumber(value('firstContribution')),await node().feeQuote(),Date.now(),{publicMode});guard();
  const address=fundingAddress(recovery);
  payment('retailTotal',[['Your contribution',fmt(quote.contribution)],['One-time bc1q21 setup fee',fmt(quote.setup)],['Estimated mining fee',fmt(quote.fee)],['Total to deposit',fmt(quote.total)]]);
  $('fundQR').width=330;$('fundQR').height=330;drawQR($('fundQR').getContext('2d'),'bitcoin:'+address+'?amount='+(quote.total/1e8).toFixed(8),0,0,330);
  $('recoveryWords').replaceChildren();$('fundAddress').textContent=address;exposed=true;$('fundBack').disabled=true;step(3);if(automatic){$('checkDeposit').textContent='Check deposit now';depositStatus('Waiting for your Bitcoin deposit. Send the exact total once and keep this page open.');startPolling();}else status('Send the exact total once, then check payment confirmation.');
},'Funding is not available. No payment address was shown. Return to the prior step or try again.');
$('copyFunding').onclick=async()=>{if(exposed&&!busy)try{await navigator.clipboard.writeText($('fundAddress').textContent);status('Public funding address copied.');}catch{status('Copy the address manually.');}};
run('checkDeposit',async guard=>{
  if(stage!==3||!exposed||!recovery)throw Error('Invalid stage');
  if(automatic&&attempted){await finishFundReceipt(guard);return;}
  if(packet||attempted)throw Error('Invalid stage');await ready(guard);
  if(automatic){depositStatus('Checking for your deposit…');nextPoll=Date.now()+30000;}
  const address=fundingAddress(recovery),snapshot=await node().fundingWindow(address);guard();
  if(automatic&&snapshot.reportedOutputCount===0){depositStatus('We have not detected your Bitcoin yet. We will keep checking automatically.');return;}
  if(automatic&&(snapshot.reportedOutputCount!==1||snapshot.utxos.length!==1||snapshot.utxos[0].value!==quote.total)){
    depositStatus('The deposit does not match the exact amount shown. Do not send again. Keep your recovery words to recover the temporary wallet.');return;
  }
  review=reviewCorroboratedMainnetInitialFunding({recovery,snapshot,contributionSats:quote.contribution,feeRate:quote.rate,maxTotalFeeSats:quote.fee,allowPendingFunding:automatic});
  assertExactFundingReview(quote,review,{allowPendingFunding:automatic});
  const fresh=automatic?snapshot:await node().fundingWindow(address);guard();
  signed=signCorroboratedMainnetInitialFunding({recovery,snapshot:fresh,approvedReview:review,configuredFeeAddress:MAINNET_SETUP_FEE_ADDRESS,acknowledgeIncompleteCoverage:true,allowPendingFunding:automatic});
  packet=packetFor('funding',signed,review);$('checkDeposit').disabled=true;$('fundQR').width=0;$('fundQR').height=0;$('copyFunding').disabled=true;
  if(!automatic){await showApproval('funding',guard);return;}
  // Initial deposit is in the node's mempool or blockchain. One signed
  // transaction: independently verified and sent exactly once by the writer.
  attempted=true;$('checkDeposit').disabled=false;$('checkDeposit').textContent='Check status now';
  depositStatus('Bitcoin detected. Processing your fundraiser…');
  try{const result=await node().submitIntent(packet);guard();
    if(publicMode&&result.outcome==='not-submitted'){
      attempted=false;packet=signed=review=null;
      depositStatus('Your deposit has been detected. The fundraiser transaction has not been submitted yet. We will check again automatically. Do not send again.');return;
    }
    if(result.outcome!=='accepted')throw Error('Automatic payment unavailable');
    depositStatus('Payment accepted by the Bitcoin network. Preparing your poster…');
  }catch{guard();depositStatus('Checking whether your fundraiser transaction was accepted. Do not send again.');}
  await finishFundReceipt(guard);
},'Exact payment not verified or the quote changed. Do not send again. Keep your words; check payment status. For an incorrect amount, recover the temporary wallet using the same words in a compatible BIP84 wallet, not a second payment.');
run('submitFund',async guard=>{
  if(!packet||attempted||stage!==3)throw Error('No approved payment');attempted=true;$('submitFund').disabled=true;show('checkReceipt',true);
  const r=await node().submitIntent(packet);guard();
  if(r.outcome==='authorization-required'){attempted=false;$('submitFund').disabled=false;show('checkReceipt',false);status('Owner authorization is still required. Nothing was submitted.');return;}
  show('fundAuthorization',false);status('Payment submitted. Wait for confirmation; do not send again.');
},'Payment submission unavailable or uncertain. Do not submit or pay again. Check the exact transaction and keep your recovery words.');
async function finishFundReceipt(guard){
  if(!attempted||!signed||!recovery||stage!==3)throw Error('No attempted payment');
  let snapshot;
  try{snapshot=await node().receipt(signed.txid);guard();
    verifyExactMainnetFundingReceipt({recovery,signed,snapshot,contribution:quote.contribution,allowPendingFunding:automatic});
  }catch(e){guard();if(!automatic)throw e;
    nextPoll=Date.now()+30000;depositStatus('Checking the fundraiser transaction. Do not send another payment.');return;
  }
  recovery=null;signed=packet=review=quote=null;confirmed=true;stopPolling();show('depositMessage',false);
  show('fundAuthorization',false);show('checkReceipt',false);show('checkDeposit',false);show('fundPaid',true);$('fundContinue').disabled=false;clearPhotos();draft=null;
  $('fundPaid').textContent=snapshot.confirmed?'Payment confirmed. Your fundraiser is ready.':'Payment accepted. Your fundraiser is ready. Bitcoin network confirmation is pending.';
  status('Continue to your fundraiser poster.');
}
run('checkReceipt',finishFundReceipt,'Exact confirmed payment not yet established. Check again later; do not pay again.');
function blob(id,type,quality){return new Promise((resolve,reject)=>$(id).toBlob(v=>v?resolve(v):reject(Error('Export failed')),type,quality));}
function download(data,name){const u=URL.createObjectURL(data);downloads.add(u);const a=document.createElement('a');a.href=u;a.download=name;a.click();}
async function pdf(id,links,guard){const x=await blob(id,'image/jpeg',.98);guard();const data=new Uint8Array(await x.arrayBuffer());guard();return rasterPDF(data,$(id).width,$(id).height,links);}
run('fundContinue',async guard=>{if(!confirmed||stage!==3)throw Error('No confirmed payment');step(4);$('claimLink').value=claimLink;
  if(navigator.share&&navigator.canShare){const data=await blob('poster','image/png');guard();const f=new File([data],'fundraiser.png',{type:'image/png'});if(navigator.canShare({files:[f]})){shareFile=f;show('sharePoster',true);}}
  status('Your fundraiser poster is ready.');
},'Your payment was accepted. Reopen the poster using Continue, not another payment.');
run('savePNG',async guard=>{if(!confirmed||stage!==4)return;const data=await blob('poster','image/png');guard();download(data,'fundraiser.png');status('Confirm the saved PNG opens.');},'Unable to export PNG.');
run('savePDF',async guard=>{if(!confirmed||stage!==4)return;const data=await pdf('poster',posterLinks,guard);guard();download(data,'fundraiser.pdf');status('Confirm the saved PDF opens.');},'Unable to export PDF.');
$('sharePoster').onclick=async()=>{if(confirmed&&stage===4&&shareFile)try{await navigator.share({files:[shareFile]});}catch{status('Share not completed; use Download instead.');}};
$('posterBack').onclick=()=>{if(confirmed&&!busy)step(3);};$('posterContinue').onclick=()=>{if(confirmed&&!busy)step(5);};$('finishBack').onclick=()=>{if(confirmed&&!busy)step(4);};
$('copyClaim').onclick=async()=>{if(confirmed&&stage===5&&!busy)try{await navigator.clipboard.writeText(claimLink);status('Claim link copied. Give the recovery words separately.');}catch{$('claimLink').select();status('Copy the selected public link or download the card.');}};
run('saveClaimCard',async guard=>{if(!confirmed||stage!==5)return;const data=await pdf('claimCard',cardLinks,guard);guard();download(data,'fundraiser-beneficiary-claim.pdf');status('Confirm the saved claim card opens.');},'Unable to export claim card.');
$('finishHandoff').onclick=()=>{if(confirmed&&stage===5&&!busy)$('finishConfirmation').showModal();};
$('finishNo').onclick=()=>$('finishConfirmation').close();$('finishYes').onclick=()=>{if(confirmed&&stage===5&&$('finishConfirmation').open)home();};
function updateClaimButton(){
  $('loadPaper').disabled=$('paperWords').disabled||value('paperWords').trim().split(/\s+/).filter(Boolean).length!==12;
}
function clearClaimReview(){if(packet||attempted)return;recovery=contract=claimReview=claimFeeQuote=null;show('claimLocked',false);show('releasePaymentSummary',false);show('coverageWarning',false);}
$('paperWords').addEventListener('input',()=>{clearClaimReview();updateClaimButton();});
function displayClaimReview(r,message){
  const b=assertOwnerReleaseReview(r,contract.locktime,Date.now(),{publicMode});
  claimReview=r;
  claimHasRemainder=publicMode&&(r.unverifiedReportedConfirmedCount>0||r.deferred.length>0||r.pending.length>0||r.reportedPendingCount>0);
  payment('releasePaymentSummary',[['Receiving wallet address',r.destination],[claimHasRemainder?'Bitcoin available to claim now':'Fundraiser amount available',fmt(b.inputSats)],['Bitcoin mining fee',fmt(b.feeSats)],['Your wallet will receive',fmt(b.outputSats)]]);
  $('coverageWarning').textContent=claimHasRemainder?
    'Click Continue to send the amount shown to your wallet. Some donations are not included in this transaction (additional inputs, pending confirmation, or amounts too small to cover their mining cost). Keep your claim link and words and return to collect additional eligible Bitcoin.':
    'Click Continue to send the amount shown to your wallet.';
  show('coverageWarning',true);status(message);
}
function discardClaimSummary(){
  claimReview=claimFeeQuote=null;
  show('releasePaymentSummary',false);show('coverageWarning',false);
}
async function freshClaimReview(guard){
  if(!claimFeeQuote||Date.now()>=claimFeeQuote.expiresMs){claimFeeQuote=await node().feeQuote();guard();}
  const snap=await node().releaseWindow(contract.address);guard();
  const r=reviewCorroboratedMainnetRelease({contract,snapshot:snap,destination:retailReleaseAddress(recovery),feeRate:claimFeeQuote.rate,maxTotalFeeSats:limits.feeMax});
  if(publicMode&&!r.batches.length)return {r:null,snap};
  assertOwnerReleaseReview(r,contract.locktime,Date.now(),{publicMode});return {r,snap};
}
run('loadPaper',async guard=>{
  if(mode!=='release'||!claimMeta||packet||attempted)throw Error('Invalid claim stage');
  if(!recovery){
    clearClaimReview();
    try{recovery=recoverMainnetPaper({words:value('paperWords'),date:claimMeta.date,address:claimMeta.address});contract=checkMainnetPrivatePackage(recovery);}catch{throw new FieldIssue('paperWords','Check the spelling, order and spacing of your 12 words and use your original claim link.');}
    let tip;try{tip=await node().tip();guard();}catch(e){recovery=contract=null;throw e;}
    if(tip.medianTimePast<=contract.locktime||Date.now()/1000<=contract.locktime){
      show('claimLocked',true);$('claimLocked').textContent='Your gift remains locked until its release date is reached on the Bitcoin network. Please return on or after the date shown above.';recovery=contract=null;$('paperWords').value='';updateClaimButton();return;
    }
    try{await ready(guard);}catch(e){recovery=contract=null;throw e;}
  }
  const approved=claimReview;
  let next,snap;
  try{({r:next,snap}=await freshClaimReview(guard));}
  catch{guard();discardClaimSummary();status('Your release information could not be refreshed. Nothing has been submitted. Please wait a moment and click Continue again.');return;}
  if(!next){discardClaimSummary();status('No Bitcoin is available to claim at this time. Donations may still be confirming, or too small to cover their mining fees. Keep your claim link and words and check again later.');return;}
  if(!approved||!sameReleaseTerms(approved,next)){
    displayClaimReview(next,approved?'Your release information has been updated. Please review the amounts and click Continue.':'Ready to claim. Click Continue to approve the displayed amount.');return;
  }
  // Sign against the freshly validated anchor, not a stale block hash.
  // The same exact financial terms and outpoints were approved above.
  signed=signCorroboratedMainnetRelease({recovery,snapshot:snap,approvedReview:next,acknowledgeIncompleteCoverage:true});packet=packetFor('release',signed,next);
  if(automatic)await submitReleaseNow(guard);else{forgetClaimSecrets();await showApproval('release',guard);}
},'Unable to verify the claim. Nothing has been submitted. Keep your claim link and words. Click Continue again to retry.');
function forgetClaimSecrets(){
  recovery=contract=claimReview=claimFeeQuote=null;$('paperWords').value='';$('paperWords').disabled=true;$('loadPaper').disabled=true;
}
function releaseResult(accepted){
  show('claimEntry',false);show('releaseIntro',false);show('previewClaimResult',true);show('cancel',false);
  $('releasePanelTitle').textContent=accepted?'Your fundraiser gift is on its way':'Your fundraiser release';
  $('previewClaimNotice').className=accepted?'callout success':'callout';
  $('previewClaimNotice').textContent=accepted?'Release submitted — waiting for confirmation.':'Submission could not be confirmed.';
  $('previewClaimAmount').textContent=accepted?'Sent to your wallet: '+fmt(signed.outputSats):'';
  $('previewClaimGuidance').textContent=accepted?'In your BlueWallet, or whichever Bitcoin wallet you have chosen, your funds may appear as pending until the transaction is confirmed. Confirmation may take a few minutes, several hours, or occasionally longer.':'Do not submit again. Check the exact transaction or your receiving wallet before trying again.';
  show('previewClaimLateDonations',accepted);show('previewClaimThanks',accepted);
  if(accepted&&claimHasRemainder)$('previewClaimLateDonations').textContent='Some donations were not included in this transaction. Use the same claim link and 12 words again to claim additional eligible Bitcoin. Keep them safe for any late donations as well.';
  $('checkClaimStatus').href='https://mempool.space/tx/'+packet.txid;show('checkClaimStatus',true);window.scrollTo(0,0);
}
async function submitReleaseNow(guard){
  if(!packet||attempted||mode!=='release')throw Error('No approved release');attempted=true;if($('submitRelease'))$('submitRelease').disabled=true;
  try{
    const r=await node().submitIntent(packet);guard();
    if(r.outcome==='authorization-required'){if(publicMode)throw Error('Unexpected owner authorization');attempted=false;$('submitRelease').disabled=false;status('Owner authorization is still required. Nothing was submitted.');return;}
    if(automatic&&r.outcome==='not-submitted'){
      // Explicitly known not dispatched. Keep the beneficiary's words and
      // refresh once; do not sign/broadcast again without another Continue.
      attempted=false;packet=signed=null;discardClaimSummary();
      try{const {r:next}=await freshClaimReview(guard);if(!next)throw Error('No eligible amount');displayClaimReview(next,'Your release information has been updated. Nothing has been submitted. Please review the amounts and click Continue.');}
      catch{guard();status('Your release information could not be refreshed. Nothing has been submitted. Please wait a moment and click Continue again.');}
      return;
    }
    if(r.outcome!=='accepted')throw Error('Release outcome unavailable');
    forgetClaimSecrets();releaseResult(true);status('Release accepted by the Bitcoin node.');
  }catch{guard();forgetClaimSecrets();releaseResult(false);status('Submission uncertain. Check the exact transaction before retrying.');}
}
run('submitRelease',submitReleaseNow,'Release submission uncertain. Do not submit again.');
$('previewClaimFinish').onclick=()=>{if(!busy&&attempted)home();};
$('claimBack').onclick=()=>{if(!busy&&!attempted&&confirm('Return to bc1q21? Keep your claim card and words.'))home();};
$('createBack').onclick=()=>{if(!busy&&confirm('Return to bc1q21 and clear this session?'))home();};
$('cancel').onclick=()=>{if(!busy&&confirm('Clear this session? Keep your words and claim information, especially if you sent Bitcoin.'))home();};
addEventListener('pagehide',erase);
addEventListener('pageshow',e=>{if(e.persisted){erase();location.replace(OWNER_ORIGIN+'/web/index.html');}});
addEventListener('beforeunload',e=>{if(!leaving&&(recovery||exposed&&!confirmed)){e.preventDefault();e.returnValue='';}});
function startCreation(){
  const e=epoch;
  node().capabilities().then(r=>{if(e!==epoch||!creationAllowed())return;automatic=r.automaticPayments===true;if(r.paymentsEnabled&&(!publicMode||automatic))$('generate').disabled=false;else status('Fundraiser is temporarily unavailable. Please try again shortly. No payment has been started.');}).catch(()=>{if(e===epoch)status('Fundraiser is temporarily unavailable. Please try again shortly.');});
}
try{
  secure();
  if(location.hash){const meta=parseOwnerClaimLink(location.href);history.replaceState(null,'',location.pathname);claimMeta=meta;mode='release';show('creation',false);show('release',true);show('cancel',true);$('claimContext').textContent='Release date: '+meta.date+' · 00:00 UTC';}
  else if(publicMode){
    const box=$('fundraiserDisclaimerAccepted'),next=$('fundraiserDisclaimerContinue');
    if(!box||!next||!$('fundraiserDisclaimer'))throw Error('Disclaimer unavailable');
    resetDisclaimer();show('fundraiserDisclaimer',true);box.disabled=false;
    box.addEventListener('change',()=>{next.disabled=!box.checked;});
    $('fundraiserDisclaimerDownload').onclick=e=>{
      e.preventDefault();
      try{const raw=atob(e.currentTarget.href.split(',')[1]);if(!raw.startsWith('%PDF-'))throw Error('Invalid PDF');download(new Blob([Uint8Array.from(raw,c=>c.charCodeAt(0))],{type:'application/pdf'}),'bc1q21_Fundraiser_Liability_Disclaimer.pdf');}
      catch{status('Unable to download the PDF. You can read the full disclaimer above.');}
    };
    $('fundraiserDisclaimerBack').onclick=()=>home();
    next.onclick=()=>{
      if(disclaimerAccepted||!box.checked||next.disabled)return;
      disclaimerAccepted=true;box.disabled=true;next.disabled=true;show('fundraiserDisclaimer',false);
      $('creation').inert=false;show('creation',true);window.scrollTo(0,0);startCreation();
    };
  }else startCreation();
}catch{resetDisclaimer();show('creation',false);show('release',false);status('This fundraiser link is unavailable or invalid. Open your original claim link.');}
