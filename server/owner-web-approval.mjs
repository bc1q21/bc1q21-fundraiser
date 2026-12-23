// A fresh root-issued authorization is required for this exact public intent.
// The root permit is not issued by HTTP, and cannot reuse a V2 pilot approval.
import {lstatSync,openSync,readFileSync,fstatSync,closeSync,constants,fsyncSync,writeFileSync,unlinkSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
const fail=()=>{throw Error('Private payment authorization unavailable');};
const id=/^[0-9a-f]{64}$/;
export const APPROVAL_DIR='/run/bc1q21-fundraiser-web-write-control';
export const JOURNAL_DIR='/var/lib/bc1q21-fundraiser-web-write';
const exact=(o,keys)=>o&&Object.getPrototypeOf(o)===Object.prototype&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export function ownerApprovalMatches(raw,intent,now){
  if(!exact(raw,['purpose','digest','txid','issuedMs','expiresMs'])||raw.purpose!=='bc1q21-owner-web-payment-v1'||
    raw.digest!==intent.digest||raw.txid!==intent.packet.txid||
    !Number.isSafeInteger(now)||!Number.isSafeInteger(raw.issuedMs)||!Number.isSafeInteger(raw.expiresMs)||
    raw.issuedMs>now||raw.expiresMs<=now||raw.expiresMs-raw.issuedMs>300000)return false;
  return true;
}
export function loadOwnerApproval(intent,now=Date.now()){
  let fd;
  try{
    const d=lstatSync(APPROVAL_DIR);
    if(!d.isDirectory()||d.uid!==0||d.gid!==0||(d.mode&0o7777)!==0o755)return false;
    fd=openSync(join(APPROVAL_DIR,'approval.json'),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    const s=fstatSync(fd);
    if(!s.isFile()||s.uid!==0||s.gid!==0||s.nlink!==1||(s.mode&0o7777)!==0o444||s.size<1||s.size>512)return false;
    const raw=readFileSync(fd,'utf8'),after=fstatSync(fd);
    if(s.ino!==after.ino||s.size!==after.size||s.mtimeMs!==after.mtimeMs||s.ctimeMs!==after.ctimeMs)return false;
    return ownerApprovalMatches(JSON.parse(raw),intent,now);
  }catch{return false;}finally{if(fd!==undefined)closeSync(fd);}
}
// Retain both an unresolved global marker and a permanent txid record.
// Legacy pilot sends require independent owner reconciliation. Automatic
// mode closes only acknowledged attempts; permanent records are retained.
// No raw transaction or secrets.
export function createOwnerPaymentJournal(directory=JOURNAL_DIR,{automatic=false}={}){
  if(!isAbsolute(directory))fail();
  const check=()=>{const d=lstatSync(directory);if(!d.isDirectory()||d.uid!==process.getuid()||(d.mode&0o7777)!==0o700)fail();};
  const absent=name=>{try{lstatSync(join(directory,name));return false;}catch(e){if(e.code!=='ENOENT')throw e;check();return true;}};
  const durable=(name,value)=>{
    const fd=openSync(join(directory,name),constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|constants.O_NOFOLLOW,0o600);
    try{writeFileSync(fd,JSON.stringify(value)+'\n');fsyncSync(fd);}finally{closeSync(fd);}
    const dir=openSync(directory,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
    try{fsyncSync(dir);}finally{closeSync(dir);}
  };
  check();let fault=false;
  return Object.freeze({
    ready(){try{check();return !fault&&absent('unresolved.json');}catch{return false;}},
    available(intent){try{return this.ready()&&id.test(intent.packet.txid)&&absent(intent.packet.txid+'.attempt.json');}catch{return false;}},
    begin(intent){
      if(!this.available(intent))fail();
      const record={kind:intent.packet.kind,txid:intent.packet.txid,digest:intent.digest};
      try{durable('unresolved.json',record);durable(record.txid+'.attempt.json',record);}catch{fault=true;fail();}
    },
    accepted(intent){
      try{
        check();
        const record=JSON.parse(readFileSync(join(directory,'unresolved.json'),'utf8'));
        if(record.txid!==intent.packet.txid||record.digest!==intent.digest||record.kind!==intent.packet.kind)fail();
        durable(intent.packet.txid+'.accepted.json',{txid:intent.packet.txid,digest:intent.digest});
        // In the explicitly enabled automatic owner build only, close a
        // positively acknowledged attempt; uncertain attempts stay blocked.
        if(automatic){
          unlinkSync(join(directory,'unresolved.json'));
          const fd=openSync(directory,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
          try{fsyncSync(fd);}finally{closeSync(fd);}
        }
      }catch{fault=true;fail();}
    }
  });
}
