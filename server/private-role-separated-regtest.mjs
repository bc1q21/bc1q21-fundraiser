// Phase 7K complete private integration rehearsal on disposable regtest.
// No generic RPC adapter reaches the relay; no mainnet writer or public bind.
import {lstatSync} from 'node:fs';
import {isAbsolute,dirname,join} from 'node:path';
import {createRoleSeparatedRegtest} from './production-submission-regtest.mjs';
import {createRegtestRelay} from './relay.mjs';
const fail=()=>{throw Error('Private regtest integration unavailable');};
export async function createPrivateRoleSeparatedRegtest({network,operatorApproved=false,port,readerCredential,writerCredential,
  stateDirectory,controlDirectory,proxyOrigin,fixtureFetcher,trialLimits}={}){
  if(network!=='regtest'||operatorApproved!==true||typeof fixtureFetcher!=='function'||
     typeof proxyOrigin!=='string'||!/^http:\/\/127\.0\.0\.1:[1-9][0-9]{3,4}$/.test(proxyOrigin)||
     Number(proxyOrigin.split(':').at(-1))>65535||typeof controlDirectory!=='string'||!isAbsolute(controlDirectory)||
     controlDirectory===stateDirectory||dirname(controlDirectory)!==dirname(stateDirectory||''))fail();
  // Disposable test control directory, independent of the persistent
  // interlock. Missing, unsafe, or uninspectable parent disables operations.
  function clear(name){
    try{
      const d=lstatSync(controlDirectory);
      if(!d.isDirectory()||d.isSymbolicLink()||d.uid!==process.getuid()||(d.mode&0o077)!==0)return false;
      try{lstatSync(join(controlDirectory,name));return false;}catch(e){return e?.code==='ENOENT';}
    }catch{return false;}
  }
  const enabled=()=>clear('stop'),writesEnabled=()=>enabled()&&clear('write-stop');
  if(!enabled())fail();
  const candidate=await createRoleSeparatedRegtest({network,operatorApproved,port,readerCredential,writerCredential,
    stateDirectory,enabled,writesEnabled,fixtureFetcher,trialLimits});
  if(!enabled())fail();
  return createRegtestRelay({allowTestFixtures:true,testMountOrigin:proxyOrigin,testRoleSeparatedCandidate:candidate});
}
