// Exact public transport schemas. No campaign data, keys or arbitrary RPC.
const MAX_FEE_SATS=1000000;
const fail=()=>{throw Error('Invalid request');};
export function exactKeys(value,keys){
  if(!value||Object.getPrototypeOf(value)!==Object.prototype||Object.keys(value).length!==keys.length||
    !keys.every(key=>Object.hasOwn(value,key)))fail();
  return value;
}
export function validatePublicRequest(op,data){
  if(op==='snapshot'||op==='release-window'||op==='funding-window'){
    exactKeys(data,['address']);if(typeof data.address!=='string'||!/^[0-9A-Za-z]{14,90}$/.test(data.address))fail();
  }else if(op==='tip'){exactKeys(data,[]);}
  else if(op==='receipt'){exactKeys(data,['txid']);if(typeof data.txid!=='string'||!/^[0-9a-f]{64}$/.test(data.txid))fail();}
  else if(op==='preflight'||op==='broadcast'){
    exactKeys(data,op==='broadcast'?['hex','txid','feeSats','approved']:['hex','txid','feeSats']);
    if(typeof data.hex!=='string'||data.hex.length>200000||!/^(?:[0-9a-f]{2})+$/.test(data.hex)||
      typeof data.txid!=='string'||!/^[0-9a-f]{64}$/.test(data.txid)||!Number.isSafeInteger(data.feeSats)||
      data.feeSats<=0||data.feeSats>MAX_FEE_SATS||(op==='broadcast'&&data.approved!==true))fail();
  }else fail();
  return data;
}
