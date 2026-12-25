// Exact live enrollment HTML tested with disposable local keys; no real blockchain or network request.
import {spawn,execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const dir=await mkdtemp(join(tmpdir(),'fundraiser-live-enrollment-')),out=join(dir,'owner-live-enrollment.html');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let child,ws;
try{
  execFileSync(process.execPath,[fileURLToPath(new URL('../tools/build-owner-live-enrollment.mjs',import.meta.url)),out],{stdio:'ignore'});
  await mkdir(join(dir,'profile'));
  child=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--no-sandbox','--disable-dev-shm-usage',
    '--disable-background-networking','--disable-sync','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1',
    '--user-data-dir='+join(dir,'profile'),'about:blank'],{stdio:['ignore','ignore','pipe']});
  let diagnostic='';child.stderr.on('data',b=>{if(diagnostic.length<4000)diagnostic+=b.toString().slice(0,4000-diagnostic.length);});
  let failed=false;child.on('error',()=>failed=true);
  let port;for(let i=0;i<300;i++){if(failed||child.exitCode!==null)throw Error('Browser unavailable: '+diagnostic);
    try{port=Number((await readFile(join(dir,'profile','DevToolsActivePort'),'utf8')).split('\n')[0]);if(port)break;}catch{}await pause(100);}
  assert.ok(port,'DevTools unavailable: '+diagnostic);
  const page=(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(x=>x.type==='page');
  ws=new WebSocket(page.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
  const pending=new Map(),requests=[];let id=0;
  ws.onmessage=e=>{const p=JSON.parse(e.data);if(p.id){const awaiter=pending.get(p.id);pending.delete(p.id);
    if(awaiter)(p.error?awaiter.reject:awaiter.resolve)(p.error||p.result);}
    else if(p.method==='Network.requestWillBeSent')requests.push(p.params.request.url);};
  const cmd=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});ws.send(JSON.stringify({id:key,method,params}));});
  const evaluate=async expression=>{
    const x=await cmd('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(x.exceptionDetails)throw Error('Browser expression failed');
    return x.result.value;
  };
  await cmd('Page.enable');await cmd('Network.enable');await cmd('Page.navigate',{url:pathToFileURL(out).href});
  for(let i=0;i<100;i++){if(await evaluate("document.readyState==='complete' && !!document.getElementById('create')"))break;await pause(50);}

  const wait=async expression=>{for(let i=0;i<120;i++){if(await evaluate(expression))return;await pause(100);}throw Error('Enrollment UI state wait failed');};
  const click=id=>evaluate(`document.getElementById('${id}').click();true`);
  const value=(id,data)=>evaluate(`document.getElementById('${id}').value=${JSON.stringify(data)};true`);
  const enabled=id=>`!document.getElementById('${id}').disabled`;
  await cmd('Page.setDownloadBehavior',{behavior:'allow',downloadPath:dir});
  await wait(enabled('create'));await click('create');await wait("!document.getElementById('backup').hidden");
  await click('backup');
  const file=join(dir,'bc1q21-LIVE-pilot-PRIVATE-recovery.json');
  let backup;for(let i=0;i<100;i++){try{backup=JSON.parse(await readFile(file,'utf8'));break;}catch{}await pause(100);}
  assert.ok(backup?.words&&backup.pilot==='bc1q21-owner-live-enrollment-v1');
  // Use the actual file downloaded by Chrome; no secret in command or logs.
  const doc=await cmd('DOM.getDocument');const field=await cmd('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'#private'});
  await cmd('DOM.setFileInputFiles',{files:[file],nodeId:field.nodeId});
  await click('verify');await wait("document.getElementById('enrollment').value.length>0");
  const raw=await evaluate("document.getElementById('enrollment').value"),p=JSON.parse(raw);
  assert.equal(p.contractAddress,backup.address);assert.ok(!raw.includes(backup.words));
  assert.ok(!(await evaluate("document.body.innerText")).includes(backup.words));
  const d=execFileSync('python3',['-I','-B','-c',
    'import runpy,sys; m=runpy.run_path("tools/run-owner-live-enrollment.py"); p,l,d=m["validate"](sys.stdin.buffer.read(),m["clock"]()); print(d)'],
    {input:raw,encoding:'utf8'}).trim();
  const t=Date.now();
  const r={schema:p.schema,scope:p.scope,network:'mainnet',kind:'readback',id:p.id,enrollmentDigest:d,observedMs:t,height:980000,
    tip:'11'.repeat(32),medianTimePast:Math.floor(t/1000)-600,reportedConfirmed:0,reportedPending:0,verifiedOutputs:0,complete:false};
  await value('readback','OWNER_LIVE_ENROLLMENT_READBACK '+JSON.stringify({...r,reportedPending:1}));await click('accept');
  await wait(enabled('accept'));assert.equal(await evaluate("document.getElementById('stage').textContent"),'enrolled');
  await value('readback','OWNER_LIVE_ENROLLMENT_READBACK '+JSON.stringify(r));await click('accept');
  await wait("document.getElementById('stage').textContent==='observed'");
  await click('clear');await wait(enabled('create'));assert.equal(await evaluate("document.getElementById('enrollment').value"),'');
  assert.ok(requests.every(u=>u===pathToFileURL(out).href||u==='about:blank'||u.startsWith('blob:null/')||
    /^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/.test(u)),'Unexpected network request');
  console.log('LIVE_ENROLLMENT_OFFLINE_BROWSER_BACKUP_PUBLIC_HANDOFF_READBACK_PASS_NO_NETWORK_OR_TRANSACTION');
}finally{
  if(ws)ws.close();
  if(child){child.kill();await pause(400);}
  await rm(dir,{recursive:true,force:true});
}
