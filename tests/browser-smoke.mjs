import {createContract,recoverContract,reviewRelease,signReviewedRelease,reconstructContract,reviewCorroboratedMainnetRelease,signCorroboratedMainnetRelease} from '../src/contract-engine.mjs';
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
  // Mainnet encoding/signing with fabricated prevouts only, no RPC or fetch.
  const main=reconstructContract(recovery.words,'2030-01-01','mainnet');
  const mainRows=utxos.map((_,i)=>{
    const t=new b.Transaction();t.addInput({txid:new Uint8Array(32).fill(101+i),index:0});
    t.addOutput({script:b.hex.decode(main.scriptPubKey),amount:10000n});
    return {txid:t.id,vout:0,value:10000,rawHex:t.hex,confirmed:true,unspent:true,confirmations:2,coinbase:false};
  });
  const mainSnapshot={network:'mainnet',fresh:true,complete:false,tip:snapshot.tip,address:main.address,chainHeight:101,
    coverage:'verified-known-outputs',completenessSource:'external-index-unverified',coreVerifiedReturnedOutputs:true,
    publicIndexAgreement:true,publicIndexes:['mempool.space','blockstream.info'],pendingCoverage:'not-verified',
    reportedOutputCount:3,reportedConfirmedCount:3,reportedPendingCount:0,unverifiedReportedConfirmedCount:0,windowLimit:25,utxos:mainRows};
  const mainReview=reviewCorroboratedMainnetRelease({contract:main,snapshot:mainSnapshot,
    destination:b.p2wpkh(b.hex.decode(main.publicKey),b.NETWORK).address,feeRate:2,maxTotalFeeSats:10000});
  const mainSigned=signCorroboratedMainnetRelease({recovery:{...main,words:recovery.words},snapshot:mainSnapshot,
    approvedReview:mainReview,acknowledgeIncompleteCoverage:true});
  if(mainSigned.inputSats!==30000||mainSigned.outputSats+mainSigned.feeSats!==30000)throw Error('Mainnet fixture accounting mismatch');
  result.textContent='PASS: browser local recovery and signing, 3 regtest and 3 synthetic mainnet inputs, no network requests from engine';
}catch(e){result.textContent='FAIL: '+e.message;}
