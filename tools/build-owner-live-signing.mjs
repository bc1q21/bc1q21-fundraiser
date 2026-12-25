// Reproducible owner live signing (no submission).
// Exact source transformations are checked; original files remain unmodified.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const read=path=>readFileSync(join(root,path),'utf8');
const [output,policyFile,historicalFile,...extra]=process.argv.slice(2);
if(!output||!policyFile||extra.length)throw Error('Usage: node tools/build-owner-live-signing.mjs NEW_FILE.html PUBLIC_POLICY.json [HISTORICAL_READBACK.txt]');
const policy=JSON.parse(readFileSync(policyFile,'utf8'));
const exact=(v,keys)=>v&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
if(!exact(policy,['enrollment','enrollmentDigest','txid','vout'])||!exact(policy.enrollment,['schema','scope','network','kind','id','createdMs','date','fundingAddress','contractAddress','publicKey','redeemScript'])||
   !/^[0-9a-f]{64}$/.test(policy.txid)||policy.vout!==0||
   createHash('sha256').update(JSON.stringify(policy.enrollment)).digest('hex')!==policy.enrollmentDigest||
   !/^[\x20-\x7e]+$/.test(JSON.stringify(policy))||/[<>]/.test(JSON.stringify(policy)))throw Error('Public policy mismatch');
let historicalReadback=null;
if(historicalFile){
  historicalReadback=readFileSync(historicalFile,'utf8').trim();const tag='OWNER_LIVE_SIGNING_SNAPSHOT ';
  if(historicalReadback.length>2100000||!historicalReadback.startsWith(tag)||!/^[\x20-\x7e]+$/.test(historicalReadback)||/[<>]/.test(historicalReadback))throw Error('Historical readback format');
  const x=JSON.parse(historicalReadback.slice(tag.length));
  if(x.scope!=='owner-signing-review-only'||x.kind!=='funding-review'||x.enrollmentDigest!==policy.enrollmentDigest||x.txid!==policy.txid||
     createHash('sha256').update(JSON.stringify(x.snapshot)).digest('hex')!==x.snapshotDigest||!(/^[0-9a-f]{32}:[0-9]{13}$/).test(x.request))throw Error('Historical readback policy mismatch');
}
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
const bundle=[
  "'use strict';",
  read('vendor/btc-signer.js'),
  'const HDKey=(()=>{\n'+bip32+'\nreturn HDKey;})();',
  'const bip39=(()=>{\n'+bip39+'\nreturn esm_exports;})();',
  'const wordlist=(()=>{\n'+wordlist+'\nreturn wordlist;})();',
  wrap(plan,'DERIVATION_PATH,dateToLocktime,redeemScriptFor,planRelease,creationTerms,INPUT_SEQUENCE'),
  strip(read('src/mainnet-policy.mjs')),
  wrap(engine,'recoverContract,fundingAddress,reviewCorroboratedMainnetInitialFunding,signCorroboratedMainnetInitialFunding'),
  wrap(strip(read('src/owner-pilot-handoff.mjs')),'validateOwnerReadResult'),
  wrap(strip(read('src/owner-live-signing.mjs')),'createLiveSigningSession'),
  'const pilotPolicy='+JSON.stringify(policy)+';',
  'const preloadedHistoricalReadback='+JSON.stringify(historicalReadback)+';'
].join('\n');
const script=bundle+'\n'+read('offline/owner-live-signing-ui.js');
const style='body{max-width:760px;margin:2rem auto;padding:0 1rem;font:16px system-ui,sans-serif;color:#22343d}label{display:block;margin:.8rem 0}input,button{font:inherit;padding:.5rem}button{margin:.4rem 0}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f1f5f7;padding:.8rem}a{color:#165d81}textarea{width:100%;font:14px monospace;padding:.5rem;box-sizing:border-box}section{border-top:1px solid #cbd5e1;margin-top:1.5rem;padding-top:.7rem}';
const digest=s=>createHash('sha256').update(s).digest('base64');
if(/<\/script/i.test(script)||/<\/style/i.test(style))throw Error('Unsafe embedded source');
const csp="default-src 'none'; script-src 'sha256-"+digest(script)+"'; style-src 'sha256-"+digest(style)+"'; connect-src 'none'; img-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'";
const body=`
<h1>bc1q21 Fundraiser — private live signing</h1>
<p><strong>Real Bitcoin. No broadcast.</strong> One previously verified 15,000-sat output. The contract is for 10,000 sats, setup fee 1,000, mining fee 585 and return change 3,415 sats. The saved recovery file stays on your computer.</p>
<p>Stage: <strong id="stage">unavailable</strong></p>
${historicalReadback?'<p><strong>Previously verified deposit loaded.</strong> No VPS copy is needed for offline preparation. This is historical evidence, not proof of current funds. Fresh verification and separate approval are still required before broadcast.</p>':''}
<section id="requestSection"${historicalReadback?' hidden':''}><h2>1. Request fresh VPS verification</h2>
<button id="requestButton" disabled>Create public review request</button>
<label>PUBLIC REVIEW REQUEST (copy into SSH prompt) <textarea id="request" rows="2" readonly></textarea></label>
<label>Paste the OWNER_LIVE_SIGNING_SNAPSHOT line <textarea id="snapshot" rows="6" disabled></textarea></label>
<button id="accept" disabled>Accept snapshot</button><pre id="observation"></pre></section>
<section><h2>${historicalReadback?1:2}. Review locally, offline</h2>
<p>Disconnect from the internet before opening your original PRIVATE recovery file. Do not upload the recovery to any website or the VPS.</p>
<label>Select original PRIVATE recovery file <input id="private" type="file" accept=".json,application/json" disabled></label>
<button id="reviewButton" disabled>Verify recovery and review transaction</button><pre id="review"></pre></section>
<section><h2>${historicalReadback?2:3}. Sign only</h2>
<label><input id="approve" type="checkbox" disabled> I approve the exact destination, contribution, setup fee, mining fee and change.</label>
<label><input id="coverage" type="checkbox" disabled> I understand the reader verifies the specific output, not all possible wallet funds.</label>
<button id="sign" disabled>Sign locally (do not broadcast)</button>
<p><a id="packet" hidden>Save SIGNED funding transaction file</a></p><pre id="summary"></pre></section>
<button id="clear">Clear local session</button><p role="status" id="status">Unavailable until local initialization.</p>
<p>${historicalReadback?'This historical readback is allowed for offline preparation for up to 24 hours and only before the release date. A new current verification is required before any broadcast.':'Fresh snapshots expire after five minutes.'} The readback is not independent cryptographic proof of VPS identity. A signed packet can be broadcast by anyone who obtains it; keep it private until separately authorized. No network, storage, submission or approval credential is supplied by this file.</p>`;
const licenses=['scure-bip32','scure-bip39','scure-btc-signer','noble-hashes','noble-curves','scure-base','micro-packed'].map(x=>x+'\n'+read('vendor/licenses/'+x+'.txt')).join('\n');
const html='<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="'+csp+'"><title>bc1q21 private live signing</title><style>'+style+'</style></head><body>'+body+'<script>'+script+'</script><!--\n'+licenses+'\n--></body></html>\n';
writeFileSync(output,html,{flag:'wx',mode:0o600});
console.log('Wrote standalone '+'owner live signing HTML'+' (SHA256 '+createHash('sha256').update(html).digest('hex')+')');
