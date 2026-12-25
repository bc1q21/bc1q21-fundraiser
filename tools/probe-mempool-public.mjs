// Explicit QA only: fixed non-wallet public address generated from a label,
// historical genesis transaction, no user data, credentials or real funds.
// Four bounded GET operations; no retries, no address/response logging.
import {createHash} from 'node:crypto';
import {createMempoolIndex,createBlockstreamIndex} from '../server/mempool-index.mjs';
if(![3,4].includes(process.argv.length)||process.argv[2]!=='--public-test-data-only'||(process.argv.length===4&&process.argv[3]!=='--blockstream'))throw Error('Explicit public fixture probe required');
globalThis.window=globalThis;await import('../src/contract-engine.mjs');
const b=globalThis.btcSigner;
const hash=createHash('sha256').update('bc1q21 phase 5c public test script hash; not a wallet').digest().subarray(0,20);
const address=b.Address(b.NETWORK).encode({type:'sh',hash:new Uint8Array(hash)});
const genesis='4a5e1e4baab89f3a32518a88c31bc87f618f76673e2cc77ab2127b7afdeda33b';
const id=/^[0-9a-f]{64}$/;
const safe=n=>Number.isSafeInteger(n)&&n>=0;
const blockstream=process.argv[3]==='--blockstream';
const label=blockstream?'Blockstream':'Mempool';
const index=(blockstream?createBlockstreamIndex:createMempoolIndex)({operatorApproved:true,timeoutMs:10000,maxBytes:2000000});
const start=performance.now();
try{
  const tip=await index.tip();if(!id.test(tip))throw Error('tip');
  console.log('PASS live '+label+' HTTPS tip endpoint and MIME');
  const stats=await index.stats(address);
  const keys=['funded_txo_count','funded_txo_sum','spent_txo_count','spent_txo_sum','tx_count'];
  if(stats?.address!==address||!['chain_stats','mempool_stats'].every(k=>keys.every(f=>safe(stats[k]?.[f]))))throw Error('stats');
  console.log('PASS live '+label+' public address stats schema and MIME');
  const rows=await index.utxos(address);
  if(!Array.isArray(rows)||!rows.every(r=>id.test(r?.txid||'')&&safe(r.vout)&&safe(r.value)&&typeof r.status?.confirmed==='boolean'))throw Error('utxos');
  if(rows.length!==stats.chain_stats.funded_txo_count+stats.mempool_stats.funded_txo_count-stats.chain_stats.spent_txo_count-stats.mempool_stats.spent_txo_count||
    rows.reduce((n,x)=>n+x.value,0)!==stats.chain_stats.funded_txo_sum+stats.mempool_stats.funded_txo_sum-stats.chain_stats.spent_txo_sum-stats.mempool_stats.spent_txo_sum)throw Error('balance');
  console.log('PASS live '+label+' address UTXOs schema and balance reconciliation');
  const raw=await index.raw(genesis);
  if(!/^(?:[0-9a-f]{2})+$/.test(raw))throw Error('raw');
  const actual=createHash('sha256').update(createHash('sha256').update(Buffer.from(raw,'hex')).digest()).digest().reverse().toString('hex');
  if(actual!==genesis)throw Error('raw hash');
  console.log('PASS live '+label+' historical genesis raw transaction hash and MIME');
  console.log('PASS four actual public '+label+' endpoints, total milliseconds '+Math.round(performance.now()-start)+'; no customer data or funds');
}catch{
  console.error('LIVE PROBE UNVERIFIED: one or more endpoints failed/connectivity, MIME or schema differs. No fallback or real user query.');process.exitCode=1;
}
