const ADDRESS='31h1vYVSYuKP6AhS86fbRdMw9XHieotbST';
const KEYS=['schema','purpose','network','scope','address','height','tip','medianTimePast','verifiedOutputs','totalSats','complete'];
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const fail=()=>{throw Error('Invalid fixed public reader observation');};
export function parseReaderReadback(text){
  if(typeof text!=='string'||text.length>2048)fail();
  const raw=text.trim().replace(/^OWNER_PUBLIC_READBACK /,'');
  let x;try{x=JSON.parse(raw);}catch{fail();}
  if(!x||Object.getPrototypeOf(x)!==Object.prototype||Object.keys(x).length!==KEYS.length||
     !KEYS.every(k=>Object.hasOwn(x,k))||x.schema!==1||
     x.purpose!=='bc1q21-fixed-reader-observation'||x.network!=='mainnet'||
     x.scope!=='fixed-public-fixture-only'||x.address!==ADDRESS||x.complete!==false||
     typeof x.tip!=='string'||!/^[0-9a-f]{64}$/.test(x.tip)||
     !int(x.height,1,0xffffffff)||!int(x.medianTimePast,500000000,0xffffffff)||
     !int(x.verifiedOutputs,1,16)||!int(x.totalSats,x.verifiedOutputs,2100000000000000))fail();
  return Object.freeze({...x});
}
export function installReaderReadback(document){
  const $=id=>document.getElementById(id);
  function clear(){ $('proof').value='';$('result').hidden=true;$('height').textContent='';$('tip').textContent='';$('time').textContent='';$('outputs').textContent='';$('sats').textContent='';$('status').textContent=''; }
  function inspect(){
    $('result').hidden=true;
    for(const id of ['height','tip','time','outputs','sats'])$(id).textContent='';
    try{
      const x=parseReaderReadback($('proof').value);
      $('height').textContent=x.height.toLocaleString('en-US');
      $('tip').textContent=x.tip;
      $('time').textContent=new Date(x.medianTimePast*1000).toISOString();
      $('outputs').textContent=String(x.verifiedOutputs);
      $('sats').textContent=x.totalSats.toLocaleString('en-US')+' sats';
      $('result').hidden=false;
      $('status').textContent='Accepted fixed-fixture readback. No live connection.';
    }catch{$('status').textContent='Readback rejected. Paste only the exact OWNER_PUBLIC_READBACK line.';}
    finally{$('proof').value='';}
  }
  $('inspect').addEventListener('click',inspect);
  $('clear').addEventListener('click',clear);
  globalThis.addEventListener('pagehide',clear);
  globalThis.addEventListener('pageshow',e=>{if(e.persisted)clear();});
}
