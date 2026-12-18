import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('entry script, QR library and stylesheet pinned by SRI; restrictive CSP and no remote entries',()=>{
  const html=read('web/index.html');
  for(const [route,file] of [['./fundraiser.css','web/fundraiser.css'],['../vendor/qrcode.min.js','vendor/qrcode.min.js'],['./fundraiser.mjs','web/fundraiser.mjs']]){
    const hash=createHash('sha384').update(readFileSync(new URL('../'+file,import.meta.url))).digest('base64');
    assert.ok(html.includes('"'+route+'" integrity="sha384-'+hash+'" crossorigin="anonymous"'));
  }
  assert.ok(html.includes("connect-src 'none'"));
  assert.ok(!html.includes('unsafe-inline')&&!html.includes('unsafe-eval'));
  assert.doesNotMatch(html,/<(?:script|link)[^>]+(?:src|href)=["']https?:/i);
});
test('reviewed application sources avoid persistence and DOM HTML injection sinks; mainnet operator not routed',()=>{
  for(const p of ['web/fundraiser.mjs','web/workflow.mjs','web/materials.mjs','web/node-client.mjs','offline/recovery-ui.js']){
    const source=read(p);
    assert.doesNotMatch(source,/\b(?:localStorage|sessionStorage|indexedDB|serviceWorker|sendBeacon)\b|\.innerHTML\s*=|document\.cookie/);
  }
  const relay=read('server/relay.mjs'),dev=read('tools/serve-development.mjs');
  for(const source of [relay,dev])assert.doesNotMatch(source,/operator-confirmed-discovery|operator-hybrid-snapshot|probe-mempool-public/);
});
