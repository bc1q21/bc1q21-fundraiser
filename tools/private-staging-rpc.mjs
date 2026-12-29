// Explicit private staging CLI adapter. No production configuration,
// wallet secrets, HTTP listener, or transaction submission.
import {execFileSync} from 'node:child_process';
import {readFileSync,realpathSync,statSync} from 'node:fs';
import {isAbsolute,resolve,join} from 'node:path';
import {checkStagingReadiness} from '../server/staging-readiness.mjs';
const methods=new Set(['getrpcinfo','getblockchaininfo','getchainstates','listwallets','validateaddress','scantxoutset','getblockhash','getrawtransaction','decoderawtransaction','gettxout']);
export async function connectPrivateStaging(datadir,portString){
  const port=Number(portString);
  if(!datadir||!isAbsolute(datadir)||realpathSync(datadir)!==resolve(datadir)||
     !statSync(datadir).isDirectory()||!Number.isInteger(port)||port<1024||port>65535||
     [8332,18332,18443,38332,48332].includes(port))throw Error('Explicit isolated staging path and nonstandard port required');
  datadir=realpathSync(datadir);
  const markerPath=join(datadir,'bc1q21-fundraiser-staging.json');
  if(realpathSync(markerPath)!==markerPath||statSync(markerPath).size>1024)throw Error('Invalid staging marker');
  const marker=JSON.parse(readFileSync(markerPath,'utf8'));
  if(marker?.purpose!=='bc1q21-fundraiser-isolated-staging'||marker.network!=='mainnet'||marker.rpcPort!==port||Object.keys(marker).length!==3)
    throw Error('Staging owner marker mismatch');
  const cookie=join(datadir,'.cookie');
  if(realpathSync(cookie)!==cookie||!statSync(cookie).isFile())throw Error('Dedicated staging cookie required');
  const rpc=(method,...args)=>{
    if(!methods.has(method))throw Error('RPC method is not allowed');
    if(method==='scantxoutset'&&!['start','status'].includes(args[0]))throw Error('Unsupported scan action');
    const raw=execFileSync(process.env.BITCOIN_CLI||'bitcoin-cli',
      ['-chain=main','-datadir='+datadir,'-rpccookiefile='+cookie,'-rpcconnect=127.0.0.1','-rpcport='+port,'-stdin',method],
      {input:args.map(x=>typeof x==='string'?x:JSON.stringify(x)).join('\n')+(args.length?'\n':''),
        encoding:'utf8',timeout:method==='scantxoutset'&&args[0]==='start'?180000:10000,maxBuffer:16000000,stdio:['pipe','pipe','pipe']}).trim();
    if(!raw)return null;try{return JSON.parse(raw);}catch{return raw;}
  };
  const readiness=await checkStagingReadiness({rpc,datadir,port,marker});
  return {rpc,readiness};
}
