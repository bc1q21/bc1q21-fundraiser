// Isolated phase 5b candidate. External enumeration + own Core validation.
// No mainnet HTTP route. No mainnet full scans. No trust promotion from a
// third-party index to a spendable snapshot without independent evidence.
import {createIndexedDiscovery} from './indexed-discovery.mjs';
import {createCoreDiscovery} from '../src/core-discovery.mjs';
import {createMempoolIndex} from './mempool-index.mjs';

const fail=s=>{throw Error(s);};
const view=s=>JSON.stringify({
  network:s.network,tip:s.tip,chainHeight:s.chainHeight,
  utxos:s.utxos.map(({txid,vout,value,confirmed,confirmations,coinbase,unspent})=>
    ({txid,vout,value,confirmed,confirmations,coinbase,unspent})).sort((a,b)=>a.txid.localeCompare(b.txid)||a.vout-b.vout)
});
export function createHybridDiscovery({rpc,network,operatorApprovedIndex=false,fetcher,
  verifyRegtestWithCore=false,deadlineMs=40000,maxUtxos=2000,maxRawBytes=8000000,maxLookups=2100}={}){
  if(!['mainnet','regtest'].includes(network)||operatorApprovedIndex!==true||typeof rpc!=='function'||
     typeof verifyRegtestWithCore!=='boolean'||(verifyRegtestWithCore&&network!=='regtest')||
     (network==='regtest'&&typeof fetcher!=='function')||
     !Number.isSafeInteger(deadlineMs)||deadlineMs<100||deadlineMs>60000||
     !Number.isSafeInteger(maxLookups)||maxLookups<6||maxLookups>10000||
     !Number.isSafeInteger(maxUtxos)||maxUtxos<1||maxUtxos>10000||
     !Number.isSafeInteger(maxRawBytes)||maxRawBytes<1024||maxRawBytes>16000000)fail('Explicit bounded hybrid configuration required');
  const external=createMempoolIndex({operatorApproved:true,fetcher:fetcher??globalThis.fetch});
  let active=false;
  return {async discover(address){
    if(active)fail('Hybrid discovery busy');active=true;
    try{
      const signal=AbortSignal.timeout(deadlineMs),end=performance.now()+deadlineMs;let lookups=0;
      const check=()=>{if(signal.aborted||performance.now()>=end)fail('Hybrid discovery deadline exceeded');};
      const core=async(method,...args)=>{check();const result=await rpc(method,...args);check();return result;};
      function lookup(method,...args){
        check();if(++lookups>maxLookups)fail('Hybrid lookup budget exceeded');
        return external[method](...args,signal);
      }
      const index=Object.fromEntries(['tip','utxos','stats','raw'].map(method=>[method,(...args)=>lookup(method,...args)]));
      const candidate=await createIndexedDiscovery({rpc:core,index,network,operatorApprovedIndex:true,externalIndex:true,maxUtxos,maxRawBytes}).discover(address);
      check();
      // External-only candidates are intentionally incompatible with the
      // existing signing/UI snapshot gate. Mainnet must remain provisional.
      if(!verifyRegtestWithCore)return candidate;
      // The only automatic independent scan in this module is REGTEST and
      // limited to an isolated development node. Do not expose mainnet scans.
      const independently=await createCoreDiscovery({rpc:core,network:'regtest',maxUtxos,maxParentBytes:maxRawBytes,maxMempoolTransactions:5000}).discover(address);
      check();
      if(independently.complete!==true||view(independently)!==view(candidate))fail('External index disagrees with independent Core discovery');
      return {...candidate,complete:true,completenessSource:'independent-regtest-core-scan',mempoolSequence:independently.mempoolSequence};
    }finally{active=false;}
  }};
}
