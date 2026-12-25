import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPrivateMainnetReader} from '../server/private-mainnet-reader.mjs';
import {createRestrictedCoreRpc} from '../server/restricted-core-rpc.mjs';
import {credentialAclIsPrivate,validPrivateReaderCredential,PRIVATE_READER_CREDENTIAL} from '../server/systemd-reader-credential.mjs';
import {createPrivateRoleSeparatedRegtest} from '../server/private-role-separated-regtest.mjs';
import {createRegtestRelay} from '../server/relay.mjs';
const uid=1001;
function acl(entries){
  const b=Buffer.alloc(4+8*entries.length);b.writeUInt32LE(2);
  for(const [i,[tag,perm,id]] of entries.entries()){
    b.writeUInt16LE(tag,4+8*i);b.writeUInt16LE(perm,6+8*i);b.writeUInt32LE(id,8+8*i);
  }return b;
}
const entries=[[1,4,0xffffffff],[2,4,uid],[4,0,0xffffffff],[16,4,0xffffffff],[32,0,0xffffffff]];
test('permanent ACL check permits only root and the exact service UID, rejects alternative contexts',async()=>{
  assert.equal(credentialAclIsPrivate(acl(entries),uid),true);
  assert.equal(credentialAclIsPrivate(acl(entries),uid+1),false);
  for(const [i,perm] of [[0,6],[1,6],[2,4],[3,6],[4,4]]){
    const bad=entries.map(e=>e.slice());bad[i][1]=perm;assert.equal(credentialAclIsPrivate(acl(bad),uid),false);
  }
  assert.equal(credentialAclIsPrivate(acl([...entries.slice(0,2),[2,4,1002],...entries.slice(2)]),uid),false);
  const st={isFile:()=>true,uid:0,mode:0o100440};
  for(const path of ['/tmp/credential','/run/credentials/bc1q21-fundraiser-stage.service/core-reader',
    PRIVATE_READER_CREDENTIAL.replace(/core-reader$/,'core-submit'),PRIVATE_READER_CREDENTIAL])
    assert.equal(await validPrivateReaderCredential({fd:3},path,st),false);
});
test('private reader requires exact fixed credential and mainnet read-only mode; no active mainnet writer',async()=>{
  const opt={network:'mainnet',operatorApproved:true,mainnetReadOnly:true,privateReader:true,port:8332,credentialFile:PRIVATE_READER_CREDENTIAL};
  for(const changed of [{network:'regtest'},{operatorApproved:false},{mainnetReadOnly:false},{port:18443},
    {credentialFile:'/tmp/other'},{credentialFile:PRIVATE_READER_CREDENTIAL.replace(/core-reader$/,'core-submit')}])
    await assert.rejects(()=>createRestrictedCoreRpc({...opt,...changed}));
  await assert.rejects(()=>createPrivateMainnetReader({operatorApproved:true,enabled:()=>true}));
});
test('private integration cannot use arbitrary RPC, a forged coordinator, mainnet or absent control directory',async t=>{
  const root=await mkdtemp(join(tmpdir(),'fundraiser-private-'));t.after(()=>rm(root,{recursive:true,force:true}));
  const directory=join(root,'control'),state=join(root,'state'),origin='http://127.0.0.1:18767';
  const opts={network:'regtest',operatorApproved:true,port:18443,readerCredential:'/not-used',writerCredential:'/not-used-2',
    controlDirectory:directory,stateDirectory:state,proxyOrigin:origin,fixtureFetcher:()=>{throw Error('must not call');}};
  await assert.rejects(()=>createPrivateRoleSeparatedRegtest(opts));
  await assert.rejects(()=>createPrivateRoleSeparatedRegtest({...opts,network:'mainnet'}));
  assert.throws(()=>createRegtestRelay({allowTestFixtures:true,testMountOrigin:origin,testRoleSeparatedCandidate:{execute:async()=>({status:200})}}));
  assert.throws(()=>createRegtestRelay({rpc:()=>{},allowTestFixtures:true,testMountOrigin:origin,testRoleSeparatedCandidate:{execute:async()=>({status:200})}}));
});
