// Loopback-only mainnet-shaped UI rehearsal. No executable service entrypoint,
// reverse proxy or mainnet credentials. No real transport is configured.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {validatePublicRequest,exactKeys} from './public-request.mjs';
import {isMainnetSubmissionRehearsal} from './mainnet-submission-rehearsal.mjs';
const routes=new Set(['web/index.html','web/fundraiser-logo.png','web/fundraiser.css','web/fundraiser.mjs','web/materials.mjs','web/workflow.mjs','web/node-client.mjs','web/mainnet-workflow.mjs',
  'src/contract-engine.mjs','src/contract-plan.mjs','src/mainnet-policy.mjs','vendor/qrcode.min.js','vendor/btc-signer.js','vendor/bip32.bundle.js','vendor/bip39.bundle.js','vendor/scure.wordlist.english.js',
  'tests/mainnet-rehearsal.html','tests/mainnet-rehearsal-browser.mjs','tests/vendor/jsQR.js']);
const mime={html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',png:'image/png'};
export function createMainnetRehearsalRelay({candidate,fixtureOnly=false,simulatePayment=null,simulateMaturity=null,simulatedReleaseStatus=null}={}){
  if(fixtureOnly!==true||!isMainnetSubmissionRehearsal(candidate))throw Error('Isolated fixture required');
  let active=false;
  const server=createServer({requestTimeout:15000,headersTimeout:10000,maxHeaderSize:8192},async(req,res)=>{
    const reply=(status,body)=>{if(res.destroyed)return;const data=JSON.stringify(body);if(Buffer.byteLength(data)>18000000){res.writeHead(503,{'Content-Type':'application/json'});res.end('{"error":"Oversized result"}');return;}res.writeHead(status,{'Content-Type':'application/json'});res.end(data);};
    res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');res.setHeader('X-Frame-Options','SAMEORIGIN');
    const host='127.0.0.1:'+server.address()?.port,origin='http://'+host;
    if(server.address()?.address!=='127.0.0.1'||req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==host){reply(400,{error:'Invalid host'});return;}
    const path=req.url?.slice(1);
    if(req.method==='GET'&&routes.has(path)){
      try{
        let bytes=await readFile(new URL('../'+path,import.meta.url));
        if(path==='web/index.html'){
          bytes=Buffer.from(bytes.toString('utf8').replace("connect-src 'none'","connect-src 'self'").replace('<body>','<body data-mainnet-rehearsal="fixture-only">'));
          res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'self'");
        }
        res.writeHead(200,{'Content-Type':mime[path.split('.').at(-1)]});res.end(bytes);
      }catch{reply(404,{error:'Not found'});}return;
    }
    const op=/^api\/(tip|funding-window|release-window|receipt|preflight|broadcast|simulate-payment|simulate-maturity|simulate-release-status)$/.exec(path||'')?.[1];
    if(req.method!=='POST'||!op){reply(404,{error:'Not found'});return;}
    if(req.headers.origin!==origin||(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')){reply(403,{error:'Origin rejected'});return;}
    if(active){reply(429,{error:'Rehearsal busy'});return;}active=true;
    try{
      const limit=['preflight','broadcast'].includes(op)?210000:512;
      if(req.headers['content-type']!=='application/json'||req.headers['content-encoding']!==undefined||
         (req.headers['content-length']!==undefined&&(!/^\d+$/.test(req.headers['content-length'])||Number(req.headers['content-length'])>limit))){reply(400,{error:'Invalid request'});return;}
      req.setTimeout(10000,()=>req.destroy());let n=0;const chunks=[];
      for await(const chunk of req){n+=chunk.length;if(n>limit){req.destroy();return;}chunks.push(chunk);}
      let body;try{const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(op==='simulate-payment'){if(typeof simulatePayment!=='function')throw Error('Disabled');body=exactKeys(data,['address','valueSats']);validatePublicRequest('funding-window',{address:body.address});if(!Number.isSafeInteger(body.valueSats)||body.valueSats<11390||body.valueSats>100000000)throw Error('Invalid value');}else if(op==='simulate-maturity'){
        if(typeof simulateMaturity!=='function')throw Error('Disabled');
        body=exactKeys(data,['address','date']);validatePublicRequest('release-window',{address:body.address});
        if(typeof body.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(body.date))throw Error('Invalid date');
      }else if(op==='simulate-release-status'){
        if(typeof simulatedReleaseStatus!=='function')throw Error('Disabled');
        body=validatePublicRequest('receipt',data);
      }else body=validatePublicRequest(op,data);}catch{reply(400,{error:'Invalid public request'});return;}
      if(op==='simulate-payment'){reply(200,await simulatePayment(body.address,body.valueSats));return;}
      if(op==='simulate-maturity'){reply(200,await simulateMaturity(body.address,body.date));return;}
      if(op==='simulate-release-status'){reply(200,await simulatedReleaseStatus(body.txid));return;}
      const result=await candidate.execute(op,body);reply(result.status,result.body);
    }catch{reply(503,{error:'Rehearsal unavailable'});}finally{active=false;}
  });
  server.maxConnections=16;server.keepAliveTimeout=2000;return server;
}
