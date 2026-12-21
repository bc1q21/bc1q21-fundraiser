// Live enrollment only. No signing, submission, network, storage or approval.
import {createContract,recoverContract,fundingAddress} from './contract-engine.mjs';
import {dateToLocktime} from './contract-plan.mjs';
const SCHEMA='bc1q21-owner-live-enrollment-v1',SCOPE='owner-unfunded-pilot-only',AGE=1200000;
const fail=()=>{throw Error('Enrollment unavailable; stop and review');};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const int=(n,lo,hi)=>Number.isSafeInteger(n)&&n>=lo&&n<=hi;
const exact=(v,keys)=>v&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[0-9a-f]+$/.test(s);
const privateKeys=['schema','network','date','locktime','derivationPath','publicKey','redeemScript','scriptPubKey','address','words','pilot'];
const bytesHex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const recent=(t,now,max)=>int(t,1,Number.MAX_SAFE_INTEGER)&&int(now,1,Number.MAX_SAFE_INTEGER)&&t<=now+30000&&now-t<=max;
export function createLiveEnrollmentSession({now=()=>Date.now(),crypto=globalThis.crypto}={}){
  let rev=0,state='start',backup=null,contract=null,enrollment=null,raw=null,requestDigest=null;
  const clear=()=>{rev++;state='start';backup=contract=enrollment=raw=requestDigest=null;};
  function create(date){
    const t=now(),lock=dateToLocktime(date);
    if(state!=='start'||!crypto?.getRandomValues||!int(t,1,Number.MAX_SAFE_INTEGER)||lock<=t/1000||lock>t/1000+14*86400)fail();
    // Local future-date check only. The live reader independently checks
    // the actual chain MTP and date before accepting enrollment.
    const r=createContract({date,network:'mainnet',medianTimePast:Math.floor(t/1000),nowMs:t});
    contract=r.contract;backup={...r.recovery,pilot:SCHEMA};state='backup';
    return JSON.parse(JSON.stringify(backup));
  }
  async function verify(saved){
    if(state!=='backup'||!exact(saved,privateKeys)||saved.pilot!==SCHEMA||saved.network!=='mainnet'||
      typeof saved.words!=='string'||saved.words.length>256||!crypto?.subtle)fail();
    const restored=recoverContract(saved);
    if(!same({...restored,words:saved.words,pilot:SCHEMA},backup))fail();
    const t=now(),lock=dateToLocktime(contract.date);
    if(!int(t,1,Number.MAX_SAFE_INTEGER)||lock<=t/1000||lock>t/1000+14*86400)fail();
    const epoch=rev;state='verifying';
    const packet={schema:SCHEMA,scope:SCOPE,network:'mainnet',kind:'enrollment',id:bytesHex(crypto.getRandomValues(new Uint8Array(16))),
      createdMs:t,date:contract.date,fundingAddress:fundingAddress(saved),contractAddress:contract.address,
      publicKey:contract.publicKey,redeemScript:contract.redeemScript};
    const compact=JSON.stringify(packet);
    try{
      const d=bytesHex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(compact))));
      if(epoch!==rev)fail();
      enrollment=packet;raw=compact;requestDigest=d;
      // No private data retained by the enrollment state after verified backup.
      backup=null;contract=null;state='enrolled';return {raw,packet:{...enrollment},digest:d};
    }catch(e){if(epoch===rev)state='backup';throw e;}
  }
  function accept(line){
    if(state!=='enrolled'||typeof line!=='string'||line.length>2048)fail();
    const tag='OWNER_LIVE_ENROLLMENT_READBACK ';
    if(!line.trim().startsWith(tag))fail();
    let p;try{p=JSON.parse(line.trim().slice(tag.length));}catch{fail();}
    const t=now();
    if(!exact(p,['schema','scope','network','kind','id','enrollmentDigest','observedMs','height','tip','medianTimePast',
      'reportedConfirmed','reportedPending','verifiedOutputs','complete'])||
      p.schema!==SCHEMA||p.scope!==SCOPE||p.network!=='mainnet'||p.kind!=='readback'||p.id!==enrollment.id||
      p.enrollmentDigest!==requestDigest||!recent(enrollment.createdMs,t,AGE)||!recent(p.observedMs,t,300000)||
      p.observedMs<enrollment.createdMs-30000||!int(p.height,1,0xffffffff)||!hex(p.tip,64)||
      !int(p.medianTimePast,500000000,0xffffffff)||p.observedMs/1000-p.medianTimePast>21600||
      p.medianTimePast-p.observedMs/1000>7200||dateToLocktime(enrollment.date)<=p.medianTimePast||
      p.reportedConfirmed!==0||p.reportedPending!==0||p.verifiedOutputs!==0||p.complete!==false)fail();
    state='observed';return {height:p.height,tip:p.tip,medianTimePast:p.medianTimePast,reportedConfirmed:0,reportedPending:0,complete:false};
  }
  return Object.freeze({create,verify,accept,clear,status:()=>state});
}
