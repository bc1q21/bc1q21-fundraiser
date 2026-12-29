#!/usr/bin/env python3
"""8C one exact mature owner release: preflight or separately approved one-shot send.
No direct send RPC, automatic retry, public route, or Core restart.
"""
import concurrent.futures
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import stat
import sys
import time

OBSERVATION_SHA="05300cea6b13da00d3877cfe695a1ea6df58f01c91e476226ae64ecbb2b58e42"
RELEASE_INSPECTOR_SHA="4a0cb2b81030bb01989d3f57652268634078cb62437b448bee4ad273d6214910"
ARCHIVE=Path("/var/lib/bc1q21-fundraiser-pilot-archive")
UNIT_REL="infrastructure/production-candidate/bc1q21-fundraiser-private-pilot.service.review"
ENV={"PATH":"/usr/sbin:/usr/bin:/sbin:/bin","LANG":"C","LC_ALL":"C"}
ID=re.compile(r"[0-9a-f]{64}")
class Stop(RuntimeError):pass
def require(ok,label):
    if not ok:raise Stop(label)
def digest(x):return hashlib.sha256(x).hexdigest()
def compact(x):return json.dumps(x,separators=(",",":"),ensure_ascii=True).encode("ascii")
def clock():return time.time_ns()//1000000
def integer(x,a,b):return type(x) is int and a<=x<=b

def load(name,expected):
    p=Path(__file__).with_name(name)
    with p.open("rb") as f:raw=f.read(131073)
    require(0<len(raw)<=131072 and digest(raw)==expected,"release-helper-hash")
    ns={"__name__":"pinned_release_"+name,"__file__":str(p)}
    exec(compile(raw,str(p),"exec"),ns)
    return ns

def exact_signed(inspector,crypto,reader,p,lock,enrollment_digest,funding_txid,funding_digest,destination,rate,cap,raw,now,txid,expected_digest):
    require(all(type(x) is str and ID.fullmatch(x) for x in (txid,expected_digest)),"approved-release-identifiers")
    proof=inspector["inspect"](crypto,reader,p,lock,enrollment_digest,funding_txid,funding_digest,destination,rate,cap,raw,now)
    packet=json.loads(raw)
    require(proof["txid"]==txid and proof["digest"]==expected_digest and proof["signatureVerified"] is True
            and proof["broadcast"] is False and proof["inputSats"]==10000 and proof["outputSats"]+proof["feeSats"]==10000,
            "approved-release-packet-mismatch")
    return packet,proof

def release_preflight(call,pf,packet,checked,script,lock,funding,*,now=clock):
    start=now();tip=pf["anchor"](call,now)
    require(start/1000>lock and tip["medianTimePast"]>lock and funding["releaseMature"] is True
            and funding["contractUnspent"] is True and funding["sourceSpent"] is True
            and funding["fundingTxid"]==packet["fundingTxid"] and funding["fundingDigest"]==packet["fundingDigest"]
            and funding["enrollmentDigest"]==packet["enrollmentDigest"] and funding["locktime"]==lock
            and funding["height"]==tip["height"] and funding["tip"]==tip["hash"] and funding["medianTimePast"]==tip["medianTimePast"]
            and 0<=start-funding["observedMs"]<=40000,"maturity-or-funding-anchor")
    def output():
        x=call("reader","gettxout")
        require(type(x) is dict and x.get("bestblock")==tip["hash"] and x.get("confirmations")==funding["confirmations"]
                and integer(x.get("confirmations"),1,tip["height"]+1) and tip["height"]-x["confirmations"]+1==funding["blockHeight"]
                and x.get("coinbase") is False and type(x.get("scriptPubKey")) is dict
                and x["scriptPubKey"].get("hex")==script and pf["btc_sats"](x.get("value"))==10000,"release-prevout-changed")
        return x
    before=output();dec=call("submit","decoderawtransaction")
    require(type(dec) is dict and dec.get("txid")==checked["txid"] and dec.get("hash")==checked["txid"]
            and dec.get("vsize")==checked["vsize"] and integer(dec.get("vsize"),100,210),"release-core-decoder-mismatch")
    result=call("submit","testmempoolaccept")
    require(type(result) is list and len(result)==1 and type(result[0]) is dict,"release-acceptance-result")
    a=result[0]
    require(a.get("txid")==checked["txid"] and a.get("wtxid")==checked["txid"] and a.get("allowed") is True
            and a.get("vsize")==dec["vsize"] and type(a.get("fees")) is dict
            and pf["btc_sats"](a["fees"].get("base"))==checked["feeSats"],"core-rejected-release-or-fee-mismatch")
    require(output()==before,"release-output-changed")
    after=pf["anchor"](call,now);end=now()
    require(after==tip and 0<=end-start<=40000 and end/1000>lock,"release-preflight-tip-or-deadline")
    return {"schema":1,"purpose":"owner-live-release-acceptance-review-only","network":"mainnet","txid":checked["txid"],
            "digest":checked["digest"],"feeSats":checked["feeSats"],"vsize":dec["vsize"],"sourceSats":10000,
            "outputSats":checked["outputSats"],"confirmations":before["confirmations"],"reviewTip":tip["hash"],
            "reviewHeight":tip["height"],"reviewMedianTimePast":tip["medianTimePast"],"reviewedMs":end,"allowed":True,"broadcast":False}

def approval_for(proof,checked,lock,now):
    require(type(proof) is dict and proof.get("schema")==1 and proof.get("purpose")=="owner-live-release-acceptance-review-only"
            and proof.get("network")=="mainnet" and proof.get("allowed") is True and proof.get("broadcast") is False
            and proof["txid"]==checked["txid"] and proof["digest"]==checked["digest"]
            and proof["feeSats"]==checked["feeSats"] and integer(proof["feeSats"],210,1890)
            and proof["sourceSats"]==10000 and proof["outputSats"]==checked["outputSats"]==10000-proof["feeSats"]
            and all(type(proof.get(k)) is str and ID.fullmatch(proof[k]) for k in ("txid","digest","reviewTip"))
            and integer(proof.get("reviewHeight"),1,0xffffffff) and integer(proof.get("reviewMedianTimePast"),lock+1,0xffffffff)
            and integer(proof.get("reviewedMs"),1,2**53-1) and 0<=now-proof["reviewedMs"]<=30000
            and now/1000>lock,"fresh-mature-release-approval")
    a={"purpose":"bc1q21-mainnet-one-shot-v2","txid":proof["txid"],"digest":proof["digest"],"feeSats":proof["feeSats"],
       "reviewTip":proof["reviewTip"],"reviewHeight":proof["reviewHeight"],"reviewMedianTimePast":proof["reviewMedianTimePast"],
       "reviewedMs":proof["reviewedMs"],"expiresMs":proof["reviewedMs"]+300000}
    require(len(compact(a))<=512 and a["expiresMs"]>now+90000,"release-approval-size-or-window")
    return a

def send_once(call,body,a,guard,attempted,*,now=clock):
    require(body["txid"]==a["txid"] and digest(body["hex"].encode("ascii"))==a["digest"]
            and body["feeSats"]==a["feeSats"] and integer(a["feeSats"],210,1890),"release-approval-body")
    def live():return a["reviewedMs"]<=now()<a["expiresMs"] and guard() is True
    require(live(),"release-preflight-not-live")
    require(call("preflight",body)==(200,{"allowed":True,"txid":body["txid"],"feeSats":body["feeSats"]}),"private-release-preflight-rejected")
    require(live(),"release-not-live")
    attempted()
    require(call("broadcast",{**body,"approved":True})==(200,{"accepted":True,"txid":body["txid"]}),"release-broadcast-response-uncertain")

def identity(path):
    s=path.lstat();return (s.st_dev,s.st_ino,s.st_mtime_ns,s.st_ctime_ns)

def sync_dir(path):
    fd=os.open(path,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC)
    try:os.fsync(fd)
    finally:os.close(fd)

def verify_archive(archive,marker_state,uid,gid,old_id,record):
    s=archive.lstat()
    require(stat.S_ISDIR(s.st_mode) and s.st_uid==os.geteuid() and s.st_gid==os.getegid()
            and stat.S_IMODE(s.st_mode)==0o700 and not os.path.ismount(archive)
            and not os.listxattr(archive,follow_symlinks=False),"release-archive-directory")
    require({p.name for p in archive.iterdir()}=={"funding-state","release-attempt.json"},"release-archive-contents")
    path=archive/"release-attempt.json"
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_CLOEXEC|os.O_NONBLOCK)
    with os.fdopen(fd,"rb") as f:
        a=os.fstat(f.fileno());require(stat.S_ISREG(a.st_mode) and a.st_uid==os.geteuid() and a.st_gid==os.getegid()
            and a.st_nlink==1 and stat.S_IMODE(a.st_mode)==0o600 and not os.listxattr(f.fileno()) and a.st_size==len(record),"release-archive-record")
        raw=f.read(len(record)+1);b=os.fstat(f.fileno())
        require(raw==record and (a.st_dev,a.st_ino,a.st_mtime_ns,a.st_ctime_ns)==(b.st_dev,b.st_ino,b.st_mtime_ns,b.st_ctime_ns),"release-archive-record-changed")
    saved=archive/"funding-state"
    require(marker_state(saved,uid,gid)=="pending-retained" and identity(saved/"submission-pending")==old_id,"archived-funding-marker-changed")
    return True

def archive_funding_marker(state,archive,marker_state,uid,gid,old_id,record):
    # Exclusive, durable one-shot journal. No deletion, automatic rollback,
    # or retry on interruption — the existence of ANY archive aborts a new
    # live attempt even if a fresh service marker hasn't been created.
    require(state.parent==archive.parent and not os.path.lexists(archive)
            and marker_state(state,uid,gid)=="pending-retained" and identity(state/"submission-pending")==old_id,
            "funding-marker-archive-precondition")
    require(type(record) is bytes and 0<len(record)<=16384,"release-archive-record-size")
    archive.mkdir(mode=0o700);sync_dir(archive.parent)
    fd=os.open(archive/"release-attempt.json",os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW|os.O_CLOEXEC,0o600)
    with os.fdopen(fd,"wb") as f:f.write(record);f.flush();os.fsync(f.fileno())
    sync_dir(archive)
    require(marker_state(state,uid,gid)=="pending-retained" and identity(state/"submission-pending")==old_id,"funding-marker-changed-before-archive")
    os.rename(state,archive/"funding-state")
    sync_dir(archive);sync_dir(archive.parent)
    require(not os.path.lexists(state) and verify_archive(archive,marker_state,uid,gid,old_id,record),"funding-marker-archive-postcondition")

def main():
    require(len(sys.argv)==15 and sys.argv[1] in ("--owner-approved-one-release-preflight-only","--owner-approved-one-release-broadcast-and-funding-marker-archive")
            and os.geteuid()==0 and int(os.environ.get("SUDO_UID","0"))>0,"explicit-owner-sudo")
    broadcast=sys.argv[1]=="--owner-approved-one-release-broadcast-and-funding-marker-archive"
    owner=int(os.environ["SUDO_UID"]);os.umask(0o077);os.environ.clear();os.environ.update(ENV)
    def interrupt(*_):raise KeyboardInterrupt
    for sig in (signal.SIGTERM,signal.SIGHUP):signal.signal(sig,interrupt)
    enrollment,ed,original_source,funding_txid,funding_digest,height_text,blockhash,destination,rate_text,cap_text,expected_txid,expected_digest,signed=sys.argv[2:]
    require(Path(enrollment).parent==Path(signed).parent,"same-handoff")
    require(all(ID.fullmatch(v) for v in (ed,original_source,funding_txid,funding_digest,blockhash,expected_txid,expected_digest))
            and re.fullmatch(r"[1-9][0-9]{0,9}",height_text) and re.fullmatch(r"[1-9]",rate_text) and re.fullmatch(r"[1-9][0-9]{0,3}",cap_text),"exact-release-parameters")
    height=int(height_text);rate=int(rate_text);cap=int(cap_text)
    require(integer(height,1,0xffffffff) and integer(cap,210*rate,2000),"exact-release-fee-height")
    require(not os.path.lexists(ARCHIVE),"previous-release-attempt-archive-exists-no-retry")
    ro=load("run-owner-release-observation.py",OBSERVATION_SHA)
    ri=load("inspect-owner-live-release.py",RELEASE_INSPECTOR_SHA)
    rec=ro["load_reconciliation"]();b=rec["load_broadcast"]();pf=b["load_preflight"]();crypto=pf["load"]("inspect-owner-live-funding.py")
    r=crypto["load_funding"]()["load_reader"]()
    p,lock=ro["validated_original_enrollment"](r,r["read_handoff"](Path(enrollment),owner),ed,clock())
    require(clock()/1000>lock,"release-not-mature")
    packet,checked=exact_signed(ri,crypto,r,p,lock,ed,funding_txid,funding_digest,destination,rate,cap,
                  pf["signed_handoff"](Path(signed),owner),clock(),expected_txid,expected_digest)
    script=crypto["funding_script"](p["fundingAddress"],r)
    contract_script=b"\xa9\x14"+crypto["hash160"](bytes.fromhex(p["redeemScript"]))+b"\x87"
    fee_script=crypto["funding_script"](r["FEE_ADDRESS"],r)
    outputs=((checked["outputSats"],crypto["funding_script"](destination,r).hex()),)
    body={"hex":packet["hex"],"txid":checked["txid"],"feeSats":checked["feeSats"]}
    marker_state=b["marker_state"];socket_call=b["socket_call"];read_receipt=b["read_receipt"]
    up=pf["load"]("upgrade-private-pilot-release.py");rel=up["load"]("install-private-pilot-release.py");old,new=up["manifests"](rel)
    obs=up["load"]("run-private-reader-observation.py");stage=rel["load_stage"]();runtime=stage["pinned_runtime"]()
    sub=obs["load"]("install-core-submitter.py");monitor=obs["load"]("run-private-stage.py");reader,prep=sub["load_reader"]()
    ro["bind_current_product_checks"](reader)
    runtime["check_fixed_tools"]();uid,gid=runtime["check_identity"]()
    run=obs["run"];unit=obs["UNIT"];unit_path=obs["UNIT_PATH"];control=obs["CONTROL"];permit=obs["PERMIT"];write=control/"permit-write"
    approval_path=sub["ROOT"]/"pilot-approval";state=obs["STATE"];monitor["UNIT"]=unit
    unit_bytes=b["approved_unit"]((up["RELEASE"]/UNIT_REL).read_bytes(),new[UNIT_REL])
    require(all(obs["root_directory"](q) for q in (Path("/run"),Path("/run/systemd"),unit_path.parent,Path("/var/lib"))),"unit-parent")
    require(state.parent==ARCHIVE.parent and marker_state(state,uid,gid)=="pending-retained","funding-marker-required")
    old_id=identity(state/"submission-pending");archive_record=None
    def post_quiet(after):
        # Only exact expected retained state differs from original no-state
        # safety policy. Preserve every other unit/permission/credential check.
        if after:
            require(archive_record is not None and verify_archive(ARCHIVE,marker_state,uid,gid,old_id,archive_record),"release-archive-required")
            marker_state(state,uid,gid)
        else:
            require(not os.path.lexists(ARCHIVE) and marker_state(state,uid,gid)=="pending-retained"
                    and identity(state/"submission-pending")==old_id,"original-funding-marker-changed")
        for u in (unit,"bc1q21-fundraiser-stage.service"):
            require(prep["run"]("systemctl","show","--property=LoadState","--value",u)=="not-found","private-unit-remains")
        require(not any(os.path.lexists(q) for q in (approval_path,sub["ROOT"]/"stage-approval",obs["SOCKET_DIR"],
                control,Path("/run/bc1q21-fundraiser-stage-control"))),"private-activation-remains")
        require(reader["no_core_job"](),"core-job")
    original_rel=rel["no_unit"];original_sub=sub["no_private_activation"]
    def verify(after=False):
        # Narrow exception only for original pending marker or archived
        # original plus validated new state after the scoped attempt.
        rel["no_unit"]=lambda _runtime:post_quiet(after)
        sub["no_private_activation"]=lambda _reader,_prep:post_quiet(after)
        try:
            up["safety"](rel,obs,monitor,sub,reader,prep,runtime,uid)
            require(runtime["check_identity"]()==(uid,gid),"account-changed")
            require(rel["host_baseline"](stage,runtime,runtime["preflight_inventory"]()),"host-baseline")
            rel["verify_existing"](stage,runtime,gid,True);up["verify_layout"](old,new,gid,True)
            creds=obs["verify_post_submitter"](sub,reader,prep)
            up["safety"](rel,obs,monitor,sub,reader,prep,runtime,uid)
            return creds
        finally:
            rel["no_unit"]=original_rel;sub["no_private_activation"]=original_sub
    private=up["PRIVATE"];up["check_dir"](private,gid)
    fd=os.open(private,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        read,submit=verify();base,lat=monitor["establish_baseline"]()
        monitor["require_resources"](monitor["resource_sample"](),base,"fresh-preflight-resources")
        # Reconcile the original confirmed funding again using pinned raw
        # parent + exact block, then acceptance-test the exact signed spend
        # on the same validated tip. Neither bounded RPC capability can send.
        try:
            funding=ro["observe"](rec["rpc_scope"](read,original_source,funding_txid,height),pf,crypto,original_source,
                        funding_txid,funding_digest,height,blockhash,script,contract_script,fee_script,lock,ed)
            proof=release_preflight(pf["rpc_scope"](read,submit,packet,funding_txid),pf,packet,checked,contract_script.hex(),lock,funding)
        finally:
            # Even a failed acceptance check leaves original marker and
            # no activation. Recheck the environment regardless of outcome.
            del submit
            verify()
            monitor["require_resources"](monitor["resource_sample"](),base,"post-release-preflight-resource")
            require(all(v<=max(.5,3*lat[i]) for i,v in enumerate(monitor["product_latencies"]())),"post-release-preflight-latency")
            print("CORE_RETAIL_PROFESSIONAL_V2_PREFLIGHT_POSTCHECK_PASS",flush=True)
        if not broadcast:
            require(0<=clock()-proof["reviewedMs"]<=300000,"release-preflight-review-expired")
            print("OWNER_LIVE_RELEASE_PREFLIGHT_PASS",compact(proof).decode("ascii"),flush=True)
            print("FUNDING_MARKER_RETAINED_NO_APPROVAL_UNIT_OR_BROADCAST",flush=True)
            return
        a=approval_for(proof,checked,lock,clock());approval_bytes=compact(a)
        print("OWNER_FRESH_MATURE_RELEASE_PREFLIGHT_PASS",flush=True)
        # One exclusive root-only durable attempt journal. No automatic
        # restore after failure; absence of a new marker is NOT retry permission.
        archive_record=compact({"schema":1,"purpose":"owner-approved-one-release-attempt",
            "funding":{k:v for k,v in funding.items() if k!="rawHex"},"acceptance":proof,
            "destination":destination,"signedReleaseTxid":checked["txid"],"signedReleaseDigest":checked["digest"]})
        require(clock()<a["expiresMs"] and clock()/1000>lock,"release-archive-expired")
        archive_funding_marker(state,ARCHIVE,marker_state,uid,gid,old_id,archive_record)
        print("OWNER_CONFIRMED_FUNDING_MARKER_ARCHIVED_ROOT_ONLY_ATTEMPT_RESERVED",flush=True)
        created_control=created_unit=created_approval=loaded=False
        created_permits=[];attempt=False;ack=False;failed=None;clean=True;pool=None;peak=0;phase="activate"
        def mark_attempt():
            nonlocal attempt
            require(not attempt,"duplicate-broadcast-request")
            attempt=True
            print("OWNER_ONE_RELEASE_BROADCAST_REQUEST_DISPATCHING_NO_RETRY",flush=True)
        def live_guard():
            require(clock()<a["expiresMs"] and clock()/1000>lock and marker_state(state,uid,gid)=="empty"
                    and verify_archive(ARCHIVE,marker_state,uid,gid,old_id,archive_record),"attempt-state-or-expiry")
            require(obs["verified_file"](permit,b"",0o444) and obs["verified_file"](write,b"",0o444)
                    and obs["verified_file"](approval_path,approval_bytes,0o600),"permit-or-approval-changed")
            monitor["require_resources"](monitor["resource_sample"](),base,"before-private-request")
            return True
        def monitored(op,data):
            nonlocal peak
            future=pool.submit(socket_call,obs,op,data);end=time.monotonic()+48
            prev=monitor["resource_sample"]();bad_cpu=0;bad_latency=[0,0];next_http=time.monotonic()+1
            while not future.done():
                require(time.monotonic()<end and clock()<a["expiresMs"],"private-request-timeout")
                time.sleep(1)
                current=monitor["resource_sample"]();monitor["require_resources"](current,base,"private-host-resources")
                idle,wait=monitor["cpu_sample"](prev,current);prev=current
                bad_cpu=bad_cpu+1 if idle<50 or wait>10 else 0;require(bad_cpu<3,"private-host-cpu")
                c=monitor["cgroup_sample"]();require(c is not None,"pilot-cgroup")
                peak=max(peak,c[0])
                if time.monotonic()>=next_http and not future.done():
                    for i,v in enumerate(monitor["product_latencies"]()):
                        bad_latency[i]=bad_latency[i]+1 if v>max(.5,3*lat[i]) else 0
                        require(bad_latency[i]<2,"private-product-latency")
                    next_http=time.monotonic()+2
            return future.result()
        try:
            up["safety"](rel,obs,monitor,sub,reader,prep,runtime,uid)
            require(clock()<a["expiresMs"] and clock()/1000>lock and marker_state(state,uid,gid)=="absent"
                    and verify_archive(ARCHIVE,marker_state,uid,gid,old_id,archive_record),"activation-state")
            control.mkdir(mode=0o700);created_control=True;control.chmod(0o755)
            require(obs["root_directory"](control,0o755),"control-dir")
            for q in (permit,write):obs["exclusive"](q,b"",0o444);created_permits.append(q)
            obs["exclusive"](approval_path,approval_bytes,0o600);created_approval=True
            obs["exclusive"](unit_path,unit_bytes,0o644);created_unit=True
            run("systemd-analyze","verify",str(unit_path),timeout=30)
            loaded=True;run("systemctl","daemon-reload",timeout=30);obs["effective_unit"]()
            monitor["require_resources"](monitor["resource_sample"](),base,"pre-start-resources")
            require(clock()<a["expiresMs"],"approval-expired")
            run("systemctl","--no-ask-password","start",unit,timeout=75)
            until=time.monotonic()+20
            while not os.path.lexists(obs["SOCKET"]):
                require(time.monotonic()<until and clock()<a["expiresMs"] and run("systemctl","show","-p","ActiveState","--value",unit)=="active","socket-start")
                time.sleep(.2)
            obs["verify_socket"](uid,gid);require(marker_state(state,uid,gid)=="empty","fresh-state")
            c=monitor["cgroup_sample"]();require(c is not None,"unobserved-cgroup");peak=c[0]
            phase="private-preflight-and-send";pool=concurrent.futures.ThreadPoolExecutor(max_workers=1)
            send_once(monitored,body,a,live_guard,mark_attempt);ack=True
            require(marker_state(state,uid,gid)=="pending-retained","ack-without-marker")
            print("OWNER_RELEASE_BROADCAST_ACKNOWLEDGED_MARKER_RETAINED",flush=True)
        except (Exception,KeyboardInterrupt) as e:
            failed=str(e) if isinstance(e,Stop) else "private-operation-unavailable"
            print("PRIVATE_BROADCAST_REVIEW",phase,failed,flush=True)
        finally:
            # Stop in-flight activity before removing any unit. Preserve the
            # durable safety bit including after an acknowledged send.
            prior=signal.pthread_sigmask(signal.SIG_BLOCK,{signal.SIGINT,signal.SIGTERM,signal.SIGHUP})
            try:
                for q in reversed(created_permits):
                    try:require(obs["verified_file"](q,b"",0o444),"permit-changed");q.unlink()
                    except Exception:clean=False
                if created_approval:
                    try:require(obs["verified_file"](approval_path,approval_bytes,0o600),"approval-changed");approval_path.unlink()
                    except Exception:clean=False
                stopped=True
                if loaded:
                    try:obs["stop_unit"]()
                    except Exception:stopped=clean=False
                if pool is not None:pool.shutdown(wait=False,cancel_futures=True)
                if created_unit and stopped:
                    try:
                        require(obs["verified_file"](unit_path,unit_bytes,0o644),"unit-changed");unit_path.unlink()
                        run("systemctl","daemon-reload",timeout=30);require(obs["unit_absent"](),"unit-remains")
                    except Exception:clean=False
                if created_control and clean and stopped:
                    try:require(obs["root_directory"](control,0o755) and not any(control.iterdir()),"control-content");control.rmdir()
                    except Exception:clean=False
                clean=clean and not any(os.path.lexists(q) for q in (approval_path,obs["SOCKET_DIR"],control,unit_path,
                                Path("/run/credentials/bc1q21-fundraiser-private.service")))
                if clean:print("PRIVATE_WRITE_READ_APPROVAL_REVOKED_UNIT_UNLOADED",flush=True)
                else:print("PRIVATE_CLEANUP_REVIEW_REQUIRED_NO_RETRY",flush=True)
            finally:signal.pthread_sigmask(signal.SIG_SETMASK,prior)
        receipt=None;post=False;state_status="unverified"
        try:
            state_status=marker_state(state,uid,gid)
            if clean:
                # Reconcile by exact outpoints even if acknowledgment was lost.
                if attempt:
                    try:receipt=read_receipt(read,packet,funding_txid,outputs,pf["btc_sats"])
                    except (Exception,KeyboardInterrupt):print("INDEPENDENT_RECEIPT_UNAVAILABLE_NO_RETRY",flush=True)
                verify(True)
                monitor["require_resources"](monitor["resource_sample"](),base,"post-broadcast-resources")
                require(all(v<=max(.5,3*lat[i]) for i,v in enumerate(monitor["product_latencies"]())),"post-broadcast-latency")
                post=True;print("CORE_RETAIL_PROFESSIONAL_V2_POSTCHECK_PASS",flush=True)
        except (Exception,KeyboardInterrupt):print("PRIVATE_POSTCHECK_REVIEW_REQUIRED_NO_RETRY",flush=True)
        result={"schema":1,"network":"mainnet","txid":checked["txid"],"digest":checked["digest"],"feeSats":checked["feeSats"],
                "contractSats":10000,"recipientSats":checked["outputSats"],"additionalSetupFeeSats":0,"attempted":attempt,
                "acknowledged":ack,"permissionCleanup":clean,"postcheck":post,"state":state_status,"receipt":receipt,
                "originalFundingMarkerArchived":True}
        print("OWNER_LIVE_RELEASE_BROADCAST_RESULT",compact(result).decode("ascii"),flush=True)
        require(failed is None and attempt and ack and clean and post and state_status=="pending-retained" and receipt is not None,
                "broadcast-or-reconciliation-review-required")
        print("OWNER_LIVE_RELEASE_BROADCAST_PASS",round(peak/2**20,2),"MiB",flush=True)
        print("NO_AUTOMATIC_RETRY_RELEASE_MARKER_RETAINED_NO_PUBLIC_DEPLOYMENT",flush=True)
    finally:os.close(fd)


if __name__=="__main__":
    try:main()
    except Stop as e:raise SystemExit("LIVE RELEASE STOPPED: "+str(e)+" — reconcile before any further action")
    except (Exception,KeyboardInterrupt):raise SystemExit("LIVE RELEASE STOPPED — reconcile; never retry automatically")
