(async()=>{'use strict';
  const el=id=>document.getElementById(id),say=s=>{el('status').textContent=s;};
  let session,url=null,working=false,epoch=0;
  function render(){
    const s=session?.status();
    el('stage').textContent=s||'unavailable';
    el('snapshot').disabled=el('accept').disabled=working||s!=='start';
    el('private').disabled=el('reviewButton').disabled=working||s!=='snapshot';
    el('approve').disabled=el('coverage').disabled=working||s!=='review';
    el('sign').disabled=working||s!=='review'||!el('approve').checked||!el('coverage').checked;
  }
  if(location.protocol!=='file:'||!globalThis.isSecureContext||!globalThis.crypto?.subtle){say('Open the downloaded file locally.');render();return;}
  try{session=await createOwnerLiveReleaseSession(pilotPolicy);}catch{say('The release policy is invalid. Stop; no signing.');render();return;}
  function clearUrl(){if(url)URL.revokeObjectURL(url);url=null;el('packet').hidden=true;el('packet').removeAttribute('href');}
  function bind(id,fn){el(id).addEventListener('click',async()=>{
    if(working||el(id).disabled)return;
    const g=epoch;working=true;render();
    try{await fn(g);}catch(error){if(g===epoch){
      const messages={NOT_MATURE:'The blockchain reports that the contract is still locked.',SNAPSHOT_INVALID:'The readback is invalid, mismatched or expired.',
        RECOVERY_FILE_INVALID:'Select the original PRIVATE pilot recovery JSON.',RECOVERY_MISMATCH:'The recovery file does not match this contract.',
        REVIEW_EXPIRED:'The 30-minute local review has expired.',RECOVERY_UNAVAILABLE:'Select the original PRIVATE recovery JSON.',
        SIGNING_NOT_APPROVED_OR_EXPIRED:'Signing was not approved or the review expired.'};
      const message=messages[error?.message]||'The operation was rejected or unavailable.';
      if(id==='reviewButton')el('review').textContent=message;
      say(message+' No broadcast. Stop and contact the operator.');
    }}finally{if(g===epoch){working=false;render();}}
  });}
  bind('accept',async g=>{
    const r=await session.accept(el('snapshot').value);if(g!==epoch)return;
    el('snapshot').value='';el('observation').textContent='Verified mature 10,000-sat output at height '+r.height+'; '+r.confirmations+' confirmations.';
    say('Ready. Turn off Wi-Fi now, then select the original PRIVATE recovery file.');
  });
  bind('reviewButton',async g=>{
    const f=el('private').files[0];if(!f||f.size>8192)throw Error('RECOVERY_UNAVAILABLE');
    let saved;try{saved=JSON.parse(await f.text());}catch{throw Error('RECOVERY_FILE_INVALID');}
    if(g!==epoch)return;
    const r=session.load(saved);el('private').value='';
    el('review').textContent=['Contract: '+r.contractAddress,'Input: 10,000 sats','Recipient: '+r.destination,
      'Mining fee: '+r.feeSats+' sats','You receive: '+r.outputSats+' sats','Additional setup fee: 0 sats',
      'Release: '+new Date(r.locktime*1000).toISOString(),'Only this one confirmed output is included.'].join('\n');
    say('Recovery verified. Check the destination and amounts, then approve both boxes.');
  });
  bind('sign',async g=>{
    const r=await session.sign({approved:el('approve').checked,acknowledgeExactOutpoint:el('coverage').checked});if(g!==epoch)return;
    clearUrl();url=URL.createObjectURL(new Blob([JSON.stringify(r.packet)],{type:'application/json'}));
    el('packet').href=url;el('packet').download='bc1q21-LIVE-pilot-SIGNED-release.json';el('packet').hidden=false;
    el('summary').textContent='Signed locally. Not broadcast.\nTransaction ID: '+r.summary.txid+'\nMining fee: '+r.summary.feeSats+' sats\nRecipient receives: '+r.summary.outputSats+' sats';
    say('Save the SIGNED release file. Keep it private. You may restore your internet connection after clearing this local session.');
  });
  for(const id of ['approve','coverage'])el(id).addEventListener('change',render);
  el('clear').addEventListener('click',()=>{epoch++;working=false;session.clear();clearUrl();
    for(const id of ['snapshot','private'])el(id).value='';for(const id of ['observation','review','summary'])el(id).textContent='';
    el('approve').checked=el('coverage').checked=false;say('Local session cleared. Your saved files are not erased.');render();});
  window.addEventListener('pagehide',()=>{session.clear();clearUrl();});
  say('Paste the mature VPS readback first. Do not load recovery yet.');render();
})();
