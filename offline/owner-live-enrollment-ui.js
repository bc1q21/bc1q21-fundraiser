(()=>{'use strict';
  const el=id=>document.getElementById(id);
  let session,backupUrl=null,generation=0,working=false;
  const say=s=>{el('status').textContent=s;};
  function revoke(){if(backupUrl)URL.revokeObjectURL(backupUrl);backupUrl=null;el('backup').hidden=true;el('backup').removeAttribute('href');}
  function render(){
    const s=session?.status();
    el('date').disabled=el('create').disabled=working||s!=='start';
    el('private').disabled=el('verify').disabled=working||s!=='backup';
    el('readback').disabled=el('accept').disabled=working||s!=='enrolled';
    el('stage').textContent=s||'unavailable';
  }
  if(location.protocol!=='file:'||!globalThis.isSecureContext||!globalThis.crypto?.subtle){say('Open the downloaded file locally; this tool must not run on a website.');render();return;}
  session=createLiveEnrollmentSession();
  const next=new Date(Date.now()+2*86400000).toISOString().slice(0,10);
  el('date').value=next;el('date').min=new Date(Date.now()+86400000).toISOString().slice(0,10);
  el('date').max=new Date(Date.now()+13*86400000).toISOString().slice(0,10);
  function bind(id,fn){el(id).addEventListener('click',async()=>{if(working||el(id).disabled)return;working=true;render();const g=generation;
    try{await fn(g);}catch{if(g===generation)say('Rejected or unavailable. Stop and review; do not fund anything.');}
    finally{if(g===generation){working=false;render();}}
  });}
  bind('create',()=>{
    const data=session.create(el('date').value);
    backupUrl=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    el('backup').href=backupUrl;el('backup').download='bc1q21-LIVE-pilot-PRIVATE-recovery.json';el('backup').hidden=false;
    say('Save your private recovery file securely, then select the saved file and verify it. Never send that file or its words to anyone.');
  });
  bind('verify',async g=>{
    const f=el('private').files[0];if(!f||f.size>8192)throw Error('Backup unavailable');
    el('private').value='';const saved=JSON.parse(await f.text());if(g!==generation)return;
    const r=await session.verify(saved);if(g!==generation)return;
    revoke();el('enrollment').value=r.raw;el('funding').textContent=r.packet.fundingAddress;
    el('contract').textContent=r.packet.contractAddress;el('selectedDate').textContent=r.packet.date+' 00:00 UTC';
    say('Backup reimport verified. Transfer only the PUBLIC ENROLLMENT line to the supervised SSH command, not to chat. Do not fund either address.');
  });
  bind('accept',()=>{
    const x=session.accept(el('readback').value);el('readback').value='';
    el('observation').textContent='Height '+x.height+'; no confirmed or pending outputs reported. Coverage incomplete. No funds authorized.';
    say('Matching unfunded pilot readback accepted. Keep your private backup securely for the next approved step.');
  });
  el('clear').addEventListener('click',()=>{generation++;working=false;session.clear();revoke();for(const n of ['private','enrollment','readback'])el(n).value='';
    for(const n of ['funding','contract','selectedDate','observation'])el(n).textContent='';
    say('Local display cleared. Keep the private recovery file secure; clearing does not erase saved files or guarantee memory erasure.');render();});
  window.addEventListener('pagehide',()=>{session.clear();revoke();});
  say('Ready to prepare one unfunded pilot. No signing, funding or submission.');render();
})();
