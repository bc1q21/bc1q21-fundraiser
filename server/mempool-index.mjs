// Fixed, explicitly approved server-to-server public blockchain lookup.
// No cookie, authentication, campaign, user IP header, arbitrary URL,
// user-provided headers, redirect, transaction submission, or key material.
const MEMPOOL_BASE='https://mempool.space/api/';
const BLOCKSTREAM_BASE='https://blockstream.info/api/';
const ID=/^[0-9a-f]{64}$/;
const ADDRESS=/^[0-9A-Za-z]{14,90}$/;
const fail=()=>{throw Error('Public index unavailable or invalid; retry explicitly');};
function field(value,re){
  if(typeof value!=='string'||!re.test(value))throw Error('Invalid public lookup identifier');
  return value;
}
function createPublicIndex(base,{operatorApproved=false,fetcher=globalThis.fetch,timeoutMs=6000,maxBytes=4000000}={}){
  if(operatorApproved!==true||typeof fetcher!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<100||timeoutMs>15000||
    !Number.isSafeInteger(maxBytes)||maxBytes<1024||maxBytes>8000000)throw Error('Explicit bounded Mempool configuration required');
  async function get(path,json,signal){
    const own=AbortSignal.timeout(timeoutMs),combined=signal?AbortSignal.any([signal,own]):own;
    let response,reader;
    try{
      response=await fetcher(base+path,{method:'GET',redirect:'error',cache:'no-store',credentials:'omit',
        referrerPolicy:'no-referrer',headers:{Accept:json?'application/json':'text/plain'},signal:combined});
      if(!response.ok||response.redirected||!response.body)fail();
      const contentType=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
      if(contentType!==(json?'application/json':'text/plain'))fail();
      const declared=response.headers.get('content-length');
      if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>maxBytes))fail();
      reader=response.body.getReader();
      const chunks=[];let n=0;
      for(;;){
        const {done,value}=await reader.read();if(done)break;
        n+=value.byteLength;if(n>maxBytes)fail();chunks.push(value);
      }
      if(combined.aborted)fail();
      const value=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,n));
      return json?JSON.parse(value):value.trim();
    }catch{
      // Remote status text/body, URL, and identifiers must not leak to logs.
      try{if(reader)await reader.cancel();else if(response?.body)await response.body.cancel();}catch{}
      fail();
    }finally{reader?.releaseLock();}
  }
  return Object.freeze({
    tip:signal=>get('blocks/tip/hash',false,signal),
    utxos:(a,signal)=>get('address/'+field(a,ADDRESS)+'/utxo',true,signal),
    stats:(a,signal)=>get('address/'+field(a,ADDRESS),true,signal),
    raw:(id,signal)=>get('tx/'+field(id,ID)+'/hex',false,signal)
  });
}

// Fixed destinations only; no caller-selectable URL.
export const createMempoolIndex=options=>createPublicIndex(MEMPOOL_BASE,options);
export const createBlockstreamIndex=options=>createPublicIndex(BLOCKSTREAM_BASE,options);
