// Actual browser + loopback HTTP relay + pinned isolated Bitcoin Core.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,existsSync,rmSync,readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {randomBytes,createHmac} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {createRegtestRpc} from '../server/regtest-rpc.mjs';
import {createProductionCandidateRegtest} from '../server/production-candidate-regtest.mjs';
import {createRegtestRelay} from '../server/relay.mjs';
import {createMountedRegtestRehearsal} from '../server/mounted-rehearsal.mjs';
import {CORE_REGTEST_METHODS,CORE_READ_METHODS,CORE_SUBMISSION_METHODS} from '../server/restricted-core-rpc.mjs';
import {createPrivateRoleSeparatedRegtest} from '../server/private-role-separated-regtest.mjs';
import {createCoreDiscovery} from '../src/core-discovery.mjs';
import {createOperatorConfirmedDiscovery} from '../server/operator-confirmed-discovery.mjs';
import {createHybridDiscovery} from '../server/hybrid-discovery.mjs';
import {createCorroboratedDiscovery,createCorroboratedRegtestWindow} from '../server/corroborated-discovery.mjs';
import {createMempoolFixture} from './mempool-fixture.mjs';
import {runFundraiserBrowser} from './run-fundraiser-browser.mjs';
globalThis.window=globalThis;await import('../src/contract-engine.mjs');
const {testFeeAddress}=await import('../web/workflow.mjs');
const hybridMode=process.argv.includes('--hybrid-fixture'),roleSeparatedMode=process.argv.includes('--role-separated-mount'),mountedMode=roleSeparatedMode||process.argv.includes('--mounted-fixture'),candidateMode=mountedMode||process.argv.includes('--candidate-fixture'),windowMode=candidateMode||process.argv.includes('--window-fixture');
assert.ok(!(hybridMode&&windowMode));
const daemon=process.env.BITCOIND||'bitcoind',cli=process.env.BITCOIN_CLI||'bitcoin-cli';
for(const t of [daemon,cli])assert.equal(spawnSync(t,['--version'],{stdio:'ignore'}).status,0);
const sparePort=()=>new Promise((resolve,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const port=await sparePort();
const datadir=mkdtempSync(join(tmpdir(),'fundraiser-connected-')),base=['-regtest','-datadir='+datadir,'-rpcport='+port];
let started=false,server,nginxStarted=false,nginxConfig,frontPort;
const nginx=process.env.NGINX_BIN||'nginx',credentialFile=join(datadir,'fundraiser-rpc'),shutdownMarker=join(datadir,'fundraiser-stop');
const secret=mountedMode?randomBytes(32).toString('hex'):null;
const authArgs=[],roleFiles={},controlDirectory=join(datadir,'control'),stateDirectory=join(datadir,'state');
if(roleSeparatedMode){
  mkdirSync(controlDirectory,{mode:0o700});mkdirSync(stateDirectory,{mode:0o700});
  for(const [role,methods] of [['reader',CORE_READ_METHODS],['submitter',CORE_SUBMISSION_METHODS]]){
    const user='bc1q21fundraiser-'+role+'-test',password=randomBytes(32).toString('hex'),salt=randomBytes(16).toString('hex');
    roleFiles[role]=join(datadir,role+'-credential');
    writeFileSync(roleFiles[role],user+':'+password+'\n',{mode:0o600,flag:'wx'});
    authArgs.push('-rpcauth='+user+':'+salt+'$'+createHmac('sha256',salt).update(password).digest('hex'),'-rpcwhitelist='+user+':'+methods.join(','));
  }
  authArgs.push('-rpcwhitelistdefault=0');
}else if(mountedMode){
  const salt=randomBytes(16).toString('hex'),digest=createHmac('sha256',salt).update(secret).digest('hex');
  writeFileSync(credentialFile,'bc1q21fundraiser-test:'+secret+'\n',{mode:0o600,flag:'wx'});
  authArgs.push('-rpcauth=bc1q21fundraiser-test:'+salt+'$'+digest,'-rpcwhitelist=bc1q21fundraiser-test:'+CORE_REGTEST_METHODS.join(','),'-rpcwhitelistdefault=0');
}
function command(wallet,method,...args){
  const out=execFileSync(cli,[...base,...(wallet?['-rpcwallet='+wallet]:[]),method,...args.map(x=>typeof x==='string'?x:JSON.stringify(x))],{encoding:'utf8',timeout:60000,stdio:['ignore','pipe','pipe']}).trim();
  if(!out)return null;try{return JSON.parse(out);}catch{return out;}
}
const rpc=(method,...args)=>command(null,method,...args),donor=(method,...args)=>command('donor',method,...args);
const sat=n=>Math.round(n*1e8);
try{
  execFileSync(daemon,[...base,'-daemonwait','-server=1','-txindex=1','-listen=0','-connect=0','-dnsseed=0','-discover=0','-rpcbind=127.0.0.1','-fallbackfee=0.00002','-persistmempool=0',...authArgs],{timeout:60000,stdio:['ignore','pipe','pipe']});started=true;
  rpc('createwallet','donor');rpc('createwallet','recipient');
  const miner=donor('getnewaddress','','bech32'),recipient=command('recipient','getnewaddress','','bech32');
  const maturity=Date.parse('2030-01-01T00:00:00Z')/1000;
  rpc('setmocktime',maturity-86400);rpc('generatetoaddress',101,miner);
  const relayRpc=await createRegtestRpc({port,cookieFile:join(datadir,'regtest','.cookie')});
  const discovery=createCoreDiscovery({rpc:relayRpc,network:'regtest'});
  const fixture=hybridMode||windowMode?createMempoolFixture(rpc):null;
  const secondFixture=hybridMode||windowMode?createMempoolFixture(rpc,'https://blockstream.info'):null;
  const corroborated=hybridMode?createCorroboratedDiscovery({rpc:relayRpc,network:'regtest',operatorApprovedIndexes:true,
    fetcher:(url,opts)=>new URL(url).hostname==='blockstream.info'?secondFixture.fetcher(url,opts):fixture.fetcher(url,opts)}):null;
  const note=id=>{fixture?.add(id);secondFixture?.add(id);};
  const capture=()=>{fixture?.capture();secondFixture?.capture();};
  const hybrid=hybridMode?createHybridDiscovery({rpc:relayRpc,network:'regtest',operatorApprovedIndex:true,
    fetcher:fixture.fetcher,verifyRegtestWithCore:true}):null;
  const operator=hybridMode?createOperatorConfirmedDiscovery({rpc:relayRpc,network:'regtest',operatorApprovedIndex:true,
    operatorApprovedScan:true,fetcher:fixture.fetcher}):null;
  const window=windowMode?createCorroboratedRegtestWindow({rpc:relayRpc,network:'regtest',operatorApprovedIndexes:true,windowLimit:2,
    fetcher:(url,opts)=>new URL(url).hostname==='blockstream.info'?secondFixture.fetcher(url,opts):fixture.fetcher(url,opts)}):null;
  const methods=new Set();
  const candidate=candidateMode&&!mountedMode?createProductionCandidateRegtest({network:'regtest',operatorApproved:true,enabled:()=>true,windowLimit:2,intervalMs:1000,maxLookups:10,maxOther:40,
    rpc:(method,...args)=>{methods.add(method);return relayRpc(method,...args);},
    fetcher:(url,opts)=>new URL(url).hostname==='blockstream.info'?secondFixture.fetcher(url,opts):fixture.fetcher(url,opts)}):null;
  if(mountedMode){
    frontPort=await sparePort();
    if(roleSeparatedMode){
      server=await createPrivateRoleSeparatedRegtest({network:'regtest',operatorApproved:true,port,
        readerCredential:roleFiles.reader,writerCredential:roleFiles.submitter,stateDirectory,controlDirectory,
        proxyOrigin:'http://127.0.0.1:'+frontPort,trialLimits:{windowLimit:2,intervalMs:1000,maxLookups:10,maxOther:40,maxWrites:12},
        fixtureFetcher:(url,opts)=>new URL(url).hostname==='blockstream.info'?secondFixture.fetcher(url,opts):fixture.fetcher(url,opts)});
    }else{
    const mounted=await createMountedRegtestRehearsal({network:'regtest',operatorApproved:true,port,credentialFile,proxyOrigin:'http://127.0.0.1:'+frontPort,
      shutdownMarker,trialLimits:{windowLimit:2,intervalMs:1000,maxLookups:10,maxOther:40},
      fixtureFetcher:(url,opts)=>new URL(url).hostname==='blockstream.info'?secondFixture.fetcher(url,opts):fixture.fetcher(url,opts)});
    assert.equal((await mounted.readiness()).validated,true);
    server=mounted.relay;
    }
  }else server=createRegtestRelay({rpc:relayRpc,allowTestFixtures:true,...(hybrid?{testDiscovery:hybrid}:{}),...(candidate?{testProductionCandidate:candidate}:window?{testReleaseDiscovery:window}:{})});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  let browserOrigin='http://127.0.0.1:'+server.address().port,mount='';
  if(mountedMode){
    nginxConfig=join(datadir,'nginx.conf');
    writeFileSync(nginxConfig,readFileSync(new URL('../infrastructure/rehearsal/nginx.conf.template',import.meta.url),'utf8')
      .replaceAll('__FRONT_PORT__',String(frontPort)).replaceAll('__BACKEND_PORT__',String(server.address().port)),{mode:0o600,flag:'wx'});
    const flags=['-p',datadir+'/', '-c',nginxConfig,'-e','/dev/null'];
    execFileSync(nginx,[...flags,'-t'],{stdio:'ignore',timeout:10000});
    execFileSync(nginx,flags,{stdio:'ignore',timeout:10000});nginxStarted=true;
    browserOrigin='http://127.0.0.1:'+frontPort;mount='/fundraiser';
    const api=(path,body,origin=browserOrigin)=>fetch(browserOrigin+path,{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify(body)});
    assert.equal((await fetch(browserOrigin+'/web/index.html')).status,404);
    assert.equal((await fetch(browserOrigin+mount+'/server/restricted-core-rpc.mjs')).status,404);
    assert.equal((await api(mount+'/api/tip',{oversized:'x'.repeat(220000)})).status,413);
    assert.equal((await api(mount+'/api/rpc',{method:'getwalletinfo'})).status,404);
    assert.equal((await api(mount+'/api/tip',{},'https://evil.invalid')).status,403);
    assert.equal((await api(mount+'/api/tip',{words:'SYNTHETIC PRIVATE SENTINEL'})).status,400);
    await new Promise(r=>setTimeout(r,150));
    const stop=roleSeparatedMode?join(controlDirectory,'stop'):shutdownMarker;
    writeFileSync(stop,'',{mode:0o600,flag:'wx'});
    assert.equal((await api(mount+'/api/tip',{})).status,503);
    unlinkSync(stop);await new Promise(r=>setTimeout(r,150));
    assert.equal((await api(mount+'/api/tip',{})).status,200);
    await new Promise(r=>setTimeout(r,1200));
    if(roleSeparatedMode){
      const writeStop=join(controlDirectory,'write-stop'),dummy={hex:'00',txid:'00'.repeat(32),feeSats:200};
      writeFileSync(writeStop,'',{mode:0o600,flag:'wx'});
      assert.equal((await api(mount+'/api/preflight',dummy)).status,503);
      await new Promise(r=>setTimeout(r,150));
      assert.equal((await api(mount+'/api/tip',{})).status,200);
      unlinkSync(writeStop);await new Promise(r=>setTimeout(r,150));
      assert.equal((await api(mount+'/api/broadcast',{...dummy,approved:true})).status,503);
      assert.equal(rpc('getrawmempool').length,0);
      await new Promise(r=>setTimeout(r,1200));
    }
    console.log('PASS actual nginx isolated mount and Core restricted credential, whitelist-negative startup probe, origin/schema denial and independent stop marker');
  }
  const state=new Set();let contractAddress,hidden,received=0;
  const read=async (cdp,expression)=>(await cdp('Runtime.evaluate',{expression,returnByValue:true})).result?.value;
  await runFundraiserBrowser({url:browserOrigin+mount+'/tests/fundraiser-connected.html',mountPath:mount,scopedWindowTrial:windowMode,candidateTrial:candidateMode,onTick:async(status,cdp)=>{
    if(!status.startsWith('WAIT: '))return;const marker=status.slice(6);if(state.has(marker))return;state.add(marker);
    const address=await read(cdp,"document.getElementById('result').dataset.address");
    assert.ok(rpc('validateaddress',address).isvalid);
    if(marker==='fund'){const id=donor('sendtoaddress',address,'0.00030000');note(id);if(candidateMode){const omitted=donor('sendtoaddress',address,'0.00003000');note(omitted);fixture.omit(omitted);secondFixture.omit(omitted);}rpc('generatetoaddress',1,miner);}
    else if(candidateMode&&marker==='funding-reveal'){fixture.omit(null);secondFixture.omit(null);}
    else if(marker==='confirm-funding'){
      contractAddress=address;capture();rpc('generatetoaddress',1,miner);
      const snap=await discovery.discover(address);assert.equal(snap.utxos.length,1);assert.equal(snap.utxos[0].value,10000);
      if(candidateMode){fixture.omit(snap.utxos[0].txid);secondFixture.omit(snap.utxos[0].txid);}
      const fee=await discovery.discover(testFeeAddress());assert.equal(fee.utxos.reduce((n,x)=>n+x.value,0),1000);
    }else if(marker==='donate'){
      assert.equal(address,contractAddress);if(candidateMode){fixture.omit(null);secondFixture.omit(null);}
      const first=donor('sendtoaddress',address,'0.00025000');note(first);
      const last=donor('sendtoaddress',address,'0.00030000');note(last);
      if(window){hidden=last;note(donor('sendtoaddress',address,'0.00012000'));}
      if(hybrid){
        const comparedPending=await corroborated.discover(address);
        assert.equal(comparedPending.utxos.filter(x=>!x.confirmed).length,2);
        assert.equal(comparedPending.complete,false);
        const pending=await hybrid.discover(address);assert.equal(pending.utxos.filter(x=>!x.confirmed).length,2);
        const only=await operator.discover(address);assert.equal(only.confirmedComplete,true);assert.equal(only.complete,false);
        assert.equal(only.pendingCoverage,'not-checked');assert.equal(only.utxos.reduce((n,x)=>n+x.value,0),10000);
      }
      rpc('generatetoaddress',1,miner);
      if(window){fixture.omit(hidden);secondFixture.omit(hidden);}
      if(hybrid){
        fixture.omit(last);
        try{await assert.rejects(()=>corroborated.discover(address),/disagree/);}finally{fixture.omit(null);}
        secondFixture.omit(last);
        try{await assert.rejects(()=>corroborated.discover(address),/disagree/);}finally{secondFixture.omit(null);}
        fixture.omit(last);secondFixture.omit(last);
        try{
          const missed=await corroborated.discover(address);
          assert.equal(missed.utxos.length,2);assert.equal(missed.complete,false);
        }finally{fixture.omit(null);secondFixture.omit(null);}
        secondFixture.unavailable(true);
        try{await assert.rejects(()=>corroborated.discover(address),/unavailable/);}
        finally{secondFixture.unavailable(false);}
        const compared=await corroborated.discover(address);
        assert.equal(compared.utxos.reduce((n,x)=>n+x.value,0),65000);
        assert.equal(compared.publicIndexAgreement,true);assert.equal(compared.complete,false);
        console.log('PASS dual public fixtures + actual Core: 65,000 sats corroborated, either omission/outage blocked, common omission still provisional, no new node or external traffic');
        fixture.omit(last);
        try{await assert.rejects(()=>hybrid.discover(address),/disagrees/);await assert.rejects(()=>operator.discover(address),/omission/);}finally{fixture.omit(null);}
        fixture.unavailable(true);
        try{await assert.rejects(()=>hybrid.discover(address),/unavailable/);}finally{fixture.unavailable(false);}
        const verified=await hybrid.discover(address);assert.equal(verified.utxos.length,3);
        assert.equal(verified.utxos.reduce((n,x)=>n+x.value,0),65000);
        const only=await operator.discover(address);assert.equal(only.utxos.length,3);
        assert.equal(only.utxos.reduce((n,x)=>n+x.value,0),65000);
        console.log('PASS private operator confirmed-only policy: pending excluded, coherent confirmed omission rejected; confirmed 65,000 sats independently reconciled');
        console.log('PASS external-style fixture omitted donation and outage blocked by independent regtest Core; pending/confirmed rows reconciled');
      }
    }else if(marker==='mature'){
      rpc('setmocktime',maturity+7200);rpc('generatetoaddress',12,miner);
      if(window){note(donor('sendtoaddress',address,'0.00017000'));secondFixture.unavailable(true);}
    }else if(window&&marker==='restore-availability'){
      secondFixture.unavailable(false);secondFixture.omit(null);
    }else if(window&&marker==='restore-agreement'){
      secondFixture.omit(hidden);
    }else if(window&&marker==='changed-review'){
      fixture.omit(null);secondFixture.omit(null);
    }else if(window&&marker==='restore-hidden'){
      fixture.omit(hidden);secondFixture.omit(hidden);
    }else if(window&&/^confirm-window-[123]$/.test(marker)){
      const i=Number(marker.at(-1)),amount=Number(await read(cdp,"document.getElementById('result').dataset.receipt"));
      const gross=Number(await read(cdp,"document.getElementById('result').dataset.gross"));
      const fees=Number(await read(cdp,"document.getElementById('result').dataset.fee"));
      const expected=[37000,27000,30000][i-1];assert.equal(gross,expected);assert.equal(amount+fees,expected);
      assert.equal(fees,[740,740,420][i-1]);
      received+=amount;capture();rpc('generatetoaddress',1,miner);
      assert.equal((await discovery.discover(address)).utxos.reduce((n,x)=>n+x.value,0),[57000,30000,0][i-1]);
      assert.equal((await discovery.discover(recipient)).utxos.reduce((n,x)=>n+x.value,0),received);
      assert.equal(sat(command('recipient','getbalance')),received);
      assert.equal((await discovery.discover(testFeeAddress())).utxos.reduce((n,x)=>n+x.value,0),1000);
    }else if(window&&marker==='reveal-omission'){
      assert.equal((await discovery.discover(address)).utxos.reduce((n,x)=>n+x.value,0),30000);
      const zero=await window.discover(address);assert.equal(zero.utxos.length,0);assert.equal(zero.complete,false);
      fixture.omit(null);secondFixture.omit(null);
    }else if(marker==='confirm-release'){
      const amount=Number(await read(cdp,"document.getElementById('result').dataset.receipt"));
      assert.ok(Number.isSafeInteger(amount)&&amount>0);capture();rpc('generatetoaddress',1,miner);
      assert.equal((await discovery.discover(contractAddress)).utxos.length,0);
      assert.equal((await discovery.discover(recipient)).utxos.reduce((n,x)=>n+x.value,0),amount);
      assert.equal((await discovery.discover(testFeeAddress())).utxos.reduce((n,x)=>n+x.value,0),1000);
      assert.equal(sat(command('recipient','getbalance')),amount);
      if(hybrid){
        const remaining=await hybrid.discover(contractAddress);assert.equal(remaining.utxos.length,0);assert.equal(remaining.complete,true);
        const compared=await corroborated.discover(contractAddress);assert.equal(compared.utxos.length,0);assert.equal(compared.complete,false);
      }
    }else throw Error('Unexpected connected test phase');
    await read(cdp,"document.getElementById('result').dataset.recipient="+JSON.stringify(recipient)+";document.getElementById('result').dataset.ready="+JSON.stringify(marker));
  }});
  if(window){
    assert.deepEqual([...state],['fund',...(candidateMode?['funding-reveal']:[]),'confirm-funding','donate','mature','restore-availability','restore-agreement','changed-review','restore-hidden','confirm-window-1','confirm-window-2','reveal-omission','confirm-window-3']);
    if(candidate&&!mountedMode){assert.ok(methods.has('gettxout')&&methods.has('sendrawtransaction')&&!methods.has('scantxoutset')&&!methods.has('getrawmempool'));console.log('PASS candidate full lifecycle: no public-triggered scans or mempool enumeration; hidden initial output verified by exact receipt');}
    if(mountedMode){
      if(roleSeparatedMode){
        const pending=join(stateDirectory,'submission-pending');
        assert.equal(existsSync(pending),false);
        writeFileSync(pending,'',{mode:0o600,flag:'wx'});
        const dummy={hex:'00',txid:'00'.repeat(32),feeSats:200};
        const blocked=await fetch(browserOrigin+mount+'/api/preflight',{method:'POST',headers:{'content-type':'application/json',origin:browserOrigin},body:JSON.stringify(dummy)});
        assert.equal(blocked.status,503);assert.equal((await blocked.json()).outcome,'uncertain');
        assert.equal(readFileSync(pending).length,0);assert.equal(rpc('getrawmempool').length,0);
        console.log('PASS mounted role-separated browser lifecycle, independent write stop, exact preflight and persistent safety bit');
      }
      console.log('PASS mounted restricted-service browser lifecycle: no scans/wallet RPC available to service credential');
      // Saturate only the disposable edge. No Bitcoin RPC involved in these
      // static requests. Confirm limit rejection and oracle/Core still healthy.
      let rejected=0;
      for(let i=0;i<50;i++){const response=await fetch(browserOrigin+mount+'/',{redirect:'manual'});if(response.status===429)rejected++;else assert.equal(response.status,302);await response.body?.cancel();}
      assert.ok(rejected>0);assert.equal(rpc('getblockchaininfo').chain,'regtest');
      console.log('PASS mounted nginx hard request body cap and rate rejection; independent regtest Core still responsive');
    }
    assert.equal(received,92100);assert.ok(fixture.count()>0&&secondFixture.count()>0);
    console.log('PASS scoped browser release: 94,000 regtest sats across three batches; 92,100 received; 1,900 mining fees; no repeat setup fee; common omission recovered after zero view');
  }else{
  assert.deepEqual([...state],['fund','confirm-funding','donate','mature','confirm-release']);
  if(hybrid){assert.ok(fixture.count()>0);console.log('PASS hybrid browser loopback, external HTTPS-shaped fixture, independently verified Core lifecycle; no external traffic');}
  console.log('PASS real isolated Core confirmed funding and one fee, 65,000-sat multi-input release, beneficiary receipt and zero remaining');
  }
}finally{
  if(nginxStarted){try{execFileSync(nginx,['-p',datadir+'/', '-c',nginxConfig,'-e','/dev/null','-s','quit'],{stdio:'ignore',timeout:10000});}catch{}}
  if(server)await new Promise(r=>server.close(r));
  if(started){try{rpc('stop');}catch{}}
  // Wait for node shutdown before deleting isolated test chain.
  await new Promise(r=>setTimeout(r,500));rmSync(datadir,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
