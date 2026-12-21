// Reproducible owner live enrollment (no signing or submission).
// Exact source transformations are checked; original files remain unmodified.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const read=path=>readFileSync(join(root,path),'utf8');
const [output,...extra]=process.argv.slice(2);
if(!output||extra.length)throw Error('Usage: node tools/build-owner-live-enrollment.mjs NEW_FILE.html');
for(const line of read('vendor/SHA256SUMS').trim().split('\n')){
  const [hash,path]=line.split(/\s+/);
  if(createHash('sha256').update(readFileSync(join(root,path))).digest('hex')!==hash)throw Error('Vendor digest mismatch');
}
function once(s,from,to){if(s.split(from).length!==2)throw Error('Bundle export shape changed');return s.replace(from,to);}
const bip32=once(read('vendor/bip32.bundle.js'),'export {\n  HDKey\n};','');
const bip39=once(read('vendor/bip39.bundle.js'),'export {\n  esm_exports as bip39\n};','');
const wordlist=once(read('vendor/scure.wordlist.english.js'),'export const wordlist','const wordlist');
const plan=read('src/contract-plan.mjs').replace(/^export /gm,'');
let engine=read('src/contract-engine.mjs').replace(/^import[\s\S]*?;\n/gm,'').replace(/^export /gm,'');
if(/^\s*(?:import|export)\s/m.test(engine)||/^\s*(?:import|export)\s/m.test(plan))throw Error('Unexpected module statement');
const strip=s=>{const t=s.replace(/^import[\s\S]*?;\n/gm,'').replace(/^export /gm,'');if(/^\s*(?:import|export)\s/m.test(t))throw Error('Unexpected module statement');return t;};
const wrap=(source,names)=>'const {'+names+'}=(()=>{\n'+source+'\nreturn {'+names+'};})();';
const cut=engine.indexOf('function canonicalPublicContract(');
if(cut<0||engine.indexOf('function canonicalPublicContract(',cut+1)!==-1)throw Error('Engine extraction boundary changed');
engine=engine.slice(0,cut);
const bundle=[
  "'use strict';",
  read('vendor/btc-signer.js'),
  'const HDKey=(()=>{\n'+bip32+'\nreturn HDKey;})();',
  'const bip39=(()=>{\n'+bip39+'\nreturn esm_exports;})();',
  'const wordlist=(()=>{\n'+wordlist+'\nreturn wordlist;})();',
  wrap(plan,'DERIVATION_PATH,dateToLocktime,redeemScriptFor'),
  wrap(engine,'createContract,recoverContract,fundingAddress'),
  wrap(strip(read('src/owner-live-enrollment.mjs')),'createLiveEnrollmentSession')
].join('\n');
const script=bundle+'\n'+read('offline/owner-live-enrollment-ui.js');
const style='body{max-width:760px;margin:2rem auto;padding:0 1rem;font:16px system-ui,sans-serif;color:#22343d}label{display:block;margin:.8rem 0}input,button{font:inherit;padding:.5rem}button{margin:.4rem 0}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f1f5f7;padding:.8rem}a{color:#165d81}textarea{width:100%;font:14px monospace;padding:.5rem;box-sizing:border-box}section{border-top:1px solid #cbd5e1;margin-top:1.5rem;padding-top:.7rem}';
const digest=s=>createHash('sha256').update(s).digest('base64');
if(/<\/script/i.test(script)||/<\/style/i.test(style))throw Error('Unsafe embedded source');
const csp="default-src 'none'; script-src 'sha256-"+digest(script)+"'; style-src 'sha256-"+digest(style)+"'; connect-src 'none'; img-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'";
const body=`
<h1>bc1q21 Fundraiser — private live pilot enrollment</h1>
<p><strong>REAL mainnet addresses. Do not fund yet.</strong> This local file creates a private backup and public enrollment. It cannot sign or send a transaction. Release dates use UTC; the live reader checks actual chain time.</p>
<p>Stage: <strong id="stage">unavailable</strong></p>
<section><h2>Create and verify your backup</h2>
<label>Release date (UTC) <input id="date" type="date" disabled></label>
<button id="create" disabled>Create private pilot recovery</button>
<p><a id="backup" hidden>Save PRIVATE recovery file</a></p>
<label>Select the saved PRIVATE recovery file <input id="private" type="file" accept=".json,application/json" disabled></label>
<button id="verify" disabled>Verify saved backup</button>
<p>Never upload the private file or recovery words to ChatGPT, GitHub, the VPS, or any website.</p></section>
<section><h2>Public enrollment</h2>
<p>Funding address: <span id="funding"></span></p><p>Contract address: <span id="contract"></span></p><p>Selected release date: <span id="selectedDate"></span></p>
<label>PUBLIC ENROLLMENT (copy only into the owner SSH prompt) <textarea id="enrollment" rows="5" readonly></textarea></label>
<p>The approved reader will query only your funding address at mempool.space and blockstream.info. Both providers can observe the query. No private recovery data is sent.</p></section>
<section><h2>Verify the VPS readback</h2>
<label>Paste the OWNER_LIVE_ENROLLMENT_READBACK line <textarea id="readback" rows="5" disabled></textarea></label>
<button id="accept" disabled>Inspect matching readback</button><pre id="observation"></pre></section>
<button id="clear">Clear local session</button><p role="status" id="status">Unavailable until local initialization.</p>
<p>A matching readback is not a complete balance or independent cryptographic proof of server identity. Keep this page open for the observation; only the saved private backup will be needed for a later approved operation.</p>`;
const licenses=['scure-bip32','scure-bip39','scure-btc-signer','noble-hashes','noble-curves','scure-base','micro-packed'].map(x=>x+'\n'+read('vendor/licenses/'+x+'.txt')).join('\n');
const html='<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="'+csp+'"><title>bc1q21 private live pilot enrollment</title><style>'+style+'</style></head><body>'+body+'<script>'+script+'</script><!--\n'+licenses+'\n--></body></html>\n';
writeFileSync(output,html,{flag:'wx',mode:0o600});
console.log('Wrote standalone '+'owner live enrollment HTML'+' (SHA256 '+createHash('sha256').update(html).digest('hex')+')');
