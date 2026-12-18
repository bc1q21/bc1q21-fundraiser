// Server-side / owner-operated Bitcoin Core discovery. No wallet keys.
// The injected RPC transport must be private/authenticated, never a browser
// or arbitrary user-supplied RPC proxy. Do not expose full scans publicly.
const HEX64=/^[0-9a-f]{64}$/;
const SCRIPT=/^(?:a914[0-9a-f]{40}87|0014[0-9a-f]{40})$/;
const MAX_MONEY=2100000000000000;
const fail=message=>{throw new Error(message);};
const integer=(n,min,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
function txid(x){if(typeof x!=='string'||!HEX64.test(x))fail('Invalid node transaction ID');return x;}
function point(x){if(!integer(x?.vout,0,0xfffffffe))fail('Invalid node output index');return txid(x.txid)+':'+x.vout;}
function sats(x,minimum=0){
  if(typeof x!=='number'||!Number.isFinite(x)||x<0||x>21000000||
     Number(x.toFixed(8))!==x)fail('Invalid node Bitcoin amount');
  const [whole,fraction]=x.toFixed(8).split('.');
  const n=Number(BigInt(whole)*100000000n+BigInt(fraction));
  if(!integer(n,minimum,MAX_MONEY))fail('Invalid node satoshi amount');return n;
}
function bound(x,name,ceiling){if(!integer(x,1,ceiling))fail('Invalid '+name);return x;}
function compare(a,b){return a.txid.localeCompare(b.txid)||a.vout-b.vout;}
function stable(a,b){return JSON.stringify(a)===JSON.stringify(b);}
function validateRaw(raw){
  if(typeof raw!=='string'||raw.length>2000000||!/^(?:[0-9a-f]{2})+$/.test(raw))fail('Invalid raw parent data');
  return raw;
}
// One complete view is bounded and anchored to both chain tip and Core's
// mempool sequence. Never replace a failed/incomplete scan with zero balance.
// Full scans are expensive on mainnet; only a controlled backend/operator
// should call this, with separate request throttling and resource controls.
export function createCoreDiscovery({rpc,network,rawParentFallback,
    maxUtxos=10000,maxMempoolTransactions=5000,maxParentBytes=64000000,
    maxMainnetTipAgeSeconds=21600,now=()=>Date.now()}){
  if(typeof rpc!=='function'||!['mainnet','regtest'].includes(network))fail('Invalid Core configuration');
  if(rawParentFallback!==undefined&&typeof rawParentFallback!=='function')fail('Invalid raw parent fallback');
  bound(maxUtxos,'UTXO limit',100000);bound(maxMempoolTransactions,'mempool limit',100000);
  bound(maxParentBytes,'raw data limit',128000000);bound(maxMainnetTipAgeSeconds,'tip age',86400);
  let running=false;
  const coreChain=network==='mainnet'?'main':'regtest';
  async function tip(){
    const b=await rpc('getblockchaininfo');
    if(!b||b.chain!==coreChain||b.initialblockdownload!==false||
       !integer(b.blocks,0)||b.headers!==b.blocks||!integer(b.mediantime,500000000)||
       typeof b.bestblockhash!=='string'||!HEX64.test(b.bestblockhash))fail('Node unsynchronized or wrong network');
    if(network==='mainnet'){
      const current=now()/1000;
      if(!Number.isFinite(current)||b.mediantime>current+7200||current-b.mediantime>maxMainnetTipAgeSeconds)
        fail('Node tip time is stale or implausible');
    }
    return {hash:b.bestblockhash,height:b.blocks,medianTimePast:b.mediantime};
  }
  async function mempool(){
    const m=await rpc('getrawmempool',false,true);
    if(!m||!Array.isArray(m.txids)||!integer(m.mempool_sequence,0))fail('Cannot verify mempool sequence');
    if(m.txids.length>maxMempoolTransactions)fail('Mempool exceeds configured scan limit; retry through an approved indexed source');
    const ids=m.txids.map(txid).sort();
    if(new Set(ids).size!==ids.length)fail('Duplicate mempool transaction ID');
    return {sequence:m.mempool_sequence,ids};
  }
  async function discover(address){
    if(running)fail('Discovery already in progress');
    running=true;
    try{
      // Only a bounded ASCII address; never accept descriptors or RPC method names.
      if(typeof address!=='string'||address.length<14||address.length>90||!/^[0-9A-Za-z]+$/.test(address))
        fail('Invalid discovery address');
      const validation=await rpc('validateaddress',address);
      if(validation?.isvalid!==true||validation.address!==address||
         typeof validation.scriptPubKey!=='string'||!SCRIPT.test(validation.scriptPubKey))fail('Unsupported address or network');
      const script=validation.scriptPubKey;
      const anchor=await tip(),before=await mempool();
      const scan=await rpc('scantxoutset','start',['raw('+script+')']);
      if(scan?.success!==true||scan.bestblock!==anchor.hash||scan.height!==anchor.height||
        !Array.isArray(scan.unspents))fail('Incomplete or inconsistent chainstate scan');
      if(scan.unspents.length>maxUtxos)fail('UTXO set exceeds configured discovery limit');
      const confirmed=new Map(),rows=new Map(),parents=new Map();
      let parentBytes=0,responseBytes=0,scanTotal=0;
      for(const u of scan.unspents){
        const id=point(u);
        if(confirmed.has(id)||u.scriptPubKey!==script||!integer(u.height,0,anchor.height))fail('Invalid scan output');
        const value=sats(u.amount);scanTotal+=value;
        if(!integer(scanTotal,0,MAX_MONEY))fail('Invalid scan amount total');
        confirmed.set(id,{txid:u.txid,vout:u.vout,value,height:u.height});
      }
      // For an empty scan Core reports zero, otherwise compare exact totals.
      if((scan.unspents.length===0?scan.total_amount!==0:sats(scan.total_amount)!==scanTotal))
        fail('Scan balance mismatch');
      async function parent(id,height){
        if(parents.has(id))return parents.get(id);
        let raw;
        try{
          if(height===undefined)raw=await rpc('getrawtransaction',id,0);
          else {
            // Supplying the block hash also works on a non-pruned node
            // without txindex. For pruned history use the public raw fallback.
            const block=txid(await rpc('getblockhash',height));
            raw=await rpc('getrawtransaction',id,0,block);
          }
        }catch(_){
          if(height===undefined||!rawParentFallback)fail('Required raw funding transaction unavailable');
          raw=await rawParentFallback(id); // only the public txid leaves Core
        }
        validateRaw(raw);
        parentBytes+=raw.length/2;
        if(parentBytes>maxParentBytes)fail('Raw parent data exceeds configured discovery limit');
        const decoded=await rpc('decoderawtransaction',raw);
        if(decoded?.txid!==id||!Array.isArray(decoded.vout)||!Array.isArray(decoded.vin)||!decoded.vin.length)
          fail('Raw parent transaction ID mismatch');
        const coinbase=decoded.vin.length===1&&typeof decoded.vin[0]?.coinbase==='string';
        const result={raw,decoded,coinbase};parents.set(id,result);return result;
      }
      async function verifiedStatus(candidate,p,expectedConfirmations){
        const output=p.decoded.vout[candidate.vout];
        if(!output||output.n!==candidate.vout||output.scriptPubKey?.hex!==script||
           sats(output.value)!==candidate.value)fail('Raw parent output mismatch');
        const status=await rpc('gettxout',candidate.txid,candidate.vout,true);
        if(status===null){
          // Chainstate scan is correct even if a mempool transaction spends
          // this output. Verify chain-only view rather than silently skip
          // an unexplained missing confirmed output.
          if(expectedConfirmations>0){
            const chainOnly=await rpc('gettxout',candidate.txid,candidate.vout,false);
            if(!chainOnly||chainOnly.bestblock!==anchor.hash||chainOnly.confirmations!==expectedConfirmations||
               chainOnly.scriptPubKey?.hex!==script||sats(chainOnly.value)!==candidate.value||
               chainOnly.coinbase!==p.coinbase)fail('Confirmed output disappeared during discovery');
          }
          return;
        }
        if(!status||status.bestblock!==anchor.hash||status.confirmations!==expectedConfirmations||
           status.scriptPubKey?.hex!==script||sats(status.value)!==candidate.value||
           status.coinbase!==p.coinbase)fail('Node output state does not match parent and snapshot');
        const id=point(candidate);
        if(rows.has(id))fail('Duplicate discovered outpoint');
        if(rows.size>=maxUtxos)fail('UTXO set exceeds configured discovery limit');
        responseBytes+=p.raw.length/2;
        if(responseBytes>maxParentBytes)fail('Snapshot raw data exceeds configured discovery limit');
        rows.set(id,{txid:candidate.txid,vout:candidate.vout,value:candidate.value,
          rawHex:p.raw,unspent:true,confirmed:expectedConfirmations>0,
          confirmations:expectedConfirmations,coinbase:p.coinbase});
      }
      for(const u of confirmed.values()){
        const p=await parent(u.txid,u.height);
        await verifiedStatus(u,p,anchor.height-u.height+1);
      }
      for(const id of before.ids){
        // A transaction in both a chain scan and mempool is inconsistent.
        if(parents.has(id))fail('Chain and mempool views overlap');
        const p=await parent(id,undefined);
        if(p.coinbase)fail('Invalid mempool coinbase');
        for(const output of p.decoded.vout){
          if(output.scriptPubKey?.hex!==script)continue;
          const candidate={txid:id,vout:output.n,value:sats(output.value)};
          point(candidate);
          await verifiedStatus(candidate,p,0);
        }
        // Unrelated mempool transactions need not remain in the response.
        parents.delete(id);
      }
      const after=await mempool(),end=await tip();
      if(!stable(anchor,end)||!stable(before,after))fail('Chain or mempool changed during discovery; refresh and retry');
      return {network,fresh:true,complete:true,tip:{hash:anchor.hash,medianTimePast:anchor.medianTimePast},
        chainHeight:anchor.height,mempoolSequence:before.sequence,
        utxos:[...rows.values()].sort(compare)};
    }finally{running=false;}
  }
  return {discover};
}
// Preflight returns only Core's policy decision, and NEVER broadcasts.
// Final submission is a separate explicit user action; renewed discovery
// plus a fresh preflight is required. A race can still cause node rejection.
export async function preflightSignedTransaction({rpc,network,hex,expectedTxid}){
  if(typeof rpc!=='function'||!['mainnet','regtest'].includes(network)||
    typeof hex!=='string'||hex.length>200000||!/^(?:[0-9a-f]{2})+$/.test(hex)||
    typeof expectedTxid!=='string'||!HEX64.test(expectedTxid))fail('Invalid signed transaction request');
  const info=await rpc('getblockchaininfo');
  if(info?.chain!==(network==='mainnet'?'main':'regtest')||info.initialblockdownload!==false||
    !integer(info.blocks,0)||info.headers!==info.blocks)fail('Node unsynchronized or wrong network');
  const decoded=await rpc('decoderawtransaction',hex);
  if(decoded?.txid!==expectedTxid)fail('Signed transaction ID mismatch');
  const result=await rpc('testmempoolaccept',[hex]);
  if(!Array.isArray(result)||result.length!==1||result[0]?.txid!==expectedTxid||
     typeof result[0].allowed!=='boolean')fail('Invalid node acceptance response');
  return result[0].allowed?{allowed:true,txid:expectedTxid,feeSats:sats(result[0].fees?.base,1)}:
    {allowed:false,txid:expectedTxid,reason:String(result[0]['reject-reason']||'Rejected').slice(0,200)};
}
