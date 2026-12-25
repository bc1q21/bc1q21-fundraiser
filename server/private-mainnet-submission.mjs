// Inactive private pilot composition. No HTTP listener, CLI, deployment
// hook, public route, wallet access, or caller-supplied secret/path.
import {createPrivateMainnetReader} from './private-mainnet-reader.mjs';
import {createDedicatedMainnetSubmitRpc} from './restricted-core-rpc.mjs';
import {createProductionSubmissionMainnet} from './production-submission-regtest.mjs';
import {createSubmissionInterlock} from './submission-interlock.mjs';
import {PRIVATE_READER_DIRECTORY} from './systemd-reader-credential.mjs';
export const PRIVATE_PILOT_STATE='/var/lib/bc1q21-fundraiser-private';
export async function createPrivateMainnetSubmission({operatorApproved=false,enabled,writesEnabled}={}){
  if(operatorApproved!==true||typeof enabled!=='function'||typeof writesEnabled!=='function'||
    enabled()!==true||writesEnabled()!==true||
    process.env.CREDENTIALS_DIRECTORY!==PRIVATE_READER_DIRECTORY||!process.getuid?.())
    throw Error('Private pilot unavailable');
  const interlock=createSubmissionInterlock(PRIVATE_PILOT_STATE);
  if(!interlock.available())throw Error('Private pilot requires owner reconciliation');
  const read=await createPrivateMainnetReader({operatorApproved,enabled});
  const writer=await createDedicatedMainnetSubmitRpc({network:'mainnet',operatorApproved,enabled,writesEnabled});
  if(enabled()!==true||writesEnabled()!==true)throw Error('Private pilot unavailable');
  return createProductionSubmissionMainnet({network:'mainnet',operatorApproved,enabled,writesEnabled,read,
    writer:writer.rpc,pilotAllows:writer.allows,pilotAllowsAnchor:writer.allowsAnchor,pilotSubmit:writer.submit,interlock,maxTickets:1});
}
