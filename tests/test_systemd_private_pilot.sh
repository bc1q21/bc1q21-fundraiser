#!/bin/bash
# Disposable GitHub Ubuntu runner only. Real unit, actual credential mount
# and Unix socket permissions; all Bitcoin RPC is synthetic, network isolated.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
unit=bc1q21-fundraiser-private.service
unitpath=/run/systemd/system/$unit
control=/run/bc1q21-fundraiser-private-control
state=/var/lib/bc1q21-fundraiser-private
runtime=/run/bc1q21-fundraiser-private
socket=$runtime/owner.sock
test "$(systemctl show -p LoadState --value "$unit")" = not-found
for p in "$unitpath" "$control" "$state" "$runtime"; do sudo test ! -e "$p" && sudo test ! -L "$p"; done
d=$(sudo mktemp -d /run/bc1q21-ci-private.XXXXXXXX)
cleanup(){
    sudo systemctl stop "$unit" >/dev/null 2>&1 || true
    sudo systemctl reset-failed "$unit" >/dev/null 2>&1 || true
    sudo rm -f -- "$unitpath" "$control/permit-read" "$control/permit-write" "$state/submission-pending"
    sudo systemctl daemon-reload
    sudo rmdir "$control" "$state" 2>/dev/null || true
    sudo rm -r -- "$d"
}
trap cleanup EXIT
sudo chmod 755 "$d"
sudo mkdir -m 755 "$d/release"
# Copy exactly the committed manifest source set.
manifest_paths=$(python3 -B - <<'PY'
import hashlib,json,pathlib
manifest=json.loads(pathlib.Path("tools/private-release-v2-manifest.json").read_text())["files"]
for p,digest in manifest.items():
    assert hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()==digest
    print(p)
PY
)
while IFS= read -r rel; do sudo install -D -o root -g root -m 0444 "$rel" "$d/release/$rel"; done <<< "$manifest_paths"
sudo mkdir -m 700 "$d/credentials"
printf 'bc1q21fundraiser:%064d\n' 0 | sudo tee "$d/credentials/core-reader" >/dev/null
printf 'bc1q21fundraiser-submit:%064d\n' 1 | sudo tee "$d/credentials/core-submitter" >/dev/null
review_epoch=$(date +%s)
REVIEW_EPOCH="$review_epoch" node --input-type=module -e 'import {createHash} from "node:crypto";const t=Number(process.env.REVIEW_EPOCH);console.log(JSON.stringify({purpose:"bc1q21-mainnet-one-shot-v2",txid:"aa".repeat(32),digest:createHash("sha256").update("abcd").digest("hex"),feeSats:585,reviewTip:"11".repeat(32),reviewHeight:123,reviewMedianTimePast:t,reviewedMs:t*1000,expiresMs:t*1000+300000}));' | sudo tee "$d/credentials/pilot-approval" >/dev/null
sudo chmod 600 "$d/credentials/core-reader" "$d/credentials/core-submitter" "$d/credentials/pilot-approval"
sudo mkdir -m 755 "$control"
sudo install -o root -g root -m 0444 /dev/null "$control/permit-read"
sudo tee "$d/mock.mjs" >/dev/null <<'JS'
import assert from 'node:assert/strict';
const hash='11'.repeat(32),txid='aa'.repeat(32),now=REVIEW_EPOCH_PLACEHOLDER;
const fixtureAddress='bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
globalThis.fetch=async(url,options)=>{
  if(url!=='http://127.0.0.1:8332/'){
    // V2 real reader socket exercises a fixed empty synthetic window only.
    const u=new URL(url);
    assert.ok(['https://mempool.space','https://blockstream.info'].includes(u.origin));
    assert.equal(options.method,'GET');
    if(u.pathname==='/api/blocks/tip/hash')return new Response(hash,{headers:{'content-type':'text/plain'}});
    if(u.pathname==='/api/address/'+fixtureAddress+'/utxo')return Response.json([]);
    if(u.pathname==='/api/address/'+fixtureAddress){
      const z={funded_txo_count:0,funded_txo_sum:0,spent_txo_count:0,spent_txo_sum:0,tx_count:0};
      return Response.json({address:fixtureAddress,chain_stats:z,mempool_stats:z});
    }
    throw Error('Unexpected synthetic index URL');
  }
  assert.equal(url,'http://127.0.0.1:8332/');
  const reader=options.headers.authorization==='Basic '+Buffer.from('bc1q21fundraiser:'+'0'.repeat(64)).toString('base64');
  const writer=options.headers.authorization==='Basic '+Buffer.from('bc1q21fundraiser-submit:'+'0'.repeat(63)+'1').toString('base64');
  assert.ok(reader||writer);
  const q=JSON.parse(options.body);
  if(q.method==='getnetworkinfo'||(reader&&q.method==='testmempoolaccept')||(writer&&q.method==='gettxout'))return new Response(null,{status:403});
  const result=q.method==='getblockchaininfo'?{chain:'main',initialblockdownload:false,blocks:123,headers:123,bestblockhash:hash,mediantime:now}:
    q.method==='getchainstates'?{headers:123,chainstates:[{validated:true,blocks:123,bestblockhash:hash}]}:
    reader&&q.method==='validateaddress'&&q.params[0]===fixtureAddress?{isvalid:true,address:fixtureAddress,scriptPubKey:'0014751e76e8199196d454941c45d1b3a323f1433bd6'}:
    writer&&q.method==='decoderawtransaction'?{txid,vsize:100}:
    writer&&q.method==='testmempoolaccept'?[{txid,vsize:100,allowed:true,fees:{base:0.00000585}}]:
    writer&&q.method==='sendrawtransaction'?txid:undefined;
  if(result===undefined)throw Error('Unexpected synthetic RPC');
  if(q.method==='sendrawtransaction')assert.deepEqual(q.params,['abcd',0.01,0]);
  return Response.json({id:q.id,result});
};
JS
sudo sed -i "s/REVIEW_EPOCH_PLACEHOLDER/$review_epoch/g" "$d/mock.mjs"
sudo chmod 444 "$d/mock.mjs"
install_unit(){
    local kind=$1
    # Apply ONLY runner-specific substitutions to the reviewed unit. Keep
    # real sandbox, limits, credential names and runtime/state directories.
    sed -e 's/^User=bc1q21-fundraiser$/User=nobody/' -e 's/^Group=bc1q21-fundraiser$/Group=nogroup/' \
        -e "s|/opt/bc1q21-fundraiser/runtime/bin/node|$(command -v node) --import=$d/mock.mjs|" \
        -e "s|/opt/bc1q21-fundraiser/private/release|$d/release|g" \
        -e "s|/etc/bc1q21-fundraiser|$d/credentials|g" \
        "infrastructure/production-candidate/bc1q21-fundraiser-private-$kind.service.review" > "$RUNNER_TEMP/fundraiser-owner-unit"
    printf '\nPrivateNetwork=yes\n' >> "$RUNNER_TEMP/fundraiser-owner-unit"
    sudo install -o root -g root -m 0644 "$RUNNER_TEMP/fundraiser-owner-unit" "$unitpath"
    sudo systemctl daemon-reload
    sudo systemctl start "$unit"
    for i in $(seq 1 100); do if sudo test -S "$socket"; then break; fi; sleep .2; done
    sudo test -S "$socket" || { sudo journalctl -u "$unit" --no-pager -n 20; return 1; }
    test "$(sudo stat -c '%a:%U:%G' "$runtime")" = '700:nobody:nogroup'
    test "$(sudo stat -c '%a:%U:%G' "$socket")" = '700:nobody:nogroup'
}
status(){ sudo curl -q -sS --max-time 10 --unix-socket "$socket" -H 'Content-Type: application/json' -d "$2" -o /dev/null -w '%{http_code}' "http://localhost/$1"; }
install_unit reader
test "$(status tip '{}')" = 200
test "$(status preflight '{}')" = 400
# Exercise the future owner supervisor's exact Unix HTTP client against
# the actual synthetic systemd reader. It never receives a writer secret.
sudo /usr/bin/python3 -I -B -c 'import runpy; m=runpy.run_path("tools/run-private-reader-observation.py"); code,body=m["socket_request"]("tip",{}); assert code==200 and body["network"]=="mainnet"; assert m["socket_request"]("preflight",{})[0]==400'
# This is the exact new live-owner read client through the actual reader unit,
# against the fixed synthetic empty address and synthetic external indexes.
sudo /usr/bin/python3 -I -B - <<'PYTEST'
import runpy,datetime
m=runpy.run_path("tools/run-owner-live-enrollment.py");o=runpy.run_path("tools/run-private-reader-observation.py")
now=m["clock"]();date=(datetime.datetime.fromtimestamp(now/1000,datetime.timezone.utc).date()+datetime.timedelta(days=2)).isoformat()
pub="0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798"
a,script,lock=m["contract_address"](pub,date)
p=dict(schema=m["SCHEMA"],scope=m["SCOPE"],network="mainnet",kind="enrollment",id="ab"*16,createdMs=now,date=date,
       fundingAddress="bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4",contractAddress=a,publicKey=pub,redeemScript=script)
p,lock,sha=m["validate"](m["compact"](p),now)
proof=m["observe_once"](o,p,lock,sha)
assert proof["verifiedOutputs"]==0 and proof["complete"] is False and proof["enrollmentDigest"]==sha
print("LIVE_ENROLLMENT_ACTUAL_READER_SOCKET_SYNTHETIC_ZERO_WINDOW_PASS")
PYTEST
if sudo -u daemon curl -q -fsS --max-time 2 --unix-socket "$socket" -H 'Content-Type: application/json' -d '{}' http://localhost/tip >/dev/null 2>&1; then exit 1; fi
sudo rm "$control/permit-read"
test "$(status tip '{}')" = 503
sudo systemctl stop "$unit"
sudo test ! -e "$runtime"
echo PRIVATE_OWNER_SOCKET_READER_REAL_UNIT_PASS
sudo install -o root -g root -m 0444 /dev/null "$control/permit-read"
sudo install -o root -g root -m 0444 /dev/null "$control/permit-write"
install_unit pilot
tx='{"hex":"abcd","txid":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","feeSats":585}'
approved="${tx%?},\"approved\":true}"
test "$(status broadcast "$approved")" = 503
test "$(status preflight "$tx")" = 200
sudo rm "$control/permit-write"
test "$(status broadcast "$approved")" = 503
sudo install -o root -g root -m 0444 /dev/null "$control/permit-write"
test "$(status preflight "$tx")" = 503
# The pilot admission path must require fresh preflight after observed stop;
# a new unit instance has no previous in-memory ticket.
sudo systemctl stop "$unit"
install_unit pilot
test "$(status broadcast "$approved")" = 503
sudo /usr/bin/python3 -I -B - <<'PYTEST'
import hashlib,runpy,time,pwd,grp,pathlib
m=runpy.run_path("tools/run-owner-live-broadcast.py");o=runpy.run_path("tools/run-private-reader-observation.py")
t=time.time_ns()//1000000
body={"hex":"abcd","txid":"aa"*32,"feeSats":585}
a={"txid":body["txid"],"digest":hashlib.sha256(b"abcd").hexdigest(),"feeSats":585,"reviewedMs":t-1,"expiresMs":t+30000}
attempt=[]
uid=pwd.getpwnam("nobody").pw_uid;gid=grp.getgrnam("nogroup").gr_gid
m["send_once"](lambda op,data:m["socket_call"](o,op,data),body,a,lambda:m["marker_state"](o["STATE"],uid,gid)=="empty",lambda:attempt.append(True))
assert attempt==[True]
assert m["marker_state"](o["STATE"],uid,gid)=="pending-retained"
print("OWNER_ONE_SHOT_ACTUAL_SYSTEMD_SOCKET_SYNTHETIC_BROADCAST_PASS")
PYTEST
test "$(sudo stat -c '%a:%s:%U:%G' "$state/submission-pending")" = '600:0:nobody:nogroup'
test "$(status preflight "$tx")" = 503
test "$(status tip '{}')" = 200
sudo systemctl stop "$unit"
sudo test -f "$state/submission-pending"
echo PRIVATE_OWNER_SOCKET_PILOT_REAL_UNIT_AND_DURABLE_MARKER_PASS
