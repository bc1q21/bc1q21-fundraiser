// Local connected-development relay; no production mode or arbitrary RPC.
// Only public chain data and already-signed transactions cross this boundary.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createCoreDiscovery,preflightSignedTransaction} from '../src/core-discovery.mjs';
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const routes=new Set(['web/index.html','web/bc1q21-logo.png','web/fundraiser.css','web/fundraiser.mjs','web/materials.mjs','web/workflow.mjs','web/node-client.mjs',
  'src/contract-engine.mjs','src/contract-plan.mjs','vendor/qrcode.min.js','vendor/btc-signer.js','vendor/bip32.bundle.js',
  'vendor/bip39.bundle.js','vendor/scure.wordlist.english.js']);
const fixtureRoutes=new Set(['tests/fundraiser-connected.html','tests/fundraiser-connected.mjs']);
const mime={html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',png:'image/png'};
const MAX_REQUEST=210000,MAX_RESPONSE=128000000,MAX_FEE_SATS=1000000;
const CSP="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'self'";
const fail=()=>{throw Error('Invalid request');};
export function exactKeys(value,keys){
  if(!value||Object.getPrototypeOf(value)!==Object.prototype||Object.keys(value).length!==keys.length||
    !keys.every(key=>Object.hasOwn(value,key)))fail();
  return value;
}
export function validatePublicRequest(op,data){
  if(op==='snapshot'){
    exactKeys(data,['address']);if(typeof data.address!=='string'||!/^[0-9A-Za-z]{14,90}$/.test(data.address))fail();
  }else if(op==='tip'){exactKeys(data,[]);}
  else if(op==='preflight'||op==='broadcast'){
    exactKeys(data,op==='broadcast'?['hex','txid','feeSats','approved']:['hex','txid','feeSats']);
    if(typeof data.hex!=='string'||data.hex.length>200000||!/^(?:[0-9a-f]{2})+$/.test(data.hex)||
      typeof data.txid!=='string'||!/^[0-9a-f]{64}$/.test(data.txid)||!Number.isSafeInteger(data.feeSats)||
      data.feeSats<=0||data.feeSats>MAX_FEE_SATS||(op==='broadcast'&&data.approved!==true))fail();
  }else fail();
  return data;
}
async function requireRegtest(rpc){
  const b=await rpc('getblockchaininfo');
  if(b?.chain!=='regtest'||b.initialblockdownload!==false||!Number.isSafeInteger(b.blocks)||b.blocks<0||
    b.headers!==b.blocks||!Number.isSafeInteger(b.mediantime)||b.mediantime<500000000||
    !/^[0-9a-f]{64}$/.test(b.bestblockhash||''))throw Error('Unsynchronized or non-regtest node');
  return {network:'regtest',hash:b.bestblockhash,medianTimePast:b.mediantime,height:b.blocks};
}
// Preflight and broadcast are separate. Re-check accepted bytes, exact fee
// and network on the same node immediately before explicit submission.
export async function executePublic({rpc,discovery,op,data}){
  validatePublicRequest(op,data);
  const tip=await requireRegtest(rpc);
  if(op==='tip')return tip;
  if(op==='snapshot'){
    const snap=await discovery.discover(data.address);
    if(snap.network!=='regtest'||snap.fresh!==true||snap.complete!==true)throw Error('Incomplete discovery');
    return snap;
  }
  const accept=await preflightSignedTransaction({rpc,network:'regtest',hex:data.hex,expectedTxid:data.txid});
  if(!accept.allowed)return {allowed:false,txid:data.txid};
  if(accept.feeSats!==data.feeSats)throw Error('Approved fee differs');
  if(op==='preflight')return {allowed:true,txid:data.txid,feeSats:accept.feeSats};
  await requireRegtest(rpc);
  // Core checks consensus/policy again on submission. Conservative 1,000
  // sat/vB maximum and zero burn allowance; never set maxfeerate to zero.
  const txid=await rpc('sendrawtransaction',data.hex,0.01,0);
  if(txid!==data.txid)throw Error('Node returned unexpected transaction ID');
  return {accepted:true,txid};
}
async function readJson(req){
  if(req.headers['content-type']!=='application/json'||req.headers['content-encoding']!==undefined)fail();
  if(req.headers['content-length']!==undefined&&(!/^\d+$/.test(req.headers['content-length'])||Number(req.headers['content-length'])>MAX_REQUEST))fail();
  const chunks=[];let n=0;
  for await(const chunk of req){n+=chunk.length;if(n>MAX_REQUEST){req.destroy();fail();}chunks.push(chunk);}
  if(!n)fail();
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export function createRegtestRelay({rpc,allowTestFixtures=false,minIntervalMs=100,testDiscovery}){
  if(typeof rpc!=='function')throw Error('Regtest RPC required');
  if(testDiscovery!==undefined&&(!allowTestFixtures||typeof testDiscovery?.discover!=='function'))throw Error('Test-only discovery configuration required');
  const discovery=testDiscovery??createCoreDiscovery({rpc,network:'regtest',maxUtxos:10000,maxMempoolTransactions:5000});
  let active=false,last=0;
  const server=createServer({requestTimeout:15000,headersTimeout:10000,maxHeaderSize:8192},async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('Pragma','no-cache');res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
    res.setHeader('X-Frame-Options',allowTestFixtures?'SAMEORIGIN':'DENY');
    const origin='http://127.0.0.1:'+server.address()?.port;
    const reply=(code,body)=>{const s=JSON.stringify(body);if(Buffer.byteLength(s)>MAX_RESPONSE){res.writeHead(503,{'Content-Type':'application/json'});res.end('{"error":"Snapshot exceeds limit"}');return;}res.writeHead(code,{'Content-Type':'application/json'});res.end(s);};
    if(req.headers.host!==origin.slice(7)){reply(400,{error:'Invalid host'});return;}
    const path=req.url==='/'?'web/index.html':req.url?.slice(1);
    if(req.method==='GET'&&(routes.has(path)||(allowTestFixtures&&fixtureRoutes.has(path)))){
      try{
        let b=await readFile(join(root,path));
        if(path==='web/index.html'){
          b=Buffer.from(b.toString('utf8').replace("connect-src 'none'","connect-src 'self'").replace('<body>','<body data-connected="regtest">'));
          res.setHeader('Content-Security-Policy',allowTestFixtures?CSP:CSP.replace("frame-ancestors 'self'","frame-ancestors 'none'"));
        }
        res.setHeader('Content-Type',mime[path.split('.').at(-1)]);res.end(b);
      }catch{res.writeHead(404);res.end();}return;
    }
    const op=/^api\/(tip|snapshot|preflight|broadcast)$/.exec(path||'')?.[1];
    if(req.method!=='POST'||!op){reply(404,{error:'Not found'});return;}
    if(req.headers.origin!==origin||req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'){reply(403,{error:'Origin rejected'});return;}
    if(active||Date.now()-last<minIntervalMs){reply(429,{error:'Node busy; retry'});return;}
    active=true;
    try{
      req.setTimeout(10000,()=>req.destroy());
      let body;
      try{body=validatePublicRequest(op,await readJson(req));}catch{if(!res.destroyed)reply(400,{error:'Invalid public request'});return;}
      try{reply(200,await executePublic({rpc,discovery,op,data:body}));}
      catch{if(!res.destroyed)reply(503,{error:'Node data unavailable or transaction state uncertain; refresh before retrying'});}
    }finally{active=false;last=Date.now();}
  });
  server.maxConnections=16;server.keepAliveTimeout=2000;
  return server;
}
