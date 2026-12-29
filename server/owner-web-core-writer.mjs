// Fixed isolated live credential. Only the socket writer entrypoint loads
// this module. No generic send method, arbitrary endpoint, or wallet RPC.
import {getOwnerWebCredential} from './owner-web-core-reader.mjs';
import {verifyRestrictedCoreReadiness} from './restricted-core-rpc.mjs';
import {loadOwnerApproval} from './owner-web-approval.mjs';
const fail=()=>{throw Error('Private writer unavailable');};
export async function createOwnerCoreWriter({operatorApproved=false,enabled,automatic=false,publicMode=false}={}){
  if(operatorApproved!==true||enabled?.()!==true||(publicMode&&!automatic))fail();
  const secret=await getOwnerWebCredential('core-submitter',true);
  if(!/^bc1q21fundraiser-submit:[0-9a-f]{64}\n$/.test(secret))fail();
  const auth=Buffer.from(secret.trim(),'ascii').toString('base64');
  let seq=0,busy=false,attempted=false;
  const allowed=i=>enabled()===true&&!attempted&&(automatic===true||loadOwnerApproval(i));
  async function wire(method,params,denial=false){
    if(busy||enabled()!==true)fail();busy=true;
    let reader,response;
    try{
      const id=++seq;
      response=await fetch('http://127.0.0.1:8332/',{method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000),
        headers:{'Content-Type':'application/json',Authorization:'Basic '+auth},body:JSON.stringify({jsonrpc:'2.0',id,method,params})});
      if(denial){const ok=response.status===403;await response.body?.cancel();if(!ok)fail();return;}
      if(!response.ok||!response.body)fail();
      reader=response.body.getReader();let size=0;const parts=[];
      for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>4000000)fail();parts.push(value);}
      const r=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts,size)));
      if(r?.id!==id||r.error||!Object.hasOwn(r,'result')||enabled()!==true)fail();
      return r.result;
    }catch{try{await (reader?reader.cancel():response?.body?.cancel());}catch{}fail();}
    finally{reader?.releaseLock();busy=false;}
  }
  await verifyRestrictedCoreReadiness((method,...params)=>wire(method,params),'mainnet');
  await wire('gettxout',['00'.repeat(32),0,true],true);
  const rpc=async(i,method,...params)=>{
    if(!allowed(i))fail();
    if(!((['getblockchaininfo','getchainstates'].includes(method)&&params.length===0)||
      (method==='decoderawtransaction'&&params.length===1&&params[0]===i.packet.hex)||
      (method==='testmempoolaccept'&&params.length===2&&Array.isArray(params[0])&&params[0].length===1&&params[0][0]===i.packet.hex&&params[1]===0.01)))fail();
    const r=await wire(method,params);if(!allowed(i))fail();return r;
  };
  return Object.freeze({rpc,async submit(i,beforeDispatch){
    if(!allowed(i)||typeof beforeDispatch!=='function')fail();
    const anchor=await verifyRestrictedCoreReadiness((m,...p)=>rpc(i,m,...p),'mainnet');
    if(JSON.stringify(anchor)!==JSON.stringify(i.anchor)||beforeDispatch()!==true||!allowed(i))fail();
    attempted=true;
    try{const txid=await wire('sendrawtransaction',[i.packet.hex,0.01,0]);
      if(automatic===true&&txid===i.packet.txid)attempted=false;return txid;
    }finally{if(publicMode)attempted=false;} // durable per-input locks remain on uncertainty

  }});
}
