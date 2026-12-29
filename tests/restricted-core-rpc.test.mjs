import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,writeFile,chmod,symlink,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createRestrictedCoreRpc,verifyRestrictedCoreReadiness,CORE_READ_METHODS,CORE_REGTEST_METHODS} from '../server/restricted-core-rpc.mjs';
import {createMountedRegtestRehearsal} from '../server/mounted-rehearsal.mjs';
const hash='11'.repeat(32),fresh=Math.floor(Date.now()/1000),secret='a'.repeat(64);
const info={chain:'regtest',blocks:100,headers:100,initialblockdownload:false,mediantime:fresh,bestblockhash:hash};
const states={headers:100,chainstates:[{blocks:100,bestblockhash:hash,validated:true}]};
async function fixture(t,{network='regtest',denial=403,tip=info,chainstates=states}={}){
  const dir=await mkdtemp(join(tmpdir(),'fundraiser-restricted-rpc-')),file=join(dir,'credential');
  const user=network==='mainnet'?'bc1q21fundraiser':'bc1q21fundraiser-test';
  await writeFile(file,user+':'+secret+'\n',{mode:0o600});
  const calls=[];
  const server=createServer(async(req,res)=>{
    assert.equal(req.url,'/');assert.equal(req.headers.authorization,'Basic '+Buffer.from(user+':'+secret).toString('base64'));
    let body='';for await(const chunk of req)body+=chunk;const q=JSON.parse(body);calls.push(q.method);
    if(q.method==='getnetworkinfo'){res.writeHead(denial);res.end();return;}
    const result=q.method==='getblockchaininfo'?tip:q.method==='getchainstates'?chainstates:{allowed:true};
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify({jsonrpc:'2.0',id:q.id,result}));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(async()=>{await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});});
  return {dir,file,calls,options:{operatorApproved:true,network,port:server.address().port,credentialFile:file,...(network==='mainnet'?{mainnetReadOnly:true}:{})}};
}
test('restricted credential startup requires sync + validated chainstate and Core-side forbidden-method reply',async t=>{
  const f=await fixture(t);const rpc=await createRestrictedCoreRpc(f.options);
  assert.deepEqual(f.calls,['getblockchaininfo','getchainstates','getblockchaininfo','getnetworkinfo']);
  for(const [method,...args] of [['getnetworkinfo'],['getwalletinfo'],['scantxoutset','start',[]],['getrawmempool'],
    ['sendrawtransaction','00',0,0],['gettxout',hash,0,false],['getrawtransaction',hash,true],['testmempoolaccept',['00','00']]])await assert.rejects(()=>rpc(method,...args));
  assert.equal(f.calls.length,4);
  await rpc('gettxout',hash,0,true);await rpc('getrawtransaction',hash,0,hash);
  await rpc('testmempoolaccept',['00']);await rpc('sendrawtransaction','00',0.01,0);
  assert.deepEqual(f.calls.slice(4),['gettxout','getrawtransaction','testmempoolaccept','sendrawtransaction']);
});
test('reject unapproved adapter, unsafe credential mode, symlink, wrong credential name, unrestricted Core',async t=>{
  const f=await fixture(t,{denial:200});
  await assert.rejects(()=>createRestrictedCoreRpc({...f.options,operatorApproved:false}));assert.equal(f.calls.length,0);
  await chmod(f.file,0o644);await assert.rejects(()=>createRestrictedCoreRpc(f.options));assert.equal(f.calls.length,0);
  await chmod(f.file,0o600);const link=join(f.dir,'link');await symlink(f.file,link);
  await assert.rejects(()=>createRestrictedCoreRpc({...f.options,credentialFile:link}));assert.equal(f.calls.length,0);
  await assert.rejects(()=>createRestrictedCoreRpc(f.options));assert.equal(f.calls.at(-1),'getnetworkinfo');
});
test('mainnet transport is explicitly private read-only and cannot preflight or submit',async t=>{
  const f=await fixture(t,{network:'mainnet',tip:{...info,chain:'main'}});
  await assert.rejects(()=>createRestrictedCoreRpc({...f.options,mainnetReadOnly:false}));assert.equal(f.calls.length,0);
  const rpc=await createRestrictedCoreRpc(f.options);
  await assert.rejects(()=>rpc('testmempoolaccept',['00']));
  await assert.rejects(()=>rpc('sendrawtransaction','00',0.01,0));
  assert.ok(!f.calls.some(m=>m==='sendrawtransaction'||m==='testmempoolaccept'));
  assert.ok(CORE_REGTEST_METHODS.includes('sendrawtransaction')&&!CORE_READ_METHODS.includes('sendrawtransaction'));
  await assert.rejects(()=>createMountedRegtestRehearsal({...f.options,network:'mainnet',proxyOrigin:'http://127.0.0.1:18767',shutdownMarker:join(f.dir,'stop'),fixtureFetcher:()=>{}}));
});
test('readiness refuses wrong network, stale chain, unvalidated active state, changing tip and extra chainstates',async()=>{
  const read=(b,s,after=b)=>{let n=0;return async m=>m==='getchainstates'?s:n++?after:b;};
  assert.equal((await verifyRestrictedCoreReadiness(read(info,states),'regtest')).validated,true);
  for(const [b,s,a] of [
    [{...info,chain:'main'},states],
    [info,{headers:100,chainstates:[{...states.chainstates[0],validated:false}]}],
    [info,{headers:100,chainstates:[...states.chainstates,...states.chainstates]}],
    [info,states,{...info,bestblockhash:'22'.repeat(32)}],
    [{...info,headers:101},states]
  ])await assert.rejects(()=>verifyRestrictedCoreReadiness(read(b,s,a),'regtest'));
  await assert.rejects(()=>verifyRestrictedCoreReadiness(read({...info,chain:'main',mediantime:fresh-21601},states),'mainnet'));
});
test('mounted relay is explicit and confined to /fundraiser with stop marker and strict routes',async t=>{
  const f=await fixture(t);
  const stop=join(f.dir,'stop'),proxyOrigin='http://127.0.0.1:18767';
  const opts={...f.options,proxyOrigin,shutdownMarker:stop,fixtureFetcher:()=>{throw Error('fixture only');}};
  await writeFile(stop,'',{mode:0o600});await assert.rejects(()=>createMountedRegtestRehearsal(opts));assert.equal(f.calls.length,0);
  await rm(stop);await assert.rejects(()=>createMountedRegtestRehearsal({...opts,proxyOrigin:'https://bc1q21.com'}));assert.equal(f.calls.length,0);
  const {relay}=await createMountedRegtestRehearsal(opts);
  await new Promise(r=>relay.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>relay.close(r)));
  // Real Node HTTP requests with explicit host mimic the trusted loopback
  // proxy; browser through actual nginx is covered separately in regtest CI.
  const {request}=await import('node:http');
  const call=(path,method='GET',body={},host='127.0.0.1:18767',origin=proxyOrigin)=>new Promise((resolve,reject)=>{
    const req=request({hostname:'127.0.0.1',port:relay.address().port,path,method,headers:{Host:host,Origin:origin,'Content-Type':'application/json'}},res=>{
      let data='';res.on('data',c=>data+=c);res.on('end',()=>resolve({status:res.statusCode,data,headers:res.headers}));
    });req.on('error',reject);req.end(method==='POST'?JSON.stringify(body):undefined);
  });
  assert.equal((await call('/web/index.html')).status,404);
  assert.equal((await call('/fundraiser/')).headers.location,'/fundraiser/web/index.html');
  assert.match((await call('/fundraiser/web/index.html')).data,/data-production-candidate="regtest"/);
  assert.equal((await call('/fundraiser/server/restricted-core-rpc.mjs')).status,404);
  assert.equal((await call('/fundraiser/api/snapshot','POST',{address:'a'.repeat(30)})).status,404);
  assert.equal((await call('/fundraiser/api/tip','POST',{},'evil.invalid')).status,400);
  assert.equal((await call('/fundraiser/api/tip','POST',{},'127.0.0.1:18767','https://evil.invalid')).status,403);
  await writeFile(stop,'',{mode:0o600});const before=f.calls.length;
  assert.equal((await call('/fundraiser/api/tip','POST')).status,503);assert.equal(f.calls.length,before);
  await rm(stop);await new Promise(r=>setTimeout(r,120));
  assert.equal((await call('/fundraiser/api/tip','POST')).status,200);
});
