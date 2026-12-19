import {createContract,fundingAddress,reviewInitialFunding,signReviewedInitialFunding,reviewRelease,signReviewedRelease,reviewCorroboratedRegtestRelease,signCorroboratedRegtestRelease,reviewCorroboratedRegtestInitialFunding,signCorroboratedRegtestInitialFunding,reviewCorroboratedMainnetRelease,signCorroboratedMainnetRelease,reviewCorroboratedMainnetInitialFunding,signCorroboratedMainnetInitialFunding} from '../src/contract-engine.mjs';
import {campaignData,publicMaterial,shareText,sanitizePhoto,renderPoster,rasterPDF,drawQR} from './materials.mjs';
import {TEST_NETWORK,testFeeAddress,checkPrivatePackage,verifySavedPackage,privateCard,verifyFundingReceipt,verifyExactRegtestFundingReceipt,recoverPaper} from './workflow.mjs';

const $=id=>document.getElementById(id),value=id=>$(id).value;
const show=(id,on)=>{$(id).hidden=!on;};
const status=s=>{$('status').textContent=s;};
const json=o=>JSON.stringify(o,null,2);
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
if(connected){
  $('testNotice').textContent='Connected development · isolated Bitcoin regtest only. No real Bitcoin or campaign hosting.';
  document.querySelectorAll('.manual-snapshot').forEach(e=>{e.hidden=true;});
  $('fundSignedHelp').textContent='Signed locally, not broadcast. Save the signed test transaction, check it with the node, then explicitly broadcast. After confirmation, verify the initial funding.';
  $('releaseSignedHelp').textContent='Signed locally, not broadcast. Check and explicitly broadcast on the isolated node. Keep your private recovery package for subsequent claims.';
}
if(mainnetRehearsal){
  $('testNotice').textContent='MAINNET-SHAPED SIMULATION ONLY — DO NOT SEND REAL BITCOIN. All node responses are synthetic.';
  $('generate').textContent='Create simulated fundraiser';
  $('broadcastFund').textContent='Simulate funding submission';$('broadcastRelease').textContent='Simulate release submission';
  $('fundSignedHelp').textContent='Signed synthetic inputs only. No Bitcoin broadcast. Check then explicitly simulate submission.';
  $('releaseSignedHelp').textContent='Signed synthetic inputs only. No Bitcoin broadcast. Check then explicitly simulate submission.';
  $('fundPanel').querySelector('p').textContent='DO NOT FUND. The isolated fixture supplies synthetic deposits automatically.';
  $('fundAddress').previousElementSibling.textContent='Simulated mainnet-format address — do not fund';
  $('destination').parentElement.firstChild.textContent='Simulated receiving address (mainnet native SegWit)';
  $('initialQR').hidden=true;
}
let epoch=0,busy=false,active='creation',stage=1,recovery=null,contract=null,campaign=null,photo=null;
let fundingReview=null,fundingTx=null,claimReview=null,posterLinks=[],publicData=null;
let exportsSaved=new Set();const urls=new Map();
const inputs=['title','beneficiary','story','date','target','photo','beneficiaryLink','reference1','reference2','permission','backupCheck','savedPrivate','contribution','fundRate','fundMax','fundSnapshot','fundFresh','fundApprove','fundCoverageApprove','receipt','savedPublic','releaseFile','paperWords','paperDate','paperAddress','destination','releaseRate','releaseMax','releaseSnapshot','releaseFresh','releaseApprove','coverageApprove','savedRelease'];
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
const showStep=n=>{stage=n;for(let i=1;i<=4;i++)$('step'+i).classList.toggle('active',i===n);
  ['details','backupPanel','fundPanel','sharePanel'].forEach((id,i)=>show(id,i===n-1));};
function invalidateFund(){$('fundCoverageApprove').checked=false;$('fundCoverageApprove').disabled=true;show('fundCoverageApproveLabel',false);fundingReview=null;$('fundReview').textContent='';$('fundApprove').checked=false;$('fundFresh').value='';$('signFund').disabled=true;}
function invalidateClaim(){
  claimReview=null;$('releaseReview').textContent='';$('releaseApprove').checked=false;$('releaseFresh').value='';$('signRelease').disabled=true;
  $('coverageApprove').checked=false;$('coverageApprove').disabled=true;show('coverageApproveLabel',false);show('coverageSummary',false);
  for(const id of ['coverageGross','coverageFees','coverageNet','coverageCounts','coverageDeferred'])$(id).textContent='';
}
function clear(to=active){
  epoch++;sessionAbort.abort();sessionAbort=new AbortController();busy=false;$('creation').inert=false;$('release').inert=false;
  for(const id of [...urls.keys()])revoke(id);
  recovery=null;contract=null;campaign=null;fundingReview=null;fundingTx=null;claimReview=null;releaseTx=null;fundChecked=false;releaseChecked=false;posterLinks=[];publicData=null;exportsSaved.clear();
  if(photo){photo.width=0;photo.height=0;photo=null;}
  $('poster').width=0;$('poster').height=0;$('initialQR').width=0;$('initialQR').height=0;
  for(const id of inputs){const e=$(id);if(e.type==='checkbox')e.checked=false;else e.value='';}
  for(const [id,v] of Object.entries({contribution:10000,fundRate:2,fundMax:10000,releaseRate:2,releaseMax:10000}))$(id).value=v;
  for(const id of ['contractAddress','contractDate','fundAddress','fundReview','fundTx','releaseContract','releaseReview','releaseTx'])$(id).textContent='';
  $('publicText').value='';for(const id of [...fundFields,...releaseFields])$(id).disabled=false;
  invalidateFund();show('fundCoverageWarning',false);invalidateClaim();for(const id of ['broadcastFund','broadcastRelease'])$(id).disabled=true;for(const id of ['preflightFund','preflightRelease'])$(id).disabled=false;show('fundRelay',false);show('releaseRelay',false);show('fundSigned',false);show('changeNotice',false);$('changeNotice').textContent='';show('releaseControls',false);show('releaseSigned',false);show('coverageWarning',false);show('coverageNext',false);show('cancel',false);
  active=to;show('creation',to==='creation');show('release',to==='release');$('createTab').classList.toggle('current',to==='creation');$('releaseTab').classList.toggle('current',to==='release');showStep(1);
  $('date').min=new Date(Date.now()+86400000).toISOString().slice(0,10);status('');
}
function hasSession(){return recovery||contract||campaign||photo||fundingTx||claimReview||inputs.some(id=>['title','beneficiary','story','photo','releaseFile','paperWords'].includes(id)&&$(id).value);}
function switchTo(to){if(busy)return;if(to===active)return;if(hasSession()&&!confirm('Clear this session? Confirm you have saved any recovery material and signed transactions.'))return;clear(to);}
$('createTab').onclick=()=>switchTo('creation');$('releaseTab').onclick=()=>switchTo('release');
$('cancel').onclick=()=>{if(confirm('Clear this session? Unsaved campaign and recovery data will be lost. Keep any private backup, especially if funds were sent.')){clear();status('Session cleared. Keep any original private recovery files.');}};
addEventListener('pagehide',()=>clear());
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
  const c=campaignData(Object.fromEntries(['title','beneficiary','story','date','target','beneficiaryLink','reference1','reference2'].map(id=>[id,value(id)])));
  const brand=$('retailLogo');
  await brand.decode();guard();
  if(brand.naturalWidth!==375||brand.naturalHeight!==211)throw Error('Official brand image unavailable');
  const incoming=await sanitizePhoto($('photo').files[0]);try{guard();}catch(e){if(incoming){incoming.width=0;incoming.height=0;}throw e;}
  // Wall clock is provisional only; funding snapshot supplies chain MTP.
  const now=Date.now();let created;try{const mtp=connected?(await node.tip()).medianTimePast:Math.floor(now/1000);guard();created=createContract({date:c.date,network,medianTimePast:mtp,nowMs:now});}catch(e){if(incoming){incoming.width=0;incoming.height=0;}throw e;}
  {campaign=c;photo=incoming;contract=created.contract;recovery=mainnetRehearsal?{...created.recovery,rehearsal:true}:created.recovery;}
  $('photo').value='';$('contractAddress').textContent=contract.address;$('contractDate').textContent=contract.date+' · 00:00 UTC';
  makeLink('backupDownload',makeJson(recovery));makeLink('cardDownload',makeText(mainnetRehearsal?mainnet.mainnetRehearsalCard(recovery):privateCard(recovery)));
  // Validate generation of the exact public poster before any funding.
  publicData=publicMaterial(campaign,contract,{rehearsal:mainnetRehearsal});posterLinks=renderPoster($('poster'),publicData,photo,brand);
  // Details are held only in the local session; clear original form fields.
  for(const id of ['title','beneficiary','story','date','target','beneficiaryLink','reference1','reference2'])$(id).value='';
  $('permission').checked=false;showStep(2);show('cancel',true);status('Contract created locally. Save and verify the private recovery files before funding.');
},'Unable to create. Check the required fields, future date, HTTPS links, photograph and publication permission.');
bind('verifyBackup',async guard=>{
  if(stage!==2||!recovery||!$('savedPrivate').checked)throw Error('Backup confirmation needed');
  const backup=await readFile('backupCheck',65536);guard();(mainnetRehearsal?mainnet.verifyMainnetRehearsalBackup:verifySavedPackage)(backup,recovery);
  $('backupCheck').value='';revoke('backupDownload');revoke('cardDownload');$('fundAddress').textContent=fundingAddress(recovery);if(!mainnetRehearsal){$('initialQR').width=246;$('initialQR').height=246;drawQR($('initialQR').getContext('2d'),'bitcoin:'+fundingAddress(recovery),0,0,246);}
  showStep(3);show('fundCoverageWarning',candidate);status(mainnetRehearsal?'Private backup verified. Simulated funding only; do not send Bitcoin.':'Private backup verified. Use only test Bitcoin from your isolated regtest node.');
},'Backup did not match, or confirmation is missing. Retain the original private recovery information.');
for(const id of ['contribution','fundRate','fundMax','fundSnapshot'])$(id).addEventListener(id==='fundSnapshot'?'change':'input',invalidateFund);
const fundEnable=()=>{$('signFund').disabled=!(fundingReview&&!fundingTx&&$('fundApprove').checked&&(!candidate||$('fundCoverageApprove').checked)&&(connected||$('fundFresh').files[0]));};
$('fundCoverageApprove').onchange=fundEnable;$('fundApprove').onchange=fundEnable;$('fundFresh').onchange=fundEnable;
bind('reviewFund',async guard=>{
  if(stage!==3||!recovery||fundingTx)throw Error('Invalid stage');invalidateFund();
  const snapshot=await getFundingSnapshot('fundSnapshot',fundingAddress(recovery));guard();
  fundingReview=(mainnetRehearsal?reviewCorroboratedMainnetInitialFunding:candidate?reviewCorroboratedRegtestInitialFunding:reviewInitialFunding)({recovery,snapshot,feeAddress:fee,contributionSats:Number(value('contribution')),feeRate:Number(value('fundRate')),maxTotalFeeSats:Number(value('fundMax'))});
  if(candidate){show('fundCoverageApproveLabel',true);$('fundCoverageApprove').disabled=false;}
  $('fundReview').textContent=json(fundingReview);status(connected?'Review all amounts, inputs, destination and change. The node will refresh before signing.':'Review all amounts, inputs, destination and change. Import a fresh snapshot before signing.');
},'Unable to review funding. Check the confirmed snapshot, minimum contribution and fee limits.');
bind('signFund',async guard=>{
  if(stage!==3||!fundingReview||fundingTx||!$('fundApprove').checked||(candidate&&!$('fundCoverageApprove').checked))throw Error('Review needed');
  let snapshot;try{snapshot=await getFundingSnapshot('fundFresh',fundingAddress(recovery));guard();}catch(e){if(candidate){guard();invalidateFund();}throw e;}
  if(Number(value('contribution'))!==fundingReview.contributionSats||Number(value('fundRate'))!==fundingReview.feeRate||Number(value('fundMax'))!==fundingReview.maxTotalFeeSats)throw Error('Changed terms');
  try{fundingTx=(mainnetRehearsal?signCorroboratedMainnetInitialFunding:candidate?signCorroboratedRegtestInitialFunding:signReviewedInitialFunding)({recovery,snapshot,approvedReview:fundingReview,configuredFeeAddress:fee,acknowledgeIncompleteCoverage:$('fundCoverageApprove').checked});}catch(e){if(candidate)invalidateFund();throw e;}
  makeLink('fundExport',makeJson({network,...(mainnetRehearsal?{rehearsal:true}:{}),...fundingTx}));$('fundTx').textContent=json({...fundingTx,hex:'[in signed JSON file]'});
  $('fundSnapshot').value='';$('fundFresh').value='';$('fundApprove').checked=false;$('signFund').disabled=true;
  for(const id of fundFields)$(id).disabled=true;
  show('fundSigned',true);show('fundRelay',connected);status(connected?'Signed locally, not broadcast. Check the transaction, then separately approve broadcast.':'Signed locally, not broadcast. Use the saved transaction with your isolated Bitcoin Core node.');
},'Signing failed or the snapshot changed. Review again before signing.');
bind('verifyReceipt',async guard=>{
  if(stage!==3||!fundingTx||!fundingReview)throw Error('Funding required');
  const snapshot=await (candidate?node.receipt(fundingTx.txid):getSnapshot('receipt',contract.address));guard();
  (mainnetRehearsal?mainnet.verifyExactMainnetFundingReceipt:candidate?verifyExactRegtestFundingReceipt:verifyFundingReceipt)({recovery,contract,signed:fundingTx,snapshot,contribution:fundingReview.contributionSats,feeAddress:fee});
  const change=fundingTx.changeSats;
  if(change>0){$('changeNotice').textContent='Initial funding returned '+change.toLocaleString('en-US')+' sats to your unlocked temporary funding address. Verify its current balance and recover any excess using the independent recovery tool before handing over the private words. This is separate from the fundraiser; no additional bc1q21 fee applies.';show('changeNotice',true);}
  $('receipt').value='';revoke('fundExport');fundingTx=null;fundingReview=null;recovery=null;fundChecked=false;
  $('publicText').value=shareText(publicData);showStep(4);status(candidate?'Exact initial output confirmed and unspent; the signed transaction includes the one-time fee. Review and save the public materials.':'Initial contribution and one-time fee verified against the supplied confirmed snapshot. Review and save the public materials.');
},'Initial funding is not confirmed or the exact transaction / fee does not match. Keep your private backup and retry with a fresh trusted snapshot.');
// Export the identical preview. Save acknowledgements are user assertions;
// browser APIs do not prove the destination file survived OS-level storage.
function canvasBlob(type,quality){return new Promise((resolve,reject)=>$('poster').toBlob(blob=>blob?resolve(blob):reject(Error('Export failed')),type,quality));}
bind('savePNG',async guard=>{if(stage!==4)throw Error('Not funded');const blob=await canvasBlob('image/png');guard();launchDownload('png',blob,(mainnetRehearsal?'fundraiser-MAINNET-SIMULATION.png':'fundraiser-public-regtest.png'));exportsSaved.add('png');status('Public PNG download requested. Confirm the saved file opens.');},'Could not export PNG.');
bind('savePDF',async guard=>{if(stage!==4)throw Error('Not funded');const jpeg=await canvasBlob('image/jpeg',0.98);guard();const bytes=new Uint8Array(await jpeg.arrayBuffer());guard();const pdf=rasterPDF(bytes,$('poster').width,$('poster').height,posterLinks);launchDownload('pdf',pdf,(mainnetRehearsal?'fundraiser-MAINNET-SIMULATION.pdf':'fundraiser-public-regtest.pdf'));exportsSaved.add('pdf');status('Public PDF download requested. Confirm it opens and the links work.');},'Could not export PDF.');
bind('saveText',async guard=>{if(stage!==4)throw Error('Not funded');guard();launchDownload('text',makeText(shareText(publicData)),(mainnetRehearsal?'fundraiser-MAINNET-SIMULATION.txt':'fundraiser-public-regtest.txt'));exportsSaved.add('text');status('Public text download requested.');},'Could not export text.');
$('copyText').onclick=async()=>{if(stage!==4||busy)return;const token=epoch;try{await navigator.clipboard.writeText(shareText(publicData));if(token===epoch){exportsSaved.add('text');status('Public text copied. No private information was copied.');}}catch{if(token===epoch){$('publicText').select();status('Copy the selected public text manually, or save the text file.');}}};
$('finish').onclick=()=>{if(stage!==4||!$('savedPublic').checked||!exportsSaved.size){status('Save and check at least one public export, then confirm your backup is retained.');return;}clear('creation');status('Fundraiser session cleared. Your downloaded files remain under your control.');};

function loadPrivate(candidate){
  if(mainnetRehearsal&&candidate?.rehearsal!==true)throw Error('Synthetic backup required');
  const c=(mainnetRehearsal?mainnet.checkMainnetPrivatePackage:checkPrivatePackage)(candidate);invalidateClaim();recovery=candidate;contract=c;
  $('releaseFile').value='';for(const id of ['paperWords','paperDate','paperAddress'])$(id).value='';
  $('releaseContract').textContent=c.address+' · '+c.date+' UTC';show('releaseControls',true);show('coverageWarning',scopedRelease);show('cancel',true);
  status(mainnetRehearsal?'Simulated mainnet recovery verified. Check reported deposits.':scopedRelease?'Regtest recovery verified. Check for reported deposits and review a verified batch.':connected?'Regtest recovery verified. Review current deposits from the node.':'Regtest recovery verified. Import current public contract data.');
}
function discardPrivate(){invalidateClaim();recovery=null;contract=null;show('releaseControls',false);show('coverageWarning',false);}
bind('loadRelease',async guard=>{
  checkLive();discardPrivate();const candidate=await readFile('releaseFile',65536);guard();loadPrivate(candidate);
},'Invalid recovery package or wrong network. Only the matching test network and backup are accepted here.');
bind('loadPaper',async guard=>{
  checkLive();discardPrivate();if(mainnetRehearsal)throw Error('Only synthetic rehearsal backup accepted');const words=value('paperWords');$('paperWords').value='';
  const candidate=recoverPaper({words,date:value('paperDate'),address:value('paperAddress')});guard();loadPrivate(candidate);
},'Recovery words, UTC date or original contract address do not match. No signing occurred.');
$('releaseFile').addEventListener('change',discardPrivate);
for(const id of ['paperWords','paperDate','paperAddress'])$(id).addEventListener('input',discardPrivate);
for(const id of ['destination','releaseRate','releaseMax','releaseSnapshot'])$(id).addEventListener(id==='releaseSnapshot'?'change':'input',invalidateClaim);
const releaseEnable=()=>{$('signRelease').disabled=!(claimReview?.mature&&claimReview.batches.length&&recovery&&$('releaseApprove').checked&&(!scopedRelease||$('coverageApprove').checked)&&(connected||$('releaseFresh').files[0]));};
$('releaseApprove').onchange=releaseEnable;$('coverageApprove').onchange=releaseEnable;$('releaseFresh').onchange=releaseEnable;
bind('reviewRelease',async guard=>{
  if(!recovery||!contract)throw Error('Recovery needed');invalidateClaim();
  const snap=await getReleaseSnapshot('releaseSnapshot',contract.address);guard();
  claimReview=(mainnetRehearsal?reviewCorroboratedMainnetRelease:scopedRelease?reviewCorroboratedRegtestRelease:reviewRelease)({contract,snapshot:snap,destination:value('destination').trim(),feeRate:Number(value('releaseRate')),maxTotalFeeSats:Number(value('releaseMax'))});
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
    status(!r.mature?'Not mature according to the supplied chain median time.':!b?'No eligible verified batch found. Other deposits may exist; keep your recovery package and recheck.':'Review exact destination, amounts and coverage. Confirm both acknowledgements before signing this batch.');
  }else{
    $('releaseReview').textContent=json({contractAddress:claimReview.contractAddress,destination:claimReview.destination,confirmedSats:claimReview.confirmedSats,pendingSats:claimReview.pendingSats,mature:claimReview.mature,deferred:claimReview.deferred,batches:claimReview.batches.length,totalMiningFees:claimReview.totalFeeSats,totalNet:claimReview.netSats,firstBatch:claimReview.batches[0]||null});
    status(!claimReview.mature?'Not mature according to the supplied chain median time.':!claimReview.batches.length?'No eligible economic inputs. Retain your backup for later deposits.':'Review exact destination, amounts, deferred outputs and first batch. Refresh the snapshot before signing.');
  }
},scopedRelease?'Unable to verify a batch. The services may be unavailable or disagree. This is not a zero balance; retain your recovery package and retry after checking the destination and fee limits.':'Unable to review. Check the snapshot, destination and fee limits.');
bind('signRelease',async guard=>{
  if(!recovery||!claimReview||!$('releaseApprove').checked||(scopedRelease&&!$('coverageApprove').checked))throw Error('Approval needed');
  let snap;
  try{snap=await getReleaseSnapshot('releaseFresh',contract.address);guard();}
  catch(e){if(scopedRelease){guard();invalidateClaim();}throw e;}
  if(value('destination').trim()!==claimReview.destination||Number(value('releaseRate'))!==claimReview.feeRate||Number(value('releaseMax'))!==claimReview.maxTotalFeeSats)throw Error('Changed terms');
  let tx;
  try{tx=scopedRelease?(mainnetRehearsal?signCorroboratedMainnetRelease:signCorroboratedRegtestRelease)({recovery,snapshot:snap,approvedReview:claimReview,acknowledgeIncompleteCoverage:$('coverageApprove').checked}):signReviewedRelease({recovery,snapshot:snap,approvedReview:claimReview,batchIndex:0});}
  catch(e){if(scopedRelease)invalidateClaim();throw e;}
  releaseTx=tx;
  makeLink('releaseExport',makeJson({network,...(mainnetRehearsal?{rehearsal:true}:{}),...tx,destination:claimReview.destination}));
  $('releaseTx').textContent=json({...tx,destination:claimReview.destination,hex:'[in signed JSON file]'});
  recovery=null;contract=null;claimReview=null;$('releaseFile').value='';$('paperWords').value='';$('releaseFresh').value='';$('releaseSnapshot').value='';$('releaseApprove').checked=false;$('coverageApprove').checked=false;$('signRelease').disabled=true;
  for(const id of releaseFields)$(id).disabled=true;
  show('releaseSigned',true);show('releaseRelay',connected);show('coverageNext',scopedRelease);status(connected?'Signed locally, not broadcast. Check the transaction and separately approve broadcast.':'Signed locally, not broadcast. Save and preflight using your node. Reload the private package for any remaining deposits.');
},'Release signing failed. Recheck the latest snapshot and review again.');
// Explicit two-stage submission. Only the exact locally signed bytes and
// approved fee cross the boundary; an uncertain result never auto-retries.
bind('preflightFund',async guard=>{
  if(!connected||!fundingTx)throw Error('No signed funding');
  fundChecked=false;$('broadcastFund').disabled=true;await node.preflight(fundingTx);guard();
  fundChecked=true;$('broadcastFund').disabled=false;status('Node accepted the funding preflight. Broadcast only if you approve the exact transaction.');
},'Node preflight failed. Do not send again blindly; retain the signed transaction and private backup.');
bind('broadcastFund',async guard=>{
  if(!connected||!fundChecked||!fundingTx)throw Error('Preflight required');
  fundChecked=false;$('broadcastFund').disabled=true;if(mainnetRehearsal)$('preflightFund').disabled=true;await node.broadcast(fundingTx);guard();
  $('preflightFund').disabled=true;status(mainnetRehearsal?'Simulated funding accepted. Verify the synthetic confirmation.':'Test funding broadcast accepted. Wait for confirmation, then verify initial funding.');
},'Submission was rejected or uncertain. Keep the signed transaction; check the contract balance before retrying.');
bind('preflightRelease',async guard=>{
  if(!connected||!releaseTx)throw Error('No signed release');
  releaseChecked=false;$('broadcastRelease').disabled=true;await node.preflight(releaseTx);guard();
  releaseChecked=true;$('broadcastRelease').disabled=false;status('Node accepted the release preflight. Broadcast only if you approve the exact transaction.');
},'Node preflight failed. Retain the signed transaction and private backup; refresh before retrying.');
bind('broadcastRelease',async guard=>{
  if(!connected||!releaseChecked||!releaseTx)throw Error('Preflight required');
  releaseChecked=false;$('broadcastRelease').disabled=true;if(mainnetRehearsal)$('preflightRelease').disabled=true;await node.broadcast(releaseTx);guard();
  $('preflightRelease').disabled=true;status(mainnetRehearsal?'Simulated release accepted. No Bitcoin was broadcast.':scopedRelease?'Test release broadcast accepted. Not yet confirmed. Verify receipt and return to check for further deposits.':'Test release broadcast accepted. Keep the recovery package and verify receipt on your isolated node.');
},'Submission was rejected or uncertain. Retain the signed transaction and check the latest node state before retrying.');
$('finishRelease').onclick=()=>{if(!$('savedRelease').checked){status('Confirm the signed transaction and private recovery package are saved.');return;}clear('release');status(scopedRelease?'Release session cleared. Keep your original private recovery package; reload it to check for further deposits.':'Release session cleared. Keep your original private recovery package.');};
clear();
