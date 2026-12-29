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

test('Retail original and separately branded Fundraiser logo are pinned; only Fundraiser is served',()=>{
  const file=new URL('../web/bc1q21-logo.png',import.meta.url);
  assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),'d8c415a2c21da09fb2b68e747136a78c942693913886d2226afa444d49864e24');
  const derived=new URL('../web/fundraiser-logo.png',import.meta.url);
  assert.equal(createHash('sha256').update(readFileSync(derived)).digest('hex'),'2ee0efdd30dc108c64d0cb69265f9413a3455681684ac81a130ecc3b75990e7b');
  const html=read('web/index.html');assert.match(html,/<img id="retailLogo" src="\.\/fundraiser-logo\.png"/);
  assert.match(html,/<h1>Fundraiser<\/h1>/);assert.match(html,/href="https:\/\/bc1q21\.com" target="_blank" rel="noopener noreferrer"/);
  for(const p of ['server/relay.mjs','tools/serve-development.mjs']){
    const source=read(p);assert.match(source,/'web\/fundraiser-logo\.png'/);assert.doesNotMatch(source,/'web\/bc1q21-logo\.png'/);assert.match(source,/png:'image\/png'/);
  }
});

test('verified-output UI and route are test-only, separate from offline, complete and production routes',()=>{
  const ui=read('web/fundraiser.mjs'),relay=read('server/relay.mjs'),html=read('web/index.html');
  assert.match(ui,/scopedRelease=mainnetRehearsal\|\|\(connected&&document\.body\.dataset\.releaseWindow==='regtest'/);
  assert.match(ui,/scopedRelease\?node\.releaseWindow\(address\):getSnapshot/);
  assert.match(ui,/acknowledgeIncompleteCoverage:\$\('coverageApprove'\)\.checked/);
  assert.match(relay,/allowTestFixtures!==true/);
  assert.match(relay,/op==='release-window'&&!scoped/);
  assert.doesNotMatch(html,/data-release-window=|data-connected=/);
  for(const p of ['offline/recovery-ui.js','tools/serve-development.mjs','web/workflow.mjs']){
    assert.doesNotMatch(read(p),/reviewCorroboratedRegtestRelease|signCorroboratedRegtestRelease|createCorroboratedRegtestWindow|release-window/);
  }
});

test('private scan-first discovery has no public, browser or mainnet entrypoint',()=>{
  for(const p of ['server/relay.mjs','tools/serve-development.mjs','tools/serve-connected-regtest.mjs','web/fundraiser.mjs','web/node-client.mjs','offline/recovery-ui.js']){
    assert.doesNotMatch(read(p),/operator-scan-first-regtest|createPrivateRegtestScanFirst|discoverBatch/);
  }
  assert.match(read('server/operator-scan-first-regtest.mjs'),/network!=='regtest'/);
});

test('mainnet rehearsal is loopback-only, not a public or offline UI route; live credential remains read-only',()=>{
  for(const path of ['server/relay.mjs','tools/serve-development.mjs','web/index.html','offline/recovery-ui.js']){
    assert.doesNotMatch(read(path),/mainnet-readonly-candidate|mainnet-workflow|reviewCorroboratedMainnet|signCorroboratedMainnet/);
  }
  assert.match(read('web/fundraiser.mjs'),/dataset\.mainnetRehearsal==='fixture-only'&&location\.protocol==='http:'&&location\.hostname==='127\.0\.0\.1'/);
  assert.doesNotMatch(read('server/mainnet-readonly-candidate.mjs'),/sendrawtransaction|testmempoolaccept|scantxoutset|createRestrictedCoreRpc/);
});
