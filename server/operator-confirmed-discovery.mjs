// Private operator-only reconciliation; never import into a public relay.
// An independent full chainstate scan enumerates all confirmed outputs.
// Pending outputs are deliberately not represented as complete. Any confirmed
// output already spent in the local mempool blocks the entire view until the
// operator can reconcile the spend; no silent omissions.
import {createHybridDiscovery} from './hybrid-discovery.mjs';
const ID=/^[0-9a-f]{64}$/,SCRIPT=/^(?:a914[0-9a-f]{40}87|0014[0-9a-f]{40})$/;
const MAX=2100000000000000;
const fail=s=>{throw Error(s);};
const integer=(n,min=0,max=MAX)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
function sats(n){if(typeof n!=='number'||!Number.isFinite(n)||n<0||n>21000000||Number(n.toFixed(8))!==n)fail('Invalid Core amount');return Number(BigInt(n.toFixed(8).replace('.','')));}
function rowId(r){if(typeof r?.txid!=='string'||!ID.test(r.txid)||!integer(r.vout,0,0xfffffffe))fail('Invalid confirmed outpoint');return r.txid+':'+r.vout;}
function compare(a,b){return a.txid.localeCompare(b.txid)||a.vout-b.vout;}
export function createOperatorConfirmedDiscovery({rpc,network,fetcher,operatorApprovedScan=false,operatorApprovedIndex=false,
  maxUtxos=2000,maxRawBytes=8000000,now=()=>Date.now(),maxScanMs=180000}={}){
  if(operatorApprovedScan!==true||operatorApprovedIndex!==true||typeof rpc!=='function'||!['mainnet','regtest'].includes(network)||
    !integer(maxUtxos,1,10000)||!integer(maxScanMs,1000,300000)||typeof now!=='function')fail('Explicit private operator approval and bounded configuration required');
  const hybrid=createHybridDiscovery({rpc,network,fetcher,operatorApprovedIndex:true,maxUtxos,maxRawBytes});
  let active=false;
  async function anchor(){
    const b=await rpc('getblockchaininfo');
    if(b?.chain!==(network==='mainnet'?'main':'regtest')||b.initialblockdownload!==false||!integer(b.blocks,0,0xffffffff)||
      b.headers!==b.blocks||typeof b.bestblockhash!=='string'||!ID.test(b.bestblockhash)||!integer(b.mediantime,500000000,0xffffffff))fail('Core not synchronized');
    if(network==='mainnet'&&(now()/1000-b.mediantime>21600||b.mediantime>now()/1000+7200))fail('Stale Core chain');
    return {hash:b.bestblockhash,height:b.blocks,medianTimePast:b.mediantime};
  }
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  return {async discover(address){
    if(active)fail('Private reconciliation busy');active=true;
    try{
      if(typeof address!=='string'||!/^[A-Za-z0-9]{14,90}$/.test(address))fail('Invalid address');
      const v=await rpc('validateaddress',address);
      if(v?.isvalid!==true||v.address!==address||!SCRIPT.test(v.scriptPubKey||''))fail('Invalid network or address');
      const start=await anchor(),script=v.scriptPubKey,started=performance.now();
      const scan=await rpc('scantxoutset','start',['raw('+script+')']);
      if(performance.now()-started>maxScanMs)fail('Private scan exceeded operator time budget');
      if(scan?.success!==true||scan.bestblock!==start.hash||scan.height!==start.height||!Array.isArray(scan.unspents)||scan.unspents.length>maxUtxos)fail('Incomplete confirmed scan');
      const known=new Map();let total=0;
      for(const u of scan.unspents){
        const id=rowId(u);
        if(known.has(id)||u.scriptPubKey!==script||!integer(u.height,0,start.height))fail('Invalid confirmed scan output');
        const value=sats(u.amount);total+=value;if(!integer(total))fail('Invalid scan total');
        known.set(id,{value,confirmations:start.height-u.height+1});
      }
      if(sats(scan.total_amount)!==total)fail('Confirmed scan total mismatch');
      if(!same(start,await anchor()))fail('Chain changed during confirmed scan');
      // Fetch AFTER the scan to minimize the window between verified index,
      // current Core gettxout status and the final chain anchor.
      const external=await hybrid.discover(address);
      if(external.complete!==false||external.coreVerifiedReturnedOutputs!==true||
        external.network!==network||external.tip.hash!==start.hash||external.tip.medianTimePast!==start.medianTimePast||
        external.chainHeight!==start.height)fail('Index and independent scan anchor differ');
      const confirmed=external.utxos.filter(x=>x.confirmed===true).sort(compare);
      if(confirmed.length!==known.size)fail('Confirmed index omission or conflicting pending spend; retry');
      for(const r of confirmed){
        const expected=known.get(rowId(r));if(!expected||expected.value!==r.value||expected.confirmations!==r.confirmations)fail('Index and confirmed scan disagree');
        const state=await rpc('gettxout',r.txid,r.vout,true);
        if(!state||state.bestblock!==start.hash||state.confirmations!==expected.confirmations||
          state.scriptPubKey?.hex!==script||sats(state.value)!==expected.value||state.coinbase!==r.coinbase)fail('Confirmed output changed or has a pending spend; retry');
        known.delete(rowId(r));
      }
      if(known.size||!same(start,await anchor()))fail('Confirmed coverage changed; retry');
      // Do not promote to COMPLETE: only confirmed coverage was independently
      // established. The distinct scope must be explicitly acknowledged by
      // the offline recovery tool. Never use for connected receipt/funding.
      return {network,address,fresh:true,complete:false,confirmedComplete:true,coverage:'confirmed-only',
        completenessSource:'operator-core-confirmed-scan',pendingCoverage:'not-checked',
        tip:{hash:start.hash,medianTimePast:start.medianTimePast},chainHeight:start.height,utxos:confirmed};
    }finally{active=false;}
  }};
}
