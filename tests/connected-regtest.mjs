// Actual browser + loopback HTTP relay + pinned isolated Bitcoin Core.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {createRegtestRpc} from '../server/regtest-rpc.mjs';
import {createRegtestRelay} from '../server/relay.mjs';
import {createCoreDiscovery} from '../src/core-discovery.mjs';
import {runFundraiserBrowser} from './run-fundraiser-browser.mjs';
globalThis.window=globalThis;await import('../src/contract-engine.mjs');
const {testFeeAddress}=await import('../web/workflow.mjs');
const daemon=process.env.BITCOIND||'bitcoind',cli=process.env.BITCOIN_CLI||'bitcoin-cli';
for(const t of [daemon,cli])assert.equal(spawnSync(t,['--version'],{stdio:'ignore'}).status,0);
const port=await new Promise((resolve,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const datadir=mkdtempSync(join(tmpdir(),'fundraiser-connected-')),base=['-regtest','-datadir='+datadir,'-rpcport='+port];
let started=false,server;
function command(wallet,method,...args){
  const out=execFileSync(cli,[...base,...(wallet?['-rpcwallet='+wallet]:[]),method,...args.map(x=>typeof x==='string'?x:JSON.stringify(x))],{encoding:'utf8',timeout:60000,stdio:['ignore','pipe','pipe']}).trim();
  if(!out)return null;try{return JSON.parse(out);}catch{return out;}
}
const rpc=(method,...args)=>command(null,method,...args),donor=(method,...args)=>command('donor',method,...args);
const sat=n=>Math.round(n*1e8);
try{
  execFileSync(daemon,[...base,'-daemonwait','-server=1','-txindex=1','-listen=0','-connect=0','-dnsseed=0','-discover=0','-rpcbind=127.0.0.1','-fallbackfee=0.00002','-persistmempool=0'],{timeout:60000,stdio:['ignore','pipe','pipe']});started=true;
  rpc('createwallet','donor');rpc('createwallet','recipient');
  const miner=donor('getnewaddress','','bech32'),recipient=command('recipient','getnewaddress','','bech32');
  const maturity=Date.parse('2030-01-01T00:00:00Z')/1000;
  rpc('setmocktime',maturity-86400);rpc('generatetoaddress',101,miner);
  const relayRpc=await createRegtestRpc({port,cookieFile:join(datadir,'regtest','.cookie')});
  const discovery=createCoreDiscovery({rpc:relayRpc,network:'regtest'});
  server=createRegtestRelay({rpc:relayRpc,allowTestFixtures:true});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const state=new Set();let contractAddress;
  const read=async (cdp,expression)=>(await cdp('Runtime.evaluate',{expression,returnByValue:true})).result?.value;
  await runFundraiserBrowser({url:'http://127.0.0.1:'+server.address().port+'/tests/fundraiser-connected.html',onTick:async(status,cdp)=>{
    if(!status.startsWith('WAIT: '))return;const marker=status.slice(6);if(state.has(marker))return;state.add(marker);
    const address=await read(cdp,"document.getElementById('result').dataset.address");
    assert.ok(rpc('validateaddress',address).isvalid);
    if(marker==='fund'){donor('sendtoaddress',address,'0.00030000');rpc('generatetoaddress',1,miner);}
    else if(marker==='confirm-funding'){
      contractAddress=address;rpc('generatetoaddress',1,miner);
      const snap=await discovery.discover(address);assert.equal(snap.utxos.length,1);assert.equal(snap.utxos[0].value,10000);
      const fee=await discovery.discover(testFeeAddress());assert.equal(fee.utxos.reduce((n,x)=>n+x.value,0),1000);
    }else if(marker==='donate'){
      assert.equal(address,contractAddress);donor('sendtoaddress',address,'0.00025000');donor('sendtoaddress',address,'0.00030000');rpc('generatetoaddress',1,miner);
    }else if(marker==='mature'){
      rpc('setmocktime',maturity+7200);rpc('generatetoaddress',12,miner);
    }else if(marker==='confirm-release'){
      const amount=Number(await read(cdp,"document.getElementById('result').dataset.receipt"));
      assert.ok(Number.isSafeInteger(amount)&&amount>0);rpc('generatetoaddress',1,miner);
      assert.equal((await discovery.discover(contractAddress)).utxos.length,0);
      assert.equal((await discovery.discover(recipient)).utxos.reduce((n,x)=>n+x.value,0),amount);
      assert.equal((await discovery.discover(testFeeAddress())).utxos.reduce((n,x)=>n+x.value,0),1000);
      assert.equal(sat(command('recipient','getbalance')),amount);
    }else throw Error('Unexpected connected test phase');
    await read(cdp,"document.getElementById('result').dataset.recipient="+JSON.stringify(recipient)+";document.getElementById('result').dataset.ready="+JSON.stringify(marker));
  }});
  assert.deepEqual([...state],['fund','confirm-funding','donate','mature','confirm-release']);
  console.log('PASS real isolated Core confirmed funding and one fee, 65,000-sat multi-input release, beneficiary receipt and zero remaining');
}finally{
  if(server)await new Promise(r=>server.close(r));
  if(started){try{rpc('stop');}catch{}}
  // Wait for node shutdown before deleting isolated test chain.
  await new Promise(r=>setTimeout(r,500));rmSync(datadir,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
