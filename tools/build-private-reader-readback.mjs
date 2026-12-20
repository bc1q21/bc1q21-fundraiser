// Build a single offline review page: no external code or network.
// Not the real-value pilot/signing interface.
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const out=process.argv[2];
if(!out||process.argv.length!==3)throw Error('Specify one new output path');
const source=await readFile(new URL('../web/private-reader-readback.mjs',import.meta.url),'utf8');
const script=source.replace(/^export /gm,'')+'\ninstallReaderReadback(document);\n';
const css=':root{color-scheme:light dark;font:17px system-ui,sans-serif}body{max-width:760px;margin:auto;padding:24px}h1{font-size:1.6rem;margin-bottom:12px}p{line-height:1.5}textarea{box-sizing:border-box;width:100%;min-height:120px;font:14px monospace;padding:12px}button{font:inherit;padding:10px 18px;margin:12px 8px 12px 0}dl{display:grid;grid-template-columns:140px 1fr;gap:10px}dd{margin:0;overflow-wrap:anywhere}section{border:1px solid #999;border-radius:10px;padding:18px}small{display:block;line-height:1.5} [hidden]{display:none!important}@media(max-width:500px){dl{grid-template-columns:1fr}dt{font-weight:bold}}';
const hash=s=>createHash('sha256').update(s).digest('base64');
const html=`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash(script)}'; style-src 'sha256-${hash(css)}'; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'"><title>bc1q21 Fundraiser — private reader check</title><style>${css}</style></head>
<body><h1>bc1q21 Fundraiser — private reader check</h1>
<p>Offline review of the fixed public fixture only. No wallet, signing, funds or public connection. The result is not a complete Bitcoin address balance or a cryptographic proof of the VPS.</p>
<label for="proof">Paste the OWNER_PUBLIC_READBACK line from the supervised VPS observation</label>
<textarea id="proof" maxlength="2048" spellcheck="false" autocomplete="off"></textarea>
<div><button type="button" id="inspect">Inspect readback</button><button type="button" id="clear">Clear</button></div>
<p role="status" id="status"></p><section id="result" hidden><h2>Fixed public observation</h2><dl>
<dt>Chain height</dt><dd id="height"></dd><dt>Tip hash</dt><dd id="tip"></dd><dt>Median time (UTC)</dt><dd id="time"></dd>
<dt>Verified outputs</dt><dd id="outputs"></dd><dt>Observed value</dt><dd id="sats"></dd></dl>
<small>Coverage remains incomplete. This aggregate cannot be used to sign or broadcast a transaction.</small></section>
<script>${script}</script></body></html>\n`;
await writeFile(out,html,{flag:'wx',mode:0o600});
