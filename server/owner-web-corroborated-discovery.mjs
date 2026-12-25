// Owner web candidate; separate from the immutable historical pilot source.
// Development-only option: two separately operated public index endpoints
// plus existing Core per-output validation. NOT a completeness proof,
// used by explicit isolated fixtures only; no public scan or production signing route.
import {createMempoolIndex,createBlockstreamIndex} from './mempool-index.mjs';
import {createIndexedDiscovery,createMainnetIndexedWindow} from './owner-web-indexed-discovery.mjs';
const fail=s=>{throw Error(s);};
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const ID=/^[0-9a-f]{64}$/;
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const fields=['funded_txo_count','funded_txo_sum','spent_txo_count','spent_txo_sum','tx_count'];
function statsView(s,address){
  if(s?.address!==address)fail('Invalid public index address stats');
  const project=o=>{
    if(!o||!fields.every(k=>int(o[k],0,2100000000000000)))fail('Invalid public index stats');
    return fields.map(k=>o[k]);
  };
  return [project(s.chain_stats),project(s.mempool_stats)];
}
function rowView(rows,maxUtxos){
  if(!Array.isArray(rows)||rows.length>maxUtxos)fail('Invalid public index output list');
  const seen=new Set();
  return rows.map(r=>{
    if(typeof r?.txid!=='string'||!ID.test(r.txid)||!int(r.vout,0,0xfffffffe)||
      !int(r.value,0,2100000000000000)||typeof r.status?.confirmed!=='boolean')fail('Invalid public index output');
    const key=r.txid+':'+r.vout;if(seen.has(key))fail('Duplicate public index output');seen.add(key);
    if(r.status.confirmed&&(!int(r.status.block_height,0,0xffffffff)||
      typeof r.status.block_hash!=='string'||!ID.test(r.status.block_hash)))fail('Invalid public index block');
    return {key,value:r.value,confirmed:r.status.confirmed,...(r.status.confirmed?
      {height:r.status.block_height,hash:r.status.block_hash}:{})};
  }).sort((a,b)=>a.key.localeCompare(b.key));
}
export function createCorroboratedDiscovery(options={}){return corroboratedDiscovery(options,false);}
function corroboratedDiscovery({rpc,network,operatorApprovedIndexes=false,fetcher,
  deadlineMs=40000,maxUtxos=2000,maxRawBytes=8000000,maxRequests=2100,externalWindowLimit=null,verifyPendingFunding=false,publicMode=false,now=()=>Date.now()}={},mainnetWindow=false){
  if(typeof rpc!=='function'||operatorApprovedIndexes!==true||!['mainnet','regtest'].includes(network)||
    (network==='regtest'&&typeof fetcher!=='function')||
    !int(deadlineMs,100,60000)||!int(maxUtxos,1,10000)||!int(maxRawBytes,1024,16000000)||
    !int(maxRequests,12,10000)||
    (externalWindowLimit!==null&&((network!=='regtest'&&!(network==='mainnet'&&mainnetWindow))||!int(externalWindowLimit,1,100))))fail('Explicit bounded two-index configuration required');
  const options={operatorApproved:true,fetcher:fetcher??globalThis.fetch};
  const primary=createMempoolIndex(options),secondary=createBlockstreamIndex(options);
  let active=false;
  return {async discover(address){
    if(active)fail('Corroborated discovery busy');active=true;
    const abort=new AbortController(),signal=AbortSignal.any([abort.signal,AbortSignal.timeout(deadlineMs)]);
    const deadline=performance.now()+deadlineMs;let requests=0,coreCalls=0;
    const check=()=>{if(signal.aborted||performance.now()>=deadline)fail('Corroborated discovery deadline exceeded');};
    const core=async(method,...args)=>{check();
      if(externalWindowLimit!==null&&++coreCalls>3+4*externalWindowLimit)fail('Core verification budget exceeded');
      const value=await rpc(method,...args);check();return value;};
    const call=async(provider,method,args)=>{
      check();if(++requests>maxRequests)fail('Corroborated discovery request budget exceeded');
      const result=await provider[method](...args,signal);check();return result;
    };
    const matched=async(method,args,project)=>{
      const results=await Promise.allSettled([call(primary,method,args),call(secondary,method,args)]);
      const rejected=results.find(r=>r.status==='rejected');if(rejected)throw rejected.reason;
      const [first,second]=results.map(r=>r.value);
      if(!equal(project(first),project(second)))fail('Public indexes disagree; retry later');
      return first;
    };
    const index={
      tip:()=>matched('tip',[],x=>{if(typeof x!=='string'||!ID.test(x))fail('Invalid index tip');return x;}),
      utxos:a=>matched('utxos',[a],x=>rowView(x,maxUtxos)),
      stats:a=>matched('stats',[a],x=>statsView(x,a)),
      // Confirmed parent fallback is already ID/script/amount checked by Core.
      // No silent fallback to one provider for enumeration. A raw parent
      // failure is also fail-closed; backup raw fetch can be reviewed later.
      raw:id=>call(primary,'raw',[id])
    };
    try{
      const discover=mainnetWindow?createMainnetIndexedWindow:createIndexedDiscovery;
      const snap=await discover({rpc:core,index,network,operatorApprovedIndex:true,
        externalIndex:true,maxUtxos,maxRawBytes,externalWindowLimit,verifyPendingFunding,publicMode,now}).discover(address);
      check();
      // Preserve the existing explicit unverified-source signing denylist.
      return {...snap,complete:false,completenessSource:'external-index-unverified',
        publicIndexAgreement:true,publicIndexes:['mempool.space','blockstream.info']};
    }finally{
      abort.abort();active=false;
    }
  }};
}

// Explicit isolated trial only. Do not connect to a public release route.
// Default worst case: 12 provider view requests + 25 historical parents;
// 3 anchor/address RPCs + up to 4 point checks per selected output.
export function createCorroboratedRegtestWindow(options={}){
  if(options.network!=='regtest')fail('Verified-output release window is regtest only');
  const limit=options.windowLimit??25;
  if(!int(limit,1,100))fail('Invalid release window limit');
  return createCorroboratedDiscovery({...options,network:'regtest',
    externalWindowLimit:limit,maxUtxos:options.maxUtxos??10000,
    maxRequests:Math.min(options.maxRequests??12+limit,12+limit)});
}

// Operator-gated mainnet-shaped read-only candidate. No public route.
// Explicit fetcher is mandatory (including synthetic testing).
export function createCorroboratedMainnetReadOnlyWindow(options={}){
  const limit=options.windowLimit??25;
  if(options.network!=='mainnet'||options.operatorApprovedIndexes!==true||
     typeof options.fetcher!=='function'||!int(limit,1,options.publicMode===true?100:25))fail('Explicit mainnet read-only window configuration required');
  return corroboratedDiscovery({...options,externalWindowLimit:limit,maxUtxos:options.maxUtxos??10000,
    maxRequests:Math.min(options.maxRequests??12+limit,12+limit)},true);
}
