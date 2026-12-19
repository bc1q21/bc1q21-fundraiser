// Narrow loopback JSON-RPC transport. Only isolated regtest configuration.
// Never accept URLs, method names, credentials, or wallet methods from HTTP.
import {readFile} from 'node:fs/promises';
// Only an authenticated, matching, well-formed RPC error is a definite
// reply. Other failures may leave work running, so the candidate latches.
export class RegtestRpcRejected extends Error {
  constructor(code){super('Regtest RPC request rejected');this.code=code;}
}
const METHODS=new Set(['getblockchaininfo','getrawmempool','validateaddress','scantxoutset',
  'getblockhash','getrawtransaction','decoderawtransaction','gettxout','testmempoolaccept','sendrawtransaction']);
export async function createRegtestRpc({port,cookieFile,timeoutMs=30000,maxBytes=64000000}){
  if(!Number.isInteger(port)||port<1024||port>65535||port===8332||!cookieFile||
    !Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>60000||!Number.isInteger(maxBytes)||maxBytes<1024||maxBytes>128000000)
    throw Error('Isolated regtest RPC settings required');
  const url='http://127.0.0.1:'+port+'/';
  let sequence=0;
  const rpc=async(method,...params)=>{
    if(!METHODS.has(method))throw Error('RPC method is not allowed');
    const cookie=(await readFile(cookieFile,'utf8')).trim();
    if(!/^__cookie__:[0-9a-f]{64}$/i.test(cookie))throw Error('Invalid regtest cookie');
    const id=++sequence;
    const response=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(timeoutMs),
      headers:{'content-type':'application/json','authorization':'Basic '+Buffer.from(cookie).toString('base64')},
      body:JSON.stringify({jsonrpc:'2.0',id,method,params})});
    let size=0;const chunks=[];
    for await(const chunk of response.body){size+=chunk.length;if(size>maxBytes)throw Error('RPC response too large');chunks.push(chunk);}
    let parsed;try{parsed=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw Error('Invalid RPC response');}
    if(parsed?.id!==id)throw Error('Regtest RPC response mismatch');
    if(parsed.error&&Number.isSafeInteger(parsed.error.code))throw new RegtestRpcRejected(parsed.error.code);
    if(!response.ok||parsed.error||!Object.hasOwn(parsed,'result'))throw Error('Regtest RPC request failed');
    return parsed.result;
  };
  const info=await rpc('getblockchaininfo');
  if(info?.chain!=='regtest')throw Error('Refusing non-regtest node');
  return rpc;
}
