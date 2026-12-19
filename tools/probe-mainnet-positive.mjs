// Runs only by explicit fixed-public-fixture QA invocation. No Core RPC,
// payment, user addresses, secrets, private files, scans, or signing.
import {createMempoolIndex,createBlockstreamIndex} from '../server/mempool-index.mjs';
import {probePublicMainnetFixture,FIXTURE_ADDRESS} from './public-mainnet-fixture.mjs';
if(process.argv.length!==3||process.argv[2]!=='--fixed-public-fixture-only')throw Error('Explicit fixed fixture flag required');
globalThis.window=globalThis;await import('../src/contract-engine.mjs');
const bitcoin=globalThis.btcSigner;
if(bitcoin.Address(bitcoin.NETWORK).encode({type:'sh',hash:new Uint8Array(20)})!==FIXTURE_ADDRESS)throw Error('Fixed fixture mismatch');
const options={operatorApproved:true,timeoutMs:10000,maxBytes:2000000};
const start=performance.now();
try{
  const result=await probePublicMainnetFixture({primary:createMempoolIndex(options),secondary:createBlockstreamIndex(options),
    bitcoin,pause:()=>new Promise(r=>setTimeout(r,600))});
  console.log('PASS positive public mainnet P2SH fixture: '+result.rows.length+' confirmed outputs; '+result.totalSats+' sats; '+Math.round(performance.now()-start)+' ms; two public indexes and raw parent decoding; NOT Core validated or complete');
  // This is a fixed public all-zero-script-hash example only. No addresses
  // from users, wallets, campaigns or command line are accepted.
  console.log('PUBLIC_FIXTURE_EVIDENCE '+JSON.stringify(result));
}catch{
  console.error('POSITIVE MAINNET FIXTURE UNVERIFIED: unavailable, changed, exceeded bounds or mismatch. No funds queried beyond fixed public fixture; do not treat as zero.');
  process.exitCode=1;
}
