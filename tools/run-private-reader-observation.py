#!/usr/bin/env python3
"""Phase 7P review: one supervised private reader-only socket observation.
No writer credential delivery, Core restart, public route, or spend.
Execute only under separately approved owner sudo, never on import.
"""
import concurrent.futures
import hashlib
import http.client
import json
import os
from pathlib import Path
import pwd
import re
import socket
import stat
import subprocess
import sys
import time

HASHES = {
    "install-private-pilot-release.py": "96903885d3ffae0df6e9eafa56c5dc29d826c9eba37164296af7cf4e12947c4d",
    "install-core-submitter.py": "50abba491730da092c2cca4aff930ee18fbe33031e55da7d1f710dd63b928252",
    "run-private-stage.py": "a9883e93407498c85e8bd5783e875655100e867a3d32492589b80f8d6b1f63db",
}
UNIT = "bc1q21-fundraiser-private.service"
UNIT_PATH = Path("/run/systemd/system") / UNIT
CONTROL = Path("/run/bc1q21-fundraiser-private-control")
PERMIT = CONTROL / "permit-read"
SOCKET_DIR = Path("/run/bc1q21-fundraiser-private")
SOCKET = SOCKET_DIR / "owner.sock"
STATE = Path("/var/lib/bc1q21-fundraiser-private")
UNIT_REL = "infrastructure/production-candidate/bc1q21-fundraiser-private-reader.service.review"
FIXTURE = "31h1vYVSYuKP6AhS86fbRdMw9XHieotbST"
ENV = {"PATH":"/usr/sbin:/usr/bin:/sbin:/bin","LANG":"C","LC_ALL":"C"}
MAX_RESPONSE = 18_000_000

class Guard(RuntimeError):
    pass

def require(ok,label):
    if not ok: raise Guard(label)

def digest(data):
    return hashlib.sha256(data).hexdigest()

def load(name):
    p = Path(__file__).with_name(name)
    data = p.read_bytes()
    require(digest(data)==HASHES[name],"helper-hash")
    ns={"__name__":"pinned_review","__file__":str(p)}
    exec(compile(data,str(p),"exec"),ns)
    return ns

def run(*args,timeout=15):
    p=subprocess.run(args,env=ENV,stdin=subprocess.DEVNULL,capture_output=True,text=True,
                     check=True,timeout=timeout)
    return p.stdout.strip()

def integer(value,lo,hi):
    return type(value) is int and lo<=value<=hi

def verify_post_submitter(sub,reader,prep):
    account=pwd.getpwnam("bitcoin")
    sub["paths"](reader,prep,account)
    root=sub["ROOT"]
    require({p.name for p in root.iterdir()}==sub["READER_FILES"]|
            {sub["BACKUP"].name,sub["STATE"].name,sub["CREDENTIAL"].name},"post-submitter-file-set")
    old,_=reader["read_file"](sub["BACKUP"],0,0)
    reader_credential=sub["verify_reader_baseline"](reader,prep,account,old)
    current,_=reader["read_file"](reader["CONF"],account.pw_uid,account.pw_gid)
    raw,_=reader["read_file"](sub["STATE"],0,0)
    state=json.loads(raw)
    writer,_=reader["read_file"](sub["CREDENTIAL"],0,0)
    require(set(state)=={"uid","gid","original_sha256","candidate_sha256","credential_sha256"}
            and state["uid"]==account.pw_uid and state["gid"]==account.pw_gid
            and state["original_sha256"]==digest(old) and state["candidate_sha256"]==digest(current)
            and state["credential_sha256"]==digest(writer),"post-submitter-state")
    require(re.fullmatch(rb"bc1q21fundraiser-submit:[0-9a-f]{64}\n",writer),"writer-credential-format")
    auth=prep["flat_config"](current.decode("utf-8")).get("rpcauth",[])
    require(len(auth)==2 and re.fullmatch(r"bc1q21fundraiser-submit:[0-9a-f]{32}\$[0-9a-f]{64}",auth[1]),
            "writer-auth-format")
    expected,expected_writer=sub["build_candidate"](old,auth[1].split(":")[1].split("$")[0],
                                                   writer.decode("ascii").strip().split(":")[1])
    require(expected==current and expected_writer==writer,"exact-post-submitter-config")
    verify_roles(sub,reader,prep,reader_credential,writer)
    return reader_credential,writer

def verify_roles(sub,reader,prep,read,write):
    reader["product_checks"](prep,read)
    sub["deny"](read,"reader")
    reader["reader_checks"](write)
    sub["deny"](write,"writer")

def unit_absent():
    return (run("systemctl","show","-p","LoadState","--value",UNIT)=="not-found"
            and not any(os.path.lexists(p) for p in (UNIT_PATH,
                Path("/etc/systemd/system")/UNIT,Path("/run/systemd/system")/(UNIT+".d"),
                Path("/etc/systemd/system")/(UNIT+".d"))))

def root_directory(p,mode=None):
    s=p.lstat()
    return (stat.S_ISDIR(s.st_mode) and s.st_uid==s.st_gid==0 and not s.st_mode&0o022
            and not os.listxattr(p,follow_symlinks=False)
            and (mode is None or stat.S_IMODE(s.st_mode)==mode))

def exclusive(p,data,mode):
    fd=os.open(p,os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW|os.O_WRONLY,mode)
    try:
        with os.fdopen(fd,"wb") as f:
            os.fchmod(f.fileno(),mode); f.write(data); f.flush(); os.fsync(f.fileno())
    except BaseException:
        p.unlink(missing_ok=True);raise

def verified_file(p,data,mode):
    s=p.lstat()
    return stat.S_ISREG(s.st_mode) and s.st_uid==s.st_gid==0 and s.st_nlink==1 and stat.S_IMODE(s.st_mode)==mode and not os.listxattr(p,follow_symlinks=False) and p.read_bytes()==data

def approve_unit(review,expected):
    require(digest(review)==expected and b"[Install]" not in review and
            review.count(b"LoadCredential=")==1 and b"LoadCredential=core-reader:/etc/bc1q21-fundraiser/core-reader\n" in review
            and b"--owner-approved-private-read-only\n" in review and b"StateDirectory=" not in review
            and b"RuntimeMaxSec=900\n" in review,"exact-reader-unit")
    return review

def effective_unit():
    keys="FragmentPath,DropInPaths,LoadState,Type,User,Group,UnitFileState,Restart,MemoryMax,MemoryHigh,TasksMax,LimitNOFILE"
    p=dict(v.split("=",1) for v in run("systemctl","show","--all","--property="+keys,UNIT).splitlines() if "=" in v)
    require(p=={"FragmentPath":str(UNIT_PATH),"DropInPaths":"","LoadState":"loaded","Type":"exec",
        "User":"bc1q21-fundraiser","Group":"bc1q21-fundraiser","UnitFileState":"static","Restart":"no",
        "MemoryMax":str(256*2**20),"MemoryHigh":str(192*2**20),"TasksMax":"32","LimitNOFILE":"128"},"effective-reader-unit")

def verify_socket(uid,gid):
    for path,kind in ((SOCKET_DIR,stat.S_ISDIR),(SOCKET,stat.S_ISSOCK)):
        s=path.lstat()
        require(kind(s.st_mode) and s.st_uid==uid and s.st_gid==gid and stat.S_IMODE(s.st_mode)==0o700
                and not os.listxattr(path,follow_symlinks=False),"private-socket-identity")

class UnixHTTP(http.client.HTTPConnection):
    def connect(self):
        sock=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM)
        try:
            sock.settimeout(self.timeout);sock.connect(str(SOCKET));self.sock=sock
        except BaseException:
            sock.close();raise

def socket_request(op,body):
    # One fixed public fixture only. Deliberately malformed write *request*
    # checks reader route refusal; it can never contain a transaction.
    require((op,body) in (("tip",{}),("release-window",{"address":FIXTURE}),("preflight",{})),
            "fixed-request-only")
    c=UnixHTTP("localhost",timeout=45)
    try:
        c.request("POST","/"+op,json.dumps(body,separators=(",",":")),
                  {"Host":"localhost","Content-Type":"application/json"})
        r=c.getresponse()
        require(r.getheader("Content-Type")=="application/json; charset=utf-8"
                and r.getheader("Cache-Control")=="no-store","socket-response-headers")
        raw=r.read(MAX_RESPONSE+1)
        require(len(raw)<=MAX_RESPONSE,"socket-response-limit")
        return r.status,json.loads(raw)
    finally:c.close()

def aggregate(tip,window):
    require(tip.get("network")=="mainnet" and re.fullmatch("[0-9a-f]{64}",tip.get("hash",""))
            and integer(tip.get("height"),1,0xffffffff) and integer(tip.get("medianTimePast"),500000000,0xffffffff),"tip-evidence")
    require(window.get("network")=="mainnet" and window.get("address")==FIXTURE and
            window.get("complete") is False and "confirmedComplete" not in window and
            window.get("coverage")=="verified-known-outputs" and window.get("completenessSource")=="external-index-unverified"
            and window.get("publicIndexAgreement") is True and window.get("coreVerifiedReturnedOutputs") is True
            and window.get("pendingCoverage")=="not-verified" and window.get("publicIndexes")==["mempool.space","blockstream.info"]
            and window.get("fresh") is True and window.get("tip",{}).get("hash")==tip["hash"]
            and window.get("tip",{}).get("medianTimePast")==tip["medianTimePast"]
            and window.get("chainHeight")==tip["height"],"window-evidence")
    rows=window.get("utxos")
    require(isinstance(rows,list) and 1<=len(rows)<=16 and window.get("reportedOutputCount")==len(rows)
            and window.get("reportedConfirmedCount")==len(rows) and window.get("reportedPendingCount")==0
            and window.get("unverifiedReportedConfirmedCount")==0,"bounded-positive-fixture")
    seen=set()
    for u in rows:
        require(u.get("confirmed") is True and u.get("unspent") is True and integer(u.get("value"),1,2100000000000000)
                and re.fullmatch("[0-9a-f]{64}",u.get("txid","")) and integer(u.get("vout"),0,0xfffffffe)
                and integer(u.get("confirmations"),1,tip["height"]+1)
                and type(u.get("coinbase")) is bool and isinstance(u.get("rawHex"),str)
                and 2<=len(u["rawHex"])<=2000000 and len(u["rawHex"])%2==0
                and re.fullmatch("[0-9a-f]+",u["rawHex"]),"fixture-output")
        k=(u["txid"],u["vout"]);require(k not in seen,"duplicate-output");seen.add(k)
    total=sum(u["value"] for u in rows)
    require(integer(total,1,2100000000000000),"fixture-total")
    # No addresses other than the fixed public fixture, no raw parents,
    # credentials, requests, private data or signing-compatible snapshot.
    return {"schema":1,"purpose":"bc1q21-fixed-reader-observation","network":"mainnet",
            "scope":"fixed-public-fixture-only","address":FIXTURE,"height":tip["height"],
            "tip":tip["hash"],"medianTimePast":tip["medianTimePast"],"verifiedOutputs":len(rows),
            "totalSats":total,"complete":False}

def fixed_probe():
    t,tip=socket_request("tip",{});require(t==200,"reader-tip")
    w,window=socket_request("release-window",{"address":FIXTURE});require(w==200,"reader-window")
    require(socket_request("preflight",{})[0]==400,"reader-write-route-not-denied")
    return aggregate(tip,window)

def stop_unit():
    run("systemctl","--no-ask-password","stop",UNIT,timeout=15)
    for prop in ("MainPID","ControlPID"):
        require(run("systemctl","show","-p",prop,"--value",UNIT)=="0","private-process-remains")
    require(UNIT not in run("systemctl","list-jobs","--no-legend"),"private-job-remains")
    if run("systemctl","show","-p","ActiveState","--value",UNIT)=="failed":
        run("systemctl","reset-failed",UNIT)
    require(run("systemctl","show","-p","ActiveState","--value",UNIT)=="inactive","private-not-inactive")

def supervise():
    rel,sub,monitor=(load(n) for n in HASHES)
    stage=rel["load_stage"]();runtime=stage["pinned_runtime"]()
    runtime["check_fixed_tools"]()
    uid,gid=runtime["check_identity"]()
    require(rel["host_baseline"](stage,runtime,runtime["preflight_inventory"]()),"host-baseline")
    rel["verify_existing"](stage,runtime,gid,True);rel["verify_tree"](gid,stage)
    reader,prep=sub["load_reader"]()
    read,write=verify_post_submitter(sub,reader,prep)
    rel["no_unit"](runtime)
    require(unit_absent() and all(root_directory(p) for p in (Path("/run"),Path("/run/systemd"),UNIT_PATH.parent))
            and all(run("systemctl","show","-p","NeedDaemonReload","--value",u)=="no"
                    for u in ("bitcoind.service","bc1q21.service","nginx.service")),"activation-collision")
    review=(rel["RELEASE"]/UNIT_REL).read_bytes()
    unit=approve_unit(review,rel["FILES"][UNIT_REL])
    monitor["UNIT"]=UNIT
    base,lat=monitor["establish_baseline"]()
    created_control=created_permit=created_unit=loaded=False
    proof=None;failure=None;peak=0;pool=None
    phase="control"
    try:
        CONTROL.mkdir(mode=0o700);created_control=True;CONTROL.chmod(0o755)
        require(root_directory(CONTROL,0o755),"control-dir")
        exclusive(PERMIT,b"",0o444);created_permit=True
        phase="unit"
        exclusive(UNIT_PATH,unit,0o644);created_unit=True
        run("systemd-analyze","verify",str(UNIT_PATH),timeout=30)
        # Treat a partially failed manager reload as potentially loaded.
        loaded=True;run("systemctl","daemon-reload",timeout=30)
        effective_unit()
        monitor["require_resources"](monitor["resource_sample"](),base,"pre-start-resources")
        phase="start"
        run("systemctl","--no-ask-password","start",UNIT,timeout=75)
        deadline=time.monotonic()+20
        while not os.path.lexists(SOCKET):
            require(time.monotonic()<deadline and run("systemctl","show","-p","ActiveState","--value",UNIT)=="active","socket-start")
            time.sleep(.2)
        verify_socket(uid,gid)
        c=monitor["cgroup_sample"]();require(c is not None,"reader-cgroup-unobserved")
        peak=c[0]
        phase="read-probe"
        pool=concurrent.futures.ThreadPoolExecutor(max_workers=1)
        future=pool.submit(fixed_probe)
        until=time.monotonic()+95
        previous=monitor["resource_sample"]();bad_cpu=0;bad_latency=[0,0];next_http=time.monotonic()+1
        while not future.done():
            require(time.monotonic()<until,"reader-probe-deadline")
            time.sleep(1)
            current=monitor["resource_sample"]()
            monitor["require_resources"](current,base,"reader-host-resources")
            idle,wait=monitor["cpu_sample"](previous,current);previous=current
            bad_cpu=bad_cpu+1 if idle<50 or wait>10 else 0
            require(bad_cpu<3,"reader-host-cpu")
            c=monitor["cgroup_sample"]();require(c is not None,"reader-cgroup-lost");peak=max(peak,c[0])
            if time.monotonic()>=next_http and not future.done():
                for i,elapsed in enumerate(monitor["product_latencies"]()):
                    bad_latency[i]=bad_latency[i]+1 if elapsed>max(.5,3*lat[i]) else 0
                    require(bad_latency[i]<2,"reader-product-latency")
                next_http=time.monotonic()+2
        proof=future.result()
        phase="revoke"
        require(verified_file(PERMIT,b"",0o444),"read-permit-changed")
        PERMIT.unlink();created_permit=False
        require(socket_request("tip",{})[0]==503,"revoked-read-not-denied")
    except (Exception,KeyboardInterrupt) as e:
        failure=str(e) if isinstance(e,Guard) else "private-observation-unavailable"
        print("PRIVATE_READER_REVIEW",phase,failure,flush=True)
    finally:
        clean=True;stopped=True
        if created_permit:
            try:
                require(verified_file(PERMIT,b"",0o444),"read-permit-changed");PERMIT.unlink()
            except Exception:clean=False
        if loaded:
            try:stop_unit()
            except Exception:clean=stopped=False
        if pool is not None:pool.shutdown(wait=False,cancel_futures=True)
        if created_unit and stopped:
            try:
                require(verified_file(UNIT_PATH,unit,0o644),"reader-unit-changed");UNIT_PATH.unlink()
                run("systemctl","daemon-reload",timeout=30);require(unit_absent(),"reader-unit-remains")
            except Exception:clean=False
        if created_control and clean and stopped:
            try:
                require(root_directory(CONTROL,0o755) and not any(CONTROL.iterdir()),"reader-control-content")
                CONTROL.rmdir()
            except Exception:clean=False
        if not clean or any(os.path.lexists(p) for p in (SOCKET_DIR,STATE,CONTROL,UNIT_PATH)):
            failure="reader-cleanup-review-required"
        else: print("PRIVATE_READER_PERMISSION_REVOKED_UNIT_UNLOADED",flush=True)
    try:
        verify_post_submitter(sub,reader,prep)
        rel["verify_existing"](stage,runtime,gid,True);rel["verify_tree"](gid,stage)
        require(all(x<=max(.5,3*lat[i]) for i,x in enumerate(monitor["product_latencies"]())),"post-reader-latency")
        monitor["require_resources"](monitor["resource_sample"](),base,"post-reader-resources")
        print("CORE_RETAIL_PROFESSIONAL_POSTCHECK_PASS",flush=True)
    except Exception:failure="reader-postcheck-review-required"
    require(failure is None and proof is not None,failure or "missing-proof")
    print("PRIVATE_READER_OBSERVATION_PASS",round(peak/2**20,2),"MiB",flush=True)
    print("OWNER_PUBLIC_READBACK",json.dumps(proof,separators=(",",":")),flush=True)
    print("NO_WRITER_DELIVERY_APPROVAL_PUBLIC_ROUTE_OR_CORE_RESTART",flush=True)

if __name__=="__main__":
    try:
        require(sys.argv[1:]==["--owner-approved-one-private-reader-observation"]
                and os.geteuid()==0 and int(os.environ.get("SUDO_UID","0"))>0,"explicit-owner-sudo")
        os.umask(0o077);os.environ.clear();os.environ.update(ENV)
        supervise()
    except Guard as e:raise SystemExit("PRIVATE READER STOPPED: "+str(e)+" — no automatic retry")
    except (Exception,KeyboardInterrupt):raise SystemExit("PRIVATE READER STOPPED — owner review required; no raw diagnostics")
