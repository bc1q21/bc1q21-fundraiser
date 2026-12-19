// Reproducible single-file offline recovery tool. No remote dependencies.
// Exact source transformations are checked; original files remain unmodified.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const read=path=>readFileSync(join(root,path),'utf8');
const [output,mode,...extra]=process.argv.slice(2);
if(!output||extra.length||(mode&&!['--smoke','--ui-smoke'].includes(mode)))throw Error('Usage: node tools/build-offline-recovery.mjs NEW_FILE.html [--smoke|--ui-smoke]');
for(const line of read('vendor/SHA256SUMS').trim().split('\n')){
  const [hash,path]=line.split(/\s+/);
  if(createHash('sha256').update(readFileSync(join(root,path))).digest('hex')!==hash)throw Error('Vendor digest mismatch');
}
function once(s,from,to){if(s.split(from).length!==2)throw Error('Bundle export shape changed');return s.replace(from,to);}
const bip32=once(read('vendor/bip32.bundle.js'),'export {\n  HDKey\n};','');
const bip39=once(read('vendor/bip39.bundle.js'),'export {\n  esm_exports as bip39\n};','');
const wordlist=once(read('vendor/scure.wordlist.english.js'),'export const wordlist','const wordlist');
const plan=read('src/contract-plan.mjs').replace(/^export /gm,'');
let engine=read('src/contract-engine.mjs').split('// Mainnet-shaped candidate:')[0].replace(/^import[\s\S]*?;\n/gm,'').replace(/^export /gm,'');
if(/^\s*(?:import|export)\s/m.test(engine)||/^\s*(?:import|export)\s/m.test(plan))throw Error('Unexpected module statement');
const bundle=[
  "'use strict';",
  read('vendor/btc-signer.js'),
  'const HDKey=(()=>{\n'+bip32+'\nreturn HDKey;})();',
  'const bip39=(()=>{\n'+bip39+'\nreturn esm_exports;})();',
  'const wordlist=(()=>{\n'+wordlist+'\nreturn wordlist;})();',
  'const {DERIVATION_PATH,dateToLocktime,redeemScriptFor,planRelease,creationTerms,INPUT_SEQUENCE}=(()=>{\n'+plan+
    '\nreturn {DERIVATION_PATH,dateToLocktime,redeemScriptFor,planRelease,creationTerms,INPUT_SEQUENCE};})();',
  'const recoveryEngine=(()=>{\n'+engine+'\nreturn {createContract,reconstructContract,recoverContract,fundingAddress,reviewRelease,signReviewedRelease,reviewFundingChange,signReviewedFundingChange};})();'
].join('\n');
const smoke=mode==='--smoke',uiSmoke=mode==='--ui-smoke';
const exercise=`(()=>{
  const el=document.getElementById('status');
  try{
    const e=recoveryEngine,b=globalThis.btcSigner;
    const {contract,recovery}=e.createContract({date:'2030-01-01',network:'regtest',medianTimePast:1800000000,nowMs:1800000000000});
    const restored=e.recoverContract(JSON.parse(JSON.stringify(recovery)));
    if(restored.address!==contract.address)throw Error('Restore mismatch');
    const destination=b.p2wpkh(b.hex.decode(contract.publicKey),{...b.TEST_NETWORK,bech32:'bcrt'}).address;
    const tx=new b.Transaction();tx.addInput({txid:new Uint8Array(32).fill(7),index:0});tx.addOutput({script:b.hex.decode(contract.scriptPubKey),amount:20000n});
    const snapshot={network:'regtest',fresh:true,complete:true,tip:{hash:'11'.repeat(32),medianTimePast:contract.locktime+1},utxos:[{txid:tx.id,vout:0,value:20000,confirmed:true,unspent:true,rawHex:tx.hex}]};
    const approvedReview=e.reviewRelease({contract:restored,snapshot,destination,feeRate:2,maxTotalFeeSats:5000});
    const signed=e.signReviewedRelease({recovery:JSON.parse(JSON.stringify(recovery)),snapshot,approvedReview});
    if(signed.inputSats!==20000||signed.outputSats+signed.feeSats!==20000)throw Error('Accounting mismatch');
    el.textContent='PASS: standalone offline recovery bundle signed synthetic deposit';
  }catch(_){el.textContent='FAIL: standalone recovery';}
})();`;
const uiExercise=`(async()=>{
  const el=id=>document.getElementById(id),out=el('smoke-result');
  const wait=async test=>{for(let i=0;i<100;i++){if(test())return;await new Promise(r=>setTimeout(r,50));}throw Error('UI timeout');};
  const select=(id,data)=>{
    const dt=new DataTransfer();dt.items.add(new File([JSON.stringify(data)],id+'.json',{type:'application/json'}));
    el(id).files=dt.files;el(id).dispatchEvent(new Event('change'));
  };
  try{
    const e=recoveryEngine,b=globalThis.btcSigner;
    const {contract,recovery}=e.createContract({date:'2030-01-01',network:'regtest',medianTimePast:1800000000,nowMs:1800000000000});
    const destination=b.p2wpkh(b.hex.decode(contract.publicKey),{...b.TEST_NETWORK,bech32:'bcrt'}).address;
    const tx=new b.Transaction();tx.addInput({txid:new Uint8Array(32).fill(8),index:0});tx.addOutput({script:b.hex.decode(contract.scriptPubKey),amount:20000n});
    const snapshot={network:'regtest',address:contract.address,chainHeight:100,fresh:true,complete:false,confirmedComplete:true,coverage:'confirmed-only',completenessSource:'operator-core-confirmed-scan',pendingCoverage:'not-checked',tip:{hash:'11'.repeat(32),medianTimePast:contract.locktime+1},utxos:[{txid:tx.id,vout:0,value:20000,confirmed:true,confirmations:1,coinbase:false,unspent:true,rawHex:tx.hex}]};
    select('private',recovery);el('load').click();await wait(()=>el('status').textContent.startsWith('Recovery package verified'));
    el('paperWords').value=recovery.words;el('paperDate').value=contract.date;el('paperNetwork').value='regtest';el('paperAddress').value='wrong';
    el('loadPaper').click();if(!el('status').textContent.startsWith('Recovery words')||el('paperWords').value)throw Error('Wrong paper address not rejected');
    el('paperWords').value=recovery.words;el('paperDate').value=contract.date;el('paperNetwork').value='regtest';el('paperAddress').value=contract.address;el('loadPaper').click();
    if(!el('status').textContent.startsWith('Recovery package verified')||el('paperWords').value)throw Error('Paper recovery failed');
    el('destination').value=destination;el('destination').dispatchEvent(new Event('input'));
    select('snapshot',snapshot);el('reviewButton').click();await wait(()=>el('status').textContent.startsWith('Review destination'));
    if(!el('sign').disabled||!el('review').textContent.includes('Unconfirmed balance unknown'))throw Error('Approval/scope disclosure not enforced');
    select('refreshed',snapshot);el('approve').checked=true;el('approve').dispatchEvent(new Event('change'));
    if(el('sign').disabled)throw Error('Approval did not enable signing');
    el('sign').click();await wait(()=>el('status').textContent.startsWith('Signed locally'));
    if(el('download').hidden||!el('download').href.startsWith('blob:')||el('private').files.length||
       el('review').textContent.includes(recovery.words))throw Error('Offline export failure');
    el('clear').click();
    if(!el('download').hidden||el('download').hasAttribute('href')||el('review').textContent)throw Error('Session clear failed');
    select('private',recovery);el('load').click();await wait(()=>el('status').textContent.startsWith('Recovery package verified'));
    el('purpose').value='change';el('purpose').dispatchEvent(new Event('change'));
    const funding=e.fundingAddress(recovery),net={...b.TEST_NETWORK,bech32:'bcrt'};
    if(!el('contract').textContent.includes('Selected for recovery: '+funding+' (not time-locked)')||el('snapshot').files.length||el('destination').value||!el('sign').disabled)throw Error('Recovery mode did not reset');
    const parent=new b.Transaction();parent.addInput({txid:new Uint8Array(32).fill(9),index:0});parent.addOutput({script:b.OutScript.encode(b.Address(net).decode(funding)),amount:25000n});
    const change={...snapshot,address:funding,tip:{...snapshot.tip,medianTimePast:contract.locktime-1},utxos:[{txid:parent.id,vout:0,value:25000,confirmed:true,confirmations:1,coinbase:false,unspent:true,rawHex:parent.hex}]};
    el('destination').value=destination;el('destination').dispatchEvent(new Event('input'));
    select('snapshot',snapshot);el('reviewButton').click();await wait(()=>el('status').textContent.startsWith('Unable to review'));
    if(!el('sign').disabled)throw Error('Unrelated contract snapshot accepted by change mode');
    select('snapshot',change);el('reviewButton').click();await wait(()=>el('status').textContent.startsWith('Review destination'));
    if(!el('review').textContent.includes('"bc1q21FeeSats": 0')||!el('sign').disabled)throw Error('Change review mismatch');
    select('refreshed',change);el('approve').checked=true;el('approve').dispatchEvent(new Event('change'));el('sign').click();
    await wait(()=>el('status').textContent.startsWith('Signed locally'));
    if(el('download').download!=='fundraiser-signed-funding-change.json'||!el('review').textContent.includes('"setupFeeSats": 0')||el('review').textContent.includes(recovery.words))throw Error('Change export mismatch');
    el('clear').click();if(el('purpose').value!=='contract'||!el('download').hidden||el('contract').textContent)throw Error('Change cleanup failed');
    out.textContent='PASS: standalone offline recovery UI validated, reviewed, signed, and cleared synthetic session';
  }catch(e){out.textContent='FAIL: standalone offline recovery UI '+e.message;}
})();`;
const script=bundle+'\n'+(smoke?exercise:read('offline/recovery-ui.js')+(uiSmoke?'\n'+uiExercise:''));

const style='body{max-width:760px;margin:2rem auto;padding:0 1rem;font:16px system-ui,sans-serif;color:#22343d}label{display:block;margin:1rem 0}input,button{font:inherit;padding:.5rem}button{margin:.4rem 0}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f1f5f7;padding:1rem}a{color:#165d81}input[type=text]{width:min(100%,42rem);box-sizing:border-box}';
const digest=s=>createHash('sha256').update(s).digest('base64');
if(/<\/script/i.test(script)||/<\/style/i.test(style))throw Error('Unsafe embedded source');
const csp="default-src 'none'; script-src 'sha256-"+digest(script)+"'; style-src 'sha256-"+digest(style)+"'; connect-src 'none'; img-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'";
const body=smoke?'<h1>TEST ONLY — standalone recovery</h1><pre id="status">PENDING</pre>':(uiSmoke?'<h1>TEST ONLY — offline UI</h1><pre id="smoke-result">PENDING</pre>':'')+`
<h1>bc1q21 Fundraiser — independent recovery</h1>
<p>Open this file offline. No account or bc1q21 service is required. Only use a verified copy. Your recovery file remains private. This tool does not broadcast transactions.</p>
<label>Private recovery JSON <input id="private" type="file" accept=".json,application/json"></label>
<button id="load" type="button">Verify private recovery package</button>
<details><summary>Recover using the original 12 words instead</summary><p>Enter the exact UTC date, network and original public contract address from your paper backup or public poster. Never enter words in a web-hosted preview.</p>
<label>12 recovery words (private) <input id="paperWords" type="password" maxlength="256" autocomplete="off" spellcheck="false"></label>
<label>Original release date (UTC) <input id="paperDate" type="date" max="2038-01-18" autocomplete="off"></label>
<label>Network <select id="paperNetwork"><option value="">Choose the original network</option><option value="mainnet">Bitcoin mainnet</option><option value="regtest">Regtest only</option></select></label>
<label>Original public contract address <input id="paperAddress" type="text" maxlength="90" autocomplete="off" spellcheck="false"></label>
<button id="loadPaper" type="button">Verify words and contract</button></details>
<label>What do you want to recover? <select id="purpose"><option value="contract">Time-locked fundraiser deposits (after maturity)</option><option value="change">Unused temporary funding balance (before or after maturity)</option></select></label>
<p>Temporary funding funds are not the donations. They are controlled by a different key derived from the original recovery words and can be spent without waiting for the release date. Recover any excess intended for the organizer before handing recovery information to another person. No additional bc1q21 fee; mining fees apply. Never send donors to the temporary address.</p>
<pre id="contract"></pre>
<label>Public snapshot from your own Bitcoin node <input id="snapshot" type="file" accept=".json,application/json"></label>
<label>Recipient address (native SegWit, same network) <input id="destination" type="text" spellcheck="false" autocomplete="off"></label>
<label>Mining fee rate (sat/vB) <input id="rate" type="number" min="1" max="1000" step="1" value="2"></label>
<label>Maximum total mining fee (sats) <input id="maxfee" type="number" min="1" step="1" value="10000"></label>
<button id="reviewButton" type="button">Review selected address</button>
<pre id="review"></pre>
<label>Refreshed public snapshot <input id="refreshed" type="file" accept=".json,application/json"></label>
<label><input id="approve" type="checkbox"> I verified the first batch, destination and mining fee. If only confirmed outputs were checked, I understand unconfirmed contributions may remain. I refreshed the snapshot; node preflight is required before broadcast.</label>
<button id="sign" type="button" disabled>Sign first reviewed batch locally</button>
<p><a id="download" hidden>Save signed transaction JSON</a></p>
<button id="clear" type="button">Clear session</button>
<p role="status" id="status">Load your private recovery file.</p>
<p>Do not share the private file. Imported snapshots are not proof of current blockchain state unless obtained from a trusted node. A confirmed-only operator snapshot excludes all unconfirmed contributions. Return after they confirm. The signed transaction is public data, can be broadcast by anyone, and contains no recovery words. Keep your original backup for future claims.</p>`;
const licenses=['scure-bip32','scure-bip39','scure-btc-signer','noble-hashes','noble-curves','scure-base','micro-packed'].map(x=>x+'\n'+read('vendor/licenses/'+x+'.txt')).join('\n');
const html='<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="'+csp+'"><title>bc1q21 independent recovery</title><style>'+style+'</style></head><body>'+body+'<script>'+script+'</script><!--\n'+licenses+'\n--></body></html>\n';
writeFileSync(output,html,{flag:'wx',mode:0o600});
console.log('Wrote standalone '+(smoke||uiSmoke?'synthetic smoke fixture':'offline recovery HTML')+' (SHA256 '+createHash('sha256').update(html).digest('hex')+')');
