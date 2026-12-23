// Browser-local mainnet candidate; currently only the isolated fixture UI imports it.
import {recoverContract,reconstructContract,fundingAddress} from '../src/contract-engine.mjs';
import {MAINNET_SETUP_FEE_ADDRESS} from '../src/mainnet-policy.mjs';
export function checkMainnetPrivatePackage(candidate){
  if(candidate?.network!=='mainnet')throw Error('Mainnet recovery package required');
  return recoverContract(candidate);
}
export function recoverMainnetPaper({words,date,address}){
  if(typeof words!=='string'||words.length>256||typeof address!=='string')throw Error('Invalid paper backup');
  const phrase=words.trim().split(/\s+/).join(' ');
  const contract=reconstructContract(phrase,date,'mainnet');
  if(contract.address!==address.trim())throw Error('Recovery address mismatch');
  return {...contract,words:phrase};
}
export function verifyExactMainnetFundingReceipt({recovery,signed,snapshot,contribution,allowPendingFunding=false}){
  const contract=checkMainnetPrivatePackage(recovery),b=globalThis.btcSigner;
  if(!Number.isSafeInteger(contribution)||contribution<10000||
    signed?.contractSats!==contribution||signed.setupFeeSats!==1000)throw Error('Funding review mismatch');
  const tx=b.Transaction.fromRaw(b.hex.decode(signed.hex));
  if(tx.id!==signed.txid||tx.hex!==signed.hex||tx.outputsLength<2||tx.outputsLength>3||
    b.hex.encode(tx.getOutput(0).script)!==contract.scriptPubKey||tx.getOutput(0).amount!==BigInt(contribution)||
    tx.getOutputAddress(1,b.NETWORK)!==MAINNET_SETUP_FEE_ADDRESS||tx.getOutput(1).amount!==1000n||
    (tx.outputsLength===3&&(tx.getOutputAddress(2,b.NETWORK)!==fundingAddress(recovery)||
      tx.getOutput(2).amount!==BigInt(signed.changeSats)))||(tx.outputsLength===2&&signed.changeSats!==0))
    throw Error('Contract, fee or change output differs');
  const pending=allowPendingFunding===true&&snapshot?.coverage==='exact-mempool-outpoint'&&snapshot.confirmed===false&&snapshot.confirmations===0;
  if(snapshot?.network!=='mainnet'||(!pending&&(snapshot.coverage!=='exact-confirmed-outpoint'||snapshot.confirmed!==true))||snapshot.txid!==tx.id||
    snapshot.vout!==0||snapshot.unspent!==true||snapshot.value!==contribution||
    snapshot.scriptPubKey!==contract.scriptPubKey||!Number.isSafeInteger(snapshot.chainHeight)||snapshot.chainHeight<0||
    !Number.isSafeInteger(snapshot.confirmations)||snapshot.confirmations<(pending?0:1)||snapshot.confirmations>snapshot.chainHeight+1||
    !/^[0-9a-f]{64}$/.test(snapshot.tip?.hash||'')||!Number.isSafeInteger(snapshot.tip?.medianTimePast)||snapshot.tip.medianTimePast<500000000)
    throw Error('Exact funding output unavailable');
  return {txid:tx.id,contributionSats:contribution,setupFeeSats:1000};
}

export function verifyMainnetRehearsalBackup(candidate,original){
  const c=checkMainnetPrivatePackage(candidate);
  if(candidate.rehearsal!==true||original.rehearsal!==true||candidate.words!==original.words||c.address!==original.address||c.date!==original.date)throw Error('Rehearsal backup mismatch');
  return c;
}
export function mainnetRehearsalCard(recovery){
  checkMainnetPrivatePackage(recovery);
  if(recovery.rehearsal!==true)throw Error('Rehearsal backup required');
  return ['PRIVATE SYNTHETIC MAINNET REHEARSAL — DO NOT FUND OR USE REAL BITCOIN','12 fixture recovery words: '+recovery.words,
    'Simulated contract address: '+recovery.address,'Release date: '+recovery.date,'Network encoding: mainnet (simulation only)',
    'Redeem script: '+recovery.redeemScript,'Temporary simulated funding address: '+fundingAddress(recovery),
    'Never send real funds to this fixture. This is not a production recovery card.'].join('\n\n');
}
