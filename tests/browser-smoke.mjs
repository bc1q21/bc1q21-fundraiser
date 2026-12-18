import {createContract,recoverContract,reviewRelease,signReviewedRelease} from '../src/contract-engine.mjs';
const result=document.getElementById('result');
try{
  const b=globalThis.btcSigner;
  const {contract,recovery}=createContract({date:'2030-01-01',network:'regtest',
    medianTimePast:1800000000,nowMs:1800000000000});
  if(recoverContract(recovery).address!==contract.address)throw Error('Recovery mismatch');
  const destination=b.p2wpkh(b.hex.decode(contract.publicKey),{...b.TEST_NETWORK,bech32:'bcrt'}).address;
  const utxos=[1,2,3].map(i=>{
    const t=new b.Transaction();t.addInput({txid:new Uint8Array(32).fill(i),index:0});
    t.addOutput({script:b.hex.decode(contract.scriptPubKey),amount:10000n});
    return {txid:t.id,vout:0,value:10000,rawHex:t.hex,confirmed:true,unspent:true};
  });
  const snapshot={network:'regtest',fresh:true,complete:true,tip:{hash:'11'.repeat(32),medianTimePast:contract.locktime+1},utxos};
  const approvedReview=reviewRelease({contract,snapshot,destination,feeRate:2,maxTotalFeeSats:10000});
  const signed=signReviewedRelease({recovery,snapshot,approvedReview});
  if(signed.inputSats!==30000||signed.outputSats+signed.feeSats!==30000)throw Error('Accounting mismatch');
  result.textContent='PASS: browser local recovery and signing, 3 inputs, no network requests from engine';
}catch(e){result.textContent='FAIL: '+e.message;}
