// Private-pilot independent confirmation; no write RPC or secret material.
import {createHash} from 'node:crypto';
import {verifyRestrictedCoreReadiness} from './restricted-core-rpc.mjs';
const fail=()=>{throw Error('Private payment confirmation unavailable');};
const id=/^[0-9a-f]{64}$/,script=/^(?:a914[0-9a-f]{40}87|0014[0-9a-f]{40})$/;
const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const exact=(o,ks)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const sha=x=>createHash('sha256').update(x,'ascii').digest('hex');
export function ownerPaymentProof(intent){
  const p=intent.packet;
  return {schema:1,kind:p.kind,txid:p.txid,digest:intent.digest,rawSha256:sha(p.hex),
    destinationScript:intent.destinationScript,netSats:intent.net,feeSats:p.feeSats,
    inputSats:p.inputSats,setupSats:p.kind==='funding'?1000:0,outpoints:intent.outpoints.map(x=>({...x}))};
}
export function validateOwnerPaymentProof(p){
  if(!exact(p,['schema','kind','txid','digest','rawSha256','destinationScript','netSats','feeSats','inputSats','setupSats','outpoints'])||
     p.schema!==1||!['funding','release'].includes(p.kind)||![p.txid,p.digest,p.rawSha256].every(x=>typeof x==='string'&&id.test(x))||
     typeof p.destinationScript!=='string'||!script.test(p.destinationScript)||
     !int(p.netSats,1000,100000)||!int(p.feeSats,1,2000)||!int(p.inputSats,1,100000)||
     p.setupSats!==(p.kind==='funding'?1000:0)||p.netSats+p.feeSats+p.setupSats!==p.inputSats||
     (p.kind==='funding'?(!p.destinationScript.startsWith('a914')||!int(p.netSats,10000,20000)||p.outpoints?.length!==1):!p.destinationScript.startsWith('0014'))||
     !Array.isArray(p.outpoints)||p.outpoints.length<1||p.outpoints.length>25||
     !p.outpoints.every(x=>exact(x,['txid','vout'])&&typeof x.txid==='string'&&id.test(x.txid)&&int(x.vout,0,0xfffffffe))||
     new Set(p.outpoints.map(x=>x.txid+':'+x.vout)).size!==p.outpoints.length)fail();
  return p;
}
export async function verifyOwnerConfirmedPayment(proof,rpc,{clock=()=>Date.now()}={}){
  const p=validateOwnerPaymentProof(proof),start=performance.now();
  const call=async(m,...args)=>{if(performance.now()-start>40000)fail();return rpc(m,...args);};
  const a=await verifyRestrictedCoreReadiness(call,'mainnet',{now:clock});
  const out=await call('gettxout',p.txid,0,true);
  if(!out||out.bestblock!==a.hash||out.coinbase!==false||!int(out.confirmations,1,a.height)||
     typeof out.value!=='number'||Math.round(out.value*1e8)!==p.netSats||out.scriptPubKey?.hex!==p.destinationScript)fail();
  const height=a.height-out.confirmations+1,block=await call('getblockhash',height);
  if(typeof block!=='string'||!id.test(block))fail();
  const raw=await call('getrawtransaction',p.txid,0,block);
  if(typeof raw!=='string'||raw.length>20000||!(/^(?:[0-9a-f]{2})+$/).test(raw)||sha(raw)!==p.rawSha256)fail();
  for(const x of p.outpoints)if(await call('gettxout',x.txid,x.vout,true)!==null)fail();
  const after=await call('gettxout',p.txid,0,true);
  if(after?.bestblock!==a.hash||after.confirmations!==out.confirmations||after.coinbase!==false||
     after.value!==out.value||after.scriptPubKey?.hex!==p.destinationScript)fail();
  const b=await verifyRestrictedCoreReadiness(call,'mainnet',{now:clock});
  if(JSON.stringify(a)!==JSON.stringify(b)||performance.now()-start>40000)fail();
  return {schema:1,kind:p.kind,txid:p.txid,digest:p.digest,confirmed:true,confirmations:out.confirmations,
    blockHeight:height,blockHash:block,netSats:p.netSats,feeSats:p.feeSats,tip:a.hash};
}
