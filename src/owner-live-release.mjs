// Private exact-output release session. No RPC, storage, broadcast or key output.
import {recoverContract,fundingAddress,reviewExactOwnerMainnetRelease,signExactOwnerMainnetRelease} from './contract-engine.mjs';
import {dateToLocktime,redeemScriptFor,INPUT_SEQUENCE} from './contract-plan.mjs';
import {MAINNET_SETUP_FEE_ADDRESS} from './mainnet-policy.mjs';
const ENROLL='bc1q21-owner-live-enrollment-v1', SCHEMA='bc1q21-owner-live-release-v1';
const LEASE=1800000;
const fail=code=>{throw Error(code);};
const exact=(x,keys)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const int=(x,lo,hi)=>Number.isSafeInteger(x)&&x>=lo&&x<=hi;
const id=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const clone=x=>JSON.parse(JSON.stringify(x));
const digest=async(s,c)=>Array.from(new Uint8Array(await c.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const policyKeys=['enrollment','enrollmentDigest','fundingTxid','fundingDigest','blockHeight','blockHash','destination','feeRate','maxTotalFeeSats'];
const enrollmentKeys=['schema','scope','network','kind','id','createdMs','date','fundingAddress','contractAddress','publicKey','redeemScript'];
const backupKeys=['schema','network','date','locktime','derivationPath','publicKey','redeemScript','scriptPubKey','address','words','pilot'];
const snapshotKeys=['schema','scope','network','enrollmentDigest','fundingTxid','fundingDigest','blockHeight','blockHash','vout','valueSats','confirmations','observedMs','height','tip','medianTimePast','locktime','releaseMature','complete','sourceSpent','contractUnspent','broadcast','rawHex'];
export async function createOwnerLiveReleaseSession(policy,{now=()=>Date.now(),crypto=globalThis.crypto,btc=globalThis.btcSigner}={}){
  if(!crypto?.subtle||!btc?.Transaction||!exact(policy,policyKeys)||
    ![policy.enrollmentDigest,policy.fundingTxid,policy.fundingDigest,policy.blockHash].every(id)||
    !int(policy.blockHeight,1,0xffffffff)||!int(policy.feeRate,1,9)||
    !int(policy.maxTotalFeeSats,210*policy.feeRate,2000))fail('POLICY_INVALID');
  const p=clone(policy),e=p.enrollment,lock=dateToLocktime(e?.date);
  const codec=btc.Address(btc.NETWORK);
  function address(a){try{const d=codec.decode(a);return d.type==='wpkh'&&codec.encode(d)===a&&a!==MAINNET_SETUP_FEE_ADDRESS;}catch{return false;}}
  if(!exact(e,enrollmentKeys)||e.schema!==ENROLL||e.scope!=='owner-unfunded-pilot-only'||e.network!=='mainnet'||
    e.kind!=='enrollment'||!/^[0-9a-f]{32}$/.test(e.id)||!int(e.createdMs,1,Number.MAX_SAFE_INTEGER)||
    !address(e.fundingAddress)||!address(p.destination)||e.redeemScript!==redeemScriptFor(lock,e.publicKey)||
    btc.p2sh({script:btc.hex.decode(e.redeemScript)},btc.NETWORK).address!==e.contractAddress||
    await digest(JSON.stringify(e),crypto)!==p.enrollmentDigest)fail('POLICY_INVALID');
  let state='start',snapshot=null,snapshotDigest=null,recovery=null,review=null,busy=false,epoch=0,last=0;
  function clock(){const t=now();if(!int(t,1,Number.MAX_SAFE_INTEGER)||t<last)fail('CLOCK_INVALID');last=t;return t;}
  function fresh(){const t=clock();return snapshot&&t/1000>lock&&t>=snapshot.observedMs-30000&&t-snapshot.observedMs<=LEASE;}
  function clear(){epoch++;state='start';snapshot=snapshotDigest=recovery=review=null;busy=false;}
  async function accept(line){
    if(state!=='start'||busy||typeof line!=='string'||line.length>8192)fail('SNAPSHOT_INVALID');
    if(line.trim().startsWith('OWNER_LIVE_RELEASE_WAIT '))fail('NOT_MATURE');
    const tag='OWNER_LIVE_RELEASE_SNAPSHOT ';
    if(!line.trim().startsWith(tag))fail('SNAPSHOT_INVALID');
    let x;try{x=JSON.parse(line.trim().slice(tag.length));}catch{fail('SNAPSHOT_INVALID');}
    const t=clock();
    if(!exact(x,snapshotKeys)||x.schema!=='bc1q21-owner-release-observation-v1'||x.scope!=='owner-exact-contract-outpoint-only'||
      x.network!=='mainnet'||x.enrollmentDigest!==p.enrollmentDigest||x.fundingTxid!==p.fundingTxid||x.fundingDigest!==p.fundingDigest||
      x.blockHeight!==p.blockHeight||x.blockHash!==p.blockHash||x.vout!==0||x.valueSats!==10000||!id(x.tip)||
      !int(x.height,p.blockHeight,0xffffffff)||x.confirmations!==x.height-p.blockHeight+1||
      !int(x.observedMs,t-LEASE,t+30000)||!int(x.medianTimePast,lock+1,0xffffffff)||
      x.observedMs/1000-x.medianTimePast>21600||x.medianTimePast-x.observedMs/1000>7200||
      x.locktime!==lock||x.releaseMature!==true||x.complete!==false||x.sourceSpent!==true||x.contractUnspent!==true||
      x.broadcast!==false||t/1000<=lock||typeof x.rawHex!=='string'||!(/^(?:[0-9a-f]{2}){100,1000}$/).test(x.rawHex))fail('SNAPSHOT_INVALID');
    const generation=epoch;busy=true;
    try{
      if(await digest(x.rawHex,crypto)!==p.fundingDigest||generation!==epoch)fail('SNAPSHOT_INVALID');
      const parent=btc.Transaction.fromRaw(btc.hex.decode(x.rawHex),{allowUnknownOutputs:true,allowUnknownInputs:true});
      if(parent.id!==p.fundingTxid||parent.hex!==x.rawHex||parent.outputsLength!==3||parent.inputsLength!==1||
        parent.getOutput(0).amount!==10000n||btc.hex.encode(parent.getOutput(0).script)!==btc.hex.encode(btc.p2sh({script:btc.hex.decode(e.redeemScript)},btc.NETWORK).script))fail('SNAPSHOT_INVALID');
      const d=await digest(JSON.stringify(x),crypto);if(generation!==epoch)fail('SESSION_CLEARED');
      snapshot=clone(x);snapshotDigest=d;state='snapshot';return {height:x.height,confirmations:x.confirmations,valueSats:10000,locktime:lock};
    }finally{if(generation===epoch)busy=false;}
  }
  function load(saved){
    if(state!=='snapshot'||busy)fail('REVIEW_STATE');
    if(!fresh())fail('REVIEW_EXPIRED');
    if(!exact(saved,backupKeys)||saved.network!=='mainnet'||saved.pilot!==ENROLL||typeof saved.words!=='string'||saved.words.length>256)fail('RECOVERY_FILE_INVALID');
    let c;try{c=recoverContract(saved);if(fundingAddress(saved)!==e.fundingAddress)fail('RECOVERY_MISMATCH');}catch{fail('RECOVERY_MISMATCH');}
    if(c.address!==e.contractAddress||c.date!==e.date||c.publicKey!==e.publicKey||c.redeemScript!==e.redeemScript||c.locktime!==lock)fail('RECOVERY_MISMATCH');
    const r=reviewExactOwnerMainnetRelease({contract:c,snapshot,fundingTxid:p.fundingTxid,destination:p.destination,
      feeRate:p.feeRate,maxTotalFeeSats:p.maxTotalFeeSats});
    recovery={...c,words:saved.words,pilot:ENROLL};review=r;state='review';
    return {contractAddress:c.address,destination:p.destination,inputSats:10000,feeSats:r.feeSats,outputSats:r.outputSats,
      locktime:lock,height:snapshot.height,confirmations:snapshot.confirmations,complete:false};
  }
  async function sign({approved=false,acknowledgeExactOutpoint=false}={}){
    if(state!=='review'||busy||approved!==true||acknowledgeExactOutpoint!==true||!fresh())fail('SIGNING_NOT_APPROVED_OR_EXPIRED');
    const g=epoch;busy=true;
    try{
      const signed=signExactOwnerMainnetRelease({recovery,snapshot,fundingTxid:p.fundingTxid,approvedReview:review,acknowledgeExactOutpoint:true});
      const parsed=btc.Transaction.fromRaw(btc.hex.decode(signed.hex),{allowUnknownInputs:true});
      const input=parsed.getInput(0),out=parsed.getOutput(0);
      if(parsed.id!==signed.txid||parsed.hex!==signed.hex||parsed.version!==2||parsed.lockTime!==lock||parsed.hasWitnesses||
        parsed.inputsLength!==1||parsed.outputsLength!==1||btc.hex.encode(input.txid)!==p.fundingTxid||input.index!==0||
        input.sequence!==INPUT_SEQUENCE||out.amount!==BigInt(review.outputSats)||btc.hex.encode(out.script)!==review.batch.destinationScript||
        signed.inputSats!==10000||signed.feeSats!==review.feeSats||signed.outputSats!==review.outputSats)fail('SIGNED_TRANSACTION_MISMATCH');
      const d=await digest(signed.hex,crypto);
      if(g!==epoch||!fresh())fail('REVIEW_EXPIRED');
      const packet={schema:SCHEMA,scope:'owner-signed-release-only',network:'mainnet',kind:'signed-release',enrollmentDigest:p.enrollmentDigest,
        fundingTxid:p.fundingTxid,fundingVout:0,fundingDigest:p.fundingDigest,snapshotDigest,reviewTip:snapshot.tip,
        reviewHeight:snapshot.height,reviewMedianTimePast:snapshot.medianTimePast,reviewedMs:snapshot.observedMs,createdMs:clock(),
        locktime:lock,destination:p.destination,inputSats:10000,feeSats:signed.feeSats,outputSats:signed.outputSats,txid:signed.txid,digest:d,hex:signed.hex};
      snapshot=snapshotDigest=recovery=review=null;state='signed';
      return {packet,summary:{txid:packet.txid,digest:d,feeSats:packet.feeSats,outputSats:packet.outputSats}};
    }catch(error){if(g===epoch){snapshot=snapshotDigest=recovery=review=null;state='stopped';}throw error;}
    finally{if(g===epoch)busy=false;}
  }
  return Object.freeze({status:()=>state,accept,load,sign,clear});
}
