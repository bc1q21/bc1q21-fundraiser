// Disposable Bitcoin Core, actual authenticated role-separated HTTP and
// local signing; no real Bitcoin, mainnet configuration or live indexes.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createServer} from 'node:net';
import {randomBytes,createHmac} from 'node:crypto';
import {createRoleSeparatedRegtest} from '../server/production-submission-regtest.mjs';
import {CORE_READ_METHODS,CORE_SUBMISSION_METHODS} from '../server/restricted-core-rpc.mjs';
import {createCoreDiscovery} from '../src/core-discovery.mjs';
globalThis.window=globalThis;
const engine=await import('../src/contract-engine.mjs');
const daemon=process.env.BITCOIND||'bitcoind',cli=process.env.BITCOIN_CLI||'bitcoin-cli';
for(const tool of [daemon,cli])assert.equal(spawnSync(tool,['--version'],{stdio:'ignore'}).status,0);
const port=await new Promise((resolve,reject)=>{
  const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});
});
assert.notEqual(port,8332);
const datadir=mkdtempSync(join(tmpdir(),'fundraiser-role-separated-'));
const stateDirectory=join(datadir,'private-state');mkdirSync(stateDirectory,{mode:0o700});
const base=['-regtest','-datadir='+datadir,'-rpcport='+port];
const roleFiles={},authArgs=[];
for(const [role,methods] of [['reader',CORE_READ_METHODS],['submitter',CORE_SUBMISSION_METHODS]]){
  const user='bc1q21fundraiser-'+role+'-test',password=randomBytes(32).toString('hex'),salt=randomBytes(16).toString('hex');
  roleFiles[role]=join(datadir,role+'-credential');
  writeFileSync(roleFiles[role],user+':'+password+'\n',{mode:0o600,flag:'wx'});
  authArgs.push('-rpcauth='+user+':'+salt+'$'+createHmac('sha256',salt).update(password).digest('hex'),'-rpcwhitelist='+user+':'+methods.join(','));
}
// Preserve only the disposable independent oracle cookie; production
// whitelist-default policy is not automatically changed by this test.
authArgs.push('-rpcwhitelistdefault=0');
let started=false;
function command(wallet,method,...args){
  const out=execFileSync(cli,[...base,...(wallet?['-rpcwallet='+wallet]:[]),'-stdin',method],{
    input:args.map(x=>typeof x==='string'?x:JSON.stringify(x)).join('\n')+(args.length?'\n':''),
    encoding:'utf8',timeout:60000,maxBuffer:20000000,stdio:['pipe','pipe','pipe']}).trim();
  if(!out)return null;try{return JSON.parse(out);}catch{return out;}
}
const rpc=(method,...args)=>command(null,method,...args),donor=(method,...args)=>command('donor',method,...args);
const body=tx=>({hex:tx.hex,txid:tx.txid,feeSats:tx.feeSats});
const snapshot=createCoreDiscovery({rpc,network:'regtest'}).discover;
let writesEnabled=true;
try{
  execFileSync(daemon,[...base,'-daemonwait','-server=1','-txindex=1','-listen=0','-connect=0','-dnsseed=0','-discover=0',
    '-rpcbind=127.0.0.1','-fallbackfee=0.00002','-persistmempool=0',...authArgs],{timeout:60000,stdio:['ignore','pipe','pipe']});
  started=true;assert.equal(rpc('getblockchaininfo').chain,'regtest');
  rpc('createwallet','donor');rpc('createwallet','recipient');
  const miner=donor('getnewaddress','','bech32'),recipient=command('recipient','getnewaddress','','bech32'),feeAddress=command('recipient','getnewaddress','','bech32');
  const maturity=Date.parse('2030-01-01T00:00:00Z')/1000;
  rpc('setmocktime',maturity-86400);rpc('generatetoaddress',101,miner);
  async function mine(n=1){
    rpc('generatetoaddress',n,miner);
    for(let i=0;i<100;i++){const x=rpc('getindexinfo').txindex;if(x?.synced&&x.best_block_height===rpc('getblockcount'))return;await new Promise(r=>setTimeout(r,50));}
    throw Error('Synthetic index not synchronized');
  }
  const options={network:'regtest',operatorApproved:true,port,readerCredential:roleFiles.reader,writerCredential:roleFiles.submitter,
    stateDirectory,enabled:()=>true,writesEnabled:()=>writesEnabled,fixtureFetcher:()=>{throw Error('No index requests in this exercise');}};
  const service=await createRoleSeparatedRegtest(options);
  assert.equal((await service.execute('tip',{})).status,200);
  const {contract,recovery}=engine.createContract({date:'2030-01-01',network:'regtest',medianTimePast:rpc('getblockchaininfo').mediantime,nowMs:(maturity-86400)*1000});
  const address=engine.fundingAddress(recovery);
  donor('sendtoaddress',address,'0.00030000');await mine();
  let snap=await snapshot(address);
  const approvedReview=engine.reviewInitialFunding({recovery,snapshot:snap,feeAddress,contributionSats:10000,feeRate:2,maxTotalFeeSats:5000});
  const initial=engine.signReviewedInitialFunding({recovery,snapshot:snap,approvedReview,configuredFeeAddress:feeAddress});
  assert.equal((await service.execute('broadcast',{...body(initial),approved:true})).status,503);
  assert.equal((await service.execute('preflight',body(initial))).status,200);
  assert.equal((await service.execute('broadcast',{...body(initial),approved:true})).body.txid,initial.txid);
  assert.equal(existsSync(join(stateDirectory,'submission-pending')),false);
  assert.equal((await service.execute('receipt',{txid:initial.txid})).status,503);
  await mine();
  const receipt=await service.execute('receipt',{txid:initial.txid});
  assert.equal(receipt.status,200);assert.equal(receipt.body.value,10000);assert.equal(receipt.body.scriptPubKey,contract.scriptPubKey);
  assert.equal((await snapshot(feeAddress)).utxos[0].value,1000);
  for(const value of ['0.00020000','0.00030000']){donor('sendtoaddress',contract.address,value);await mine();}
  snap=await snapshot(contract.address);
  const review=s=>engine.reviewRelease({contract,snapshot:s,destination:recipient,feeRate:2,maxTotalFeeSats:10000});
  const fakeMature={...snap,tip:{...snap.tip,medianTimePast:maturity+1}};
  const premature=engine.signReviewedRelease({recovery,snapshot:fakeMature,approvedReview:review(fakeMature)});
  assert.equal((await service.execute('preflight',body(premature))).status,503);
  assert.equal((await service.execute('broadcast',{...body(premature),approved:true})).status,503);
  assert.equal(rpc('getrawmempool').length,0);
  rpc('setmocktime',maturity+7200);await mine(12);snap=await snapshot(contract.address);
  const release=engine.signReviewedRelease({recovery,snapshot:snap,approvedReview:review(snap)});
  assert.equal(release.inputSats,60000);
  assert.equal((await service.execute('preflight',body(release))).status,200);
  writesEnabled=false;
  assert.equal((await service.execute('broadcast',{...body(release),approved:true})).status,503);
  assert.equal((await service.execute('tip',{})).status,200);
  writesEnabled=true;
  assert.equal((await service.execute('broadcast',{...body(release),approved:true})).status,503);
  assert.equal((await service.execute('preflight',body(release))).status,200);
  assert.equal((await service.execute('broadcast',{...body(release),approved:true})).body.txid,release.txid);
  await mine();assert.equal((await snapshot(contract.address)).utxos.length,0);
  assert.equal((await snapshot(recipient)).utxos[0].value,release.outputSats);
  assert.equal((await snapshot(feeAddress)).utxos[0].value,1000);
  // Crash-restart case: the only persistent state is an empty safety bit.
  // No live linkage or actual customer records.
  writeFileSync(join(stateDirectory,'submission-pending'),'',{mode:0o600,flag:'wx'});
  const restarted=await createRoleSeparatedRegtest(options);
  assert.equal((await restarted.execute('preflight',body(release))).body.outcome,'uncertain');
  assert.equal((await restarted.execute('tip',{})).status,200);
  assert.equal((await restarted.execute('reset',{})).status,404);
  console.log('PASS role-separated Core credentials and negative probes, single fee, actual 3-input time-locked release, exact confirmed output, write stop, durable restart lock, no mainnet');
}finally{
  if(started){try{rpc('stop');}catch{}}
  // Core stop may respond before releasing files; wait briefly.
  for(let i=0;i<50&&existsSync(join(datadir,'regtest','bitcoind.pid'));i++)await new Promise(r=>setTimeout(r,100));
  rmSync(datadir,{recursive:true,force:true});
}
