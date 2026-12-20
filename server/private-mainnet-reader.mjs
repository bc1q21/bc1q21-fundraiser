// Permanent private reader composition: no listener or writer. The fixed
// systemd path cannot be supplied by a browser or alternate caller.
import {createRestrictedCoreRpc} from './restricted-core-rpc.mjs';
import {createMainnetReadOnlyCandidate} from './mainnet-readonly-candidate.mjs';
import {PRIVATE_READER_CREDENTIAL,PRIVATE_READER_DIRECTORY} from './systemd-reader-credential.mjs';
export async function createPrivateMainnetReader({operatorApproved=false,enabled}={}){
  if(operatorApproved!==true||typeof enabled!=='function'||enabled()!==true||
     process.env.CREDENTIALS_DIRECTORY!==PRIVATE_READER_DIRECTORY||!process.getuid?.())
    throw Error('Private mainnet reader unavailable');
  const rpc=await createRestrictedCoreRpc({network:'mainnet',operatorApproved:true,mainnetReadOnly:true,
    port:8332,credentialFile:PRIVATE_READER_CREDENTIAL,privateReader:true});
  if(enabled()!==true)throw Error('Private mainnet reader unavailable');
  return createMainnetReadOnlyCandidate({network:'mainnet',operatorApproved:true,rpc,fetcher:globalThis.fetch,enabled});
}
