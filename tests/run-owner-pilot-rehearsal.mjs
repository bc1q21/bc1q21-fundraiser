// Exact generated offline owner file; CDP transfers public packets through the fixture operator.
import {spawn,execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {operatorFixture,fixtureSpool} from './owner-private-operator-fixture.mjs';
import {parseOperatorFixturePacket} from '../server/owner-private-operator-rehearsal.mjs';
import {validateOwnerSignedHandoff} from '../src/owner-pilot-handoff.mjs';
const dir=await mkdtemp(join(tmpdir(),'fundraiser-owner-pilot-')),out=join(dir,'owner-pilot.html');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let child,ws;
const cleanup=[],t={after:fn=>cleanup.push(fn),diagnostic:msg=>console.log(msg)};
try{
  execFileSync(process.execPath,[fileURLToPath(new URL('../tools/build-owner-pilot-rehearsal.mjs',import.meta.url)),out],{stdio:'ignore'});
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
  for(let i=0;i<100;i++){if(await evaluate("document.readyState==='complete' && !!document.getElementById('tip')"))break;await pause(50);}

  const h=await operatorFixture(t,{requireUnix:true}),f=h.fixture;
  assert.equal(h.unix,true);
  const wait=async expression=>{for(let i=0;i<120;i++){if(await evaluate(expression))return;await pause(100);}throw Error('Owner UI state wait failed: '+await evaluate("document.getElementById('status').textContent"));};
  const click=id=>evaluate(`document.getElementById('${id}').click();true`);
  const value=(id,data)=>evaluate(`document.getElementById('${id}').value=${JSON.stringify(data)};true`);
  const select=(id,data)=>evaluate(`(()=>{const d=new DataTransfer();d.items.add(new File([${JSON.stringify(JSON.stringify(data))}],'fixture.json',{type:'application/json'}));document.getElementById('${id}').files=d.files;return true;})()`);
  const enabled=id=>`!document.getElementById('${id}').disabled`;
  const transfer=async()=>{
    const spool=await fixtureSpool(t);
    await spool.put('read-request',await evaluate("document.getElementById('request').value"));
    const response=await h.operator.read(await spool.take('read-request',4096));
    await spool.put('read-response',JSON.stringify(response,null,2));
    await select('response',parseOperatorFixturePacket(await spool.take('read-response'),18000000));await click('accept');
  };
  // Chrome's own download mechanism; never log the backup or secret.
  await cmd('Page.setDownloadBehavior',{behavior:'allow',downloadPath:dir});
  await wait(enabled('tip'));await click('tip');await wait(enabled('accept'));await transfer();
  await wait(enabled('create'));await value('date',new Date(Date.now()+86400000).toISOString().slice(0,10));await click('create');
  await wait(enabled('verify'));await click('backup');
  async function downloaded(file){
    for(let i=0;i<100;i++){try{return JSON.parse(await readFile(join(dir,file),'utf8'));}catch{}await pause(100);}
    throw Error('Fixture download not completed');
  }
  const backup=await downloaded('DISPOSABLE-fixture-recovery.json');assert.equal(backup.rehearsal,true);
  await select('private',backup);await click('verify');await wait(enabled('review'));
  const descriptor=JSON.parse(await evaluate("document.getElementById('contract').textContent"));
  assert.ok(!JSON.stringify(descriptor).includes(backup.words));assert.equal(descriptor.contractAddress,backup.address);
  const b=globalThis.btcSigner,destination=b.p2wpkh(b.hex.decode('0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798'),b.NETWORK).address;
  h.operator.enroll({scope:'development-fixture-only',purpose:'initial-funding',...descriptor,
    releaseDestination:destination,contributionSats:10000,maxFeeSats:10000});
  await value('contribution','10000');await click('review');await wait(enabled('accept'));await transfer();
  await wait(enabled('refresh'));await click('refresh');await wait(enabled('accept'));await transfer();
  await wait(enabled('approve'));assert.equal(await evaluate(enabled('sign')),false);
  await click('approve');assert.equal(await evaluate(enabled('sign')),false);await click('coverage');await wait(enabled('sign'));await click('sign');
  await wait("!document.getElementById('packet').hidden");await click('packet');
  const packet=await downloaded('FIXTURE-signed-approval-request.json');
  await validateOwnerSignedHandoff(packet);assert.equal(f.submitted.length,0);
  const spool=await fixtureSpool(t);
  await spool.put('signed-request',JSON.stringify(packet,null,2));
  const checked=await h.operator.inspect(await spool.take('signed-request',201000));
  assert.equal(checked.txid,packet.txid);assert.equal(checked.outputs[0].sats,10000);
  h.mockAuthorize(checked);
  const approved={scope:checked.scope,action:'fixture-preflight',purpose:checked.purpose,txid:checked.txid,
    digest:checked.digest,feeSats:checked.feeSats,reviewTip:checked.reviewTip,reviewHeight:checked.reviewHeight,
    reviewMedianTimePast:checked.reviewMedianTimePast,reviewedMs:checked.reviewedMs};
  assert.equal((await h.operator.preflight(approved)).allowed,true);
  assert.equal(f.submitted.length,0);assert.equal(h.operator.status(),'preflighted');
  assert.ok(!JSON.stringify(h.requests).includes(backup.words));
  assert.ok(!JSON.stringify(packet).includes(backup.words));
  assert.ok(!(await evaluate("document.body.innerText")).includes(backup.words));
  await click('clear');await wait(enabled('tip'));
  assert.equal(await evaluate("document.getElementById('packet').hidden && !document.getElementById('packet').hasAttribute('href') && document.getElementById('reviewData').textContent===''"),true);
  // Chrome's native date input may load its own embedded calendar SVG.
  // This data URI and local Blob downloads have no network destination.
  // Do not dump unexpected URLs: they could contain private information.
  assert.ok(requests.every(u=>u===pathToFileURL(out).href||u==='about:blank'||u.startsWith('blob:null/')||
    /^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/.test(u)),'Unexpected resource URL in offline owner file');
  console.log('OWNER_PILOT_OFFLINE_BROWSER_FIXTURE_PASS_NO_NETWORK');
  console.log('OWNER_PRIVATE_OPERATOR_BROWSER_UNIX_PREFLIGHT_FIXTURE_PASS_NO_SUBMISSION');
}finally{
  if(ws)ws.close();
  if(child){child.kill();await pause(400);}
  for(const fn of cleanup.reverse())await fn();
  await rm(dir,{recursive:true,force:true});
}
