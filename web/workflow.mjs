// Development workflow boundaries shared by the UI and tests.
import {recoverContract,reconstructContract,fundingAddress} from '../src/contract-engine.mjs';
const b=()=>globalThis.btcSigner;
const NET=()=>({...b().TEST_NETWORK,bech32:'bcrt'});
export const TEST_NETWORK='regtest';
export function testFeeAddress(){
  // Public synthetic secp256k1 generator point. Regtest ONLY.
  return b().p2wpkh(b().hex.decode('0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798'),NET()).address;
}
export function checkPrivatePackage(candidate){
  if(candidate?.network!==TEST_NETWORK)throw Error('Only regtest recovery packages are accepted.');
  return recoverContract(candidate);
}
// The original words plus UTC date are sufficient to reconstruct the
// contract; require comparison with the independently recorded address.
export function recoverPaper({words,date,address}){
  if(typeof words!=='string'||words.length>256||typeof address!=='string')throw Error('Invalid paper backup');
  const phrase=words.trim().split(/\s+/).join(' ');
  const c=reconstructContract(phrase,date,TEST_NETWORK);
  if(c.address!==address.trim())throw Error('Recovery address mismatch');
  return {...c,words:phrase};
}
export function verifySavedPackage(candidate,original){
  const c=checkPrivatePackage(candidate);
  if(candidate.words!==original.words||c.address!==original.address||c.date!==original.date)throw Error('Backup mismatch');
  return c;
}
export function privateCard(recovery){
  checkPrivatePackage(recovery);
  return ['PRIVATE — REGTEST ONLY — NEVER SHARE PUBLICLY','12 recovery words: '+recovery.words,
    'Contract address: '+recovery.address,'Release date: '+recovery.date+' at 00:00 UTC',
    'Locktime: '+recovery.locktime,'Network: '+recovery.network,'Derivation path: '+recovery.derivationPath,
    'Redeem script: '+recovery.redeemScript,'Public key: '+recovery.publicKey,'ScriptPubKey: '+recovery.scriptPubKey,'Temporary funding address: '+fundingAddress(recovery),
    'Save the matching recovery JSON and independent recovery tool. Give them securely to the beneficiary. Funding key path: m/84\'/0\'/0\'/0/0. This separate address is not time-locked. Use the independent recovery tool in temporary funding change mode to reclaim unused funding, before giving the words to another person. Only mining fees apply. Use trusted Bitcoin Core snapshots, review all inputs and fees, and preflight before broadcast. Recover after maturity; later deposits can also be claimed. Keep this backup even if funding fails.'].join('\n\n');
}
export function verifyFundingReceipt({contract,signed,snapshot,contribution,feeAddress}){
  const btc=b(),hex=btc.hex;
  if(contract?.network!==TEST_NETWORK||snapshot?.network!==TEST_NETWORK||snapshot.complete!==true||snapshot.fresh!==true||
    !/^[0-9a-f]{64}$/.test(snapshot.tip?.hash||'')||!Number.isSafeInteger(snapshot.tip?.medianTimePast)||snapshot.tip.medianTimePast<500000000||!Array.isArray(snapshot.utxos))throw Error('Invalid node snapshot');
  const tx=verifyFundingTransaction({contract,signed,contribution,feeAddress});
  const matches=snapshot.utxos.filter(r=>r.txid===tx.id&&r.vout===0);
  if(matches.length!==1)throw Error("Initial output not found");
  const row=matches[0];
  if(row.rawHex!==signed.hex||row.value!==contribution||row.confirmed!==true||row.unspent!==true||!Number.isSafeInteger(row.confirmations)||row.confirmations<1)throw Error("Funding not confirmed and unspent");
  return {txid:tx.id,contributionSats:contribution,setupFeeSats:1000};
}
function verifyFundingTransaction({contract,signed,contribution,feeAddress}){
  const btc=b(),hex=btc.hex;
  if(contract?.network!==TEST_NETWORK)throw Error("Regtest only");
  if(feeAddress!==testFeeAddress()||signed?.contractSats!==contribution||signed.setupFeeSats!==1000)throw Error('Funding review mismatch');
  const tx=btc.Transaction.fromRaw(hex.decode(signed.hex));
  if(tx.id!==signed.txid||tx.hex!==signed.hex||tx.outputsLength<2||tx.outputsLength>3||
     hex.encode(tx.getOutput(0).script)!==contract.scriptPubKey||tx.getOutput(0).amount!==BigInt(contribution)||
     tx.getOutputAddress(1,NET())!==feeAddress||tx.getOutput(1).amount!==1000n)throw Error('Contract or fee output differs');
  return tx;
}
// Check the exact locally approved funding output, not an address index.
export function verifyExactRegtestFundingReceipt({contract,signed,snapshot,contribution,feeAddress}){
  const tx=verifyFundingTransaction({contract,signed,contribution,feeAddress});
  if(snapshot?.network!==TEST_NETWORK||snapshot.coverage!=='exact-confirmed-outpoint'||snapshot.txid!==tx.id||
    snapshot.vout!==0||snapshot.confirmed!==true||snapshot.unspent!==true||snapshot.value!==contribution||
    snapshot.scriptPubKey!==contract.scriptPubKey||!Number.isSafeInteger(snapshot.chainHeight)||snapshot.chainHeight<0||
    !Number.isSafeInteger(snapshot.confirmations)||snapshot.confirmations<1||snapshot.confirmations>snapshot.chainHeight+1||
    !/^[0-9a-f]{64}$/.test(snapshot.tip?.hash||'')||!Number.isSafeInteger(snapshot.tip?.medianTimePast)||snapshot.tip.medianTimePast<500000000)throw Error('Exact funding output unavailable');
  return {txid:tx.id,contributionSats:contribution,setupFeeSats:1000};
}
