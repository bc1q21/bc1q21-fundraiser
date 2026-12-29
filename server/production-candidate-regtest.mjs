// Production-shaped isolated rehearsal ONLY. No mainnet entrypoint,
// no full-set scans, wallet RPC, persistence, arbitrary URL or public
// operator controls. Shared instance protects ALL candidate operations.
import {createCorroboratedRegtestWindow} from './corroborated-discovery.mjs';
import {preflightSignedTransaction} from '../src/core-discovery.mjs';
import {validatePublicRequest} from './public-request.mjs';
import {RegtestRpcRejected} from './regtest-rpc.mjs';
const candidates=new WeakSet(),ID=/^[0-9a-f]{64}$/,P2SH=/^a914[0-9a-f]{40}87$/,P2WPKH=/^0014[0-9a-f]{40}$/;
const OPS=new Set(['tip','funding-window','release-window','receipt','preflight','broadcast']);
const METHODS=new Set(['getblockchaininfo','validateaddress','getblockhash','getrawtransaction','decoderawtransaction','gettxout','testmempoolaccept','sendrawtransaction']);
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const fail=()=>{throw Error('Candidate operation unavailable');};
function sats(v){
  if(typeof v!=='number'||!Number.isFinite(v)||v<=0||v>21000000||Number(v.toFixed(8))!==v)fail();
  return Number(BigInt(v.toFixed(8).replace('.','')));
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function createProductionCandidateRegtest({network,operatorApproved=false,rpc,fetcher,enabled,
  windowLimit=25,intervalMs=60000,maxLookups=2,maxOther=12,now=()=>performance.now(),deadlineMs=40000}={}){
  if(network!=='regtest'||operatorApproved!==true||typeof rpc!=='function'||typeof fetcher!=='function'||
    typeof enabled!=='function'||typeof now!=='function'||!int(windowLimit,1,25)||!int(intervalMs,1000,60000)||
    !int(maxLookups,2,10)||!int(maxOther,4,40)||!int(deadlineMs,100,40000))fail();
  let active=false,faulted=false,last=-Infinity,lookupStarts=[],otherStarts=[];
  const allowed=()=>{if(faulted||enabled()!==true)fail();};
  const candidate=Object.freeze({async execute(op,data){
    if(!OPS.has(op))return {status:404,body:{error:'Operation unavailable'}};
    try{validatePublicRequest(op,data);}catch{return {status:400,body:{error:'Invalid public request'}};}
    try{allowed();}catch{return {status:503,body:{error:'Candidate unavailable'}};}
    let t;
    try{t=now();if(!Number.isFinite(t)||t<last)fail();last=t;}
    catch{return {status:503,body:{error:'Candidate unavailable'}};}
    lookupStarts=lookupStarts.filter(x=>t-x<intervalMs);otherStarts=otherStarts.filter(x=>t-x<intervalMs);
    const isLookup=op==='funding-window'||op==='release-window',starts=isLookup?lookupStarts:otherStarts;
    if(active||starts.length>=(isLookup?maxLookups:maxOther))return {status:429,body:{error:'Candidate busy; retry explicitly'}};
    starts.push(t);active=true;
    const end=performance.now()+deadlineMs;
    let rpcCount=0;
    const check=()=>{allowed();if(performance.now()>=end)fail();};
    const core=async(method,...params)=>{
      check();if(!METHODS.has(method)||++rpcCount>(isLookup?5+4*windowLimit:6))fail();
      let result;
      try{result=await rpc(method,...params);}
      catch(e){
        // A parsed RPC rejection is a response, not a timeout. Only an
        // explicit known pruned/missing-parent result may fall back.
        if(!(e instanceof RegtestRpcRejected))faulted=true;
        else if(method==='getrawtransaction'&&![-1,-5].includes(e.code))faulted=true;
        throw Error('Candidate RPC unavailable');
      }
      check();return result;
    };
    async function tip(){
      const b=await core('getblockchaininfo');
      if(b?.chain!=='regtest'||b.initialblockdownload!==false||!int(b.blocks,0,0xffffffff)||b.headers!==b.blocks||
        !int(b.mediantime,500000000,0xffffffff)||!ID.test(b.bestblockhash||''))fail();
      return {network:'regtest',hash:b.bestblockhash,medianTimePast:b.mediantime,height:b.blocks};
    }
    try{
      const anchor=await tip();let result;
      if(op==='tip')result=anchor;
      else if(isLookup){
        const type=op==='funding-window'?P2WPKH:P2SH;
        // The discovery adapter also validates this address and anchors
        // before/after. Enforce route-specific script type first.
        const address=await core('validateaddress',data.address);
        if(address?.isvalid!==true||address.address!==data.address||!type.test(address.scriptPubKey||''))fail();
        const window=createCorroboratedRegtestWindow({network:'regtest',operatorApprovedIndexes:true,rpc:core,windowLimit,
          deadlineMs,maxUtxos:10000,maxRawBytes:8000000,fetcher:(url,opts)=>{check();return fetcher(url,opts);}});
        result=await window.discover(data.address);
        if(result.network!=='regtest'||result.complete!==false||result.confirmedComplete!==undefined||
          result.coverage!=='verified-known-outputs'||result.address!==data.address||
          result.fresh!==true||result.coreVerifiedReturnedOutputs!==true||result.publicIndexAgreement!==true||
          result.tip.hash!==anchor.hash||result.tip.medianTimePast!==anchor.medianTimePast||result.chainHeight!==anchor.height)fail();
      }else if(op==='receipt'){
        const out=await core('gettxout',data.txid,0,true);
        if(!out||out.bestblock!==anchor.hash||!int(out.confirmations,1,anchor.height+1)||
          out.coinbase!==false||!P2SH.test(out.scriptPubKey?.hex||''))fail();
        if(!same(anchor,await tip()))fail();
        result={network:'regtest',coverage:'exact-confirmed-outpoint',txid:data.txid,vout:0,
          confirmed:true,unspent:true,confirmations:out.confirmations,value:sats(out.value),
          scriptPubKey:out.scriptPubKey.hex,tip:{hash:anchor.hash,medianTimePast:anchor.medianTimePast},chainHeight:anchor.height};
      }else{
        const accept=await preflightSignedTransaction({rpc:core,network:'regtest',hex:data.hex,expectedTxid:data.txid});
        if(!accept.allowed||accept.feeSats!==data.feeSats)fail();
        if(op==='preflight')result={allowed:true,txid:data.txid,feeSats:accept.feeSats};
        else{
          await tip();check();
          const txid=await core('sendrawtransaction',data.hex,0.01,0);
          if(txid!==data.txid)fail();
          result={accepted:true,txid};
        }
      }
      check();return {status:200,body:result};
    }catch{return {status:503,body:{error:'Candidate data unavailable or submission uncertain; verify before retrying'}};}
    finally{active=false;}
  }});
  candidates.add(candidate);return candidate;
}
export const isProductionCandidateRegtest=value=>candidates.has(value);
