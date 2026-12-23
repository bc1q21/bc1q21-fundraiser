#!/usr/bin/env python3
"""8B: exact read-only release gate; no signer, writer or mutation."""
import fcntl
import hashlib
import json
import math
import os
import pwd
from pathlib import Path
import re
import sys
import time

RECONCILIATION_SHA="2eaa63fb88535ca63d6df7522f32b435277f83ba8209a131240e04dc5d5a91be"
ID=re.compile(r"[0-9a-f]{64}")
ENV={"PATH":"/usr/sbin:/usr/bin:/sbin:/bin","LANG":"C","LC_ALL":"C"}
class Stop(RuntimeError):pass
def require(ok,label):
    if not ok:raise Stop(label)
def compact(x):return json.dumps(x,separators=(",",":"),ensure_ascii=True).encode("ascii")
def digest(b):return hashlib.sha256(b).hexdigest()
def clock():return time.time_ns()//1000000
def integer(v,a,b):return type(v) is int and a<=v<=b

def load_reconciliation():
    p=Path(__file__).with_name("run-owner-confirmed-funding-reconciliation.py")
    b=p.read_bytes()
    require(len(b)<=131072 and digest(b)==RECONCILIATION_SHA,"reconciliation-helper-hash")
    ns={"__name__":"pinned_reconciliation","__file__":str(p)}
    exec(compile(b,str(p),"exec"),ns)
    return ns

def bind_current_product_checks(reader):
    """Apply the current Retail route policy only in 8D owner release tools.
    All local Core, paths, listener, service and credential checks remain.
    The old installer and its historical helper pins are not changed.
    """
    def current(prep,credential=None):
        uid=pwd.getpwnam("bitcoin").pw_uid
        require(prep["daemon_unit"](uid)["unit"]==reader["UNIT"] and prep["core_synced"](),"legacy-core")
        require(prep["config_path_review"](uid)["compatible"] and prep["data_path_review"](uid)["compatible"]
                and prep["settings_summary"](uid)["compatible"],"post-restart-core-paths-settings")
        require(all(prep["run"]("systemctl","is-active",unit)=="active"
                    for unit in ("nginx","bc1q21.service")),"existing-services")
        listeners=[line.split()[3] for line in prep["run"]("ss","-H","-ltn").splitlines()
                   if len(line.split())>=5 and line.split()[3].endswith(":8332")]
        require(listeners==["127.0.0.1:8332"],"loopback")
        def https(url,body=False):
            return prep["run"]("curl","-q","-sS","--proto","=https","--tlsv1.2",
                "--max-time","10","--max-filesize","1000000",
                *([] if body else ["-o","/dev/null"]),"-w","\n%{http_code}",url)
        # Retail deliberately returns 410 at these disused public Core
        # routes. A 200 is now a security regression, not a health success.
        for path in ("getblockchaininfo","scan-utxos"):
            require(https("https://www.bc1q21.com/bitcoin/"+path)=="410","retired-public-core-route")
        raw=https("https://www.bc1q21.com/bitcoin/price-usd",True)
        body,_,status=raw.rpartition("\n")
        require(status=="200","retail-current-api-status")
        try:value=json.loads(body)
        except (ValueError,TypeError):raise Stop("retail-current-api-json") from None
        require(type(value) is dict and type(value.get("btc_usd")) in (int,float)
                and 0<value["btc_usd"]<1e12 and math.isfinite(value["btc_usd"])
                and type(value.get("stale")) is bool and type(value.get("source")) is str
                and bool(value["source"]),"retail-current-api-shape")
        require(prep["http"]("https://www.bc1q21.com/app/")
                and prep["http"]("https://professional.bc1q21.com/index.html"),"existing-product-http")
        # Core remains the release authority, never the price endpoint.
        require(credential is not None,"release-reader-required")
        reader["reader_checks"](credential)
    reader["product_checks"]=current

def validated_original_enrollment(reader,raw,expected,now):
    require(type(raw) is bytes and 0<len(raw)<=4096 and digest(raw)==expected,"original-enrollment-digest")
    t=json.loads(raw).get("createdMs")
    require(integer(t,1,2**53-1) and 0<=now-t<=14*86400000,"original-enrollment-age")
    p,lock,d=reader["validate"](raw,t)
    require(d==expected,"original-enrollment-invalid")
    return p,lock

def observe(call,pf,inspector,source,txid,expected_digest,height,blockhash,source_script,contract_script,fee_script,lock,enrollment_digest,*,now=clock):
    start=now()
    def anchor():return pf["anchor"](lambda _role,method:call(method),now)
    first=anchor()
    require(call("source") is None,"source-still-unspent")
    out=call("contract")
    require(type(out) is dict and out.get("bestblock")==first["hash"] and integer(out.get("confirmations"),1,first["height"]+1)
            and first["height"]-out["confirmations"]+1==height and out.get("coinbase") is False
            and type(out.get("scriptPubKey")) is dict and out["scriptPubKey"].get("hex")==contract_script.hex()
            and pf["btc_sats"](out.get("value"))==10000,"confirmed-contract-mismatch")
    block=call("blockhash")
    require(block==blockhash,"confirmed-block-changed")
    raw=call("confirmed-raw")
    require(type(raw) is str and re.fullmatch(r"(?:[0-9a-f]{2}){100,1000}",raw) is not None
            and digest(raw.encode("ascii"))==expected_digest,"confirmed-raw-digest")
    require(inspector["inspect_bytes"](bytes.fromhex(raw),source,source_script,contract_script,fee_script)==txid,"confirmed-txid-or-signature")
    require(call("contract")==out,"contract-changed")
    after=anchor();end=now()
    require(first==after and 0<=end-start<=40000,"release-observation-tip-or-deadline")
    mature=first["medianTimePast"]>lock and end/1000>lock
    result={"schema":"bc1q21-owner-release-observation-v1","scope":"owner-exact-contract-outpoint-only","network":"mainnet",
            "enrollmentDigest":enrollment_digest,"fundingTxid":txid,"fundingDigest":expected_digest,"blockHeight":height,
            "blockHash":block,"vout":0,"valueSats":10000,"confirmations":out["confirmations"],"observedMs":end,
            "height":first["height"],"tip":first["hash"],"medianTimePast":first["medianTimePast"],"locktime":lock,
            "releaseMature":mature,"complete":False,"sourceSpent":True,"contractUnspent":True,"broadcast":False}
    if mature:result["rawHex"]=raw
    return result

def main():
    require(len(sys.argv)==9 and sys.argv[1]=="--owner-approved-read-only-release-observation"
            and os.geteuid()==0 and int(os.environ.get("SUDO_UID","0"))>0,"explicit-owner-sudo")
    owner=int(os.environ["SUDO_UID"]);os.umask(0o077);os.environ.clear();os.environ.update(ENV)
    enrollment,enrollment_digest,source,txid,expected_digest,height_text,blockhash=sys.argv[2:]
    require(all(ID.fullmatch(v) for v in (enrollment_digest,source,txid,expected_digest,blockhash))
            and re.fullmatch(r"[1-9][0-9]{0,9}",height_text) is not None,"exact-identifiers")
    height=int(height_text);require(integer(height,1,0xffffffff),"confirmed-height")
    old_reader=load_reconciliation();b=old_reader["load_broadcast"]();pf=b["load_preflight"]();inspector=pf["load"]("inspect-owner-live-funding.py")
    funding=inspector["load_funding"]();r=funding["load_reader"]()
    p,lock=validated_original_enrollment(r,r["read_handoff"](Path(enrollment),owner),enrollment_digest,clock())
    source_script=inspector["funding_script"](p["fundingAddress"],r)
    contract_script=b"\xa9\x14"+inspector["hash160"](bytes.fromhex(p["redeemScript"]))+b"\x87"
    fee_script=inspector["funding_script"](r["FEE_ADDRESS"],r)
    up=pf["load"]("upgrade-private-pilot-release.py");rel=up["load"]("install-private-pilot-release.py");old,new=up["manifests"](rel)
    obs=up["load"]("run-private-reader-observation.py");stage=rel["load_stage"]();runtime=stage["pinned_runtime"]()
    sub=obs["load"]("install-core-submitter.py");monitor=obs["load"]("run-private-stage.py");reader,prep=sub["load_reader"]()
    bind_current_product_checks(reader)
    runtime["check_fixed_tools"]();uid,gid=runtime["check_identity"]()
    state=obs["STATE"];marker=state/"submission-pending"
    require(b["marker_state"](state,uid,gid)=="pending-retained","pending-marker-required")
    def identity():
        s=marker.lstat();return (s.st_dev,s.st_ino,s.st_mtime_ns,s.st_ctime_ns)
    marker_id=identity()
    def quiet():
        require(b["marker_state"](state,uid,gid)=="pending-retained" and identity()==marker_id,"marker-changed")
        for u in (obs["UNIT"],"bc1q21-fundraiser-stage.service"):
            require(prep["run"]("systemctl","show","--property=LoadState","--value",u)=="not-found","private-unit-remains")
        require(not any(os.path.lexists(q) for q in (sub["ROOT"]/"pilot-approval",sub["ROOT"]/"stage-approval",
                obs["SOCKET_DIR"],obs["CONTROL"],Path("/run/bc1q21-fundraiser-stage-control"))),"private-activation-remains")
        require(reader["no_core_job"](),"core-job")
    orig_rel=rel["no_unit"];orig_sub=sub["no_private_activation"]
    def verify():
        # Match 7Z post-check exception only for the exact retained marker.
        rel["no_unit"]=lambda *_:quiet()
        sub["no_private_activation"]=lambda *_:quiet()
        try:
            up["safety"](rel,obs,monitor,sub,reader,prep,runtime,uid)
            require(runtime["check_identity"]()==(uid,gid),"account-changed")
            require(rel["host_baseline"](stage,runtime,runtime["preflight_inventory"]()),"host-baseline")
            rel["verify_existing"](stage,runtime,gid,True);up["verify_layout"](old,new,gid,True)
            read,submit=obs["verify_post_submitter"](sub,reader,prep)
            del submit
            up["safety"](rel,obs,monitor,sub,reader,prep,runtime,uid)
            return read
        finally:rel["no_unit"]=orig_rel;sub["no_private_activation"]=orig_sub
    private=up["PRIVATE"];up["check_dir"](private,gid)
    fd=os.open(private,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        read=verify();base,lat=monitor["establish_baseline"]()
        proof=observe(old_reader["rpc_scope"](read,source,txid,height),pf,inspector,source,txid,expected_digest,height,blockhash,
                      source_script,contract_script,fee_script,lock,enrollment_digest)
        verify();monitor["require_resources"](monitor["resource_sample"](),base,"post-reconciliation-resource")
        require(all(v<=max(.5,3*lat[i]) for i,v in enumerate(monitor["product_latencies"]())),"post-reconciliation-latency")
        quiet()
        print("CORE_RETAIL_PROFESSIONAL_V2_POSTCHECK_PASS",flush=True)
        print("OWNER_LIVE_RELEASE_SNAPSHOT" if proof["releaseMature"] else "OWNER_LIVE_RELEASE_WAIT",compact(proof).decode("ascii"),flush=True)
        print("PENDING_MARKER_RETAINED_NO_APPROVAL_UNIT_SIGNING_OR_SPEND",flush=True)
    finally:os.close(fd)
if __name__=="__main__":
    try:main()
    except Stop as e:raise SystemExit("RELEASE OBSERVATION STOPPED: "+str(e)+" — no spend or retry")
    except (Exception,KeyboardInterrupt):raise SystemExit("RELEASE OBSERVATION STOPPED — no spend or retry")
