// Owner-operated public-only snapshot exporter. No recovery words, wallet
// files, private keys or broadcast commands are accepted by this tool.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {createCoreDiscovery} from '../src/core-discovery.mjs';
const [network,address,output,rawDir,...extra]=process.argv.slice(2);
if(!['mainnet','regtest'].includes(network)||!address||!output||extra.length)
  throw Error('Usage: node tools/core-snapshot.mjs mainnet|regtest PUBLIC_ADDRESS NEW_OUTPUT.json [RAW_PARENT_DIRECTORY]');
const rpc=(method,...args)=>{
  const raw=execFileSync(process.env.BITCOIN_CLI||'bitcoin-cli',
    ['-chain='+(network==='mainnet'?'main':'regtest'),'-stdin',method],
    {input:args.map(x=>typeof x==='string'?x:JSON.stringify(x)).join('\n')+(args.length?'\n':''),
      encoding:'utf8',timeout:180000,maxBuffer:64*1024*1024,stdio:['pipe','pipe','pipe']}).trim();
  if(!raw)return null;try{return JSON.parse(raw);}catch(_){return raw;}
};
try{
  const discovery=createCoreDiscovery({rpc,network,
    ...(rawDir?{rawParentFallback:id=>{const path=join(rawDir,id+'.hex');if(statSync(path).size>2100000)throw Error('Oversized raw parent');return readFileSync(path,'utf8').trim();}}: {})});
  const snapshot=await discovery.discover(address);
  writeFileSync(output,JSON.stringify(snapshot),{flag:'wx',mode:0o600});
  console.log('Wrote public-only snapshot with '+snapshot.utxos.length+' unspent outputs; no keys accessed.');
}catch(_){console.error('Discovery or file export failed. No valid complete snapshot was produced; retry or inspect your private node.');process.exitCode=1;}
