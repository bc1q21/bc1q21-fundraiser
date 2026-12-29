// Deliberately isolated browser UI, no transport or persistence.
// Private input is local JSON or original words + known public date/address.
(() => {
'use strict';
const el=id=>document.getElementById(id);
let recovery=null,contract=null,approved=null,signed=null,epoch=0,downloadUrl=null;
const status=message=>{el('status').textContent=message;};
function revoke(){if(downloadUrl){URL.revokeObjectURL(downloadUrl);downloadUrl=null;}el('download').hidden=true;el('download').removeAttribute('href');}
function resetApproval(){epoch++;approved=null;signed=null;revoke();el('review').textContent='';el('approve').checked=false;el('sign').disabled=true;el('refreshed').value='';}
function clearPaper(){for(const id of ['paperWords','paperDate','paperNetwork','paperAddress'])el(id).value='';}
function clear(){resetApproval();recovery=null;contract=null;clearPaper();el('private').value='';el('snapshot').value='';el('destination').value='';el('purpose').value='contract';el('contract').textContent='';status('Local session cleared. Keep your original private backup.');}
async function read(file,max){
  if(!file||file.size>max)throw Error('Missing or oversized file');
  const parsed=JSON.parse(await file.text());
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw Error('Invalid JSON file');
  return parsed;
}
if(location.protocol!=='file:'){status('Open the downloaded HTML locally (file://).');return;}
el('load').addEventListener('click',async()=>{
  clearLoaded();
  const at=epoch;
  try{
    const file=el('private').files[0];
    const candidate=await read(file,65536);
    const descriptor=recoveryEngine.recoverContract(candidate);
    if(at!==epoch)return;
    recovery=candidate;contract=descriptor;el('private').value='';clearPaper();
    showContract();
    status('Recovery package verified locally. Obtain a fresh public snapshot for the selected address.');
  }catch(_){if(at===epoch){recovery=null;contract=null;el('private').value='';status('Recovery package invalid or unavailable. No signing occurred.');}}
});
function clearLoaded(){resetApproval();recovery=null;contract=null;el('contract').textContent='';el('snapshot').value='';}
function showContract(){
  if(!recovery||!contract)return;
  const change=el('purpose').value==='change';
  const funding=recoveryEngine.fundingAddress(recovery);
  el('contract').textContent='Network: '+contract.network+'\nTime-locked contract: '+contract.address+
    '\nRelease date: '+contract.date+' UTC\nTemporary funding address: '+funding+
    '\nSelected for recovery: '+(change?funding+' (not time-locked)':contract.address+' (time-locked)');
}
el('purpose').addEventListener('change',()=>{
  resetApproval();el('snapshot').value='';el('destination').value='';showContract();
  status(recovery?'Recovery type changed. Obtain a new snapshot for the selected address.':'Load the original private recovery backup.');
});
el('private').addEventListener('change',clearLoaded);
el('loadPaper').addEventListener('click',()=>{
  clearLoaded();
  try{
    const words=el('paperWords').value.trim().split(/\s+/).join(' '),date=el('paperDate').value,network=el('paperNetwork').value,address=el('paperAddress').value.trim();
    clearPaper();el('private').value='';
    const descriptor=recoveryEngine.reconstructContract(words,date,network);
    if(descriptor.address!==address)throw Error('Wrong address');
    recovery={...descriptor,words};contract=descriptor;
    showContract();
    status('Recovery package verified locally. Obtain a fresh public snapshot for the selected address.');
  }catch(_){clearPaper();status('Recovery words, release date, network or address do not match. No signing occurred.');}
});
for(const id of ['paperWords','paperDate','paperNetwork','paperAddress'])el(id).addEventListener('input',clearLoaded);

el('snapshot').addEventListener('change',resetApproval);
for(const id of ['destination','rate','maxfee'])el(id).addEventListener('input',resetApproval);
el('reviewButton').addEventListener('click',async()=>{
  resetApproval();const at=epoch;
  try{
    if(!recovery||!contract)throw Error('Load recovery package first');
    const snapshot=await read(el('snapshot').files[0],128000000);
    if(at!==epoch)return;
    const change=el('purpose').value==='change';
    const terms={snapshot,destination:el('destination').value.trim(),feeRate:Number(el('rate').value),maxTotalFeeSats:Number(el('maxfee').value),allowConfirmedOnly:true};
    const result=change?recoveryEngine.reviewFundingChange({...terms,recovery}):recoveryEngine.reviewRelease({...terms,contract});
    const first=change?(result.inputs.length?{inputs:result.inputs,inputSats:result.inputSats,outputSats:result.netSats,feeSats:result.minerFeeSats}:null):result.batches[0];
    el('review').textContent=JSON.stringify({purpose:change?'Temporary funding change ONLY — not fundraiser donations':'Time-locked fundraiser deposits',
      contract:result.contractAddress,selectedAddress:change?result.funding:result.contractAddress,network:result.network,
      destination:result.destination,...(change?{notTimeLocked:true,bc1q21FeeSats:0}:{mature:result.mature}),confirmedSats:result.confirmedSats,
      coverage:result.coverage==='confirmed-only'?'Confirmed outputs only — unconfirmed contributions not checked. Return after they confirm.':'Full trusted snapshot',
      pendingSats:result.coverage==='confirmed-only'?'Unconfirmed balance unknown; any immature confirmed coinbase shown below':result.pendingSats,
      pending:result.pending,deferred:result.deferred,
      ...(change?{firstBatchFeeSats:result.minerFeeSats,firstBatchNetSats:result.netSats}:{totalPlannedFeeSats:result.totalFeeSats,totalPlannedNetSats:result.netSats,plannedBatches:result.batches.length}),
      firstBatch:first||null},null,2);
    if((!change&&!result.mature)||!first){status('No eligible batch. Keep the recovery package and try again when eligible.');return;}
    approved=result;status('Review destination, fees and every input in the first batch. Export a new snapshot from your node before signing.'+(result.coverage==='confirmed-only'?' Only confirmed outputs are reviewed; unconfirmed deposits may remain.':''));
  }catch(_){if(at===epoch)status('Unable to review. Check the public snapshot, destination and fee limits. No signing occurred.');}
});
function enable(){el('sign').disabled=!(approved&&recovery&&el('approve').checked&&el('refreshed').files[0]);}
el('approve').addEventListener('change',()=>{epoch++;enable();});
el('refreshed').addEventListener('change',()=>{epoch++;enable();});
el('sign').addEventListener('click',async()=>{
  if(!approved||!recovery||!el('approve').checked)return;
  const at=epoch;el('sign').disabled=true;
  try{
    const snapshot=await read(el('refreshed').files[0],128000000);
    if(at!==epoch||!el('approve').checked||!approved||!recovery)return;
    if(el('destination').value.trim()!==approved.destination||Number(el('rate').value)!==approved.feeRate||Number(el('maxfee').value)!==approved.maxTotalFeeSats)throw Error('Review parameters changed');
    const change=el('purpose').value==='change';
    if(change!==(approved.purpose==='temporary-funding-change'))throw Error('Recovery type changed');
    const options={recovery,snapshot,approvedReview:approved,allowConfirmedOnly:true};
    const tx=change?recoveryEngine.signReviewedFundingChange(options):recoveryEngine.signReviewedRelease({...options,batchIndex:0});
    const packageOut={network:contract.network,txid:tx.txid,hex:tx.hex,
      inputSats:tx.inputSats,outputSats:tx.outputSats,feeSats:tx.feeSats,vsize:tx.vsize,
      destination:approved.destination,...(change?{purpose:'temporary-funding-change',setupFeeSats:0}:{purpose:'contract-release'})};
    // No automatic download or clipboard. User intentionally saves signed data.
    revoke();signed=packageOut;
    downloadUrl=URL.createObjectURL(new Blob([JSON.stringify(signed,null,2)],{type:'application/json'}));
    el('download').href=downloadUrl;el('download').download=change?'fundraiser-signed-funding-change.json':'fundraiser-signed-transaction.json';el('download').hidden=false;
    el('review').textContent=JSON.stringify({...packageOut,hex:'[included only in downloaded signed transaction file]'},null,2);
    recovery=null;contract=null;approved=null;clearPaper();el('private').value='';el('snapshot').value='';el('refreshed').value='';el('approve').checked=false;
    status('Signed locally, NOT broadcast. Download the signed JSON; check it with your node before separately choosing to broadcast. Reload the private package and a fresh snapshot for any remaining batches.');
  }catch(_){if(at===epoch){resetApproval();status('Snapshot changed or signing verification failed. Review again. No transaction was broadcast.');}}
});
el('clear').addEventListener('click',clear);
addEventListener('pagehide',clear);
})();
