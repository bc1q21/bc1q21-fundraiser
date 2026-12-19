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
  for(const source of [relay,dev])assert.doesNotMatch(source,/operator-confirmed-discovery|operator-hybrid-snapshot|probe-mempool-public|corroborated-discovery|probe-mainnet-positive|public-mainnet-fixture/);
});

test('official unmodified Retail logo is pinned and the only new static asset route',()=>{
  const file=new URL('../web/bc1q21-logo.png',import.meta.url);
  assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),'d8c415a2c21da09fb2b68e747136a78c942693913886d2226afa444d49864e24');
  const html=read('web/index.html');assert.match(html,/<img id="retailLogo" src="\.\/bc1q21-logo\.png"/);
  assert.match(html,/<h1>Fundraiser<\/h1>/);assert.match(html,/href="https:\/\/bc1q21\.com" target="_blank" rel="noopener noreferrer"/);
  for(const p of ['server/relay.mjs','tools/serve-development.mjs']){
    const source=read(p);assert.match(source,/'web\/bc1q21-logo\.png'/);assert.match(source,/png:'image\/png'/);
  }
});

test('provisional verified-output trial has no browser, offline or public relay entrypoint',()=>{
  for(const p of ['web/fundraiser.mjs','web/workflow.mjs','web/node-client.mjs','offline/recovery-ui.js','server/relay.mjs','tools/serve-development.mjs']){
    assert.doesNotMatch(read(p),/reviewCorroboratedRegtestRelease|signCorroboratedRegtestRelease|createCorroboratedRegtestWindow|externalWindowLimit/);
  }
});
