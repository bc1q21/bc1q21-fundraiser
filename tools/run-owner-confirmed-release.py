#!/usr/bin/env python3
"""Read-only final mined release reconciliation. No archive or marker mutation."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import stat
import time

RELEASE_SHA="73e039d244621f2019703c28581106069117cddc8fae94588aede894f7b06594"
ID=re.compile(r"[0-9a-f]{64}")
ENV={"PATH":"/usr/sbin:/usr/bin:/sbin:/bin","LANG":"C","LC_ALL":"C"}
class Stop(RuntimeError):pass
def require(ok,label):
    if not ok:raise Stop(label)
def compact(x):return json.dumps(x,separators=(",",":"),ensure_ascii=True).encode("ascii")
def digest(b):return hashlib.sha256(b).hexdigest()
def clock():return time.time_ns()//1000000
def integer(v,a,b):return type(v) is int and a<=v<=b

def load_release():
    p=Path(__file__).with_name("run-owner-live-release.py")
    raw=p.read_bytes();require(len(raw)<=131072 and digest(raw)==RELEASE_SHA,"release-helper-hash")
    ns={"__name__":"pinned_release","__file__":str(p)}
    exec(compile(raw,str(p),"exec"),ns);return ns

def read_archive(archive):
    a=archive.lstat()
    require(stat.S_ISDIR(a.st_mode) and a.st_uid==os.geteuid() and a.st_gid==os.getegid() and stat.S_IMODE(a.st_mode)==0o700,"archive-directory")
    fd=os.open(archive/"release-attempt.json",os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
    with os.fdopen(fd,"rb") as f:
        a=os.fstat(f.fileno())
        require(stat.S_ISREG(a.st_mode) and a.st_uid==os.geteuid() and a.st_gid==os.getegid() and a.st_nlink==1
                and stat.S_IMODE(a.st_mode)==0o600 and 0<a.st_size<=16384,"archive-record")
        raw=f.read(16385);b=os.fstat(f.fileno())
        require(len(raw)==a.st_size and (a.st_dev,a.st_ino,a.st_mtime_ns,a.st_ctime_ns)==(b.st_dev,b.st_ino,b.st_mtime_ns,b.st_ctime_ns),"archive-record-changed")
    return raw

def validate_record(record,ed,funding_txid,funding_digest,release_txid,release_digest,lock,destination,fee):
    x=json.loads(record)
    require(type(x) is dict and compact(x)==record and x.get("schema")==1 and x.get("purpose")=="owner-approved-one-release-attempt"
            and x.get("signedReleaseTxid")==release_txid and x.get("signedReleaseDigest")==release_digest
            and x.get("destination")==destination,"release-archive-policy")
    f=x["funding"];p=x["acceptance"]
    require(f["enrollmentDigest"]==ed and f["fundingTxid"]==funding_txid and f["fundingDigest"]==funding_digest
            and f["locktime"]==lock and f["releaseMature"] is True and f["contractUnspent"] is True
            and f["sourceSpent"] is True and f["valueSats"]==10000 and f["vout"]==0 and f["broadcast"] is False
            and p["txid"]==release_txid and p["digest"]==release_digest and p["feeSats"]==fee
            and p["outputSats"]==10000-fee and p["allowed"] is True and p["broadcast"] is False
            and p["reviewMedianTimePast"]>lock and f["tip"]==p["reviewTip"] and f["height"]==p["reviewHeight"],"archived-acceptance-mismatch")
    return True

def confirm(call,pf,inspector,crypto,funding_txid,release_txid,expected_digest,height,blockhash,redeem,pub,lock,recipient,fee,*,now=clock):
    start=now()
    def anchor():return pf["anchor"](lambda _role,method:call(method),now)
    first=anchor()
    require(first["medianTimePast"]>lock and start/1000>lock,"release-chain-time")
    require(call("source") is None,"contract-still-unspent")
    out=call("contract")
    require(type(out) is dict and out.get("bestblock")==first["hash"] and integer(out.get("confirmations"),1,first["height"]+1)
            and first["height"]-out["confirmations"]+1==height and out.get("coinbase") is False
            and type(out.get("scriptPubKey")) is dict and out["scriptPubKey"].get("hex")==recipient.hex()
            and pf["btc_sats"](out.get("value"))==10000-fee,"confirmed-recipient-output")
    block=call("blockhash");require(block==blockhash,"release-block-changed")
    raw=call("confirmed-raw")
    require(type(raw) is str and re.fullmatch(r"(?:[0-9a-f]{2}){100,210}",raw) and digest(raw.encode("ascii"))==expected_digest,"confirmed-release-digest")
    proof=inspector["inspect_bytes"](bytes.fromhex(raw),funding_txid,redeem,pub,lock,recipient,fee,crypto)
    require(proof["txid"]==release_txid and proof["signatureVerified"] is True and proof["outputSats"]==10000-fee,"confirmed-release-signature")
    require(call("contract")==out,"recipient-output-changed")
    after=anchor();end=now()
    require(first==after and 0<=end-start<=40000,"confirmation-tip-or-deadline")
    return {"schema":1,"network":"mainnet","txid":release_txid,"digest":expected_digest,"confirmed":True,
            "confirmations":out["confirmations"],"blockHeight":height,"blockHash":block,"contractSpent":True,
            "recipientUnspent":True,"recipientSats":10000-fee,"miningFeeSats":fee,"additionalSetupFeeSats":0,
            "signatureVerified":True,"chainHeight":first["height"],"tip":first["hash"],"broadcast":False}

def main():
    require(len(sys.argv)==12 and sys.argv[1]=="--owner-approved-confirmed-release-reconciliation"
            and os.geteuid()==0 and int(os.environ.get("SUDO_UID","0"))>0,"explicit-owner-sudo")
    owner=int(os.environ["SUDO_UID"]);os.umask(0o077);os.environ.clear();os.environ.update(ENV)
    enrollment,ed,funding_txid,funding_digest,release_txid,expected_digest,height_text,blockhash,destination,fee_text=sys.argv[2:]
    require(all(ID.fullmatch(v) for v in (ed,funding_txid,funding_digest,release_txid,expected_digest,blockhash))
            and re.fullmatch(r"[1-9][0-9]{0,9}",height_text) and re.fullmatch(r"[1-9][0-9]{2,3}",fee_text),"exact-identifiers")
    height=int(height_text);fee=int(fee_text)
    require(integer(height,1,0xffffffff) and integer(fee,210,1890) and fee%210==0,"exact-height-fee")
    lr=load_release();ro=lr["load"]("run-owner-release-observation.py",lr["OBSERVATION_SHA"])
    inspector=lr["load"]("inspect-owner-live-release.py",lr["RELEASE_INSPECTOR_SHA"])
    rec=ro["load_reconciliation"]();b=rec["load_broadcast"]();pf=b["load_preflight"]()
    crypto=pf["load"]("inspect-owner-live-funding.py");r=crypto["load_funding"]()["load_reader"]()
    p,lock=ro["validated_original_enrollment"](r,r["read_handoff"](Path(enrollment),owner),ed,clock())
    require(r["p2wpkh"](destination),"recipient-address")
    recipient=crypto["funding_script"](destination,r)
    archive=lr["ARCHIVE"];record=read_archive(archive)
    validate_record(record,ed,funding_txid,funding_digest,release_txid,expected_digest,lock,destination,fee)
    up=pf["load"]("upgrade-private-pilot-release.py");rel=up["load"]("install-private-pilot-release.py");old,new=up["manifests"](rel)
    obs=up["load"]("run-private-reader-observation.py");stage=rel["load_stage"]();runtime=stage["pinned_runtime"]()
    sub=obs["load"]("install-core-submitter.py");monitor=obs["load"]("run-private-stage.py");reader,prep=sub["load_reader"]()
    ro["bind_current_product_checks"](reader)
    runtime["check_fixed_tools"]();uid,gid=runtime["check_identity"]()
    state=obs["STATE"];marker=state/"submission-pending"
    require(b["marker_state"](state,uid,gid)=="pending-retained","pending-marker-required")
    def identity():
        s=marker.lstat();return (s.st_dev,s.st_ino,s.st_mtime_ns,s.st_ctime_ns)
    marker_id=identity()
    archive_id=lr["identity"](archive/"funding-state"/"submission-pending")
    require(lr["verify_archive"](archive,b["marker_state"],uid,gid,archive_id,record),"archive-identity")
    def quiet():
        require(b["marker_state"](state,uid,gid)=="pending-retained" and identity()==marker_id,"marker-changed")
        require(lr["verify_archive"](archive,b["marker_state"],uid,gid,archive_id,record),"archive-changed")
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
        proof=confirm(rec["rpc_scope"](read,funding_txid,release_txid,height),pf,inspector,crypto,funding_txid,release_txid,
                      expected_digest,height,blockhash,bytes.fromhex(p["redeemScript"]),bytes.fromhex(p["publicKey"]),lock,recipient,fee)
        verify();monitor["require_resources"](monitor["resource_sample"](),base,"post-reconciliation-resource")
        require(all(v<=max(.5,3*lat[i]) for i,v in enumerate(monitor["product_latencies"]())),"post-reconciliation-latency")
        quiet()
        print("CORE_RETAIL_PROFESSIONAL_V2_POSTCHECK_PASS",flush=True)
        print("OWNER_CONFIRMED_RELEASE_RECONCILIATION_PASS",compact(proof).decode("ascii"),flush=True)
        print("FUNDING_ARCHIVE_AND_RELEASE_MARKER_RETAINED_NO_APPROVAL_UNIT_OR_SPEND",flush=True)
    finally:os.close(fd)

if __name__=="__main__":
    try:main()
    except Stop as e:raise SystemExit("CONFIRMED RELEASE RECONCILIATION STOPPED: "+str(e)+" — no spend or retry")
    except (Exception,KeyboardInterrupt):raise SystemExit("CONFIRMED RELEASE RECONCILIATION STOPPED — no spend or retry")
