#!/bin/bash
# Disposable Ubuntu CI only: exercise actual LoadCredential ACL semantics
# with synthetic files, no blockchain, networking, or product services.
set -euo pipefail
unit=bc1q21-fundraiser-stage.service
test "$(systemctl show -p LoadState --value "$unit")" = not-found
d=$(sudo mktemp -d /run/bc1q21-ci-stage.XXXXXXXX)
cleanup() {
    sudo systemctl stop "$unit" >/dev/null 2>&1 || true
    sudo systemctl reset-failed "$unit" >/dev/null 2>&1 || true
    sudo rm -r -- "$d"
}
trap cleanup EXIT
sudo chmod 755 "$d"
sudo install -o root -g root -m 0444 tools/stage-credential-access.mjs "$d/stage-credential-access.mjs"
printf 'synthetic-approval\n' | sudo tee "$d/approval" >/dev/null
printf 'synthetic-reader\n' | sudo tee "$d/reader" >/dev/null
sudo chmod 600 "$d/approval" "$d/reader"
sudo tee "$d/probe.mjs" >/dev/null <<'JS'
import {open,constants} from 'node:fs/promises';
import {validStageCredential} from './stage-credential-access.mjs';
import assert from 'node:assert/strict';
const dir='/run/credentials/bc1q21-fundraiser-stage.service';
assert.equal(process.env.CREDENTIALS_DIRECTORY,dir);
for(const name of ['stage-approval','core-reader']){
  const path=dir+'/'+name;
  const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
  try{
    const st=await f.stat();
    // Require the real ACL-mask case that caused the production failure,
    // not just the ordinary restricted mode fallback.
    assert.equal(st.uid,0);
    assert.equal(st.mode&0o777,0o440);
    assert.equal(await validStageCredential(f,path,st),true);
    assert.equal(await validStageCredential(f,'/tmp/other',st),false);
  }finally{await f.close();}
}
console.log('SYSTEMD_REAL_CREDENTIAL_ACL_PASS');
JS
sudo chmod 444 "$d/probe.mjs"
sudo systemd-run --unit="$unit" --wait --pipe --collect     --property=Type=oneshot --property=User=nobody --property=Group=nogroup     --property=NoNewPrivileges=yes --property=ProtectSystem=strict     --property=ProtectHome=yes --property=PrivateTmp=yes     --property=RestrictNamespaces=yes --property=CapabilityBoundingSet=     --property=MemoryMax=256M --property=TasksMax=32 --property=CPUQuota=25%     --property=TimeoutStartSec=30s     --property="LoadCredential=stage-approval:$d/approval"     --property="LoadCredential=core-reader:$d/reader"     "$(command -v node)" "$d/probe.mjs"

unit=bc1q21-fundraiser-private.service
test "$(systemctl show -p LoadState --value "$unit")" = not-found
for name in restricted-core-rpc.mjs regtest-rpc.mjs systemd-reader-credential.mjs; do
    sudo install -o root -g root -m 0444 "server/$name" "$d/$name"
done
printf 'bc1q21fundraiser:%064d\n' 0 | sudo tee "$d/private-reader" >/dev/null
sudo chmod 600 "$d/private-reader"
sudo tee "$d/private-probe.mjs" >/dev/null <<'JS'
import assert from 'node:assert/strict';
import {createRestrictedCoreRpc} from './restricted-core-rpc.mjs';
import {PRIVATE_READER_CREDENTIAL} from './systemd-reader-credential.mjs';
const hash='11'.repeat(32),now=Math.floor(Date.now()/1000),calls=[];
// The real credential mount and transport policy are exercised. No socket
// or Bitcoin node is contacted: only synthetic responses from this function.
globalThis.fetch=async(url,options)=>{
  assert.equal(url,'http://127.0.0.1:8332/');
  if(options.headers.authorization!=='Basic '+Buffer.from('bc1q21fundraiser:'+'0'.repeat(64)).toString('base64'))
    throw Error('Synthetic reader authorization differs');
  const q=JSON.parse(options.body);calls.push(q.method);
  if(q.method==='getnetworkinfo')return new Response(null,{status:403});
  if(q.method==='getblockchaininfo')return Response.json({id:q.id,result:{chain:'main',initialblockdownload:false,
    blocks:123,headers:123,bestblockhash:hash,mediantime:now}});
  if(q.method==='getchainstates')return Response.json({id:q.id,result:{headers:123,chainstates:[{validated:true,blocks:123,bestblockhash:hash}]}});
  throw Error('Unexpected synthetic RPC method');
};
const rpc=await createRestrictedCoreRpc({network:'mainnet',operatorApproved:true,mainnetReadOnly:true,
  privateReader:true,port:8332,credentialFile:PRIVATE_READER_CREDENTIAL});
assert.deepEqual(calls,['getblockchaininfo','getchainstates','getblockchaininfo','getnetworkinfo']);
await assert.rejects(()=>rpc('sendrawtransaction','00',0.01,0));
await assert.rejects(()=>rpc('testmempoolaccept',['00'],0.01));
assert.equal(calls.length,4);
console.log('PERMANENT_PRIVATE_READER_REAL_ACL_PASS');
JS
sudo chmod 444 "$d/private-probe.mjs"
sudo systemd-run --unit="$unit" --wait --pipe --collect \
    --property=Type=oneshot --property=User=nobody --property=Group=nogroup \
    --property=NoNewPrivileges=yes --property=ProtectSystem=strict \
    --property=ProtectHome=yes --property=PrivateTmp=yes \
    --property=RestrictNamespaces=yes --property=CapabilityBoundingSet= \
    --property=MemoryMax=256M --property=TasksMax=32 --property=CPUQuota=25% \
    --property=TimeoutStartSec=30s --property=PrivateNetwork=yes \
    --property="LoadCredential=core-reader:$d/private-reader" \
    "$(command -v node)" "$d/private-probe.mjs"
