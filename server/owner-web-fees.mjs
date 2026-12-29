// A bounded server-to-server estimate, not a transaction acceptance test.
// Fixed endpoints, no address or owner data, no shared RPC role extension.
import {PILOT_LIMITS,paymentLimits} from '../src/owner-web-policy.mjs';
const fail=()=>{throw Error('Owner fee estimate unavailable');};
const URLS=Object.freeze(['https://mempool.space/api/v1/fees/recommended','https://blockstream.info/api/fee-estimates']);
const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0&&n<=1000;
export async function ownerFeeEstimate({fetcher=globalThis.fetch,now=()=>Date.now(),enabled,publicMode=false}={}){
  if(typeof fetcher!=='function'||typeof enabled!=='function'||enabled()!==true)fail();
  const start=now(),signal=AbortSignal.timeout(6000);
  async function load(url){
    let reader,response;
    try{
      response=await fetcher(url,{method:'GET',redirect:'error',cache:'no-store',credentials:'omit',
        referrerPolicy:'no-referrer',headers:{Accept:'application/json'},signal});
      if(!response.ok||response.redirected||!response.body||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type')||''))fail();
      const length=response.headers.get('content-length');
      if(length!==null&&(!/^\d+$/.test(length)||+length>8192))fail();
      reader=response.body.getReader();let size=0;const chunks=[];
      for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192)fail();chunks.push(value);}
      if(signal.aborted||enabled()!==true)fail();
      return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,size)));
    }catch{try{await (reader?reader.cancel():response?.body?.cancel());}catch{}fail();}
    finally{reader?.releaseLock();}
  }
  const [a,b]=await Promise.all(URLS.map(load));
  const x=a?.halfHourFee,y=b?.['3'],minimum=a?.minimumFee;
  if(!positive(x)||!positive(y)||!positive(minimum)||Math.abs(x-y)>Math.max(3,Math.min(x,y)*3))fail();
  const rate=Math.ceil(Math.max(x,y,minimum,1)),issuedMs=now();
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(issuedMs)||issuedMs<start||
    issuedMs-start>6000||enabled()!==true||signal.aborted||rate*PILOT_LIMITS.fundingVbytes>paymentLimits(publicMode).feeMax)fail();
  return Object.freeze({network:'mainnet',source:'two-public-estimates',rate,issuedMs,expiresMs:issuedMs+PILOT_LIMITS.quoteLifetimeMs});
}
