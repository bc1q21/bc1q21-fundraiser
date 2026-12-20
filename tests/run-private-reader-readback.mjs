// Exact generated offline file in a disposable real browser. DevTools
// supplies a synthetic public aggregate; no real wallet or VPS is touched.
import {spawn,execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const dir=await mkdtemp(join(tmpdir(),'fundraiser-readback-')),out=join(dir,'private-reader.html');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let child,ws;
try{
  execFileSync(process.execPath,[fileURLToPath(new URL('../tools/build-private-reader-readback.mjs',import.meta.url)),out],{stdio:'ignore'});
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
  const evaluate=async expression=>(await cmd('Runtime.evaluate',{expression,returnByValue:true})).result.value;
  await cmd('Page.enable');await cmd('Network.enable');await cmd('Page.navigate',{url:pathToFileURL(out).href});
  for(let i=0;i<100;i++){if(await evaluate("document.readyState==='complete' && !!document.getElementById('inspect')"))break;await pause(50);}
  const proof={schema:1,purpose:'bc1q21-fixed-reader-observation',network:'mainnet',
    scope:'fixed-public-fixture-only',address:'31h1vYVSYuKP6AhS86fbRdMw9XHieotbST',height:123,tip:'aa'.repeat(32),
    medianTimePast:1700000000,verifiedOutputs:1,totalSats:23000,complete:false};
  const submit=async x=>evaluate(`document.getElementById('proof').value=${JSON.stringify('OWNER_PUBLIC_READBACK '+JSON.stringify(x))};document.getElementById('inspect').click();({status:document.getElementById('status').textContent,hidden:document.getElementById('result').hidden,value:document.getElementById('proof').value,sats:document.getElementById('sats').textContent})`);
  assert.deepEqual(await submit(proof),{status:'Accepted fixed-fixture readback. No live connection.',hidden:false,value:'',sats:'23,000 sats'});
  for(const invalid of [{...proof,complete:true},{...proof,words:'synthetic-rejected'},{...proof,tip:'<img onerror=alert(1)>'}]){
    const rejected=await submit(invalid);assert.equal(rejected.hidden,true);assert.equal(rejected.sats,'');assert.equal(rejected.value,'');assert.match(rejected.status,/rejected/);}
  await submit(proof);assert.equal(await evaluate("document.getElementById('clear').click();document.getElementById('result').hidden && !document.getElementById('status').textContent"),true);
  assert.ok(requests.every(u=>u===pathToFileURL(out).href||u==='about:blank'),JSON.stringify(requests));
  console.log('PRIVATE_OFFLINE_BROWSER_READBACK_PASS_NO_NETWORK');
}finally{
  if(ws)ws.close();
  if(child){child.kill();await pause(400);}
  await rm(dir,{recursive:true,force:true});
}
