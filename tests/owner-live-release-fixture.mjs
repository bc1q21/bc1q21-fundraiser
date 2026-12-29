// Disposable synthetic mainnet-shaped data only. Never fund/broadcast.
import {createHash} from 'node:crypto';
import {fixture} from './owner-live-signing-fixture.mjs';
import {createLiveSigningSession} from '../src/owner-live-signing.mjs';
export async function releaseFixture(now=Date.now()){
  const old=now-3*86400000,f=fixture(old);
  const s=await createLiveSigningSession(f.policy,{now:()=>old});
  const req=s.createRequest();await s.accept(f.line(req,old));s.load(f.backup);
  const {packet}=await s.sign({approved:true,acknowledgeIncompleteCoverage:true});
  const policy={enrollment:f.policy.enrollment,enrollmentDigest:f.policy.enrollmentDigest,
    fundingTxid:packet.txid,fundingDigest:packet.digest,blockHeight:981000,blockHash:'33'.repeat(32),
    destination:f.policy.enrollment.fundingAddress,feeRate:3,maxTotalFeeSats:630};
  const snapshot={schema:'bc1q21-owner-release-observation-v1',scope:'owner-exact-contract-outpoint-only',network:'mainnet',
    enrollmentDigest:policy.enrollmentDigest,fundingTxid:policy.fundingTxid,fundingDigest:policy.fundingDigest,blockHeight:policy.blockHeight,
    blockHash:policy.blockHash,vout:0,valueSats:10000,confirmations:300,observedMs:now,height:981299,
    tip:'44'.repeat(32),medianTimePast:Math.floor(now/1000)-3600,locktime:f.backup.locktime,releaseMature:true,complete:false,
    sourceSpent:true,contractUnspent:true,broadcast:false,rawHex:packet.hex};
  // Synthetic fixture clock must represent a mature chain even near UTC midnight.
  if(snapshot.medianTimePast<=snapshot.locktime)throw Error('fixture maturity');
  const line=(patch={})=>'OWNER_LIVE_RELEASE_SNAPSHOT '+JSON.stringify({...snapshot,...patch});
  return {policy,snapshot,backup:f.backup,line,now};
}
