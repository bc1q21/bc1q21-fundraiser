import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {MAX_DATE} from '../src/contract-plan.mjs';
test('Fundraiser approval screen uses the saved disclaimer PDF and complete text; no new routes or persisted acceptance',async()=>{
  const html=await readFile(new URL('../web/public-fundraiser.html',import.meta.url),'utf8');
  const pdf=await readFile(new URL('../docs/bc1q21_Fundraiser_Liability_Disclaimer.pdf',import.meta.url));
  const text=await readFile(new URL('../docs/fundraiser-liability-disclaimer.md',import.meta.url),'utf8');
  const inline=html.match(/id="fundraiserDisclaimerDownload" href="data:application\/pdf;base64,([A-Za-z0-9+/=]+)"/);
  assert.ok(inline);assert.deepEqual(Buffer.from(inline[1],'base64'),pdf);
  const region=html.match(/class="fundraiser-disclaimer-document"[\s\S]*?<\/div>/)[0];
  for(const line of text.split('\n').filter(x=>x&&!x.startsWith('#')&&!x.startsWith('Version:')&&!x.startsWith('I confirm'))){
    assert.ok(region.includes(line.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')),line);
  }
  assert.match(html,/<section id="creation" hidden inert>/);
  assert.match(html,/id="fundraiserDisclaimerAccepted" autocomplete="off" disabled/);
  assert.match(html,/id="fundraiserDisclaimerContinue" type="button" class="btn-primary" disabled/);
  const ui=await readFile(new URL('../web/owner-web-payment-ui.mjs',import.meta.url),'utf8');
  assert.doesNotMatch(ui,/localStorage|sessionStorage/);
});

test('Disclaimer names the actual Fundraiser release-date limit',async()=>{
  const html=await readFile(new URL('../web/public-fundraiser.html',import.meta.url),'utf8');
  const date=new Intl.DateTimeFormat('en-US',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(MAX_DATE+'T00:00:00Z'));
  assert.ok(html.includes('release dates up to and including '+date+' (00:00 UTC)'));
  assert.ok(html.includes('max="'+MAX_DATE+'"'));
});
