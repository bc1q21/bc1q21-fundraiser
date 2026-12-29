// Root-issued one-transaction approval, read only from the fixed systemd
// credential mount. V2 binds exact signed bytes AND the owner's reviewed
// chain anchor. Old unanchored credentials are deliberately rejected.
import {createHash} from 'node:crypto';
import {open,constants} from 'node:fs/promises';
import {PRIVATE_PILOT_APPROVAL,validPrivatePilotApproval} from './systemd-reader-credential.mjs';
const ID=/^[0-9a-f]{64}$/,HEX=/^(?:[0-9a-f]{2})+$/;
const fail=()=>{throw Error('Private pilot approval unavailable');};
const hash=hex=>createHash('sha256').update(hex,'ascii').digest('hex');
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
export function parsePilotApproval(value,now=()=>Date.now()){
  const keys=['purpose','txid','digest','feeSats','reviewTip','reviewHeight','reviewMedianTimePast','reviewedMs','expiresMs'];
  if(!value||Object.getPrototypeOf(value)!==Object.prototype||Object.keys(value).length!==keys.length||
    !keys.every(k=>Object.hasOwn(value,k))||value.purpose!=='bc1q21-mainnet-one-shot-v2'||
    ![value.txid,value.digest,value.reviewTip].every(v=>typeof v==='string'&&ID.test(v))||
    !int(value.feeSats,1,1000000)||!int(value.reviewHeight,1,0xffffffff)||
    !int(value.reviewMedianTimePast,500000000,0xffffffff)||
    !int(value.reviewedMs,1,Number.MAX_SAFE_INTEGER-300000)||!int(value.expiresMs,1,Number.MAX_SAFE_INTEGER)||
    typeof now!=='function')fail();
  const {txid,digest,feeSats,reviewTip,reviewHeight,reviewMedianTimePast,reviewedMs,expiresMs}=value,start=now();
  // Approval may not outlive the original reviewed window. No clock skew
  // allowance can extend its expiry or revive an observed revocation.
  if(!int(start,1,Number.MAX_SAFE_INTEGER)||reviewedMs>start+30000||expiresMs<=start||
    expiresMs<=reviewedMs||expiresMs-reviewedMs>300000||
    reviewedMs/1000-reviewMedianTimePast>21600||reviewMedianTimePast-reviewedMs/1000>7200)fail();
  let last=start,revoked=false;
  const valid=()=>{const t=now();if(!int(t,1,Number.MAX_SAFE_INTEGER)||t<last||t>=expiresMs)revoked=true;last=t;return !revoked;};
  const permitsHex=hex=>valid()&&typeof hex==='string'&&hex.length<=200000&&HEX.test(hex)&&hash(hex)===digest;
  const permitsAnchor=anchor=>{
    if(!valid())return false;
    const keys=['network','hash','height','medianTimePast','validated'];
    if(!anchor||Object.getPrototypeOf(anchor)!==Object.prototype||Object.keys(anchor).length!==keys.length||
      !keys.every(k=>Object.hasOwn(anchor,k))||anchor.network!=='mainnet'||anchor.validated!==true||
      anchor.hash!==reviewTip||anchor.height!==reviewHeight||anchor.medianTimePast!==reviewMedianTimePast)revoked=true;
    return !revoked;
  };
  return Object.freeze({permitsHex,permitsAnchor,allows:body=>body?.txid===txid&&body.feeSats===feeSats&&permitsHex(body.hex)});
}
export async function loadPrivatePilotApproval(){
  const f=await open(PRIVATE_PILOT_APPROVAL,constants.O_RDONLY|constants.O_NOFOLLOW);
  try{
    const st=await f.stat();
    if(st.size<1||st.size>512||!await validPrivatePilotApproval(f,PRIVATE_PILOT_APPROVAL,st))fail();
    return parsePilotApproval(JSON.parse(await f.readFile('utf8')));
  }finally{await f.close();}
}
