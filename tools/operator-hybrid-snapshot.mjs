// Manual private staging ONLY. Never serve this as a public API or run against
// Retail/Professional/production Core. No wallet mutation, signing or broadcast.
// All arguments are public except the local configuration directory (the
// local bitcoin-cli resolves its own cookie; no credentials are exported).
import {connectPrivateStaging} from './private-staging-rpc.mjs';
import {writeFileSync} from 'node:fs';
import {isAbsolute} from 'node:path';
import {createOperatorConfirmedDiscovery} from '../server/operator-confirmed-discovery.mjs';
const [flag,datadir,portString,address,output,...extra]=process.argv.slice(2);
const port=Number(portString);
if(flag!=='--private-staging-confirmed-only-scan'||!datadir||!isAbsolute(datadir)||
  !Number.isInteger(port)||port<1024||port>65535||port===8332||!address||!output||extra.length)
  throw Error('Usage: node tools/operator-hybrid-snapshot.mjs --private-staging-confirmed-only-scan ABSOLUTE_STAGING_DATADIR NONSTANDARD_RPC_PORT PUBLIC_ADDRESS NEW_OUTPUT.json');
try{
  const {rpc}=await connectPrivateStaging(datadir,portString);
  const started=performance.now();
  const discovery=createOperatorConfirmedDiscovery({rpc,network:'mainnet',operatorApprovedIndex:true,operatorApprovedScan:true});
  const snapshot=await discovery.discover(address);
  writeFileSync(output,JSON.stringify(snapshot),{flag:'wx',mode:0o600});
  console.log('Wrote confirmed-only public snapshot: '+snapshot.utxos.length+' independently reconciled confirmed outputs. Pending deposits NOT covered. No keys or broadcast. Elapsed '+Math.round(performance.now()-started)+' ms.');
}catch{
  console.error('Private confirmed reconciliation or export failed; no valid new snapshot was produced. If an RPC scan timed out, inspect staging node scan status before any retry.');
  process.exitCode=1;
}
