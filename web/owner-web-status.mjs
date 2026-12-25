// Temporary private operator status only. No private input or funding UI.
import {createOwnerWebClient} from './owner-web-client.mjs';
const $=id=>document.getElementById(id);
let controller=null;
async function check(){
  if(controller)return;
  controller=new AbortController();
  const signal=controller.signal;
  $('checkAgain').disabled=true;$('readerState').textContent='Checking private node access…';
  $('chainState').textContent='';$('feeState').textContent='';
  try{
    const client=createOwnerWebClient({signal:()=>signal});
    const cap=await client.capabilities();
    if(signal.aborted||cap.paymentsEnabled!==false)throw Error('Unexpected status');
    const tip=await client.tip();
    if(signal.aborted)throw Error('Session ended');
    $('readerState').textContent='Private read-only gateway is responding.';
    $('chainState').textContent='Validated Bitcoin mainnet height: '+tip.height.toLocaleString('en-US');
    try{
      const quote=await client.feeQuote();
      if(!signal.aborted)$('feeState').textContent='Current checked fee estimate: '+quote.rate+' sats/vB. No payment has been requested.';
    }catch{if(!signal.aborted)$('feeState').textContent='Fee estimate unavailable. Do not attempt a payment.';}
  }catch{if(!signal.aborted)$('readerState').textContent='Private readiness check unavailable. No payment capability.';}
  finally{if(!signal.aborted){controller=null;$('checkAgain').disabled=false;}}
}
$('checkAgain').onclick=check;
addEventListener('pagehide',()=>{controller?.abort();controller=null;$('chainState').textContent='';$('feeState').textContent='';});
addEventListener('pageshow',e=>{if(e.persisted)check();});
check();
