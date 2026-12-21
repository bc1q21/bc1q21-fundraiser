(async()=>{'use strict';
  const el=id=>document.getElementById(id),say=s=>{el('status').textContent=s;};
  let session,url=null,working=false,epoch=0;
  const historical=preloadedHistoricalReadback!==null;
  function render(){
    const s=session?.status();
    el('stage').textContent=s||'unavailable';
    el('requestButton').disabled=working||s!=='start';
    el('snapshot').disabled=el('accept').disabled=working||s!=='requested';
    el('private').disabled=el('reviewButton').disabled=working||s!=='snapshot';
    el('approve').disabled=el('coverage').disabled=working||s!=='review';
    el('sign').disabled=working||s!=='review'||!el('approve').checked||!el('coverage').checked;
  }
  if(location.protocol!=='file:'||!globalThis.isSecureContext||!globalThis.crypto?.subtle){
    say('Open the downloaded file locally, not on a website.');render();return;
  }
  try{session=await createLiveSigningSession(pilotPolicy,{historicalReadback:preloadedHistoricalReadback});}catch{say('The review is unavailable, expired or the release date has arrived. Stop; no transaction was signed.');render();return;}
  const clearUrl=()=>{if(url)URL.revokeObjectURL(url);url=null;el('packet').hidden=true;el('packet').removeAttribute('href');};
  function bind(id,fn){el(id).addEventListener('click',async()=>{
    if(working||el(id).disabled)return;
    const current=epoch;working=true;render();
    try{await fn(current);}catch(error){if(current===epoch){
      const messages={RECOVERY_FILE_INVALID:'This is not the original pilot recovery JSON file.',RECOVERY_MISMATCH:'The recovery file does not match this pilot.',REVIEW_EXPIRED:'The verification has expired. No transaction was signed.',TRANSACTION_REVIEW_FAILED:'The transaction review did not match the approved terms.',RECOVERY_UNAVAILABLE:'Select the original PRIVATE recovery JSON file.',REVIEW_STATE:'The review is not ready.'};
      const message=messages[error?.message]||'The operation was rejected, expired or unavailable.';
      if(id==='reviewButton')el('review').textContent=message+' Stop here. No transaction was signed.';
      say(message+' Stop and contact the operator. Do not broadcast.');
    }}
    finally{if(current===epoch){working=false;render();}}
  });}
  bind('requestButton',()=>{el('request').value=session.createRequest();say('Copy the public request token into the supervised SSH prompt.');});
  bind('accept',async g=>{
    const r=await session.accept(el('snapshot').value);if(g!==epoch)return;
    el('snapshot').value='';
    el('observation').textContent='Verified 15,000-sat output at height '+r.height+'; '+r.confirmations+' confirmations. Two matching windows reported. Coverage incomplete.';
    say('Matching snapshot accepted. Disconnect from the internet now, then select your original PRIVATE recovery file.');
  });
  bind('reviewButton',async g=>{
    const f=el('private').files[0];if(!f||f.size>8192)throw Error('RECOVERY_UNAVAILABLE');
    let saved;try{saved=JSON.parse(await f.text());}catch{throw Error('RECOVERY_FILE_INVALID');}
    if(g!==epoch)return;
    const r=session.load(saved);el('private').value='';
    el('review').textContent=['Input: '+r.inputSats+' sats','Time-locked contract: '+r.contributionSats+' sats → '+r.contractAddress,
      'Release date: '+r.date+' 00:00 UTC','bc1q21 setup fee: '+r.setupFeeSats+' sats → '+r.feeAddress,
      'Mining fee: '+r.minerFeeSats+' sats','Return to your funding wallet: '+r.changeSats+' sats → '+r.changeAddress,
      (historical?'Previously observed chain height: ':'Chain height: ')+r.height,'Coverage incomplete. This creates a signed transaction only, not a broadcast.'].join('\n');
    say('Original recovery verified. Review the exact amounts and addresses. Approve both checkboxes before signing.');
  });
  bind('sign',async g=>{
    const r=await session.sign({approved:el('approve').checked,acknowledgeIncompleteCoverage:el('coverage').checked});if(g!==epoch)return;
    clearUrl();url=URL.createObjectURL(new Blob([JSON.stringify(r.packet)],{type:'application/json'}));
    el('packet').href=url;el('packet').download='bc1q21-LIVE-pilot-SIGNED-funding.json';el('packet').hidden=false;
    el('summary').textContent='Signed offline. Transaction ID: '+r.summary.txid+'\nSHA-256 of transaction hex: '+r.summary.digest+'\nMining fee: '+r.summary.feeSats+' sats. Not broadcast.';
    say('Save the SIGNED transaction file locally, separately from recovery. Do not upload it to ChatGPT or a website; it is capable of being broadcast.');
  });
  for(const id of ['approve','coverage'])el(id).addEventListener('change',render);
  el('clear').addEventListener('click',()=>{epoch++;working=false;session.clear();clearUrl();
    for(const id of ['request','snapshot','private'])el(id).value='';
    for(const id of ['observation','review','summary'])el(id).textContent='';
    el('approve').checked=el('coverage').checked=false;say('Local session cleared. Saved files are not erased.');render();});
  window.addEventListener('pagehide',()=>{session.clear();clearUrl();});
  say(historical?'Ready. Disconnect from the internet, choose the original PRIVATE recovery JSON, and click Verify recovery and review transaction.':'Ready. Start with public review request; do not load recovery yet.');render();
})();
