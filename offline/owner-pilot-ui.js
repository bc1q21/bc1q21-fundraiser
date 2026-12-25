// The generated file runs ONLY as a locally opened file. No network APIs.
(()=>{
  const el=id=>document.getElementById(id);
  const controls=['tip','create','verify','release','review','refresh','sign','receipt','accept','cancel'];
  let session,mode=null,waiting=false,generation=0,locked=false,backupUrl=null,packetUrl=null;
  const revoke=(name,url)=>{if(url)URL.revokeObjectURL(url);el(name).removeAttribute('href');el(name).hidden=true;};
  const exportFile=(name,data,file)=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    el(name).href=url;el(name).download=file;el(name).hidden=false;return url;
  };
  const status=text=>{el('status').textContent=text;};
  function render(){
    const step=session?.status();
    const allowed=waiting?['accept','cancel']:({start:['tip','release'],tip:['create'],backup:['verify'],verified:['review'],review:['refresh'],ready:['sign'],signed:mode==='initial-funding'?['receipt']:[]}[step]||[]);
    controls.forEach(k=>el(k).disabled=locked||!allowed.includes(k));
    if(!el('approve').checked||!el('coverage').checked)el('sign').disabled=true;
    el('stage').textContent=waiting?'Waiting for a public fixture response':(step||'unavailable');
    el('response').disabled=!waiting||locked;
    el('private').disabled=locked||!['start','backup'].includes(step);
    el('date').disabled=step!=='tip'||locked;
    for(const id of ['contribution','destination','rate','maxfee'])el(id).disabled=locked||waiting||step!=='verified';
    el('approve').disabled=el('coverage').disabled=locked||step!=='ready';
  }
  function flush(){
    generation++;locked=false;waiting=false;mode=null;session?.clear();
    revoke('backup',backupUrl);revoke('packet',packetUrl);backupUrl=packetUrl=null;
    for(const id of ['response','private','request','date','destination','contribution'])el(id).value='';
    el('reviewData').textContent='';el('contract').textContent='';el('approve').checked=el('coverage').checked=false;
    el('rate').value='2';el('maxfee').value='10000';status('Local session cleared. Delete disposable backup files yourself when finished.');render();
  }
  function request(p){
    el('request').value=JSON.stringify(p);waiting=true;el('response').value='';
    status('Transfer only this public fixture request. Import its matching response.');render();
  }
  const show=x=>{el('reviewData').textContent=JSON.stringify(x,null,2);};
  const file=async(id,max)=>{
    const f=el(id).files[0];if(!f||f.size>max)throw Error('File unavailable');
    el(id).value='';return parseOwnerPacket(await f.text(),max);
  };
  function bind(id,fn){el(id).addEventListener('click',async()=>{
    if(locked||el(id).disabled)return;
    locked=true;render();const g=generation;
    try{await fn(g);}
    catch{if(g===generation){if(id==='accept'&&!waiting)el('reviewData').textContent='';status('Rejected or unavailable. Do not proceed without a fresh verified review. Clear the session if necessary.');}}
    finally{if(g===generation){locked=false;render();}}
  });}
  if(location.protocol!=='file:'||!globalThis.isSecureContext||!globalThis.crypto?.subtle){
    status('Unavailable: open the verified file locally, never in a hosted page.');render();return;
  }
  session=createOwnerPilotSession();
  bind('tip',()=>request(session.requestTip()));
  bind('create',()=>{
    const recovery=session.create(el('date').value);mode='initial-funding';
    backupUrl=exportFile('backup',recovery,'DISPOSABLE-fixture-recovery.json');
    status('Save the disposable private recovery file, then select the saved file and verify it. Never fund the test address.');
  });
  bind('verify',async g=>{
    const saved=await file('private',8192);if(g!==generation)return;
    const pub=session.verifyBackup(saved);
    revoke('backup',backupUrl);backupUrl=null;el('contract').textContent=JSON.stringify(pub,null,2);
    status('Disposable recovery reimport verified. The displayed enrollment descriptor is public; use fabricated deposits only.');
  });
  bind('release',async g=>{
    const saved=await file('private',8192);if(g!==generation)return;
    const pub=session.loadRelease(saved);mode='release';el('contract').textContent=JSON.stringify(pub,null,2);
    status('Disposable rehearsal recovery verified for a fixture release. The displayed enrollment descriptor is public.');
  });
  bind('review',()=>{
    el('approve').checked=el('coverage').checked=false;el('reviewData').textContent='';
    request(session.requestReview({purpose:mode,contributionSats:Number(el('contribution').value),destination:el('destination').value,
      feeRate:Number(el('rate').value),maxTotalFeeSats:Number(el('maxfee').value)}));
  });
  bind('refresh',()=>request(session.requestRefresh()));
  bind('accept',async g=>{
    const response=await file('response',18000000);if(g!==generation)return;
    waiting=false;el('request').value='';
    const x=session.receive(response);show(x.data);
    status(x.type==='ready'?'Refreshed review identical. Verify all terms and acknowledge incomplete coverage before signing.':
      x.type==='review'?'Review the public terms, then request a fresh matching fixture snapshot.':
      x.type==='receipt'?'Exact simulated confirmed output verified. No real funds.':'Fixture tip accepted. Choose a future date.');
  });
  bind('cancel',()=>{session.cancelPending();waiting=false;el('request').value=el('response').value='';el('reviewData').textContent='';status('Pending request cancelled. No automatic retry.');});
  bind('sign',async g=>{
    const {packet,summary}=await session.sign({approved:el('approve').checked,acknowledgeIncompleteCoverage:el('coverage').checked});
    if(g!==generation)return;
    packetUrl=exportFile('packet',packet,'FIXTURE-signed-approval-request.json');show(summary);
    el('approve').checked=el('coverage').checked=false;status('Synthetic transaction signed locally. Public packet is NOT a submission approval. No transaction sent.');
  });
  bind('receipt',()=>request(session.requestReceipt()));
  el('approve').addEventListener('change',render);el('coverage').addEventListener('change',render);
  el('clear').addEventListener('click',flush);
  window.addEventListener('pagehide',()=>{session.clear();revoke('backup',backupUrl);revoke('packet',packetUrl);});
  status('Ready for a disposable synthetic rehearsal. Do not use real recovery words or Bitcoin.');render();
})();
