#!/usr/bin/env python3
"""7V one unfunded owner enrollment, one bounded reader-only observation.
Explicit owner sudo, normal-account private handoff, exact V2 verification.
No funding, signing, writer credential delivery, approvals or broadcast.
"""
import concurrent.futures
import datetime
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

UPGRADE_SHA="08966b91bf16898fae1ec2713c3c1422fba6e02e422d852e6e2722541ee9095e"
SCHEMA="bc1q21-owner-live-enrollment-v1"
SCOPE="owner-unfunded-pilot-only"
MAX_AGE=1200000
ENV={"PATH":"/usr/sbin:/usr/bin:/sbin:/bin","LANG":"C","LC_ALL":"C"}
KEYS=("schema","scope","network","kind","id","createdMs","date","fundingAddress","contractAddress","publicKey","redeemScript")
BC="qpzry9x8gf2tvdw0s3jn54khce6mua7l"
B58="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
FEE_ADDRESS="bc1qvqajk78h2tqvajyzy8ffgd3p7a693gem9gvk2x"
PRIME=2**256-2**32-977

class Guard(RuntimeError):pass
def require(ok,label):
    if not ok:raise Guard(label)
def digest(b):return hashlib.sha256(b).hexdigest()
def integer(v,lo,hi):return type(v) is int and lo<=v<=hi
def compact(v):return json.dumps(v,separators=(",",":"),ensure_ascii=True).encode("ascii")
def clock():return time.time_ns()//1000000

def p2wpkh(address):
    if not isinstance(address,str) or len(address)!=42 or not address.startswith("bc1q") or address==FEE_ADDRESS:return False
    try:v=[BC.index(c) for c in address[3:]]
    except ValueError:return False
    chk=1
    for n in [3,3,0,2,3]+v: # bech32 HRP expansion for bc
        top=chk>>25;chk=(chk&0x1ffffff)<<5^n
        for i,g in enumerate((0x3b6a57b2,0x26508e6d,0x1ea119fa,0x3d4233dd,0x2a1462b3)):
            if top>>i&1:chk^=g
    return chk==1 and v[0]==0 and len(v[1:-6])==32

def contract_address(public_key,date):
    require(type(public_key) is str and re.fullmatch(r"(02|03)[0-9a-f]{64}",public_key),"public-key")
    x=int(public_key[2:],16)
    require(x<PRIME,"public-point")
    y2=(pow(x,3,PRIME)+7)%PRIME
    y=pow(y2,(PRIME+1)//4,PRIME)
    require(pow(y,2,PRIME)==y2 and y!=0,"public-point")
    require(type(date) is str and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}",date),"date")
    d=datetime.date.fromisoformat(date)
    lock=int(datetime.datetime.combine(d,datetime.time(),datetime.timezone.utc).timestamp())
    require(500000000<=lock<=2147385600,"locktime")
    data=lock.to_bytes((lock.bit_length()+7)//8,"little")
    if data[-1]&128:data+=b"\x00"
    script=bytes([len(data)])+data+b"\xb1\x75\x21"+bytes.fromhex(public_key)+b"\xac"
    hashed=hashlib.new("ripemd160",hashlib.sha256(script).digest()).digest()
    raw=b"\x05"+hashed;raw+=hashlib.sha256(hashlib.sha256(raw).digest()).digest()[:4]
    n=int.from_bytes(raw,"big");out=""
    while n:n,r=divmod(n,58);out=B58[r]+out
    return out,script.hex(),lock

def validate(raw,now):
    require(type(raw) is bytes and 0<len(raw)<=4096 and all(32<=x<=126 for x in raw),"enrollment-ascii-size")
    p=json.loads(raw)
    require(type(p) is dict and tuple(p)==KEYS and compact(p)==raw,"canonical-enrollment")
    require(p["schema"]==SCHEMA and p["scope"]==SCOPE and p["network"]=="mainnet" and p["kind"]=="enrollment"
            and type(p["id"]) is str and re.fullmatch(r"[0-9a-f]{32}",p["id"])
            and integer(p["createdMs"],1,2**53-1) and p["createdMs"]<=now+30000
            and now-p["createdMs"]<=MAX_AGE and p2wpkh(p["fundingAddress"]),"enrollment-fields")
    address,script,lock=contract_address(p["publicKey"],p["date"])
    require(p["contractAddress"]==address and p["redeemScript"]==script
            and now/1000<lock<=now/1000+14*86400,"contract-enrollment")
    return p,lock,digest(raw)

def read_handoff(path,owner):
    require(path.is_absolute() and path.name=="enrollment.json" and path.parent.resolve()==path.parent,"handoff-path")
    st=path.parent.lstat()
    require(stat.S_ISDIR(st.st_mode) and st.st_uid==owner and stat.S_IMODE(st.st_mode)==0o700
            and not os.listxattr(path.parent,follow_symlinks=False),"handoff-directory")
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
    with os.fdopen(fd,"rb") as f:
        a=os.fstat(f.fileno())
        require(stat.S_ISREG(a.st_mode) and a.st_uid==owner and a.st_nlink==1 and stat.S_IMODE(a.st_mode)==0o600
                and not os.listxattr(f.fileno()) and 0<a.st_size<=4097,"handoff-file")
        raw=f.read(4098);b=os.fstat(f.fileno())
        require(len(raw)==a.st_size and (a.st_dev,a.st_ino,a.st_size,a.st_mtime_ns,a.st_ctime_ns)==
                (b.st_dev,b.st_ino,b.st_size,b.st_mtime_ns,b.st_ctime_ns),"handoff-changed")
    return raw[:-1] if raw.endswith(b"\n") else raw

def validate_window(p,lock,tip,window,now,deadline_ms):
    # Shared envelope/chain anchor validation, never a completeness claim.
    require(type(tip) is dict and set(tip)=={"network","hash","medianTimePast","height"}
            and tip["network"]=="mainnet" and type(tip["hash"]) is str and re.fullmatch(r"[0-9a-f]{64}",tip["hash"])
            and integer(tip["height"],1,0xffffffff) and integer(tip["medianTimePast"],500000000,0xffffffff)
            and now/1000-tip["medianTimePast"]<=21600 and tip["medianTimePast"]-now/1000<=7200
            and tip["medianTimePast"]<lock and now/1000<lock and now<=deadline_ms,
            "tip-or-expired-enrollment")
    keys={"network","fresh","complete","completenessSource","coreVerifiedReturnedOutputs","tip","chainHeight",
          "coverage","address","windowLimit","reportedOutputCount","reportedConfirmedCount","reportedPendingCount",
          "unverifiedReportedConfirmedCount","pendingCoverage","utxos","publicIndexAgreement","publicIndexes"}
    require(type(window) is dict and set(window)==keys
            and window["network"]=="mainnet" and window["fresh"] is True and window["complete"] is False
            and window["completenessSource"]=="external-index-unverified" and window["coreVerifiedReturnedOutputs"] is True
            and window["tip"]=={"hash":tip["hash"],"medianTimePast":tip["medianTimePast"]} and window["chainHeight"]==tip["height"]
            and window["coverage"]=="verified-known-outputs" and window["address"]==p["fundingAddress"]
            and integer(window["windowLimit"],1,25) and window["pendingCoverage"]=="not-verified"
            and window["publicIndexAgreement"] is True and window["publicIndexes"]==["mempool.space","blockstream.info"],
            "window-unavailable-or-anchor-mismatch")

def readback(p,lock,enrollment_digest,tip,window,now):
    validate_window(p,lock,tip,window,now,p["createdMs"]+MAX_AGE)
    require(all(integer(window[k],0,0) for k in ("reportedOutputCount","reportedConfirmedCount","reportedPendingCount","unverifiedReportedConfirmedCount"))
            and window["utxos"]==[],"not-unfunded-or-window-unavailable")
    return {"schema":SCHEMA,"scope":SCOPE,"network":"mainnet","kind":"readback","id":p["id"],
            "enrollmentDigest":enrollment_digest,"observedMs":now,"height":tip["height"],"tip":tip["hash"],
            "medianTimePast":tip["medianTimePast"],"reportedConfirmed":0,"reportedPending":0,"verifiedOutputs":0,"complete":False}

def load_upgrade():
    q=Path(__file__).with_name("upgrade-private-pilot-release.py")
    data=q.read_bytes();require(digest(data)==UPGRADE_SHA,"upgrade-helper-hash")
    ns={"__name__":"pinned_upgrade","__file__":str(q)};exec(compile(data,str(q),"exec"),ns)
    return ns

def socket_request(obs,p,op):
    # Fixed paths, one enrolled funding address, no caller-supplied RPC,
    # no signed data and no write request except deliberately empty denial probe.
    require(op in ("tip","funding-window","preflight"),"read-operation")
    body={"address":p["fundingAddress"]} if op=="funding-window" else {}
    c=obs["UnixHTTP"]("localhost",timeout=45)
    try:
        c.request("POST","/"+op,compact(body),{"Host":"localhost","Content-Type":"application/json"})
        r=c.getresponse()
        require(r.getheader("Content-Type")=="application/json; charset=utf-8" and r.getheader("Cache-Control")=="no-store","socket-headers")
        raw=r.read(18000001);require(len(raw)<=18000000,"socket-response-size")
        return r.status,json.loads(raw)
    finally:c.close()

def observe_once(obs,p,lock,sha,request=socket_request):
    t,tip=request(obs,p,"tip");require(t==200,"tip-unavailable")
    w,window=request(obs,p,"funding-window");require(w==200,"funding-window-unavailable")
    require(request(obs,p,"preflight")[0]==400,"reader-write-route")
    return readback(p,lock,sha,tip,window,clock())

def supervise(p,lock,sha,up,*,observe=observe_once,deadline_ms=None,
              pass_label="PRIVATE_LIVE_UNFUNDED_ENROLLMENT_OBSERVATION_PASS",
              readback_label="OWNER_LIVE_ENROLLMENT_READBACK"):
    # Default path preserves 7V's exact 20-minute enrollment gate. The
    # separately reviewed funded receipt helper supplies its own bounded
    # operation and deadline; neither mode changes installed V2 files.
    if deadline_ms is None:deadline_ms=p["createdMs"]+MAX_AGE
    require(integer(deadline_ms,1,2**53-1) and clock()<deadline_ms<=clock()+MAX_AGE+30000
            and clock()/1000<lock,"observation-deadline")
    rel=up["load"]("install-private-pilot-release.py");old,new=up["manifests"](rel)
    obs=up["load"]("run-private-reader-observation.py")
    stage=rel["load_stage"]();runtime=stage["pinned_runtime"]()
    sub=obs["load"]("install-core-submitter.py");monitor=obs["load"]("run-private-stage.py")
    reader,prep=sub["load_reader"]()
    runtime["check_fixed_tools"]();uid,gid=runtime["check_identity"]()
    def quiet():up["safety"](rel,obs,monitor,sub,reader,prep,runtime,uid)
    def verify():
        quiet();require(runtime["check_identity"]()==(uid,gid),"account-changed")
        require(rel["host_baseline"](stage,runtime,runtime["preflight_inventory"]()),"host-baseline")
        rel["verify_existing"](stage,runtime,gid,True);up["verify_layout"](old,new,gid,True)
        obs["verify_post_submitter"](sub,reader,prep);quiet()
    private=up["PRIVATE"];up["check_dir"](private,gid)
    fd=os.open(private,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        verify()
        run=obs["run"];unit_name=obs["UNIT"];unit_path=obs["UNIT_PATH"];control=obs["CONTROL"];permit=obs["PERMIT"]
        require(all(obs["root_directory"](q) for q in (Path("/run"),Path("/run/systemd"),unit_path.parent)),"unit-parent")
        unit=obs["approve_unit"]((up["RELEASE"]/obs["UNIT_REL"]).read_bytes(),new[obs["UNIT_REL"]])
        monitor["UNIT"]=unit_name
        base,lat=monitor["establish_baseline"]()
        # No writer credential, root approval, or permit-write. All temporary
        # artifacts are exact previously reviewed reader unit and read permit.
        created_control=created_permit=created_unit=loaded=False
        proof=None;failure=None;peak=0;pool=None
        try:
            require(clock()<=deadline_ms and clock()/1000<lock,"enrollment-expired")
            quiet()
            control.mkdir(mode=0o700);created_control=True;control.chmod(0o755)
            require(obs["root_directory"](control,0o755),"control-dir")
            obs["exclusive"](permit,b"",0o444);created_permit=True
            obs["exclusive"](unit_path,unit,0o644);created_unit=True
            run("systemd-analyze","verify",str(unit_path),timeout=30)
            loaded=True;run("systemctl","daemon-reload",timeout=30);obs["effective_unit"]()
            monitor["require_resources"](monitor["resource_sample"](),base,"pre-start-resources")
            run("systemctl","--no-ask-password","start",unit_name,timeout=75)
            deadline=time.monotonic()+20
            while not os.path.lexists(obs["SOCKET"]):
                require(time.monotonic()<deadline and run("systemctl","show","-p","ActiveState","--value",unit_name)=="active","socket-start")
                time.sleep(.2)
            obs["verify_socket"](uid,gid)
            c=monitor["cgroup_sample"]();require(c is not None,"reader-cgroup-unobserved");peak=c[0]
            pool=concurrent.futures.ThreadPoolExecutor(max_workers=1)
            future=pool.submit(observe,obs,p,lock,sha)
            until=time.monotonic()+95;previous=monitor["resource_sample"]();bad_cpu=0;bad_latency=[0,0];next_http=time.monotonic()+1
            while not future.done():
                require(time.monotonic()<until,"reader-probe-deadline");time.sleep(1)
                current=monitor["resource_sample"]();monitor["require_resources"](current,base,"reader-host-resources")
                idle,wait=monitor["cpu_sample"](previous,current);previous=current
                bad_cpu=bad_cpu+1 if idle<50 or wait>10 else 0;require(bad_cpu<3,"reader-host-cpu")
                c=monitor["cgroup_sample"]();require(c is not None,"reader-cgroup-lost");peak=max(peak,c[0])
                if time.monotonic()>=next_http and not future.done():
                    for i,elapsed in enumerate(monitor["product_latencies"]()):
                        bad_latency[i]=bad_latency[i]+1 if elapsed>max(.5,3*lat[i]) else 0;require(bad_latency[i]<2,"reader-product-latency")
                    next_http=time.monotonic()+2
            proof=future.result()
            require(obs["verified_file"](permit,b"",0o444),"read-permit-changed")
            permit.unlink();created_permit=False
            require(socket_request(obs,p,"tip")[0]==503,"revoked-read-not-denied")
        except (Exception,KeyboardInterrupt):
            failure="reader-observation-unavailable"
        finally:
            # Cleanup also runs on ordinary termination. Power loss or
            # SIGKILL is not catchable; runtime unit is nonpersistent and
            # has a bounded runtime. Do not activate if cleanup uncertain.
            prior=signal.pthread_sigmask(signal.SIG_BLOCK,{signal.SIGINT,signal.SIGTERM,signal.SIGHUP})
            try:
                clean=True;stopped=True
                if created_permit:
                    try:
                        require(obs["verified_file"](permit,b"",0o444),"permit-identity");permit.unlink()
                    except Exception:clean=False
                if loaded:
                    try:obs["stop_unit"]()
                    except Exception:clean=stopped=False
                if pool is not None:pool.shutdown(wait=False,cancel_futures=True)
                if created_unit and stopped:
                    try:
                        require(obs["verified_file"](unit_path,unit,0o644),"unit-identity");unit_path.unlink()
                        run("systemctl","daemon-reload",timeout=30);require(obs["unit_absent"](),"unit-remains")
                    except Exception:clean=False
                if created_control and clean and stopped:
                    try:
                        require(obs["root_directory"](control,0o755) and not any(control.iterdir()),"control-content");control.rmdir()
                    except Exception:clean=False
                if not clean or any(os.path.lexists(q) for q in (obs["SOCKET_DIR"],obs["STATE"],control,unit_path)):
                    failure="reader-cleanup-review-required"
                else:print("PRIVATE_LIVE_READER_PERMISSION_REVOKED_UNIT_UNLOADED",flush=True)
            finally:signal.pthread_sigmask(signal.SIG_SETMASK,prior)
        try:
            verify()
            require(all(x<=max(.5,3*lat[i]) for i,x in enumerate(monitor["product_latencies"]())),"post-reader-latency")
            monitor["require_resources"](monitor["resource_sample"](),base,"post-reader-resources")
            print("CORE_RETAIL_PROFESSIONAL_V2_POSTCHECK_PASS",flush=True)
        except Exception:failure="reader-postcheck-review-required"
        require(failure is None and proof is not None,failure or "missing-proof")
        require(0<=clock()-proof["observedMs"]<=300000 and clock()<=deadline_ms and clock()/1000<lock,"readback-expired")
        print(pass_label,round(peak/2**20,2),"MiB",flush=True)
        print(readback_label,compact(proof).decode("ascii"),flush=True)
        print("NO_WRITER_DELIVERY_APPROVAL_PUBLIC_ROUTE_CORE_RESTART_OR_TRANSACTION",flush=True)
    finally:os.close(fd)

def interrupted(*_):raise KeyboardInterrupt

if __name__=="__main__":
    try:
        require(len(sys.argv)==3 and sys.argv[1]=="--owner-approved-one-unfunded-enrollment-observation"
                and os.geteuid()==0 and int(os.environ.get("SUDO_UID","0"))>0,"explicit-owner-sudo")
        owner=int(os.environ["SUDO_UID"]);os.umask(0o077);os.environ.clear();os.environ.update(ENV)
        for sig in (signal.SIGTERM,signal.SIGHUP):signal.signal(sig,interrupted)
        p,lock,sha=validate(read_handoff(Path(sys.argv[2]),owner),clock())
        # One exact enrollment object, held in root process memory. No
        # request path, key, approval, or real address printed to terminal.
        supervise(p,lock,sha,load_upgrade())
    except Guard as e:raise SystemExit("LIVE ENROLLMENT STOPPED: "+str(e)+" — do not retry or fund")
    except (Exception,KeyboardInterrupt):raise SystemExit("LIVE ENROLLMENT STOPPED — owner review required; do not retry or fund")
