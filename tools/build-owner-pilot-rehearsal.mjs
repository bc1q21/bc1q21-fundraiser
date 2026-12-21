// Reproducible owner-pilot fixture rehearsal. No remote dependencies.
// Exact source transformations are checked; original files remain unmodified.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const read=path=>readFileSync(join(root,path),'utf8');
const [output,...extra]=process.argv.slice(2);
if(!output||extra.length)throw Error('Usage: node tools/build-owner-pilot-rehearsal.mjs NEW_FILE.html');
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
  wrap(engine,'createContract,reconstructContract,recoverContract,fundingAddress,reviewCorroboratedMainnetInitialFunding,reviewCorroboratedMainnetRelease,signCorroboratedMainnetInitialFunding,signCorroboratedMainnetRelease'),
  wrap(strip(read('web/mainnet-workflow.mjs')),'verifyExactMainnetFundingReceipt'),
  wrap(strip(read('src/owner-pilot-handoff.mjs')),'parseOwnerPacket,newOwnerReadRequest,acceptOwnerReadResponse,prepareOwnerSignedHandoff'),
  wrap(strip(read('web/owner-pilot-session.mjs')),'createOwnerPilotSession')
].join('\n');
const script=bundle+'\n'+read('offline/owner-pilot-ui.js');
const style='body{max-width:760px;margin:2rem auto;padding:0 1rem;font:16px system-ui,sans-serif;color:#22343d}label{display:block;margin:1rem 0}input,button{font:inherit;padding:.5rem}button{margin:.4rem 0}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f1f5f7;padding:1rem}a{color:#165d81}input[type=text],textarea{width:min(100%,42rem);box-sizing:border-box}textarea{font:14px monospace;padding:.5rem}';
const digest=s=>createHash('sha256').update(s).digest('base64');
if(/<\/script/i.test(script)||/<\/style/i.test(style))throw Error('Unsafe embedded source');
const csp="default-src 'none'; script-src 'sha256-"+digest(script)+"'; style-src 'sha256-"+digest(style)+"'; connect-src 'none'; img-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'";
const body=`
<h1>bc1q21 Fundraiser — disposable owner rehearsal</h1>
<p><strong>DEVELOPMENT FIXTURE ONLY. Do not use real Bitcoin or real recovery words.</strong> Mainnet-shaped encoding, fabricated outputs only. This file has no network connection, submission approval or broadcast capability.</p>
<p>Stage: <strong id="stage">unavailable</strong></p>
<button id="tip" disabled>Request fixture chain tip</button>
<label>Simulated release date (UTC) <input id="date" type="date" max="2038-01-18" disabled></label>
<button id="create" disabled>Create disposable recovery</button>
<p><a id="backup" hidden>Save disposable private recovery file</a></p>
<label>Disposable private recovery file <input id="private" type="file" accept=".json,application/json" disabled></label>
<button id="verify" disabled>Verify saved backup</button>
<button id="release" disabled>Open disposable backup for simulated release</button>
<pre id="contract"></pre>
<label>Simulated initial contribution (sats) <input id="contribution" type="number" min="10000" step="1" disabled></label>
<label>Simulated release destination <input id="destination" type="text" maxlength="90" autocomplete="off" disabled></label>
<label>Mining fee rate (sat/vB) <input id="rate" type="number" min="1" max="1000" value="2" step="1" disabled></label>
<label>Maximum mining fee (sats) <input id="maxfee" type="number" min="1" max="1000000" value="10000" step="1" disabled></label>
<button id="review" disabled>Request public fixture review</button>
<button id="refresh" disabled>Request fresh matching review</button>
<label>Public request (copy to fixture operator only) <textarea id="request" readonly rows="5"></textarea></label>
<label>Matching public fixture response file <input id="response" type="file" accept=".json,application/json" disabled></label>
<button id="accept" disabled>Accept matching response</button>
<button id="cancel" disabled>Cancel pending request</button>
<pre id="reviewData"></pre>
<label><input id="approve" type="checkbox" disabled> I reviewed the exact simulated inputs, destination and fees.</label>
<label><input id="coverage" type="checkbox" disabled> I understand coverage is incomplete and other outputs may exist.</label>
<button id="sign" disabled>Sign synthetic transaction locally</button>
<p><a id="packet" hidden>Save public synthetic signed request (not approval)</a></p>
<button id="receipt" disabled>Request exact simulated confirmed receipt</button>
<button id="clear">Clear session</button>
<p role="status" id="status">Unavailable until local initialization.</p>
<p>The file handoffs do not certify authenticity of the operator. No real funding, recipient poster, or real submission is authorized. Clearing removes the UI state, not downloaded files or guaranteed memory remnants.</p>`;
const licenses=['scure-bip32','scure-bip39','scure-btc-signer','noble-hashes','noble-curves','scure-base','micro-packed'].map(x=>x+'\n'+read('vendor/licenses/'+x+'.txt')).join('\n');
const html='<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="'+csp+'"><title>bc1q21 disposable owner rehearsal</title><style>'+style+'</style></head><body>'+body+'<script>'+script+'</script><!--\n'+licenses+'\n--></body></html>\n';
writeFileSync(output,html,{flag:'wx',mode:0o600});
console.log('Wrote standalone '+'owner-pilot fixture rehearsal HTML'+' (SHA256 '+createHash('sha256').update(html).digest('hex')+')');
