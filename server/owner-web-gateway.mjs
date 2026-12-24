// Development composition only. No listen(), credentials, service entrypoint
// or submitter. The initial private gateway is deliberately read-only.
// The HTTPS edge must use an authenticated loopback-only upstream, not a public
// listener; this module independently requires owner Basic authentication.
import {createServer} from 'node:http';
import {createHash,timingSafeEqual} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {OWNER_ORIGIN,OWNER_MODE,OWNER_PAYMENT_MODE,PUBLIC_PAYMENT_MODE,PUBLIC_LIMITS} from '../src/owner-web-policy.mjs';
import {validatePublicRequest,exactKeys} from './public-request.mjs';
const HOST=new URL(OWNER_ORIGIN).host;
const READ=new Set(['tip','funding-window','release-window','receipt','fee-quote','capabilities']);
// No creation/recovery/signing application assets are served in this
// increment. The accepted customer app remains unchanged in the repo.
const files=new Map([
  ['web/index.html','web/owner-web-readiness.html'],
  ['web/fundraiser-logo.png','web/fundraiser-logo.png'],
  ['web/fundraiser.css','web/fundraiser.css'],
  ['web/owner-web-status.mjs','web/owner-web-status.mjs'],
  ['web/owner-web-client.mjs','web/owner-web-client.mjs'],
  ['src/owner-web-policy.mjs','src/owner-web-policy.mjs']
]);
const PAYMENT=new Set(['review-intent','submit-intent']);
const paymentFiles=new Map([...files,['web/index.html','web/owner-web-payment.html'],
  ...['web/owner-web-payment-ui.mjs','web/owner-web-materials.mjs','web/mainnet-workflow.mjs','web/materials.mjs',
    'src/contract-engine.mjs','src/contract-plan.mjs','src/mainnet-policy.mjs','vendor/btc-signer.js',
    'vendor/bip32.bundle.js','vendor/bip39.bundle.js','vendor/scure.wordlist.english.js','vendor/qrcode.min.js'].map(p=>[p,p])]);
paymentFiles.delete('web/owner-web-status.mjs');
const MIME={html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',png:'image/png'};
const CSP="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'";
const fail=()=>{throw Error('Owner browser gateway unavailable');};
const hash=value=>createHash('sha256').update(value,'ascii').digest();
function authDigest(header){
  // Exactly high-entropy, 64-lowercase-hex private access token.
  if(typeof header!=='string'||!/^Basic [A-Za-z0-9+/]{94}==$/.test(header))return null;
  const input=header.slice(6),decoded=Buffer.from(input,'base64');
  if(decoded.toString('base64')!==input)return null;
  const value=decoded.toString('ascii');
  if(!/^owner:[0-9a-f]{64}$/.test(value)||decoded.length!==70||!Buffer.from(value,'ascii').equals(decoded))return null;
  return hash(value.slice(6));
}
export function createOwnerWebGateway({operatorApproved=false,tokenDigest,read,feeQuote,enabled,paymentPilot=false,payments,automatic=false,publicMode=false,clock=()=>Date.now()}={}){
  if(operatorApproved!==true||typeof tokenDigest!=='string'||!(/^[0-9a-f]{64}$/).test(tokenDigest)||
    typeof read?.execute!=='function'||typeof feeQuote!=='function'||typeof enabled!=='function')fail();
  if(typeof automatic!=='boolean'||(automatic&&!paymentPilot)||(publicMode&&(!automatic||!paymentPilot)))fail();
  if(typeof paymentPilot!=='boolean'||(paymentPilot&&(typeof payments?.ready!=='function'||typeof payments?.execute!=='function'))||(!paymentPilot&&payments!==undefined))fail();
  const assets=publicMode?new Map([...paymentFiles,['web/index.html','web/public-fundraiser.html']]):paymentPilot?paymentFiles:files,mode=publicMode?PUBLIC_PAYMENT_MODE:paymentPilot?OWNER_PAYMENT_MODE:OWNER_MODE;
  const expected=Buffer.from(tokenDigest,'hex');
  let active=false,lastQuote=-Infinity,cachedQuote=null;
  const server=createServer({headersTimeout:5000,requestTimeout:10000,maxHeaderSize:8192},async(req,res)=>{
    res.setHeader('Cache-Control','no-store, private, max-age=0');
    res.setHeader('Pragma','no-cache');res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',CSP);res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Frame-Options','DENY');res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
    res.setHeader('Connection','close');
    const reply=(status,body)=>{if(res.destroyed||res.writableEnded)return;
      const data=JSON.stringify(body);if(Buffer.byteLength(data)>18000000){res.writeHead(503,{'Content-Type':'application/json'});res.end('{"error":"Unavailable"}');return;}
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(data);};
    const deny=()=>reply(403,{error:'Rejected'});
    // Production deployment must additionally verify actual socket peer/owner
    // and TLS proxy boundary. No X-Forwarded-* header is an auth credential.
    if(req.headers.host!==HOST)return deny();
    const digest=authDigest(req.headers.authorization);
    if(!digest||!timingSafeEqual(digest,expected)){
      res.setHeader('WWW-Authenticate','Basic realm="bc1q21 Fundraiser private owner", charset="UTF-8"');
      return reply(401,{error:'Owner authentication required'});
    }
    if(enabled()!==true)return reply(503,{error:'Unavailable'});
    // Only canonicalize the exact ChatGPT-added entry-page query. Never
    // normalize APIs, other asset routes or arbitrary query data.
    if(req.method==='GET'&&automatic&&req.url==='/web/index.html?utm_source=chatgpt.com'){res.writeHead(308,{'Location':'/web/index.html'});return res.end();}
    const path=req.url?.slice(1);
    if(req.method==='GET'&&assets.has(path)){
      // The read-only staging document has no private-word input, fundable
      // QR, signing library or simulation controls.
      if(req.headers['sec-fetch-site']==='cross-site'&&path!=='web/index.html')return deny();
      try{
        const bytes=await readFile(new URL('../'+assets.get(path),import.meta.url));
        res.writeHead(200,{'Content-Type':MIME[path.split('.').at(-1)]});return res.end(bytes);
      }catch{return reply(503,{error:'Unavailable'});}
    }
    const op=/^api\/([a-z-]+)$/.exec(path||'')?.[1];
    const write=paymentPilot&&PAYMENT.has(op),max=write?(publicMode?PUBLIC_LIMITS.requestBytesMax:22000):512;
    if(req.method!=='POST'||(!READ.has(op)&&!write))return reply(404,{error:'Unavailable'});
    if(req.headers.origin!==OWNER_ORIGIN||req.headers['sec-fetch-site']!=='same-origin')return deny();
    if(req.headers['content-type']!=='application/json'||req.headers['transfer-encoding']!==undefined||
       req.headers['content-encoding']!==undefined||!/^\d{1,5}$/.test(req.headers['content-length']||'')||
       +req.headers['content-length']<2||+req.headers['content-length']>max)return reply(400,{error:'Invalid request'});
    if(active)return reply(429,{error:'Busy; retry later'});
    active=true;
    try{
      const chunks=[];let size=0;const timer=setTimeout(()=>req.destroy(),5000);
      try{for await(const c of req){size+=c.length;if(size>max){req.destroy();return;}chunks.push(c);}}
      finally{clearTimeout(timer);}
      if(size!==+req.headers['content-length'])return reply(400,{error:'Invalid request'});
      let body;try{
        body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,size)));
        if(write){const {parseOwnerIntent}=await import('./owner-web-intent.mjs');parseOwnerIntent(body,{publicMode});}
        else if(['fee-quote','capabilities'].includes(op))exactKeys(body,[]);else validatePublicRequest(op,body);
      }catch{return reply(400,{error:'Invalid request'});}
      if(enabled()!==true)return reply(503,{error:'Unavailable'});
      let result;
      if(write)result=await payments.execute(op,body);
      else if(op==='capabilities')result={status:200,body:{network:'mainnet',paymentsEnabled:paymentPilot&&await payments.ready()===true,...(automatic?{automaticPayments:true}:{}),...(publicMode?{publicPayments:true}:{})}};
      else if(op==='fee-quote'){
        const t=performance.now();
        if(publicMode&&cachedQuote&&clock()<cachedQuote.expiresMs-10000)result={status:200,body:cachedQuote};
        else{if(t-lastQuote<10000)return reply(429,{error:'Busy; retry later'});
          lastQuote=t;const q=await feeQuote();if(publicMode)cachedQuote=q;result={status:200,body:q};}
      }
      else result=await read.execute(op,body);
      // Only an explicit writer response before dispatch is safe to retry.
      // Transport loss, replay blocks and uncertain dispatch remain ambiguous.
      if(automatic&&op==='submit-intent'&&(body.kind==='release'||(publicMode&&body.kind==='funding'))&&enabled()===true&&result?.status===503&&result.body?.network==='mainnet'&&result.body.outcome==='not-submitted')
        return reply(409,{mode,data:{network:'mainnet',outcome:'not-submitted',txid:body.txid}});
      if(write&&enabled()===true&&result?.status===403&&result.body?.outcome==='authorization-required'&&result.body.network==='mainnet')return reply(403,{mode,data:{network:'mainnet',outcome:'authorization-required'}});
      if(enabled()!==true||!result||result.status!==200||result.body?.network!=='mainnet'||
        Object.hasOwn(result.body,'rehearsal'))return reply(503,{error:'Unavailable'});
      reply(200,{mode,data:result.body});
    }catch{return reply(503,{error:'Unavailable'});}
    finally{active=false;}
  });
  server.maxConnections=8;server.maxRequestsPerSocket=1;
  server.on('clientError',(_e,s)=>s.destroy());server.on('connect',(_r,s)=>s.destroy());
  server.on('upgrade',(_r,s)=>s.destroy());
  server.on('checkContinue',(_r,res)=>{res.writeHead(400);res.end();});
  server.on('checkExpectation',(_r,res)=>{res.writeHead(400);res.end();});
  return server;
}
