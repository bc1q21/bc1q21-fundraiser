import test from 'node:test';
import assert from 'node:assert/strict';
import {stageAclIsPrivate,validStageCredential} from '../tools/stage-credential-access.mjs';
const uid=1001;
function acl(entries,version=2){
  const b=Buffer.alloc(4+8*entries.length);
  b.writeUInt32LE(version,0);
  for(const [i,[tag,perm,id]] of entries.entries()){
    b.writeUInt16LE(tag,4+8*i);b.writeUInt16LE(perm,6+8*i);b.writeUInt32LE(id,8+8*i);
  }
  return b;
}
const entries=[[1,4,0xffffffff],[2,4,uid],[4,0,0xffffffff],[16,4,0xffffffff],[32,0,0xffffffff]];
test('systemd ACL mask permits only the service UID, not the group or other users',()=>{
  const good=acl(entries);
  assert.equal(stageAclIsPrivate(good,uid),true);
  assert.equal(stageAclIsPrivate(good,uid+1),false);
  assert.equal(stageAclIsPrivate(good,0),false);
  assert.equal(stageAclIsPrivate(acl(entries,3),uid),false);
  for(const [i,perm] of [[0,6],[1,6],[2,4],[3,6],[4,4]]){
    const bad=entries.map(e=>e.slice());bad[i][1]=perm;
    assert.equal(stageAclIsPrivate(acl(bad),uid),false);
  }
  assert.equal(stageAclIsPrivate(acl([...entries.slice(0,2),[2,4,1002],...entries.slice(2)]),uid),false);
  assert.equal(stageAclIsPrivate(good.subarray(0,43),uid),false);
});
test('no ACL exception for ordinary credential paths or wrong service context',async()=>{
  const st={isFile:()=>true,uid:0,mode:0o100440};
  assert.equal(await validStageCredential({fd:3},'/tmp/credential',st),false);
  assert.equal(await validStageCredential({fd:3},'/run/credentials/bc1q21-fundraiser-stage.service/core-reader',st),false);
});
