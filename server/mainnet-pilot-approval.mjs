// Root-issued one-transaction approval, read only from the fixed systemd
// credential mount. No seed, signed bytes, campaign record, or public API.
import {createHash} from 'node:crypto';
import {open,constants} from 'node:fs/promises';
import {PRIVATE_PILOT_APPROVAL,validPrivatePilotApproval} from './systemd-reader-credential.mjs';
const ID=/^[0-9a-f]{64}$/,HEX=/^(?:[0-9a-f]{2})+$/;
const fail=()=>{throw Error('Private pilot approval unavailable');};
const hash=hex=>createHash('sha256').update(hex,'ascii').digest('hex');
export function parsePilotApproval(value,now=()=>Date.now()){
  const keys=['purpose','txid','digest','feeSats','expiresMs'];
  if(!value||Object.getPrototypeOf(value)!==Object.prototype||Object.keys(value).length!==keys.length||
    !keys.every(k=>Object.hasOwn(value,k))||value.purpose!=='bc1q21-mainnet-one-shot-v1'||
    typeof value.txid!=='string'||!ID.test(value.txid)||typeof value.digest!=='string'||!ID.test(value.digest)||
    !Number.isSafeInteger(value.feeSats)||value.feeSats<1||value.feeSats>1000000||
    !Number.isSafeInteger(value.expiresMs)||typeof now!=='function')fail();
  const {txid,digest,feeSats,expiresMs}=value,start=now();
  if(!Number.isSafeInteger(start)||expiresMs<=start||expiresMs-start>900000)fail();
  let last=start,revoked=false;
  const valid=()=>{const t=now();if(!Number.isSafeInteger(t)||t<last||t>=expiresMs)revoked=true;last=t;return !revoked;};
  const permitsHex=hex=>valid()&&typeof hex==='string'&&hex.length<=200000&&HEX.test(hex)&&hash(hex)===digest;
  return Object.freeze({permitsHex,allows:body=>body?.txid===txid&&body.feeSats===feeSats&&permitsHex(body.hex)});
}
export async function loadPrivatePilotApproval(){
  const f=await open(PRIVATE_PILOT_APPROVAL,constants.O_RDONLY|constants.O_NOFOLLOW);
  try{
    const st=await f.stat();
    if(st.size<1||st.size>512||!await validPrivatePilotApproval(f,PRIVATE_PILOT_APPROVAL,st))fail();
    return parsePilotApproval(JSON.parse(await f.readFile('utf8')));
  }finally{await f.close();}
}
