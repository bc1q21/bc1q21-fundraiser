// No real network transport is imported by this test. Browser talks only to
// private loopback HTTP and the service calls the entirely in-memory fixture.
import {createMainnetSimulationFixture} from './mainnet-simulation-fixture.mjs';
import {createMainnetSubmissionRehearsal} from '../server/mainnet-submission-rehearsal.mjs';
import {createMainnetRehearsalRelay} from '../server/mainnet-rehearsal-relay.mjs';
import {runFundraiserBrowser} from './run-fundraiser-browser.mjs';
const f=createMainnetSimulationFixture({automaticDeposit:false});
const candidate=createMainnetSubmissionRehearsal({network:'mainnet',operatorApproved:true,rehearsalOnly:true,
  simulatedRpc:f.rpc,simulatedFetch:f.fetcher,enabled:f.enabled,wallClock:f.wallClock,maxLookups:10,maxOther:40});
const server=createMainnetRehearsalRelay({candidate,fixtureOnly:true,simulatePayment:f.simulatePayment,simulateMaturity:f.simulateMaturity,simulatedReleaseStatus:f.simulatedReleaseStatus});
await new Promise((resolve,reject)=>{server.on('error',reject);server.listen(0,'127.0.0.1',resolve);});
try{
  await runFundraiserBrowser({url:'http://127.0.0.1:'+server.address().port+'/tests/mainnet-rehearsal.html',scopedWindowTrial:true,candidateTrial:true,
    async onTick(text,command){
      if(!text.startsWith('WAIT: '))return;
      const marker=text.slice(6),r=await command('Runtime.evaluate',{expression:"({...document.getElementById('result').dataset})",returnByValue:true}),d=r.result.value;
      if(d.ready===marker)return;
      if(marker==='confirm-funding')f.confirm();
      else if(marker==='before-release'){if(f.submitted.length!==1)throw Error('Typing or checking maturity submitted a release');}
      else if(marker==='confirm-release'){
        if(f.submitted.length!==2)throw Error('Expected exactly one release submission');
        f.confirm();const out=await f.output(f.submitted[1],0);
        if(!out||out.confirmations<1||Math.round(out.value*1e8)!==Number(d.net)||out.scriptPubKey?.hex!==d.expectedScript)throw Error('Synthetic release receipt mismatch');
      }else throw Error('Unexpected fixture marker');
      await command('Runtime.evaluate',{expression:"document.getElementById('result').dataset.ready="+JSON.stringify(marker)});
    }});
  if(f.submitted.length!==2)throw Error('Unexpected synthetic submission count');
}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
