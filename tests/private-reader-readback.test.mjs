import test from 'node:test';
import assert from 'node:assert/strict';
import {parseReaderReadback} from '../web/private-reader-readback.mjs';
const proof={schema:1,purpose:'bc1q21-fixed-reader-observation',network:'mainnet',
  scope:'fixed-public-fixture-only',address:'31h1vYVSYuKP6AhS86fbRdMw9XHieotbST',
  height:123,tip:'aa'.repeat(32),medianTimePast:1700000000,verifiedOutputs:1,totalSats:23000,complete:false};
test('exact aggregate only, not signing-compatible, no extra private or raw fields',()=>{
  assert.deepEqual(parseReaderReadback('OWNER_PUBLIC_READBACK '+JSON.stringify(proof)),proof);
  assert.ok(Object.isFrozen(parseReaderReadback(JSON.stringify(proof))));
  for(const extra of [{words:'never accept'},{utxos:[]},{complete:true},{scope:'other'},{verifiedOutputs:17},
    {totalSats:0},{height:'123'},{tip:'<img onerror=alert(1)>'},{network:'regtest'}])
    assert.throws(()=>parseReaderReadback(JSON.stringify({...proof,...extra})));
  assert.throws(()=>parseReaderReadback('x'.repeat(2049)));
  assert.throws(()=>parseReaderReadback(JSON.stringify([proof])));
});
