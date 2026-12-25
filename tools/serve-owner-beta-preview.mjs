// Temporary website preview: synthetic data only, no Core or external index
// connections, no credential/approval files, no production listener.
import {createMainnetSimulationFixture} from '../tests/mainnet-simulation-fixture.mjs';
import {createMainnetSubmissionRehearsal} from '../server/mainnet-submission-rehearsal.mjs';
import {createMainnetRehearsalRelay} from '../server/mainnet-rehearsal-relay.mjs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

export function ownerBetaPreview(){
  const fixture=createMainnetSimulationFixture({automaticDeposit:false});
  const candidate=createMainnetSubmissionRehearsal({
    network:'mainnet',operatorApproved:true,rehearsalOnly:true,
    simulatedRpc:async(method,...args)=>{
      const result=await fixture.rpc(method,...args);
      // Synthetic confirmation immediately after simulated submission only.
      if(method==='sendrawtransaction')fixture.confirm();
      return result;
    },
    simulatedFetch:fixture.fetcher,enabled:fixture.enabled,
    wallClock:fixture.wallClock,maxLookups:10,maxOther:40
  });
  const server=createMainnetRehearsalRelay({candidate,fixtureOnly:true,simulatePayment:fixture.simulatePayment,simulateMaturity:fixture.simulateMaturity,simulatedReleaseStatus:fixture.simulatedReleaseStatus});
  return {server,stop:()=>fixture.stop()};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(process.argv.length!==3||process.argv[2]!=='--synthetic-owner-preview-only')
    throw Error('Explicit simulation mode required');
  const {server,stop}=ownerBetaPreview();
  const close=()=>{stop();server.closeAllConnections();server.close(()=>process.exit(0));};
  process.once('SIGINT',close);process.once('SIGTERM',close);process.once('SIGHUP',close);
  server.on('error',()=>{console.error('PREVIEW STOPPED — local listener unavailable');process.exit(1);});
  server.listen(18765,'127.0.0.1',()=>{
    console.log('PRIVATE FUNDRAISER PREVIEW READY — SIMULATION ONLY');
    console.log('Open http://127.0.0.1:18765/web/index.html on your Windows laptop.');
    console.log('Leave this window open. Never send real Bitcoin to preview addresses.');
  });
  setTimeout(close,2*60*60*1000).unref();
}
