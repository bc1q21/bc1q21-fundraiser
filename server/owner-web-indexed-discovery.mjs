// Owner web candidate; separate from the immutable historical pilot source.
// Candidate production architecture, NOT connected to a public route.
// A trusted operator-controlled address index enumerates candidate UTXOs;
// Bitcoin Core independently verifies every returned raw parent and status.
// Consistent omission by the index cannot be disproved by gettxout alone.
const ID=/^[0-9a-f]{64}$/,SCRIPT=/^(?:a914[0-9a-f]{40}87|0014[0-9a-f]{40})$/,MAX=2100000000000000;
const fail=s=>{throw Error(s);};
const integer=(n,min=0,max=MAX)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function money(n){if(typeof n!=='number'||!Number.isFinite(n)||n<0||n>21000000||Number(n.toFixed(8))!==n)fail('Invalid Core amount');return Number(BigInt(n.toFixed(8).replace('.','')));}
function add(a,b){const n=a+b;if(!integer(n))fail('Invalid index amount/count');return n;}
function stat(s){
  const keys=['funded_txo_count','spent_txo_count','funded_txo_sum','spent_txo_sum','tx_count'];
  if(!s||!keys.every(k=>integer(s[k])))fail('Invalid index stats');
  return Object.fromEntries(keys.map(k=>[k,s[k]]));
}
function normalize(address,raw,stats,maxUtxos){
  if(!Array.isArray(raw)||raw.length>maxUtxos||stats?.address!==address)fail('Incomplete indexed response');
  const chain=stat(stats.chain_stats),mempool=stat(stats.mempool_stats);
  if(chain.spent_txo_count>chain.funded_txo_count||chain.spent_txo_sum>chain.funded_txo_sum)fail('Invalid chain balance');
  const expectedCount=add(chain.funded_txo_count,mempool.funded_txo_count)-add(chain.spent_txo_count,mempool.spent_txo_count);
  const expectedAmount=add(chain.funded_txo_sum,mempool.funded_txo_sum)-add(chain.spent_txo_sum,mempool.spent_txo_sum);
  if(!integer(expectedCount)||!integer(expectedAmount)||raw.length!==expectedCount)fail('Index UTXO count does not reconcile');
  const seen=new Set();let total=0;
  const rows=raw.map(r=>{
    if(!ID.test(r?.txid||'')||!integer(r.vout,0,0xfffffffe)||!integer(r.value)||typeof r.status?.confirmed!=='boolean')fail('Invalid indexed output');
    const key=r.txid+':'+r.vout;if(seen.has(key))fail('Duplicate indexed output');seen.add(key);total=add(total,r.value);
    if(r.status.confirmed&&(!ID.test(r.status.block_hash||'')||!integer(r.status.block_height,0,0xffffffff)))fail('Missing confirmed block anchor');
    return {txid:r.txid,vout:r.vout,value:r.value,confirmed:r.status.confirmed,
      ...(r.status.confirmed?{blockHash:r.status.block_hash,blockHeight:r.status.block_height}:{})};
  }).sort((a,b)=>a.txid.localeCompare(b.txid)||a.vout-b.vout);
  if(total!==expectedAmount)fail('Index UTXO amounts do not reconcile');
  return {rows,chain,mempool};
}
export function createIndexedDiscovery(options){return indexedDiscovery(options,false);}
export function createMainnetIndexedWindow(options){
  if(options?.network!=='mainnet'||options.externalIndex!==true||!integer(options.externalWindowLimit,1,options.publicMode===true?100:25))fail('Explicit mainnet window configuration required');
  return indexedDiscovery(options,true);
}
function indexedDiscovery({rpc,index,network,operatorApprovedIndex=false,externalIndex=false,maxUtxos=10000,maxMempool=100000,maxRawBytes=64000000,externalWindowLimit=null,verifyPendingFunding=false,now=()=>Date.now()},mainnetWindow){
  if(typeof rpc!=='function'||!index||!['mainnet','regtest'].includes(network)||operatorApprovedIndex!==true||typeof externalIndex!=='boolean'||
    !['tip','utxos','stats','raw'].every(k=>typeof index[k]==='function')||
    !integer(maxUtxos,1,100000)||!integer(maxMempool,1,250000)||!integer(maxRawBytes,1,128000000)||
    (externalWindowLimit!==null&&(!externalIndex||(network!=='regtest'&&!(network==='mainnet'&&mainnetWindow))||!integer(externalWindowLimit,1,100))))fail('Approved bounded index configuration required');
  let running=false;
  async function anchor(){
    const b=await rpc('getblockchaininfo');
    if(b?.chain!==(network==='mainnet'?'main':'regtest')||b.initialblockdownload!==false||!integer(b.blocks,0,0xffffffff)||b.headers!==b.blocks||
      !ID.test(b.bestblockhash||'')||!integer(b.mediantime,500000000,0xffffffff))fail('Core not synchronized');
    if(network==='mainnet'&&(now()/1000-b.mediantime>21600||b.mediantime>now()/1000+7200))fail('Stale Core tip');
    // A third-party mempool cannot share our node's global mempool sequence.
    // Mainnet unrelated traffic must not trigger whole-mempool enumeration.
    // The external path is only provisional: stable per-address results and
    // verified returned rows are NOT an independent completeness proof.
    let sequence;
    if(!externalIndex){
      const m=await rpc('getrawmempool',false,true);
      if(!Array.isArray(m?.txids)||m.txids.length>maxMempool||!Number.isSafeInteger(m.mempool_sequence)||m.mempool_sequence<0)fail('Mempool anchor unavailable');
      sequence=m.mempool_sequence;
    }
    if(await index.tip()!==b.bestblockhash)fail('Index and Core tips differ');
    return {hash:b.bestblockhash,height:b.blocks,medianTimePast:b.mediantime,...(externalIndex?{}:{sequence})};
  }
  async function view(address){return normalize(address,await index.utxos(address),await index.stats(address),maxUtxos);}
  return {async discover(address){
    if(running)fail('Indexed discovery busy');running=true;
    try{
      if(typeof address!=='string'||!/^[A-Za-z0-9]{14,90}$/.test(address))fail('Invalid address');
      const v=await rpc('validateaddress',address);if(v?.isvalid!==true||v.address!==address||!SCRIPT.test(v.scriptPubKey||''))fail('Unsupported address');
      const script=v.scriptPubKey,start=await anchor(),before=await view(address),parents=new Map(),blockHashes=new Map(),utxos=[];let bytes=0;
      // Deliberately limited test window: largest reported confirmed outputs
      // first, deterministic ties. Neither a full reported list nor Core
      // point checks prove the absence of undisclosed outputs.
      const windowed=externalWindowLimit!==null;
      const reportedConfirmed=windowed?before.rows.filter(r=>r.confirmed):[];
      if(verifyPendingFunding&&(!mainnetWindow||!windowed||!script.startsWith('0014')||externalWindowLimit!==1))fail('Invalid pending funding window');
      const candidates=verifyPendingFunding?(before.rows.length===1?before.rows:[]):windowed?reportedConfirmed.slice().sort((a,b)=>b.value-a.value||a.txid.localeCompare(b.txid)||a.vout-b.vout).slice(0,externalWindowLimit):before.rows;
      for(const candidate of candidates){
        const {txid,vout,value,confirmed,blockHeight,blockHash}=candidate;
        const confirmations=confirmed?start.height-blockHeight+1:0;
        if(confirmed&&confirmations<1)fail('Index block is ahead of Core');
        if(confirmed){
          if(!blockHashes.has(blockHeight))blockHashes.set(blockHeight,await rpc('getblockhash',blockHeight));
          if(blockHashes.get(blockHeight)!==blockHash)fail('Index block is not on Core chain');
        }
        if(!parents.has(txid)){
          let raw;
          try{raw=await rpc('getrawtransaction',txid,0,...(confirmed?[blockHash]:[]));}
          catch{if(!confirmed)fail('Unconfirmed raw transaction unavailable from Core');raw=await index.raw(txid);}
          if(typeof raw!=='string'||raw.length>2000000||!/^(?:[0-9a-f]{2})+$/.test(raw))fail('Invalid raw parent');
          const decoded=await rpc('decoderawtransaction',raw);
          if(decoded?.txid!==txid||!Array.isArray(decoded.vin)||!decoded.vin.length||!Array.isArray(decoded.vout))fail('Raw parent ID mismatch');
          parents.set(txid,{raw,decoded,coinbase:decoded.vin.length===1&&typeof decoded.vin[0]?.coinbase==='string'});
        }
        const p=parents.get(txid),out=p.decoded.vout[vout],state=await rpc('gettxout',txid,vout,true);
        if(!out||out.n!==vout||out.scriptPubKey?.hex!==script||money(out.value)!==value||!state||
          state.bestblock!==start.hash||state.confirmations!==confirmations||state.scriptPubKey?.hex!==script||
          money(state.value)!==value||state.coinbase!==p.coinbase||(!confirmed&&p.coinbase))fail('Index output disagrees with Core');
        bytes+=p.raw.length/2;if(bytes>maxRawBytes)fail('Indexed snapshot exceeds raw-data limit');
        utxos.push({txid,vout,value,rawHex:p.raw,unspent:true,confirmed,confirmations,coinbase:p.coinbase});
      }
      const after=await view(address),end=await anchor();
      if(!same(before,after)||!same(start,end))fail('Index or Core changed during discovery');
      return {network,fresh:true,complete:!externalIndex,
        completenessSource:externalIndex?'external-index-unverified':'operator-approved-index',
        coreVerifiedReturnedOutputs:true,
        tip:{hash:start.hash,medianTimePast:start.medianTimePast},chainHeight:start.height,
        ...(externalIndex?{}:{mempoolSequence:start.sequence}),
        ...(windowed?{coverage:'verified-known-outputs',address,windowLimit:externalWindowLimit,
          reportedOutputCount:before.rows.length,reportedConfirmedCount:reportedConfirmed.length,
          reportedPendingCount:before.rows.length-reportedConfirmed.length,
          unverifiedReportedConfirmedCount:reportedConfirmed.length-utxos.filter(x=>x.confirmed).length,
          pendingCoverage:verifyPendingFunding?'verified-known-funding-output':'not-verified' }:{}),utxos};
    }finally{running=false;}
  }};
}
// Loopback-only Esplora client for a separately provisioned operator index.
// No public provider is configured. No user-supplied URL or fetch route.
export function createLocalEsploraIndex({port,timeoutMs=15000,maxBytes=16000000}){
  if(!integer(port,1024,65535)||!integer(timeoutMs,1000,60000)||!integer(maxBytes,1024,64000000))fail('Invalid local index configuration');
  const base='http://127.0.0.1:'+port+'/';
  async function get(path,json){
    const r=await fetch(base+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(timeoutMs),cache:'no-store'});
    if(!r.ok)fail('Index request failed');
    let n=0;const chunks=[];for await(const c of r.body){n+=c.length;if(n>maxBytes)fail('Index response too large');chunks.push(c);}
    const text=Buffer.concat(chunks).toString('utf8');return json?JSON.parse(text):text.trim();
  }
  function address(a){if(typeof a!=='string'||!/^[A-Za-z0-9]{14,90}$/.test(a))fail('Invalid index address');return a;}
  return {tip:()=>get('blocks/tip/hash',false),utxos:a=>get('address/'+address(a)+'/utxo',true),stats:a=>get('address/'+address(a),true),raw:id=>{if(!ID.test(id))fail('Invalid txid');return get('tx/'+id+'/hex',false);}};
}
