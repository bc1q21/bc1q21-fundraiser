// Local-only static development server. No blockchain relay or campaign
// upload endpoints, no request logging, no production deployment.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const port=Number(process.env.PORT||8765);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid local port');
const routes=new Set(['web/index.html','web/fundraiser-logo.png','web/fundraiser.css','web/fundraiser.mjs','web/materials.mjs','web/workflow.mjs','web/node-client.mjs',
  'src/contract-engine.mjs','src/contract-plan.mjs','src/mainnet-policy.mjs','vendor/qrcode.min.js','vendor/btc-signer.js','vendor/bip32.bundle.js',
  'vendor/bip39.bundle.js','vendor/scure.wordlist.english.js','tests/fundraiser-ui.html','tests/fundraiser-ui.mjs','tests/vendor/jsQR.js']);
const mime={html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',png:'image/png'};
createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('Pragma','no-cache');res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  const path=req.url==='/'?'web/index.html':req.url?.slice(1);
  if(req.method!=='GET'||!routes.has(path)){res.writeHead(404);res.end();return;}
  try{const b=await readFile(join(root,path));res.setHeader('Content-Type',mime[path.split('.').at(-1)]);res.end(b);}
  catch{res.writeHead(404);res.end();}
}).listen(port,'127.0.0.1',()=>console.log('Fundraiser dev only: http://127.0.0.1:'+port+'/web/index.html'));
