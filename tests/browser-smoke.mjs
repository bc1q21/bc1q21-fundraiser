import {dateToLocktime, redeemScriptFor, planRelease} from '../src/contract-plan.mjs';
const result = document.getElementById('result');
try {
  const locktime = dateToLocktime('2030-01-01');
  const pubkey = '0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798';
  if (redeemScriptFor(locktime, pubkey).length !== 84) throw Error('Script length');
  const contractScript = 'a914'+'11'.repeat(20)+'87';
  const listed = [1,2,3].map(i=>({txid: i.toString(16).padStart(64,'0'),vout:0,value:10000,confirmed:true}));
  const p = planRelease({locktime, medianTimePast:locktime+1, contractScript, listed,
    decodedPrevouts:listed.map(r=>({...r,scriptPubKey:contractScript})),
    fresh:true, complete:true, destinationScript:'0014'+'22'.repeat(20), feeRate:2,
    maxTotalFeeSats:10000});
  if(p.batches.length!==1 || p.batches[0].inputs.length!==3 ||
     p.netSats+p.totalFeeSats!==30000) throw Error('Planning/accounting failure');
  result.textContent='PASS: browser module import, CLTV script encoding, three-input release planning and accounting';
} catch(e) { result.textContent='FAIL: '+e.message; }
