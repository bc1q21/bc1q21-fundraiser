// Private deployment-shaped REGTEST service composition. The caller must
// provide the disposable two-index fixtures; there is no live provider path.
import {createRestrictedCoreRpc,verifyRestrictedCoreReadiness} from './restricted-core-rpc.mjs';
import {createProductionCandidateRegtest} from './production-candidate-regtest.mjs';
import {createRegtestRelay} from './relay.mjs';
import {lstatSync} from 'node:fs';
import {isAbsolute} from 'node:path';
export async function createMountedRegtestRehearsal({operatorApproved=false,network,port,credentialFile,proxyOrigin,shutdownMarker,fixtureFetcher,trialLimits}={}){
  if(operatorApproved!==true||network!=='regtest'||typeof fixtureFetcher!=='function'||typeof proxyOrigin!=='string'||!/^http:\/\/127\.0\.0\.1:[1-9][0-9]{3,4}$/.test(proxyOrigin)||typeof shutdownMarker!=='string'||!isAbsolute(shutdownMarker))throw Error('Isolated rehearsal configuration required');
  // An operator-created marker (or inability to inspect it) disables all work.
  function enabled(){
    try{lstatSync(shutdownMarker);return false;}catch(e){return e.code==='ENOENT';}
  }
  if(!enabled())throw Error('Rehearsal disabled by operator');
  const rpc=await createRestrictedCoreRpc({network:'regtest',operatorApproved:true,port,credentialFile});
  // Only controlled CI can accelerate the trial budgets. No public mutation.
  const candidate=createProductionCandidateRegtest({network:'regtest',operatorApproved:true,rpc,enabled,
    fetcher:fixtureFetcher,...(trialLimits?{
      windowLimit:trialLimits.windowLimit,intervalMs:trialLimits.intervalMs,maxLookups:trialLimits.maxLookups,maxOther:trialLimits.maxOther
    }:{})});
  const relay=createRegtestRelay({rpc,allowTestFixtures:true,testProductionCandidate:candidate,testMountOrigin:proxyOrigin});
  return {relay,readiness:()=>verifyRestrictedCoreReadiness(rpc,'regtest')};
}
