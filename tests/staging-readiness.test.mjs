import test from 'node:test';
import assert from 'node:assert/strict';
import {checkStagingReadiness} from '../server/staging-readiness.mjs';
import {readFileSync} from 'node:fs';
const datadir='/srv/fundraiser-staging/bitcoin',port=29332,now=()=>1800000000000;
const marker={purpose:'bc1q21-fundraiser-isolated-staging',network:'mainnet',rpcPort:port};
const info={chain:'main',blocks:1000000,headers:1000000,initialblockdownload:false,bestblockhash:'11'.repeat(32),
  mediantime:1799999700,pruned:true,pruneheight:990000,size_on_disk:25000000000};
const states={headers:info.headers,chainstates:[{blocks:info.blocks,bestblockhash:info.bestblockhash,validated:true}]};
function fixture(overrides={}){
  const calls=[],replies={getrpcinfo:{logpath:datadir+'/debug.log'},getblockchaininfo:info,getchainstates:states,listwallets:[],scantxoutset:null,...overrides};
  return {calls,rpc:(method,...args)=>{calls.push([method,...args]);return replies[method];}};
}
test('staging readiness only uses read-only RPC and status, no actual scan, wallet access or broadcast',async()=>{
  const {rpc,calls}=fixture();const result=await checkStagingReadiness({rpc,datadir,port,marker,now});
  assert.equal(result.fullyValidated,true);assert.equal(result.pruned,true);assert.equal(result.scanIdle,true);assert.equal(result.loadedWalletCount,0);
  assert.deepEqual(calls,[['getrpcinfo'],['getblockchaininfo'],['getchainstates'],['listwallets'],['scantxoutset','status']]);
});
test('staging readiness refuses production/default ports, mismatched marker, external logpath, stale or non-mainnet chain, loaded wallet and active scan',async()=>{
  const {rpc,calls}=fixture();const opts={rpc,datadir,port,marker,now};
  for(const p of [8332,18332,18443,38332,48332])await assert.rejects(checkStagingReadiness({...opts,port:p,marker:{...marker,rpcPort:p}}));
  await assert.rejects(checkStagingReadiness({...opts,marker:{...marker,purpose:'production'}}));
  await assert.rejects(checkStagingReadiness({...opts,datadir:'relative'}));assert.equal(calls.length,0);
  for(const override of [{getrpcinfo:{logpath:'/home/bitcoin/.bitcoin/debug.log'}},{getrpcinfo:{logpath:datadir+'-other/debug.log'}},
    {getblockchaininfo:{...info,chain:'regtest'}},{getblockchaininfo:{...info,initialblockdownload:true}},
    {getblockchaininfo:{...info,headers:info.blocks+1}},{getblockchaininfo:{...info,mediantime:now()/1000-21601}},
    {getblockchaininfo:{...info,pruned:false}},
    {getchainstates:{...states,chainstates:[{...states.chainstates[0],validated:false}]}},
    {getchainstates:{...states,chainstates:[states.chainstates[0],{...states.chainstates[0],validated:false}]}},
    {getchainstates:{...states,chainstates:[{...states.chainstates[0],bestblockhash:'22'.repeat(32)}]}},
    {listwallets:['example']},{scantxoutset:{progress:42}}]){
    const f=fixture(override);await assert.rejects(checkStagingReadiness({...opts,rpc:f.rpc}));
    assert.ok(f.calls.every(x=>x[0]!=='scantxoutset'||x[1]==='status'));
  }
});
test('isolated staging CLI is not routed and cannot call transaction broadcast or wallet RPC',()=>{
  const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
  for(const p of ['server/relay.mjs','tools/serve-development.mjs','tools/serve-connected-regtest.mjs'])
    assert.doesNotMatch(read(p),/staging-readiness|private-staging-rpc|operator-hybrid-snapshot/);
  assert.doesNotMatch(read('tools/private-staging-rpc.mjs'),/sendrawtransaction|signrawtransaction|dumpprivkey|walletpassphrase/);
});
