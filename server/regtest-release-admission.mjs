// Isolated capacity experiment: one shared, in-process admission gate for
// explicitly approved regtest-only release-window fixture relays. No addresses,
// request bodies, timeouts that unlock work, persistence, or background queue.
const gates=new WeakSet();
const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
export function createRegtestReleaseAdmission({network,operatorApproved=false,
  maxStarts=2,intervalMs=60000,now=()=>performance.now()}={}){
  if(network!=='regtest'||operatorApproved!==true||!integer(maxStarts,2,10)||
    !integer(intervalMs,1000,600000)||typeof now!=='function')
    throw Error('Explicit bounded regtest admission required');
  let active=false,last=-Infinity,starts=[];
  const gate=Object.freeze({tryAcquire(){
    const t=now();
    if(!Number.isFinite(t)||t<last)throw Error('Invalid admission clock');
    last=t;starts=starts.filter(x=>t-x<intervalMs);
    if(active||starts.length>=maxStarts)return null;
    // Count every admitted attempt, including errors. Never queue and never
    // release while the underlying operation is still unresolved.
    starts.push(t);active=true;
    let released=false;
    return ()=>{if(!released){released=true;active=false;}};
  }});
  gates.add(gate);return gate;
}
export const isRegtestReleaseAdmission=gate=>gates.has(gate);
