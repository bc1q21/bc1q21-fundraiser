import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifyOwnerConfirmedPayment,validateOwnerPaymentProof} from '../server/owner-web-reconciliation.mjs';
const raw='1234',txid='ab'.repeat(32),tip='cd'.repeat(32),parent='ef'.repeat(32);
const p={schema:1,kind:'funding',txid,digest:'01'.repeat(32),rawSha256:createHash('sha256').update(raw).digest('hex'),
  destinationScript:'a914'+'11'.repeat(20)+'87',netSats:10000,feeSats:390,inputSats:11390,setupSats:1000,outpoints:[{txid:parent,vout:0}]};
const now=Date.now(),mtp=Math.floor(now/1000)-60;
function rpc(modify=()=>undefined){const calls=[];return {calls,call:async(m,...a)=>{
  calls.push(m);const x=modify(m,a,calls);if(x!==undefined)return x;
  if(m==='getblockchaininfo')return {chain:'main',initialblockdownload:false,blocks:101,headers:101,mediantime:mtp,bestblockhash:tip};
  if(m==='getchainstates')return {headers:101,chainstates:[{validated:true,blocks:101,bestblockhash:tip}]};
  if(m==='gettxout')return a[0]===parent?null:{bestblock:tip,confirmations:1,coinbase:false,value:.0001,scriptPubKey:{hex:p.destinationScript}};
  if(m==='getblockhash')return '22'.repeat(32);
  if(m==='getrawtransaction')return raw;
  throw Error('Unexpected RPC');
}};}
test('independent confirmed exact raw digest and output, no write RPC',async()=>{
  const r=rpc(),v=await verifyOwnerConfirmedPayment(p,r.call,{clock:()=>now});
  assert.equal(v.confirmed,true);assert.equal(v.netSats,10000);assert.equal(v.confirmations,1);
  assert.deepEqual([...new Set(r.calls)].sort(),['getblockchaininfo','getblockhash','getchainstates','getrawtransaction','gettxout']);
});
test('no approval retirement proof for unconfirmed, wrong raw/output, still present source, changed tip or malformed metadata',async()=>{
  for(const r of [
    rpc((m,a)=>m==='gettxout'&&a[0]===txid?{confirmations:0}:undefined),
    rpc(m=>m==='getrawtransaction'?'1235':undefined),
    rpc((m,a)=>m==='gettxout'&&a[0]===txid?{bestblock:tip,coinbase:false,confirmations:1,value:.0002,scriptPubKey:{hex:p.destinationScript}}:undefined),
    rpc((m,a)=>m==='gettxout'&&a[0]===parent?{}:undefined),
    rpc((m,a,c)=>m==='getblockchaininfo'&&c.length>8?{}:undefined)
  ])await assert.rejects(verifyOwnerConfirmedPayment(p,r.call,{clock:()=>now}));
  for(const x of [{...p,hex:raw},{...p,netSats:9000},{...p,destinationScript:'00'},{...p,outpoints:[]}])assert.throws(()=>validateOwnerPaymentProof(x));
});
