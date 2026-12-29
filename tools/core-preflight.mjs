// Public signed transaction preflight only. Never sends a transaction.
import {execFileSync} from 'node:child_process';
import {readFileSync,statSync} from 'node:fs';
import {preflightSignedTransaction} from '../src/core-discovery.mjs';
const [network,path,...extra]=process.argv.slice(2);
if(!['mainnet','regtest'].includes(network)||!path||extra.length)
  throw Error('Usage: node tools/core-preflight.mjs mainnet|regtest SIGNED_TRANSACTION.json');
function rpc(method,...args){
  const raw=execFileSync(process.env.BITCOIN_CLI||'bitcoin-cli',
    ['-chain='+(network==='mainnet'?'main':'regtest'),'-stdin',method],
    {input:args.map(x=>typeof x==='string'?x:JSON.stringify(x)).join('\n')+(args.length?'\n':''),
      encoding:'utf8',timeout:60000,maxBuffer:10*1024*1024,stdio:['pipe','pipe','pipe']}).trim();
  if(!raw)return null;try{return JSON.parse(raw);}catch(_){return raw;}
}
try{
  if(statSync(path).size>300000)throw Error('Oversized signed transaction file');
  const text=readFileSync(path,'utf8');
  if(text.length>300000)throw Error('Oversized signed transaction file');
  const tx=JSON.parse(text);
  if(tx.network!==network)throw Error('Network mismatch');
  const result=await preflightSignedTransaction({rpc,network,hex:tx.hex,expectedTxid:tx.txid});
  console.log(JSON.stringify(result,null,2));if(!result.allowed)process.exitCode=1;
}catch(_){console.error('Preflight failed; do not broadcast.');process.exitCode=1;}
