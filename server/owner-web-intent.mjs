// Public signed transaction intent. No mnemonic, xpub, key, campaign or
// caller-selected RPC endpoint. Only reviewed CLTV/P2WPKH transaction shapes.
globalThis.window=globalThis;
await import('../vendor/btc-signer.js');
import {createHash} from 'node:crypto';
import {dateToLocktime,redeemScriptFor,INPUT_SEQUENCE} from '../src/contract-plan.mjs';
import {MAINNET_SETUP_FEE_ADDRESS} from '../src/mainnet-policy.mjs';
import {paymentLimits} from '../src/owner-web-policy.mjs';
const b=globalThis.btcSigner;
const fail=()=>{throw Error('Owner transaction intent rejected');};
const id=/^[0-9a-f]{64}$/,key=/^(02|03)[0-9a-f]{64}$/;
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const fields=['kind','hex','txid','feeSats','source','date','publicKey','destination','rate','inputSats','tip','height','mtp'];
const script=(address,type)=>{
  const codec=b.Address(b.NETWORK),a=codec.decode(address);
  if(a.type!==type||codec.encode(a)!==address)fail();
  return b.hex.encode(b.OutScript.encode(a));
};
export function parseOwnerIntent(raw,{publicMode=false}={}){
  const limits=paymentLimits(publicMode);
  if(!raw||Object.getPrototypeOf(raw)!==Object.prototype||Object.keys(raw).length!==fields.length||
    !fields.every(k=>Object.hasOwn(raw,k))||!['funding','release'].includes(raw.kind)||
    typeof raw.hex!=='string'||raw.hex.length>(publicMode?limits.signedHexMax:20000)||!(/^(?:[0-9a-f]{2})+$/).test(raw.hex)||
    ![raw.txid,raw.tip].every(x=>typeof x==='string'&&id.test(x))||
    typeof raw.publicKey!=='string'||!key.test(raw.publicKey)||
    !int(raw.height,1,0xffffffff)||!int(raw.mtp,500000000,0xffffffff)||
    !int(raw.rate,1,1000)||!int(raw.feeSats,1,limits.feeMax)||!int(raw.inputSats,1,limits.releaseInputMax)||
    typeof raw.source!=='string'||typeof raw.destination!=='string'||raw.source.length>90||raw.destination.length>90)fail();
  const p=Object.freeze(Object.fromEntries(fields.map(k=>[k,raw[k]])));
  const lock=dateToLocktime(p.date),redeem=redeemScriptFor(lock,p.publicKey);
  b.p2wpkh(b.hex.decode(p.publicKey),b.NETWORK);
  const contract=b.p2sh({script:b.hex.decode(redeem)},b.NETWORK),fund=p.kind==='funding';
  const source=script(p.source,fund?'wpkh':'sh'),destination=script(p.destination,fund?'sh':'wpkh');
  if((fund?p.destination:p.source)!==contract.address||p.source===p.destination||
     p.source===MAINNET_SETUP_FEE_ADDRESS||p.destination===MAINNET_SETUP_FEE_ADDRESS)fail();
  const tx=b.Transaction.fromRaw(b.hex.decode(p.hex),{allowUnknownInputs:true});
  if(tx.hex!==p.hex||tx.id!==p.txid||tx.version!==2||tx.lockTime!==(fund?0:lock)||
     tx.hasWitnesses!==fund||tx.inputsLength<1||tx.inputsLength>(fund?1:limits.releaseInputsMax)||
     tx.outputsLength!==(fund?2:1)||p.feeSats<tx.vsize*p.rate)fail();
  const outpoints=[],seen=new Set();
  for(let i=0;i<tx.inputsLength;i++){
    const x=tx.getInput(i),txid=b.hex.encode(x.txid),vout=x.index,k=txid+':'+vout;
    if(!id.test(txid)||txid==='0'.repeat(64)||!int(vout,0,0xfffffffe)||x.sequence!==INPUT_SEQUENCE||seen.has(k))fail();
    seen.add(k);outpoints.push({txid,vout});
    if(fund){
      const w=x.finalScriptWitness;
      if(x.finalScriptSig.length||w?.length!==2||w[0].at(-1)!==1||
        b.hex.encode(b.p2wpkh(w[1],b.NETWORK).script)!==source)fail();
    }else{
      const pushes=b.Script.decode(x.finalScriptSig);
      if(pushes.length!==2||!(pushes[0] instanceof Uint8Array)||pushes[0].at(-1)!==1||
        !(pushes[1] instanceof Uint8Array)||b.hex.encode(pushes[1])!==redeem)fail();
    }
  }
  const output=tx.getOutput(0),net=Number(output.amount);
  if(b.hex.encode(output.script)!==destination||!int(net,1,p.inputSats))fail();
  if(fund){
    const setup=tx.getOutput(1);
    if(!int(net,limits.contributionMin,limits.contributionMax)||p.inputSats>limits.fundingInputMax||
       setup.amount!==1000n||b.hex.encode(setup.script)!==script(MAINNET_SETUP_FEE_ADDRESS,'wpkh')||
       p.feeSats!==limits.fundingVbytes*p.rate||p.inputSats!==net+1000+p.feeSats||p.mtp>=lock)fail();
  }else if(p.mtp<=lock||net<1000||net!==p.inputSats-p.feeSats||p.feeSats!==(50+160*tx.inputsLength)*p.rate)fail();
  const digest=createHash('sha256').update(JSON.stringify(p),'utf8').digest('hex');
  return Object.freeze({packet:p,digest,lock,sourceScript:source,destinationScript:destination,net,
    outpoints:Object.freeze(outpoints),anchor:Object.freeze({network:'mainnet',height:p.height,hash:p.tip,medianTimePast:p.mtp,validated:true})});
}
export function ownerIntentSummary(i){
  const p=i.packet;
  return {network:'mainnet',kind:p.kind,digest:i.digest,txid:p.txid,source:p.source,destination:p.destination,
    date:p.date,inputSats:p.inputSats,feeSats:p.feeSats,setupSats:p.kind==='funding'?1000:0,netSats:i.net,
    tip:p.tip,height:p.height,mtp:p.mtp};
}
export async function verifyOwnerIntent(i,read,now=Date.now(),{allowPendingFunding=false,publicMode=false}={}){
  const p=i.packet,fund=p.kind==='funding',limits=paymentLimits(publicMode);
  if(!int(now,1,Number.MAX_SAFE_INTEGER)||(fund?now/1000>=i.lock:now/1000<=i.lock))fail();
  const r=await read.execute(fund?'funding-window':'release-window',{address:p.source}),s=r?.body;
  const pending=fund&&allowPendingFunding===true&&s?.pendingCoverage==='verified-known-funding-output';
  if(r?.status!==200||s?.network!=='mainnet'||Object.hasOwn(s,'rehearsal')||s.address!==p.source||
    s.fresh!==true||s.complete!==false||s.coverage!=='verified-known-outputs'||s.publicIndexAgreement!==true||s.coreVerifiedReturnedOutputs!==true||
    s.tip?.hash!==p.tip||s.tip?.medianTimePast!==p.mtp||s.chainHeight!==p.height||
    !Array.isArray(s.utxos)||(fund&&!pending&&s.reportedPendingCount!==0))fail();
  let selected=s.utxos;
  if(publicMode&&!fund){
    if(!int(s.reportedConfirmedCount,1,10000)||!int(s.windowLimit,1,limits.releaseInputsMax)||
       s.utxos.length!==Math.min(s.reportedConfirmedCount,s.windowLimit)||
       s.unverifiedReportedConfirmedCount!==s.reportedConfirmedCount-s.utxos.length||
       s.utxos.some(x=>x.confirmed!==true||x.unspent!==true||typeof x.coinbase!=='boolean'||!int(x.confirmations,1,s.chainHeight+1)||!int(x.value,0,limits.releaseInputMax)))fail();
    // Match the already reviewed engine's deterministic economic selection,
    // never trust a caller-selected subset of the verified release window.
    selected=s.utxos.filter(x=>x.value>160*p.rate&&!(x.coinbase&&x.confirmations<100));
  }else if(s.utxos.length!==i.outpoints.length||(pending?(s.reportedConfirmedCount+s.reportedPendingCount!==1||s.reportedConfirmedCount!==s.utxos.filter(x=>x.confirmed===true).length):s.reportedConfirmedCount!==i.outpoints.length)||s.unverifiedReportedConfirmedCount!==0)fail();
  if(selected.length!==i.outpoints.length||new Set(s.utxos.map(o=>o.txid+':'+o.vout)).size!==s.utxos.length)fail();
  const wanted=new Map(selected.map(o=>[o.txid+':'+o.vout,o]));
  let total=0;
  for(const o of i.outpoints){
    const k=o.txid+':'+o.vout,x=wanted.get(k);
    if(!x||(!pending&&x.confirmed!==true)||(pending&&(typeof x.confirmed!=='boolean'||x.confirmed!==(x.confirmations>0)||x.coinbase!==false))||x.unspent!==true||!int(x.value,1,limits.releaseInputMax)||
      (x.coinbase===true&&x.confirmations<100))fail();
    const parent=b.Transaction.fromRaw(b.hex.decode(x.rawHex),{allowUnknownInputs:true,allowUnknownOutputs:true});
    const output=parent.getOutput(x.vout);
    if(parent.id!==x.txid||parent.hex!==x.rawHex||b.hex.encode(output.script)!==i.sourceScript||output.amount!==BigInt(x.value))fail();
    total+=x.value;if(!int(total,1,limits.releaseInputMax))fail();wanted.delete(k);
  }
  if(wanted.size||total!==p.inputSats)fail();
  return i;
}
