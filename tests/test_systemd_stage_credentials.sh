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
for name in restricted-core-rpc.mjs regtest-rpc.mjs systemd-reader-credential.mjs mainnet-pilot-approval.mjs; do
    sudo install -o root -g root -m 0444 "server/$name" "$d/$name"
done
printf 'bc1q21fundraiser:%064d\n' 0 | sudo tee "$d/private-reader" >/dev/null
printf 'bc1q21fundraiser-submit:%064d\n' 1 | sudo tee "$d/private-submitter" >/dev/null
review_epoch=$(date +%s)
REVIEW_EPOCH="$review_epoch" node --input-type=module -e 'import {createHash} from "node:crypto";const t=Number(process.env.REVIEW_EPOCH);console.log(JSON.stringify({purpose:"bc1q21-mainnet-one-shot-v2",txid:"aa".repeat(32),digest:createHash("sha256").update("abcd").digest("hex"),feeSats:200,reviewTip:"11".repeat(32),reviewHeight:123,reviewMedianTimePast:t,reviewedMs:t*1000,expiresMs:t*1000+300000}));' | sudo tee "$d/pilot-approval" >/dev/null
sudo chmod 600 "$d/private-reader" "$d/private-submitter" "$d/pilot-approval"
sudo tee "$d/private-probe.mjs" >/dev/null <<'JS'
import assert from 'node:assert/strict';
import {createRestrictedCoreRpc,createDedicatedMainnetSubmitRpc} from './restricted-core-rpc.mjs';
import {PRIVATE_READER_CREDENTIAL} from './systemd-reader-credential.mjs';
const hash='11'.repeat(32),now=REVIEW_EPOCH_PLACEHOLDER,calls=[];
// The real credential mount and transport policy are exercised. No socket
// or Bitcoin node is contacted: only synthetic responses from this function.
globalThis.fetch=async(url,options)=>{
  assert.equal(url,'http://127.0.0.1:8332/');
  const reader=options.headers.authorization==='Basic '+Buffer.from('bc1q21fundraiser:'+'0'.repeat(64)).toString('base64');
  const writer=options.headers.authorization==='Basic '+Buffer.from('bc1q21fundraiser-submit:'+'0'.repeat(63)+'1').toString('base64');
  assert.ok(reader||writer);
  const q=JSON.parse(options.body);calls.push(q.method);
  if(q.method==='getnetworkinfo'||(writer&&q.method==='gettxout')||(reader&&q.method==='testmempoolaccept'))return new Response(null,{status:403});
  if(q.method==='getblockchaininfo')return Response.json({id:q.id,result:{chain:'main',initialblockdownload:false,
    blocks:123,headers:123,bestblockhash:hash,mediantime:now}});
  if(q.method==='getchainstates')return Response.json({id:q.id,result:{headers:123,chainstates:[{validated:true,blocks:123,bestblockhash:hash}]}});
  if(writer&&q.method==='sendrawtransaction'){assert.deepEqual(q.params,['abcd',0.01,0]);return Response.json({id:q.id,result:'aa'.repeat(32)});}
  throw Error('Unexpected synthetic RPC method');
};
const rpc=await createRestrictedCoreRpc({network:'mainnet',operatorApproved:true,mainnetReadOnly:true,
  privateReader:true,port:8332,credentialFile:PRIVATE_READER_CREDENTIAL});
assert.deepEqual(calls,['getblockchaininfo','getchainstates','getblockchaininfo','getnetworkinfo','testmempoolaccept']);
await assert.rejects(()=>rpc('sendrawtransaction','00',0.01,0));
await assert.rejects(()=>rpc('testmempoolaccept',['00'],0.01));
assert.equal(calls.length,5);
console.log('PERMANENT_PRIVATE_READER_REAL_ACL_PASS');
let write=true;
const w=await createDedicatedMainnetSubmitRpc({network:'mainnet',operatorApproved:true,enabled:()=>true,writesEnabled:()=>write});
assert.equal(w.allows({txid:'aa'.repeat(32),hex:'abcd',feeSats:200}),true);
assert.equal(w.allows({txid:'aa'.repeat(32),hex:'abce',feeSats:200}),false);
const before=calls.length;
await assert.rejects(()=>w.rpc('gettxout',hash,0,true));
await assert.rejects(()=>w.rpc('sendrawtransaction','abce',0.01,0));
write=false;await assert.rejects(()=>w.rpc('sendrawtransaction','abcd',0.01,0));write=true;
assert.equal(calls.length,before);
const body={txid:'aa'.repeat(32),hex:'abcd',feeSats:200,approved:true};
await assert.rejects(()=>w.rpc('sendrawtransaction','abcd',0.01,0));
assert.equal(await w.submit(body,()=>true),'aa'.repeat(32));
await assert.rejects(()=>w.submit(body,()=>true));
await assert.rejects(()=>w.rpc('sendrawtransaction','abcd',0.01,0));
assert.equal(calls.length,before+4);
console.log('PERMANENT_PRIVATE_PILOT_WRITER_REAL_ACL_PASS');
JS
sudo sed -i "s/REVIEW_EPOCH_PLACEHOLDER/$review_epoch/g" "$d/private-probe.mjs"
sudo chmod 444 "$d/private-probe.mjs"
sudo systemd-run --unit="$unit" --wait --pipe --collect \
    --property=Type=oneshot --property=User=nobody --property=Group=nogroup \
    --property=NoNewPrivileges=yes --property=ProtectSystem=strict \
    --property=ProtectHome=yes --property=PrivateTmp=yes \
    --property=RestrictNamespaces=yes --property=CapabilityBoundingSet= \
    --property=MemoryMax=256M --property=TasksMax=32 --property=CPUQuota=25% \
    --property=TimeoutStartSec=30s --property=PrivateNetwork=yes \
    --property="LoadCredential=core-reader:$d/private-reader" \
    --property="LoadCredential=core-submitter:$d/private-submitter" \
    --property="LoadCredential=pilot-approval:$d/pilot-approval" \
    "$(command -v node)" "$d/private-probe.mjs"
