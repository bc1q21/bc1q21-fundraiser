// Real-time Chrome DevTools test driver. Isolated profile; no browser state
// or secret-bearing DOM dumps or logs. Never connects to a user's browser.
import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp,rm,readFile,mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
export async function runFundraiserBrowser({url='http://127.0.0.1:8765/tests/fundraiser-ui.html',onTick=async()=>{},scopedWindowTrial=false,candidateTrial=false,mountPath=""}={}){
const profile=await mkdtemp(join(tmpdir(),'fundraiser-browser-'));
const downloadDir=join(profile,'public-downloads');await mkdir(downloadDir);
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
  let id=0;const pending=new Map(),observed=[];let privacyViolation=false;
  const origin=new URL(url).origin;
  ws.onmessage=e=>{
    const data=JSON.parse(e.data),p=pending.get(data.id);if(p){pending.delete(data.id);data.error?p.reject(Error('DevTools command failed')):p.resolve(data.result);return;}
    if(data.method==='Network.requestWillBeSent'){
      const req=data.params.request;
      if(req.url.startsWith('blob:'+origin+'/')||req.url.startsWith('data:')||req.url==='about:blank')return;
      if(!req.url.startsWith(origin+'/')){privacyViolation=true;return;}
      const rawPath=new URL(req.url).pathname;
      if(mountPath&&!rawPath.startsWith(mountPath+'/')){if(rawPath==='/favicon.ico')return;privacyViolation=true;return;}
      const path=rawPath.slice(mountPath.length);
      if(path.startsWith('/api/')){
        try{
          const body=JSON.parse(req.postData),op=path.slice(5);
          const fields={tip:[],...(candidateTrial?{'funding-window':['address'],receipt:['txid']}:{snapshot:['address']}),...(scopedWindowTrial?{'release-window':['address']}:{}),...(url.endsWith('/tests/mainnet-rehearsal.html')?{'simulate-payment':['address','valueSats'],'simulate-maturity':['address','date'],'simulate-release-status':['txid']}:{}),preflight:['hex','txid','feeSats'],broadcast:['hex','txid','feeSats','approved']}[op];
          if(req.method!=='POST'||!fields||Object.keys(body).length!==fields.length||!fields.every(k=>Object.hasOwn(body,k))||(op==='simulate-release-status'&&!/^[0-9a-f]{64}$/.test(body.txid)))privacyViolation=true;
          observed.push(op);
        }catch{privacyViolation=true;}
      }else if(req.method!=='GET'||new URL(req.url).search)privacyViolation=true;
    }
  };
  function command(method,params={}){return new Promise((resolve,reject)=>{const seq=++id;pending.set(seq,{resolve,reject});ws.send(JSON.stringify({id:seq,method,params}));});}
  await command('Page.enable');await command('Network.enable',{maxPostDataSize:210000});await command('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloadDir});await command('Page.navigate',{url});
  let result='';
  for(let i=0;i<360;i++){
    const r=await command('Runtime.evaluate',{expression:"document.getElementById('result')?.textContent||''",returnByValue:true});
    result=r.result?.value||'';
    if(result.startsWith('PASS:')||result.startsWith('FAIL:'))break;
    await onTick(result,command);await delay(250);
  }
  if(!result.startsWith('PASS:'))throw Error(result.startsWith('FAIL:')?result:'Browser workflow timed out');
  if(privacyViolation)throw Error('Unexpected browser network payload or external request');
  if(url.endsWith('/tests/mainnet-rehearsal.html')){
    if(observed.filter(x=>x==='simulate-maturity').length!==1||observed.filter(x=>x==='simulate-release-status').length!==2||observed.filter(x=>x==='preflight').length!==2||observed.filter(x=>x==='broadcast').length!==2||observed.includes('snapshot')||!observed.includes('funding-window')||!observed.includes('release-window')||!observed.includes('receipt'))throw Error('Mainnet rehearsal network trace incomplete');
    console.log('PASS: synthetic mainnet browser network trace limited to same-origin public API schemas');
  }else if(url.endsWith('/tests/fundraiser-connected.html')){
    const expected=scopedWindowTrial?4:2;
    if(observed.filter(x=>x==='preflight').length!==expected||observed.filter(x=>x==='broadcast').length!==expected||(candidateTrial?(observed.includes('snapshot')||!observed.includes('funding-window')||!observed.includes('receipt')):!observed.includes('snapshot'))||scopedWindowTrial!==observed.includes('release-window'))throw Error('Connected network trace incomplete');
    console.log('PASS: real browser network trace limited to same-origin public API schemas');
  }else if(observed.length)throw Error('Offline UI made relay calls');
  if(url.endsWith('/tests/fundraiser-ui.html')){
    const files=['fundraiser-public-regtest.png','fundraiser-public-regtest.pdf','fundraiser-public-regtest.txt'];
    let contents;
    for(let i=0;i<40;i++){try{contents=await Promise.all(files.map(f=>readFile(join(downloadDir,f))));if(contents.every(b=>b.length>100))break;}catch{}await delay(250);}
    if(!contents||contents[0][0]!==137||contents[1].subarray(0,8).toString()!=='%PDF-1.4'||!contents[2].toString().includes('REGTEST DEMONSTRATION'))throw Error('Real public file downloads failed');
    console.log('PASS: actual desktop browser saved public PNG, PDF and text files');
    // Explicit opt-in for physical-device QA. Copy ONLY the synthetic public
    // downloads, never the isolated profile, recovery, or signed files.
    if(process.env.PUBLIC_TEST_EXPORT_DIR){
      const out=resolve(process.env.PUBLIC_TEST_EXPORT_DIR);
      await mkdir(out,{recursive:true});
      for(let i=0;i<files.length;i++)await writeFile(join(out,files[i]),contents[i],{flag:'wx',mode:0o600});
      // Fresh blank application, never capture test/session private data.
      // The fixture's original synthetic downloads are already in memory.
      for(const [name,width,height,top,mobile] of [['desktop',1280,800,244,false],['mobile',390,844,224,true]]){
        await command('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
        await command('Page.navigate',{url:origin+'/web/index.html'});
        let ready=false;
        for(let i=0;i<100;i++){
          await delay(100);
          try{
            const r=await command('Runtime.evaluate',{expression:"location.pathname==='/web/index.html' && document.getElementById('retailLogo')?.complete && document.getElementById('retailLogo')?.naturalWidth===375 && document.getElementById('date')?.min && !document.getElementById('details').hidden && document.getElementById('title').value===''",returnByValue:true});
            if(r.result?.value){ready=true;break;}
          }catch{}
        }
        if(!ready)throw Error('Blank brand screenshot page did not load');
        const shot=await command('Page.captureScreenshot',{format:'png',clip:{x:0,y:0,width,height:top,scale:1}});
        await writeFile(join(out,'fundraiser-header-'+name+'.png'),Buffer.from(shot.data,'base64'),{flag:'wx',mode:0o600});
      }
      await command('Emulation.clearDeviceMetricsOverride');
      console.log('PASS: fresh desktop and smartphone header previews (blank public form only)');
    }
    const pdf=join(downloadDir,files[1]),info=spawnSync('pdfinfo',[pdf],{encoding:'utf8'});
    const raster=spawnSync('pdftoppm',['-f','1','-l','1','-r','150','-png','-singlefile',pdf,join(downloadDir,'pdf-render')],{encoding:'utf8',timeout:20000});
    if(info.error?.code==='ENOENT'||raster.error?.code==='ENOENT')console.log('SKIP: independent Poppler PDF tools unavailable on runner');
    else{
      if(info.status!==0||!/^Pages:\s+1\s*$/m.test(info.stdout)||raster.status!==0)throw Error('Independent PDF viewer rejected document');
      const rendered=await readFile(join(downloadDir,'pdf-render.png'));if(rendered[0]!==137||rendered.length<5000)throw Error('Independent PDF render failed');
      console.log('PASS: independent Poppler PDF parser and rendered page');
    }
  }
  console.log(result);
}finally{
  ws?.close();child.kill('SIGTERM');await delay(300);if(child.exitCode===null)child.kill('SIGKILL');
  await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}

}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await runFundraiserBrowser();
