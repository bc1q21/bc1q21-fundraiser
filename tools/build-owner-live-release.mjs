// Reproducible exact-owner release signing (no submission).
// Exact source transformations are checked; original files remain unmodified.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const read=path=>readFileSync(join(root,path),'utf8');
const [output,policyFile,...extra]=process.argv.slice(2);
if(!output||!policyFile||extra.length)throw Error('Usage: node tools/build-owner-live-release.mjs NEW_FILE.html PUBLIC_POLICY.json');
const policy=JSON.parse(readFileSync(policyFile,'utf8'));
const exact=(v,keys)=>v&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
if(!exact(policy,['enrollment','enrollmentDigest','fundingTxid','fundingDigest','blockHeight','blockHash','destination','feeRate','maxTotalFeeSats'])||
   !exact(policy.enrollment,['schema','scope','network','kind','id','createdMs','date','fundingAddress','contractAddress','publicKey','redeemScript'])||
   ![policy.fundingTxid,policy.fundingDigest,policy.blockHash].every(x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x))||
   !Number.isSafeInteger(policy.blockHeight)||policy.blockHeight<1||policy.blockHeight>0xffffffff||
   !/^bc1q[a-z0-9]{38}$/.test(policy.destination)||!Number.isSafeInteger(policy.feeRate)||policy.feeRate<1||policy.feeRate>9||
   !Number.isSafeInteger(policy.maxTotalFeeSats)||policy.maxTotalFeeSats<210*policy.feeRate||policy.maxTotalFeeSats>2000||
   createHash('sha256').update(JSON.stringify(policy.enrollment)).digest('hex')!==policy.enrollmentDigest||
   !/^[\x20-\x7e]+$/.test(JSON.stringify(policy))||/[<>]/.test(JSON.stringify(policy)))throw Error('Public policy mismatch');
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
  wrap(engine,'recoverContract,fundingAddress,reviewExactOwnerMainnetRelease,signExactOwnerMainnetRelease'),
  wrap(strip(read('src/owner-live-release.mjs')),'createOwnerLiveReleaseSession'),
  'const pilotPolicy='+JSON.stringify(policy)+';'
].join('\n');
const script=bundle+'\n'+read('offline/owner-live-release-ui.js');
const style='body{max-width:760px;margin:2rem auto;padding:0 1rem;font:16px system-ui,sans-serif;color:#22343d}label{display:block;margin:.8rem 0}input,button{font:inherit;padding:.5rem}button{margin:.4rem 0}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f1f5f7;padding:.8rem}a{color:#165d81}textarea{width:100%;font:14px monospace;padding:.5rem;box-sizing:border-box}section{border-top:1px solid #cbd5e1;margin-top:1.5rem;padding-top:.7rem}';
const digest=s=>createHash('sha256').update(s).digest('base64');
if(/<\/script/i.test(script)||/<\/style/i.test(style))throw Error('Unsafe embedded source');
const csp="default-src 'none'; script-src 'sha256-"+digest(script)+"'; style-src 'sha256-"+digest(style)+"'; connect-src 'none'; img-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'";
const body=`
<h1>bc1q21 Fundraiser — private Bitcoin release</h1>
<p><strong>Real Bitcoin. Sign only, no broadcast.</strong> One confirmed 10,000-sat contract output. The release requires a current mature Bitcoin Core readback. Your original recovery file never leaves your computer.</p>
<p>Stage: <strong id="stage">unavailable</strong></p>
<section><h2>1. Verify release eligibility</h2>
<label>Paste the OWNER_LIVE_RELEASE_SNAPSHOT line <textarea id="snapshot" rows="6" disabled></textarea></label>
<button id="accept" disabled>Accept mature snapshot</button><pre id="observation"></pre></section>
<section><h2>2. Review locally, offline</h2>
<p>Turn off your internet connection before opening your original PRIVATE recovery JSON. Do not upload it anywhere.</p>
<label>Original PRIVATE recovery file <input id="private" type="file" accept=".json,application/json" disabled></label>
<button id="reviewButton" disabled>Verify recovery and review release</button><pre id="review"></pre></section>
<section><h2>3. Sign only</h2>
<label><input id="approve" type="checkbox" disabled> I approve this exact receiving address, amount and mining fee.</label>
<label><input id="coverage" type="checkbox" disabled> I understand this releases only the one verified contract output.</label>
<button id="sign" disabled>Sign locally (do not broadcast)</button>
<p><a id="packet" hidden>Save SIGNED release transaction file</a></p><pre id="summary"></pre></section>
<button id="clear">Clear local session</button><p role="status" id="status">Unavailable until local initialization.</p>
<p>Readback expires after 30 minutes for local signing only, not broadcast authority. A separate fresh Core preflight and owner approval are required before broadcast. A signed file can be broadcast by anyone who obtains it. Keep it private. This is not proof of an entire address balance or independent proof of server identity.</p>`;
const licenses=['scure-bip32','scure-bip39','scure-btc-signer','noble-hashes','noble-curves','scure-base','micro-packed'].map(x=>x+'\n'+read('vendor/licenses/'+x+'.txt')).join('\n');
const html='<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="'+csp+'"><title>bc1q21 private Bitcoin release</title><style>'+style+'</style></head><body>'+body+'<script>'+script+'</script><!--\n'+licenses+'\n--></body></html>\n';
writeFileSync(output,html,{flag:'wx',mode:0o600});
console.log('Wrote standalone '+'owner live release HTML'+' (SHA256 '+createHash('sha256').update(html).digest('hex')+')');
