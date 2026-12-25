// Exact live signing HTML tested with disposable synthetic inputs; never broadcast.
import {spawn,execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {fixture} from './owner-live-signing-fixture.mjs';
const dir=await mkdtemp(join(tmpdir(),'fundraiser-live-signing-')),out=join(dir,'owner-live-signing.html');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let child,ws;
try{
  const historical=process.argv.includes('--historical'),fixtureTime=historical?Date.now()-600000:Date.now();
  const f=fixture(fixtureTime),policyFile=join(dir,'public-policy.json'),backupFile=join(dir,'private-fixture.json');
  await writeFile(policyFile,JSON.stringify(f.policy));await writeFile(backupFile,JSON.stringify(f.backup),{mode:0o600});
  const args=[fileURLToPath(new URL('../tools/build-owner-live-signing.mjs',import.meta.url)),out,policyFile];
  if(historical){const file=join(dir,'historical.txt');await writeFile(file,f.line('ab'.repeat(16)+':'+fixtureTime,fixtureTime));args.push(file);}
  execFileSync(process.execPath,args,{stdio:'ignore'});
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
  for(let i=0;i<100;i++){if(await evaluate("document.readyState==='complete' && !!document.getElementById('requestButton')"))break;await pause(50);}

  const wait=async expression=>{for(let i=0;i<120;i++){if(await evaluate(expression))return;await pause(100);}throw Error('Enrollment UI state wait failed');};
  const click=id=>evaluate(`document.getElementById('${id}').click();true`);
  const value=(id,data)=>evaluate(`document.getElementById('${id}').value=${JSON.stringify(data)};true`);
  const enabled=id=>`!document.getElementById('${id}').disabled`;
  await cmd('Page.setDownloadBehavior',{behavior:'allow',downloadPath:dir});
  if(!historical){
  await wait(enabled('requestButton'));await click('requestButton');
  await wait("document.getElementById('request').value.length>0");
  const req=await evaluate("document.getElementById('request').value"),now=Date.now();
  await value('snapshot',f.line(req,now,{snapshotDigest:'00'.repeat(32)}));await click('accept');await wait(enabled('accept'));
  await value('snapshot',f.line(req,now));await click('accept');
  }
  await wait(enabled('reviewButton'));
  const doc=await cmd('DOM.getDocument'),field=await cmd('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'#private'});
  await cmd('DOM.setFileInputFiles',{files:[backupFile],nodeId:field.nodeId});
  await click('reviewButton');await wait(enabled('approve'));
  assert.ok((await evaluate("document.getElementById('review').textContent")).includes('585 sats'));
  assert.ok(await evaluate("document.getElementById('sign').disabled"));
  await click('approve');await click('coverage');await wait(enabled('sign'));
  await click('sign');await wait("!document.getElementById('packet').hidden");
  await click('packet');
  const file=join(dir,'bc1q21-LIVE-pilot-SIGNED-funding.json');
  let packet;for(let i=0;i<100;i++){try{packet=JSON.parse(await readFile(file,'utf8'));break;}catch{}await pause(100);}
  assert.equal(packet?.sourceTxid,f.policy.txid);assert.equal(packet.feeSats,585);
  assert.equal(packet.scope,historical?'owner-signed-funding-historical-review-only':'owner-signed-funding-only');
  assert.ok(!JSON.stringify(packet).includes(f.backup.words));assert.ok(!(await evaluate("document.body.innerText")).includes(f.backup.words));
  await click('clear');await wait(enabled('requestButton'));
  assert.ok(await evaluate("document.getElementById('packet').hidden"));
  assert.ok(requests.every(u=>u===pathToFileURL(out).href||u==='about:blank'||u.startsWith('blob:null/')||
    /^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/.test(u)),'Unexpected network request');
  console.log('LIVE_SIGNING_OFFLINE_BROWSER_EXACT_SNAPSHOT_REIMPORT_SIGN_FILE_PASS_NO_NETWORK_OR_BROADCAST');
}finally{
  if(ws)ws.close();
  if(child){child.kill();await pause(400);}
  await rm(dir,{recursive:true,force:true});
}
