// Manual private staging ONLY. Never serve this as a public API or run against
// Retail/Professional/production Core. No wallet RPC, signing or broadcast.
// All arguments are public except the local configuration directory (the
// local bitcoin-cli resolves its own cookie; no credentials are exported).
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {isAbsolute} from 'node:path';
import {createOperatorConfirmedDiscovery} from '../server/operator-confirmed-discovery.mjs';
const [flag,datadir,portString,address,output,...extra]=process.argv.slice(2);
const port=Number(portString);
if(flag!=='--private-staging-confirmed-only-scan'||!datadir||!isAbsolute(datadir)||
  !Number.isInteger(port)||port<1024||port>65535||port===8332||!address||!output||extra.length)
  throw Error('Usage: node tools/operator-hybrid-snapshot.mjs --private-staging-confirmed-only-scan ABSOLUTE_STAGING_DATADIR NONSTANDARD_RPC_PORT PUBLIC_ADDRESS NEW_OUTPUT.json');
const methods=new Set(['getblockchaininfo','validateaddress','scantxoutset','getblockhash','getrawtransaction','decoderawtransaction','gettxout']);
const rpc=(method,...args)=>{
  if(!methods.has(method))throw Error('RPC method is not allowed');
  const raw=execFileSync(process.env.BITCOIN_CLI||'bitcoin-cli',
   ['-chain=main','-datadir='+datadir,'-rpcconnect=127.0.0.1','-rpcport='+port,'-stdin',method],
   {input:args.map(x=>typeof x==='string'?x:JSON.stringify(x)).join('\n')+(args.length?'\n':''),encoding:'utf8',
    timeout:method==='scantxoutset'?180000:10000,maxBuffer:16000000,stdio:['pipe','pipe','pipe']}).trim();
  if(!raw)return null;try{return JSON.parse(raw);}catch{return raw;}
};
try{
  const discovery=createOperatorConfirmedDiscovery({rpc,network:'mainnet',operatorApprovedIndex:true,operatorApprovedScan:true});
  const snapshot=await discovery.discover(address);
  writeFileSync(output,JSON.stringify(snapshot),{flag:'wx',mode:0o600});
  console.log('Wrote confirmed-only public snapshot: '+snapshot.utxos.length+' independently reconciled confirmed outputs. Pending deposits NOT covered. No keys or broadcast.');
}catch{
  console.error('Private confirmed reconciliation or export failed; no valid new snapshot was produced. If an RPC scan timed out, inspect staging node scan status before any retry.');
  process.exitCode=1;
}
