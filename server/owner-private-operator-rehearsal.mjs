// Phase 7S: development-only operator state machine. Injected fixture transport,
// no production socket path, endpoint, credential, approval file or live launcher.
import {parseOwnerPacket,validateOwnerReadRequest,makeOwnerReadResponse,validateOwnerSignedHandoff} from '../src/owner-pilot-handoff.mjs';
import {dateToLocktime,INPUT_SEQUENCE,redeemScriptFor} from '../src/contract-plan.mjs';
import {MAINNET_SETUP_FEE_ADDRESS} from '../src/mainnet-policy.mjs';
import {exactKeys,validatePublicRequest} from './public-request.mjs';

const fail=()=>{throw Error('Fixture operator rejected; stop and review');};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const copy=x=>JSON.parse(JSON.stringify(x));
const SCOPE='development-fixture-only',FRESH=300000,MAX_MONEY=2100000000000000;
const approvalKeys=['scope','action','txid','digest','feeSats','reviewTip','reviewHeight','reviewMedianTimePast','reviewedMs','purpose'];

// Accept the exact two serializations emitted by the offline UI. No duplicate
// keys, alternate JSON encodings, extra fields or unbounded request text.
export function parseOperatorFixturePacket(raw,max=201000){
  if(!int(max,1,18000000))fail();
  const x=parseOwnerPacket(raw,max),text=raw.replace(/\r\n/g,'\n').trim();
  if(text!==JSON.stringify(x)&&text!==JSON.stringify(x,null,2))fail();
  return x;
}
function verifyAddress(btc,address,type){
  if(typeof address!=='string'||address.length>90)fail();
  const decoded=btc.Address(btc.NETWORK).decode(address);
  if(decoded.type!==type||btc.Address(btc.NETWORK).encode(decoded)!==address)fail();
  return btc.hex.encode(btc.OutScript.encode(decoded));
}
function enrollment(value,btc){
  exactKeys(value,['scope','purpose','fundingAddress','contractAddress','releaseDestination','date','publicKey','redeemScript','contributionSats','maxFeeSats']);
  if(value.scope!==SCOPE||!['initial-funding','release'].includes(value.purpose)||
     !int(value.contributionSats,10000,MAX_MONEY)||!int(value.maxFeeSats,1,1000000)||
     [value.fundingAddress,value.contractAddress,value.releaseDestination].includes(MAINNET_SETUP_FEE_ADDRESS))fail();
  const funding=verifyAddress(btc,value.fundingAddress,'wpkh'),contract=verifyAddress(btc,value.contractAddress,'sh'),
    destination=verifyAddress(btc,value.releaseDestination,'wpkh'),setupFee=verifyAddress(btc,MAINNET_SETUP_FEE_ADDRESS,'wpkh');
  if(funding===destination||typeof value.publicKey!=='string'||!/^(02|03)[0-9a-f]{64}$/.test(value.publicKey)||
    typeof value.redeemScript!=='string'||value.redeemScript.length>140)fail();
  const locktime=dateToLocktime(value.date);
  btc.p2wpkh(btc.hex.decode(value.publicKey),btc.NETWORK); // validate public point
  const expected=redeemScriptFor(locktime,value.publicKey);
  if(expected!==value.redeemScript||btc.p2sh({script:btc.hex.decode(expected)},btc.NETWORK).address!==value.contractAddress)fail();
  return {...value,funding,contract,destination,setupFee,locktime};
}
function reviewTransaction(packet,policy,snapshot,observedMs,btc){
  if(packet.purpose!==policy.purpose||packet.reviewTip!==snapshot.tip.hash||packet.feeSats>policy.maxFeeSats)fail();
  const funding=policy.purpose==='initial-funding',tx=btc.Transaction.fromRaw(btc.hex.decode(packet.hex),{allowUnknownInputs:true});
  if(tx.version!==2||tx.inputsLength<1||tx.inputsLength>25||tx.hasWitnesses!==funding||
    tx.lockTime!==(funding?0:policy.locktime)||(!funding&&snapshot.tip.medianTimePast<=policy.locktime)||
    (funding&&snapshot.tip.medianTimePast>=policy.locktime))fail();
  const source=funding?policy.funding:policy.contract,utxos=new Map();
  for(const row of snapshot.utxos){
    const parent=btc.Transaction.fromRaw(btc.hex.decode(row.rawHex),{allowUnknownInputs:true});
    if(parent.id!==row.txid||parent.hex!==row.rawHex||row.vout>=parent.outputsLength)fail();
    const out=parent.getOutput(row.vout);
    if(btc.hex.encode(out.script)!==source||out.amount!==BigInt(row.value))fail();
    if(row.value>0){if(row.coinbase&&row.confirmations<100)fail();utxos.set(row.txid+':'+row.vout,row.value);}
  }
  let input=0n,output=0n;
  for(let i=0;i<tx.inputsLength;i++){
    const x=tx.getInput(i),key=btc.hex.encode(x.txid)+':'+x.index;
    if(x.sequence!==INPUT_SEQUENCE||!utxos.has(key))fail();
    if(funding){
      const witness=x.finalScriptWitness;
      if(x.finalScriptSig?.length!==0||witness?.length!==2||witness[0].at(-1)!==1||
        btc.p2wpkh(witness[1],btc.NETWORK).address!==policy.fundingAddress)fail();
    }else{
      const pushes=btc.Script.decode(x.finalScriptSig);
      if(pushes.length!==2||!(pushes[0] instanceof Uint8Array)||pushes[0].at(-1)!==1||
        !(pushes[1] instanceof Uint8Array)||btc.hex.encode(pushes[1])!==policy.redeemScript)fail();
    }
    input+=BigInt(utxos.get(key));utxos.delete(key);
  }
  if(funding&&utxos.size!==0)fail(); // initial funding uses all positive verified inputs
  const outputs=[];
  for(let i=0;i<tx.outputsLength;i++){
    const x=tx.getOutput(i);if(x.amount<=0n||x.amount>BigInt(MAX_MONEY))fail();
    output+=x.amount;outputs.push({script:btc.hex.encode(x.script),sats:Number(x.amount)});
  }
  if(input>BigInt(MAX_MONEY)||input-output!==BigInt(packet.feeSats))fail();
  if(funding){
    if(![2,3].includes(outputs.length)||outputs[0].script!==policy.contract||outputs[0].sats!==policy.contributionSats||
      outputs[1].script!==policy.setupFee||outputs[1].sats!==1000||
      (outputs[2]&&(outputs[2].script!==policy.funding||outputs[2].sats<1000)))fail();
  }else if(outputs.length!==1||outputs[0].script!==policy.destination||outputs[0].sats<1000)fail();
  return {scope:SCOPE,purpose:packet.purpose,txid:packet.txid,digest:packet.digest,feeSats:packet.feeSats,
    reviewTip:packet.reviewTip,reviewHeight:snapshot.chainHeight,reviewMedianTimePast:snapshot.tip.medianTimePast,
    reviewedMs:observedMs,inputSats:Number(input),outputs,coverage:'verified-known-outputs',complete:false};
}
export function createPrivateOperatorRehearsal({fixtureOnly=false,operatorApproved=false,exchange,now=()=>Date.now(),
  btc=globalThis.btcSigner,crypto=globalThis.crypto}={}){
  if(fixtureOnly!==true||operatorApproved!==true||typeof exchange!=='function'||!btc?.Transaction||!crypto?.subtle)fail();
  let step='read',policy=null,last=null,previous=null,packet=null,inspection=null,preflightAt=0,attempted=false,busy=false,
    lastClock=0;
  const used=new Set();
  const clock=()=>{const n=now();if(!int(n,1,Number.MAX_SAFE_INTEGER)||n<lastClock){step='stopped';fail();}lastClock=n;return n;};
  const fresh=t=>clock()-t<=FRESH&&clock()>=t;
  function start(){if(busy||step==='stopped')fail();busy=true;}
  async function call(op,data){
    validatePublicRequest(op,data);
    const x=await exchange(op,copy(data));
    if(!x||x.status!==200)fail();
    return x.body;
  }
  const txBody=()=>({txid:packet.txid,hex:packet.hex,feeSats:packet.feeSats});
  function approve(decision,action){
    exactKeys(decision,approvalKeys);
    if(decision.scope!==SCOPE||decision.action!==action||!inspection||
      !['txid','digest','feeSats','reviewTip','reviewHeight','reviewMedianTimePast','reviewedMs','purpose'].every(k=>decision[k]===inspection[k]))fail();
  }
  async function anchor(){
    const t=await call('tip',{}),n=clock();
    // Use the exact existing schema, including median-time freshness. This
    // read is distinct from the coordinator's internal check.
    const req={schema:'bc1q21-owner-handoff-v1',scope:SCOPE,network:'mainnet',kind:'read-request',
      id:'00'.repeat(16),operation:'tip',createdMs:n,body:{}};
    makeOwnerReadResponse(req,t,n);
    if(t.hash!==packet.reviewTip||t.height!==last.result.chainHeight||t.medianTimePast!==last.result.tip.medianTimePast)fail();
  }
  async function current(){
    if(!packet||!last||!fresh(last.observedMs))fail();
    await validateOwnerSignedHandoff(packet,{now:clock(),btc,crypto});
    await anchor();
  }
  return Object.freeze({
    status:()=>step,
    enroll(value){if(step!=='read'||busy||policy)fail();policy=enrollment(value,btc);},
    async read(raw){
      start();try{
        const req=validateOwnerReadRequest(parseOperatorFixturePacket(raw,4096),clock());
        if(used.has(req.id)||used.size>=12)fail();
        if(req.operation==='receipt'){
          if(!attempted||!['accepted','uncertain'].includes(step)||req.body.txid!==packet?.txid||
             policy?.purpose!=='initial-funding')fail();
        }else{
          if(step!=='read')fail();
          if(req.operation!=='tip'&&(!policy||
            req.operation!==(policy.purpose==='initial-funding'?'funding-window':'release-window')||
            req.body.address!==(policy.purpose==='initial-funding'?policy.fundingAddress:policy.contractAddress)))fail();
        }
        used.add(req.id); // valid approved requests are consumed before transport
        let result,res;
        try{result=await call(req.operation,req.body);res=makeOwnerReadResponse(req,result,clock());}
        catch(e){if(['funding-window','release-window'].includes(req.operation))previous=last=null;throw e;}
        if(req.operation==='receipt'){
          if(result.scriptPubKey!==policy.contract||result.value!==policy.contributionSats)fail();
        }else if(req.operation!=='tip'){previous=last;last=copy(res);}
        return copy(res);
      }finally{busy=false;}
    },
    async inspect(raw){
      start();try{
        if(step!=='read'||!policy||!last||!previous||!fresh(previous.observedMs)||!fresh(last.observedMs)||
          !same(last.result,previous.result))fail();
        const p=await validateOwnerSignedHandoff(parseOperatorFixturePacket(raw),{now:clock(),btc,crypto});
        if(p.createdMs<last.observedMs-30000)fail();
        const summary=reviewTransaction(p,policy,last.result,last.observedMs,btc);
        packet=copy(p);inspection=copy(summary);step='inspected';
        return copy(summary);
      }finally{busy=false;}
    },
    async preflight(decision){
      start();try{
        if(step!=='inspected')fail();approve(decision,'fixture-preflight');
        // No credential is issued by the operator. The injected service
        // separately enforces its own mock approval and write permit.
        step='stopped';await current();
        const result=await call('preflight',txBody());
        exactKeys(result,['allowed','txid','feeSats']);
        if(result.allowed!==true||result.txid!==packet.txid||result.feeSats!==packet.feeSats)fail();
        await current();preflightAt=clock();step='preflighted';return copy(result);
      }finally{busy=false;}
    },
    async submit(decision){
      start();try{
        if(step!=='preflighted')fail();approve(decision,'fixture-submit');
        step='stopped';
        if(clock()-preflightAt>=90000)fail();await current();
        if(clock()-preflightAt>=90000)fail();
        // From this point a transport error must be treated as uncertain;
        // never retry, even if the result is reported as not-submitted.
        attempted=true;step='uncertain';
        const result=await call('broadcast',{...txBody(),approved:true});
        exactKeys(result,['accepted','txid']);
        if(result.accepted!==true||result.txid!==packet.txid)fail();
        step='accepted';return copy(result);
      }finally{busy=false;}
    }
  });
}
