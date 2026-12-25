#!/usr/bin/env python3
"""7Z one exact owner-authorized mainnet broadcast through installed V2.
No direct send RPC, persistent unit, public route, Core restart or automatic retry.
Always retain any submission marker; independently inspect the exact outputs.
"""
import base64
import concurrent.futures
from decimal import Decimal
import fcntl
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import signal
import stat
import sys
import time

PREFLIGHT_SHA="3ac3fc33eac882820381b5b7fa8791bdc58718bb95f22ae403ba33e0b9c856e8"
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

def load_preflight():
    q=Path(__file__).with_name("run-owner-live-preflight.py")
    with q.open("rb") as f:b=f.read(131073)
    require(0<len(b)<=131072 and digest(b)==PREFLIGHT_SHA,"preflight-helper-hash")
    ns={"__name__":"pinned_owner_preflight","__file__":str(q)}
    exec(compile(b,str(q),"exec"),ns)
    return ns

def approval_for(proof,checked,lock,now):
    require(type(proof) is dict and proof.get("schema")==1 and proof.get("purpose")=="owner-live-acceptance-review-only"
            and proof.get("network")=="mainnet" and proof.get("allowed") is True and proof.get("broadcast") is False
            and proof.get("txid")==checked["txid"] and proof.get("digest")==checked["digest"]
            and proof.get("feeSats")==checked["miningFeeSats"]==585 and proof.get("sourceSats")==15000
            and all(type(proof.get(k)) is str and ID.fullmatch(proof[k]) for k in ("txid","digest","reviewTip"))
            and integer(proof.get("reviewHeight"),1,0xffffffff) and integer(proof.get("reviewMedianTimePast"),500000000,0xffffffff)
            and integer(proof.get("reviewedMs"),1,2**53-1) and 0<=now-proof["reviewedMs"]<=30000
            and now/1000<lock and proof["reviewMedianTimePast"]<lock,"fresh-exact-approval")
    expiry=min(proof["reviewedMs"]+300000,lock*1000)
    require(expiry>now+90000,"approval-window")
    a={"purpose":"bc1q21-mainnet-one-shot-v2","txid":proof["txid"],"digest":proof["digest"],"feeSats":585,
       "reviewTip":proof["reviewTip"],"reviewHeight":proof["reviewHeight"],"reviewMedianTimePast":proof["reviewMedianTimePast"],
       "reviewedMs":proof["reviewedMs"],"expiresMs":expiry}
    require(len(compact(a))<=512,"approval-size")
    return a

def approved_unit(review,expected):
    require(digest(review)==expected and b"[Install]" not in review and review.count(b"LoadCredential=")==3
            and all(x in review for x in (
                b"LoadCredential=core-reader:/etc/bc1q21-fundraiser/core-reader\n",
                b"LoadCredential=core-submitter:/etc/bc1q21-fundraiser/core-submitter\n",
                b"LoadCredential=pilot-approval:/etc/bc1q21-fundraiser/pilot-approval\n",
                b"--owner-approved-one-shot-pilot\n",b"StateDirectory=bc1q21-fundraiser-private\n",
                b"StateDirectoryMode=0700\n",b"RuntimeMaxSec=900\n",b"Restart=no\n")),"exact-pilot-unit")
    return review

def marker_state(path,uid,gid):
    if not os.path.lexists(path):return "absent"
    s=path.lstat()
    require(stat.S_ISDIR(s.st_mode) and s.st_uid==uid and s.st_gid==gid and stat.S_IMODE(s.st_mode)==0o700
            and not os.listxattr(path,follow_symlinks=False) and not os.path.ismount(path),"state-directory")
    names={p.name for p in path.iterdir()}
    if not names:return "empty"
    require(names=={"submission-pending"},"state-contents")
    q=path/"submission-pending";s=q.lstat()
    require(stat.S_ISREG(s.st_mode) and s.st_uid==uid and s.st_gid==gid and s.st_nlink==1
            and stat.S_IMODE(s.st_mode)==0o600 and s.st_size==0 and not os.listxattr(q,follow_symlinks=False),"state-marker")
    return "pending-retained"

def socket_call(obs,op,body):
    require(op in ("preflight","broadcast","tip"),"socket-operation")
    c=obs["UnixHTTP"]("localhost",timeout=45)
    try:
        c.request("POST","/"+op,compact(body),{"Host":"localhost","Content-Type":"application/json"})
        r=c.getresponse()
        require(r.getheader("Content-Type")=="application/json; charset=utf-8" and r.getheader("Cache-Control")=="no-store","socket-headers")
        b=r.read(8193);require(len(b)<=8192,"socket-response-size")
        return r.status,json.loads(b)
    finally:c.close()

def request_body(packet,checked):
    require(packet["txid"]==checked["txid"] and digest(packet["hex"].encode("ascii"))==checked["digest"]
            and checked["miningFeeSats"]==585 and checked["signatureVerified"] is True,"packet-changed")
    return {"hex":packet["hex"],"txid":checked["txid"],"feeSats":585}

def send_once(call,body,approval,guard,attempted,*,now=clock):
    """Identical V2 preflight + broadcast, single attempt, no retry or
    direct submitter RPC. Mark the request as attempted before dispatch."""
    require(body["txid"]==approval["txid"] and digest(body["hex"].encode("ascii"))==approval["digest"]
            and body["feeSats"]==approval["feeSats"]==585,"approval-body")
    def live():
        return approval["reviewedMs"]<=now()<approval["expiresMs"] and guard() is True
    require(live(),"preflight-not-live")
    t=call("preflight",body)
    require(t==(200,{"allowed":True,"txid":body["txid"],"feeSats":585}),"private-unit-preflight-rejected")
    require(live(),"broadcast-not-live")
    attempted()
    r=call("broadcast",{**body,"approved":True})
    require(r==(200,{"accepted":True,"txid":body["txid"]}),"broadcast-response-uncertain")

def read_receipt(credential,packet,source,expected_outputs,btc_sats,*,transport=None):
    """Reader credential only, exact source and three known output indexes.
    No generic RPC or external index query. No send even on uncertainty."""
    require(re.fullmatch(rb"bc1q21fundraiser:[0-9a-f]{64}\n",credential) is not None
            and ID.fullmatch(packet["txid"]) and ID.fullmatch(source),"receipt-identity")
    def wire(txid,vout,seq):
        c=http.client.HTTPConnection("127.0.0.1",8332,timeout=5)
        try:
            c.request("POST","/",compact({"jsonrpc":"2.0","id":seq,"method":"gettxout","params":[txid,vout,True]}),
                      {"Content-Type":"application/json","Authorization":"Basic "+base64.b64encode(credential.strip()).decode("ascii")})
            r=c.getresponse();require(r.status==200,"receipt-http")
            raw=r.read(1000001);require(len(raw)<=1000000,"receipt-size")
            x=json.loads(raw,parse_float=Decimal)
            require(type(x) is dict and x.get("id")==seq and x.get("error") is None and "result" in x,"receipt-response")
            return x["result"]
        finally:c.close()
    wire=wire if transport is None else transport
    require(wire(source,0,1) is None,"source-still-unspent")
    rows=[];tip=None;confirmations=None
    for vout,(value,script) in enumerate(expected_outputs):
        x=wire(packet["txid"],vout,vout+2)
        require(type(x) is dict and type(x.get("bestblock")) is str and ID.fullmatch(x["bestblock"])
                and integer(x.get("confirmations"),0,0xffffffff) and x.get("coinbase") is False
                and type(x.get("scriptPubKey")) is dict and x["scriptPubKey"].get("hex")==script
                and btc_sats(x.get("value"))==value,"receipt-output-unavailable-or-mismatch")
        if tip is None:tip=x["bestblock"];confirmations=x["confirmations"]
        require(tip==x["bestblock"] and confirmations==x["confirmations"],"receipt-tip-changed")
        rows.append({"vout":vout,"valueSats":value})
    return {"txid":packet["txid"],"sourceSpent":True,"verifiedOutputs":rows,"confirmations":confirmations,"tip":tip}

def main():
    require(len(sys.argv)==8 and sys.argv[1]=="--owner-approved-one-live-broadcast-only"
            and os.geteuid()==0 and int(os.environ.get("SUDO_UID","0"))>0,"explicit-owner-sudo")
    owner=int(os.environ["SUDO_UID"]);os.umask(0o077);os.environ.clear();os.environ.update(ENV)
    def interrupt(*_):raise KeyboardInterrupt
    for sig in (signal.SIGTERM,signal.SIGHUP):signal.signal(sig,interrupt)
    enrollment,digest_enrollment,source,expected_txid,expected_digest,signed=sys.argv[2:]
    require(Path(enrollment).parent==Path(signed).parent,"same-handoff")
    pf=load_preflight();inspector=pf["load"]("inspect-owner-live-funding.py")
    funding=inspector["load_funding"]();r=funding["load_reader"]()
    p,lock,d=funding["historical_enrollment"](r,r["read_handoff"](Path(enrollment),owner),digest_enrollment,pf["clock"]())
    packet,checked=pf["exact_packet"](inspector,r,p,lock,d,source,expected_txid,expected_digest,pf["signed_handoff"](Path(signed),owner),clock())
    script=inspector["funding_script"](p["fundingAddress"],r).hex()
    contract_script="a914"+inspector["hash160"](bytes.fromhex(p["redeemScript"])).hex()+"87"
    fee_script=inspector["funding_script"](r["FEE_ADDRESS"],r).hex()
    outputs=((10000,contract_script),(1000,fee_script),(3415,script))
    body=request_body(packet,checked)
    up=pf["load"]("upgrade-private-pilot-release.py");rel=up["load"]("install-private-pilot-release.py");old,new=up["manifests"](rel)
    obs=up["load"]("run-private-reader-observation.py");stage=rel["load_stage"]();runtime=stage["pinned_runtime"]()
    sub=obs["load"]("install-core-submitter.py");monitor=obs["load"]("run-private-stage.py");reader,prep=sub["load_reader"]()
    runtime["check_fixed_tools"]();uid,gid=runtime["check_identity"]()
    run=obs["run"];unit=obs["UNIT"];unit_path=obs["UNIT_PATH"];control=obs["CONTROL"];permit=obs["PERMIT"];write=control/"permit-write"
    approval_path=sub["ROOT"]/"pilot-approval";state=obs["STATE"];monitor["UNIT"]=unit
    unit_bytes=approved_unit((up["RELEASE"]/UNIT_REL).read_bytes(),new[UNIT_REL])
    require(all(obs["root_directory"](q) for q in (Path("/run"),Path("/run/systemd"),unit_path.parent,Path("/var/lib"))),"unit-parent")
    def post_quiet():
        # Only exact expected retained state differs from original no-state
        # safety policy. Preserve every other unit/permission/credential check.
        marker_state(state,uid,gid)
        for u in (unit,"bc1q21-fundraiser-stage.service"):
            require(prep["run"]("systemctl","show","--property=LoadState","--value",u)=="not-found","private-unit-remains")
        require(not any(os.path.lexists(q) for q in (approval_path,sub["ROOT"]/"stage-approval",obs["SOCKET_DIR"],
                control,Path("/run/bc1q21-fundraiser-stage-control"))),"private-activation-remains")
        require(reader["no_core_job"](),"core-job")
    original_rel=rel["no_unit"];original_sub=sub["no_private_activation"]
    def verify(after=False):
        if after:
            # Narrowly permit only validated service-created state in the
            # already checked post-submit checks; never remove this state.
            rel["no_unit"]=lambda _runtime:post_quiet()
            sub["no_private_activation"]=lambda _reader,_prep:post_quiet()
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
        proof=pf["preflight"](pf["rpc_scope"](read,submit,packet,source),packet,checked,script,lock)
        del submit
        a=approval_for(proof,checked,lock,clock());approval_bytes=compact(a)
        print("OWNER_FRESH_ANCHORED_PREFLIGHT_PASS",flush=True)
        created_control=created_unit=created_approval=loaded=False
        created_permits=[];attempt=False;ack=False;failed=None;clean=True;pool=None;peak=0;phase="activate"
        def mark_attempt():
            nonlocal attempt
            require(not attempt,"duplicate-broadcast-request")
            attempt=True
            print("OWNER_ONE_BROADCAST_REQUEST_DISPATCHING_NO_RETRY",flush=True)
        def live_guard():
            require(clock()<a["expiresMs"] and clock()/1000<lock and marker_state(state,uid,gid)=="empty","attempt-state-or-expiry")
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
            require(clock()<a["expiresMs"] and marker_state(state,uid,gid)=="absent","activation-state")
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
            print("OWNER_BROADCAST_ACKNOWLEDGED_MARKER_RETAINED",flush=True)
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
                    try:receipt=read_receipt(read,packet,source,outputs,pf["btc_sats"])
                    except (Exception,KeyboardInterrupt):print("INDEPENDENT_RECEIPT_UNAVAILABLE_NO_RETRY",flush=True)
                verify(True)
                monitor["require_resources"](monitor["resource_sample"](),base,"post-broadcast-resources")
                require(all(v<=max(.5,3*lat[i]) for i,v in enumerate(monitor["product_latencies"]())),"post-broadcast-latency")
                post=True;print("CORE_RETAIL_PROFESSIONAL_V2_POSTCHECK_PASS",flush=True)
        except (Exception,KeyboardInterrupt):print("PRIVATE_POSTCHECK_REVIEW_REQUIRED_NO_RETRY",flush=True)
        result={"schema":1,"network":"mainnet","txid":checked["txid"],"digest":checked["digest"],"feeSats":585,
                "contractSats":10000,"setupFeeSats":1000,"changeSats":3415,"attempted":attempt,
                "acknowledged":ack,"permissionCleanup":clean,"postcheck":post,"state":state_status,"receipt":receipt}
        print("OWNER_LIVE_BROADCAST_RESULT",compact(result).decode("ascii"),flush=True)
        require(failed is None and attempt and ack and clean and post and state_status=="pending-retained" and receipt is not None,
                "broadcast-or-reconciliation-review-required")
        print("OWNER_LIVE_BROADCAST_PASS",round(peak/2**20,2),"MiB",flush=True)
        print("NO_AUTOMATIC_RETRY_MARKER_RETAINED_NO_PUBLIC_DEPLOYMENT",flush=True)
    finally:os.close(fd)

if __name__=="__main__":
    try:main()
    except Stop as e:raise SystemExit("LIVE BROADCAST STOPPED: "+str(e)+" — reconcile before any further action")
    except (Exception,KeyboardInterrupt):raise SystemExit("LIVE BROADCAST STOPPED — reconcile; never retry automatically")
