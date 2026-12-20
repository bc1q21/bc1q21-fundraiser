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
