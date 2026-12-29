// Local connected-development relay; no production mode or arbitrary RPC.
// Only public chain data and already-signed transactions cross this boundary.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createCoreDiscovery,preflightSignedTransaction} from '../src/core-discovery.mjs';
import {isRegtestReleaseAdmission} from './regtest-release-admission.mjs';
import {isProductionCandidateRegtest} from './production-candidate-regtest.mjs';
import {isRoleSeparatedRegtest} from './production-submission-regtest.mjs';
import {validatePublicRequest} from './public-request.mjs';
export {exactKeys,validatePublicRequest} from './public-request.mjs';
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const routes=new Set(['web/index.html','web/fundraiser-logo.png','web/fundraiser.css','web/fundraiser.mjs','web/materials.mjs','web/workflow.mjs','web/node-client.mjs',
  'src/contract-engine.mjs','src/contract-plan.mjs','src/mainnet-policy.mjs','vendor/qrcode.min.js','vendor/btc-signer.js','vendor/bip32.bundle.js',
  'vendor/bip39.bundle.js','vendor/scure.wordlist.english.js']);
const fixtureRoutes=new Set(['tests/fundraiser-connected.html','tests/fundraiser-connected.mjs']);
const mime={html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',png:'image/png'};
const MAX_REQUEST=210000,MAX_RESPONSE=128000000,MAX_WINDOW_RESPONSE=18000000;
const CSP="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'self'";
const fail=()=>{throw Error('Invalid request');};
async function requireRegtest(rpc){
  const b=await rpc('getblockchaininfo');
  if(b?.chain!=='regtest'||b.initialblockdownload!==false||!Number.isSafeInteger(b.blocks)||b.blocks<0||
    b.headers!==b.blocks||!Number.isSafeInteger(b.mediantime)||b.mediantime<500000000||
    !/^[0-9a-f]{64}$/.test(b.bestblockhash||''))throw Error('Unsynchronized or non-regtest node');
  return {network:'regtest',hash:b.bestblockhash,medianTimePast:b.mediantime,height:b.blocks};
}
// Preflight and broadcast are separate. Re-check accepted bytes, exact fee
// and network on the same node immediately before explicit submission.
export async function executePublic({rpc,discovery,testReleaseDiscovery,op,data}){
  validatePublicRequest(op,data);
  const tip=await requireRegtest(rpc);
  if(op==='tip')return tip;
  if(op==='release-window'){
    if(typeof testReleaseDiscovery?.discover!=='function')throw Error('Test-only release window unavailable');
    const snap=await testReleaseDiscovery.discover(data.address);
    if(snap?.network!=='regtest'||snap.fresh!==true||snap.complete!==false||snap.confirmedComplete!==undefined||
      snap.coverage!=='verified-known-outputs'||snap.completenessSource!=='external-index-unverified'||
      snap.coreVerifiedReturnedOutputs!==true||snap.publicIndexAgreement!==true||
      snap.address!==data.address||!Array.isArray(snap.utxos)||snap.utxos.length>100)
      throw Error('Invalid scoped discovery');
    return snap;
  }
  if(op==='snapshot'){
    const snap=await discovery.discover(data.address);
    if(snap.network!=='regtest'||snap.fresh!==true||snap.complete!==true||snap.coverage==='verified-known-outputs'||snap.completenessSource==='external-index-unverified')throw Error('Incomplete discovery');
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
async function readJson(req,maxBytes=MAX_REQUEST){
  if(req.headers['content-type']!=='application/json'||req.headers['content-encoding']!==undefined)fail();
  if(req.headers['content-length']!==undefined&&(!/^\d+$/.test(req.headers['content-length'])||Number(req.headers['content-length'])>maxBytes))fail();
  const chunks=[];let n=0;
  for await(const chunk of req){n+=chunk.length;if(n>maxBytes){req.destroy();fail();}chunks.push(chunk);}
  if(!n)fail();
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export function createRegtestRelay({rpc,allowTestFixtures=false,minIntervalMs=100,testDiscovery,testReleaseDiscovery,testReleaseAdmission,testProductionCandidate,testMountOrigin,testRoleSeparatedCandidate}){
  const separated=testRoleSeparatedCandidate!==undefined;
  if(separated&&(allowTestFixtures!==true||!testMountOrigin||rpc!==undefined||testDiscovery||testReleaseDiscovery||
    testReleaseAdmission||testProductionCandidate||!isRoleSeparatedRegtest(testRoleSeparatedCandidate)))
    throw Error('Mounted role-separated regtest required');
  if(!separated&&typeof rpc!=='function')throw Error('Regtest RPC required');
  if(testDiscovery!==undefined&&(!allowTestFixtures||typeof testDiscovery?.discover!=='function'))throw Error('Test-only discovery configuration required');
  if(testReleaseDiscovery!==undefined&&(allowTestFixtures!==true||typeof testReleaseDiscovery?.discover!=='function'))
    throw Error('Test-only release discovery configuration required');
  if(testReleaseAdmission!==undefined&&(allowTestFixtures!==true||!testReleaseDiscovery||!isRegtestReleaseAdmission(testReleaseAdmission)))
    throw Error('Test-only shared regtest admission required');
  if(testProductionCandidate!==undefined&&(allowTestFixtures!==true||testDiscovery||testReleaseDiscovery||testReleaseAdmission||!isProductionCandidateRegtest(testProductionCandidate)))
    throw Error('Test-only bounded candidate required');
  const candidateService=testRoleSeparatedCandidate??testProductionCandidate;
  const candidate=Boolean(candidateService),scoped=Boolean(testReleaseDiscovery)||candidate;
  // Explicit private reverse-proxy rehearsal only. No production origin,
  // forwarded-host trust or automatic exposure outside the loopback.
  if(testMountOrigin!==undefined&&(!candidate||allowTestFixtures!==true||
    typeof testMountOrigin!=='string'||!/^http:\/\/127\.0\.0\.1:[1-9][0-9]{3,4}$/.test(testMountOrigin)||
    Number(testMountOrigin.split(':').at(-1))>65535))throw Error('Isolated mounted rehearsal required');
  const mount=testMountOrigin?'/fundraiser/':'/';
  const discovery=separated?null:(testDiscovery??createCoreDiscovery({rpc,network:'regtest',maxUtxos:10000,maxMempoolTransactions:5000}));
  let active=false,last=0;
  const server=createServer({requestTimeout:15000,headersTimeout:10000,maxHeaderSize:8192},async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('Pragma','no-cache');res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
    res.setHeader('X-Frame-Options',allowTestFixtures?'SAMEORIGIN':'DENY');
    const origin=testMountOrigin??('http://127.0.0.1:'+server.address()?.port);
    const reply=(code,body,maxBytes=MAX_RESPONSE)=>{const s=JSON.stringify(body);if(Buffer.byteLength(s)>maxBytes){res.writeHead(503,{'Content-Type':'application/json'});res.end('{"error":"Snapshot exceeds limit"}');return;}res.writeHead(code,{'Content-Type':'application/json'});res.end(s);};
    if(server.address()?.address!=='127.0.0.1'||req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==origin.slice(7)){reply(400,{error:'Invalid host'});return;}
    if(!req.url?.startsWith(mount)){reply(404,{error:'Not found'});return;}
    if(testMountOrigin&&req.url===mount&&req.method==='GET'){res.writeHead(302,{Location:mount+'web/index.html'});res.end();return;}
    const path=req.url===mount?'web/index.html':req.url.slice(mount.length);
    if(req.method==='GET'&&(routes.has(path)||(allowTestFixtures&&fixtureRoutes.has(path)))){
      try{
        let b=await readFile(join(root,path));
        if(path==='web/index.html'){
          b=Buffer.from(b.toString('utf8').replace("connect-src 'none'","connect-src 'self'").replace('<body>',candidate?'<body data-connected="regtest" data-release-window="regtest" data-production-candidate="regtest">':scoped?'<body data-connected="regtest" data-release-window="regtest">':'<body data-connected="regtest">'));
          res.setHeader('Content-Security-Policy',allowTestFixtures?CSP:CSP.replace("frame-ancestors 'self'","frame-ancestors 'none'"));
        }
        res.setHeader('Content-Type',mime[path.split('.').at(-1)]);res.end(b);
      }catch{res.writeHead(404);res.end();}return;
    }
    const op=/^api\/(tip|snapshot|release-window|funding-window|receipt|preflight|broadcast)$/.exec(path||'')?.[1];
    if(req.method!=='POST'||!op||(op==='release-window'&&!scoped)||(!candidate&&['funding-window','receipt'].includes(op))||(candidate&&op==='snapshot')){reply(404,{error:'Not found'});return;}
    if(req.headers.origin!==origin||req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'){reply(403,{error:'Origin rejected'});return;}
    if(active||Date.now()-last<minIntervalMs){reply(429,{error:'Node busy; retry'});return;}
    active=true;let releaseAdmission;
    try{
      req.setTimeout(10000,()=>req.destroy());
      let body;
      try{body=validatePublicRequest(op,await readJson(req,['release-window','funding-window','receipt','tip'].includes(op)?512:MAX_REQUEST));}catch{if(!res.destroyed)reply(400,{error:'Invalid public request'});return;}
      if(candidate){
        const result=await candidateService.execute(op,body);
        if(!res.destroyed)reply(result.status,result.body,['release-window','funding-window'].includes(op)?MAX_WINDOW_RESPONSE:65536);
        return;
      }
      if(op==='release-window'&&testReleaseAdmission){
        try{releaseAdmission=testReleaseAdmission.tryAcquire();}
        catch{reply(503,{error:'Release admission unavailable; retry later'});return;}
        if(!releaseAdmission){reply(429,{error:'Release verification busy; retry later'});return;}
      }
      try{reply(200,await executePublic({rpc,discovery,testReleaseDiscovery,op,data:body}),op==='release-window'?MAX_WINDOW_RESPONSE:MAX_RESPONSE);}
      catch{if(!res.destroyed)reply(503,{error:'Node data unavailable or transaction state uncertain; refresh before retrying'});}
    }catch{if(!res.destroyed&&!res.headersSent)reply(503,{error:'Candidate unavailable'});}
    finally{releaseAdmission?.();active=false;last=Date.now();}
  });
  server.maxConnections=16;server.keepAliveTimeout=2000;
  return server;
}
