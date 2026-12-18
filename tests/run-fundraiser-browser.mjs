// Real-time Chrome DevTools test driver. Isolated profile; no browser state
// or secret-bearing DOM dumps or logs. Never connects to a user's browser.
import {spawn} from 'node:child_process';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
export async function runFundraiserBrowser({url='http://127.0.0.1:8765/tests/fundraiser-ui.html',onTick=async()=>{}}={}){
const profile=await mkdtemp(join(tmpdir(),'fundraiser-browser-'));
const browser=process.env.CHROME_BIN||'google-chrome';
const child=spawn(browser,['--headless','--no-sandbox','--disable-dev-shm-usage',
  '--disable-background-networking','--disable-sync','--no-first-run','--remote-debugging-port=0',
  '--remote-debugging-address=127.0.0.1','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
let ws,failed=false;child.on('error',()=>{failed=true;});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
try{
  let port;
  for(let i=0;i<100;i++){if(failed||child.exitCode!==null)throw Error('Chrome start failed');try{port=Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);if(port)break;}catch{}await delay(100);}
  if(!port)throw Error('DevTools unavailable');
  const targets=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  const target=targets.find(x=>x.type==='page');if(!target)throw Error('Test page missing');
  ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=()=>reject(Error('DevTools connection failed'));});
  let id=0;const pending=new Map();ws.onmessage=e=>{const data=JSON.parse(e.data);const p=pending.get(data.id);if(p){pending.delete(data.id);data.error?p.reject(Error('DevTools command failed')):p.resolve(data.result);}};
  function command(method,params={}){return new Promise((resolve,reject)=>{const seq=++id;pending.set(seq,{resolve,reject});ws.send(JSON.stringify({id:seq,method,params}));});}
  await command('Page.enable');await command('Page.navigate',{url});
  let result='';
  for(let i=0;i<360;i++){
    const r=await command('Runtime.evaluate',{expression:"document.getElementById('result')?.textContent||''",returnByValue:true});
    result=r.result?.value||'';
    if(result.startsWith('PASS:')||result.startsWith('FAIL:'))break;
    await onTick(result,command);await delay(250);
  }
  if(!result.startsWith('PASS:'))throw Error(result.startsWith('FAIL:')?result:'Browser workflow timed out');
  console.log(result);
}finally{
  ws?.close();child.kill('SIGTERM');await delay(300);if(child.exitCode===null)child.kill('SIGKILL');
  await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}

}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await runFundraiserBrowser();
