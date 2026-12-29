// Phase 6D private isolated regtest experiment. One confirmed chainstate scan
// for several reviewed public addresses. No external address enumeration,
// HTTP route, mainnet mode, persistence, signing or broadcast.
import {createMempoolIndex,createBlockstreamIndex} from './mempool-index.mjs';
const ID=/^[0-9a-f]{64}$/,SCRIPT=/^(?:a914[0-9a-f]{40}87|0014[0-9a-f]{40})$/,ADDRESS=/^[0-9A-Za-z]{14,90}$/;
const MAX=2100000000000000,fail=s=>{throw Error(s);};
const integer=(n,min=0,max=MAX)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
function sats(n){
  if(typeof n!=='number'||!Number.isFinite(n)||n<0||n>21000000||Number(n.toFixed(8))!==n)fail('Invalid Core amount');
  return Number(BigInt(n.toFixed(8).replace('.','')));
}
function sum(a,b){const n=a+b;if(!integer(n))fail('Invalid total');return n;}
function point(u){if(!ID.test(u?.txid||'')||!integer(u.vout,0,0xfffffffe))fail('Invalid scan outpoint');return u.txid+':'+u.vout;}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const order=(a,b)=>a.txid.localeCompare(b.txid)||a.vout-b.vout;
export function createPrivateRegtestScanFirst({network,rpc,operatorApprovedScan=false,operatorApprovedRawFallback=false,fetcher,
  maxAddresses=8,maxUtxos=2000,maxParents=500,maxRawBytes=8000000,maxFallbackRequests=50,maxScanMs=180000,maxVerificationMs=40000}={}){
  if(network!=='regtest'||operatorApprovedScan!==true||typeof rpc!=='function'||
     typeof operatorApprovedRawFallback!=='boolean'||(operatorApprovedRawFallback&&typeof fetcher!=='function')||
     !integer(maxAddresses,1,16)||!integer(maxUtxos,1,10000)||!integer(maxParents,1,2000)||
     !integer(maxRawBytes,1024,16000000)||!integer(maxFallbackRequests,1,2000)||
     !integer(maxScanMs,100,300000)||!integer(maxVerificationMs,100,60000))fail('Explicit private bounded regtest scan required');
  const providers=operatorApprovedRawFallback?[createMempoolIndex({operatorApproved:true,fetcher}),createBlockstreamIndex({operatorApproved:true,fetcher})]:[];
  let running=false;
  async function anchor(){
    const b=await rpc('getblockchaininfo');
    if(b?.chain!=='regtest'||b.initialblockdownload!==false||!integer(b.blocks,0,0xffffffff)||
       b.headers!==b.blocks||!ID.test(b.bestblockhash||'')||!integer(b.mediantime,500000000,0xffffffff))fail('Core not synchronized or wrong network');
    return {hash:b.bestblockhash,height:b.blocks,medianTimePast:b.mediantime};
  }
  return {async discoverBatch(addresses){
    if(running)fail('Private scan already in progress');running=true;
    let controller;
    try{
      if(!Array.isArray(addresses)||!addresses.length||addresses.length>maxAddresses||
        !addresses.every(a=>typeof a==='string'&&ADDRESS.test(a))||new Set(addresses).size!==addresses.length)fail('Invalid address batch');
      // Check actual network before even validating address or querying scan status.
      const start=await anchor(),byScript=new Map(),byAddress=new Map();
      for(const address of addresses){
        const v=await rpc('validateaddress',address);
        if(v?.isvalid!==true||v.address!==address||!SCRIPT.test(v.scriptPubKey||'')||byScript.has(v.scriptPubKey))fail('Invalid or duplicate address script');
        const entry={address,script:v.scriptPubKey,utxos:[]};byScript.set(entry.script,entry);byAddress.set(address,entry);
      }
      if(await rpc('scantxoutset','status')!==null)fail('Another scan is active; defer');
      // One expensive call, all descriptors. No automatic start/abort/retry.
      const scanStarted=performance.now();
      const scan=await rpc('scantxoutset','start',[...byScript.keys()].map(s=>'raw('+s+')'));
      if(performance.now()-scanStarted>maxScanMs)fail('Scan exceeded operator budget; check node status before retry');
      if(scan?.success!==true||scan.bestblock!==start.hash||scan.height!==start.height||
         !Array.isArray(scan.unspents)||scan.unspents.length>maxUtxos)fail('Incomplete or oversized scan');
      const candidates=[],seen=new Set();let total=0;
      for(const u of scan.unspents){
        const key=point(u),entry=byScript.get(u.scriptPubKey);
        if(seen.has(key)||!entry||!integer(u.height,0,start.height))fail('Invalid or duplicate scan output');
        const value=sats(u.amount);total=sum(total,value);seen.add(key);
        candidates.push({txid:u.txid,vout:u.vout,value,height:u.height,entry});
      }
      if(sats(scan.total_amount)!==total)fail('Scan total mismatch');
      if(!same(start,await anchor()))fail('Chain changed during scan');
      if(new Set(candidates.map(x=>x.txid)).size>maxParents)fail('Parent count exceeds budget');
      controller=new AbortController();
      const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(maxVerificationMs)]);
      const end=performance.now()+maxVerificationMs;
      const check=()=>{if(signal.aborted||performance.now()>=end)fail('Private verification deadline exceeded');};
      const core=async(method,...args)=>{check();const result=await rpc(method,...args);check();return result;};
      const parents=new Map(),blockHashes=new Map();let rawBytes=0,responseBytes=0,lookups=0;
      async function parent(c){
        if(parents.has(c.txid)){
          const p=parents.get(c.txid);if(p.height!==c.height)fail('Conflicting parent block heights');return p;
        }
        if(!blockHashes.has(c.height)){
          const h=await core('getblockhash',c.height);if(!ID.test(h||''))fail('Invalid parent block hash');blockHashes.set(c.height,h);
        }
        let raw;
        try{raw=await core('getrawtransaction',c.txid,0,blockHashes.get(c.height));}
        catch{
          // Enumeration is still entirely Core's; only the missing raw
          // parent txid is requested. A second raw source is safe if the
          // first is unavailable because the parent is independently checked.
          check();if(!providers.length)fail('Required raw parent unavailable');
          for(const provider of providers){
            if(++lookups>maxFallbackRequests)fail('Raw lookup budget exceeded');
            try{raw=await provider.raw(c.txid,signal);break;}catch{check();}
          }
          if(raw===undefined)fail('Required raw parent unavailable');
        }
        if(typeof raw!=='string'||raw.length>2000000||!/^(?:[0-9a-f]{2})+$/.test(raw))fail('Invalid raw parent');
        rawBytes+=raw.length/2;if(rawBytes>maxRawBytes)fail('Raw parent budget exceeded');
        const decoded=await core('decoderawtransaction',raw);
        if(decoded?.txid!==c.txid||!Array.isArray(decoded.vin)||!decoded.vin.length||!Array.isArray(decoded.vout))fail('Raw parent ID mismatch');
        const p={height:c.height,raw,decoded,coinbase:decoded.vin.length===1&&typeof decoded.vin[0]?.coinbase==='string'};
        parents.set(c.txid,p);return p;
      }
      for(const c of candidates){
        const p=await parent(c),v=p.decoded.vout[c.vout],confirmations=start.height-c.height+1;
        const state=await core('gettxout',c.txid,c.vout,true);
        if(!v||v.n!==c.vout||v.scriptPubKey?.hex!==c.entry.script||sats(v.value)!==c.value||
          !state||state.bestblock!==start.hash||state.confirmations!==confirmations||
          state.scriptPubKey?.hex!==c.entry.script||sats(state.value)!==c.value||state.coinbase!==p.coinbase)
          fail('Confirmed output changed or has a pending spend; retry explicitly');
        responseBytes+=p.raw.length/2;if(responseBytes>maxRawBytes)fail('Snapshot raw data budget exceeded');
        c.entry.utxos.push({txid:c.txid,vout:c.vout,value:c.value,rawHex:p.raw,unspent:true,
          confirmed:true,confirmations,coinbase:p.coinbase});
      }
      check();if(!same(start,await anchor()))fail('Chain changed during verification');check();
      // The existing offline confirmed-only contract review gate accepts
      // this shape; do not claim pending coverage or a complete snapshot.
      return addresses.map(address=>({network:'regtest',address,fresh:true,complete:false,
        confirmedComplete:true,coverage:'confirmed-only',completenessSource:'operator-core-confirmed-scan',
        pendingCoverage:'not-checked',tip:{hash:start.hash,medianTimePast:start.medianTimePast},
        chainHeight:start.height,utxos:byAddress.get(address).utxos.sort(order)}));
    }finally{controller?.abort();running=false;}
  }};
}
