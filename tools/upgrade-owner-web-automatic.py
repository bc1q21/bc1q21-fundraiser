#!/usr/bin/env python3
"""Replace only the already installed private Fundraiser web pilot.
Stages exact bytes, reconciles the old confirmed attempt, preserves the
old release and journals, switches both units, and tests read-only capability.
Never broadcasts, changes DNS/nginx, or changes Retail/Professional.
"""
import hashlib
import http.client
import ipaddress
import json
import os
from pathlib import Path
import pwd
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time

BASE=Path("/opt/bc1q21-fundraiser-web")
NEXT=BASE.with_name(BASE.name+"-automatic-candidate")
BACKUP=BASE.with_name(BASE.name+"-before-automatic")
HOST="fundraiser.bc1q21.com"
ORIGIN="https://"+HOST
USER="bc1q21-fundraiser-web"
READER=USER+"-reader.service"
WRITER=USER+"-writer.service"
UNITS=Path("/etc/systemd/system")
CONF=Path("/etc")/USER
VHOST=Path("/etc/nginx/sites-available")/USER
EDGE=Path("/etc/nginx/sites-enabled")/USER
CTRL=Path("/run")/(USER+"-control")
WRITECTRL=Path("/run")/(USER+"-write-control")
WRITEPERMIT=WRITECTRL/"permit-write"
JOURNAL=Path("/var/lib")/(USER+"-write")
PROOF=Path("/var/lib")/(USER+"-reconciled")
SOCKET=Path("/run")/(USER+"-writer")/"writer.sock"
OLD_HASH="d6a331852d477a87733f041fb6931448583ebf8072ffe517a98a9c6f73b4f42b"
NEW_HASH="640fa750de0646d3e25a32a8133d946c245fe2595136d007349a08d607df108e"
NODE_HASH="33a44002e9325102d5c6b62ded489d780fa5de598991538bc3c83187718ce48f"
HEX=re.compile(r"[a-f0-9]{64}")
ENV={"PATH":"/usr/sbin:/usr/bin:/sbin:/bin","LANG":"C","LC_ALL":"C"}
class Stop(Exception):pass
def require(ok,label):
    if not ok:raise Stop(label)
def absent(p):return not os.path.lexists(p)
def read(p,uid,mode,limit=2**20,digest=None):
    fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    with os.fdopen(fd,"rb") as f:
        s=os.fstat(f.fileno())
        require(stat.S_ISREG(s.st_mode) and s.st_uid==uid and s.st_nlink==1 and stat.S_IMODE(s.st_mode)==mode and 0<s.st_size<=limit,"file-identity")
        b=f.read(limit+1);a=os.fstat(f.fileno())
        require(len(b)==s.st_size and (s.st_dev,s.st_ino,s.st_size,s.st_mtime_ns,s.st_ctime_ns)==(a.st_dev,a.st_ino,a.st_size,a.st_mtime_ns,a.st_ctime_ns),"file-changed")
        require(digest is None or hashlib.sha256(b).hexdigest()==digest,"file-digest")
        return b
def manifest(p,uid,digest):
    m=json.loads(read(p,uid,0o600,32768,digest))
    require(set(m)=={"schema","purpose","files"} and m["schema"]==1 and m["purpose"]=="private-owner-web-stage-only","manifest")
    f=m["files"];require(type(f) is dict and 1<=len(f)<=100,"manifest-size")
    for k,v in f.items():
        require(re.fullmatch(r"[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*",k) and all(x not in (".","..") for x in k.split("/")) and HEX.fullmatch(v),"manifest-entry")
    return f
def rootdir(p,mode):
    s=p.lstat();require(stat.S_ISDIR(s.st_mode) and s.st_uid==0 and s.st_gid==0 and stat.S_IMODE(s.st_mode)==mode,"directory-identity")
def fsyncdir(p):
    fd=os.open(p,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:os.fsync(fd)
    finally:os.close(fd)
def put(p,b,mode):
    fd=os.open(p,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,mode)
    with os.fdopen(fd,"wb") as f:
        os.fchmod(f.fileno(),mode);f.write(b);f.flush();os.fsync(f.fileno())
    fsyncdir(p.parent)
def verify(base,files):
    rootdir(base,0o755);rootdir(base/"release",0o755);rootdir(base/"runtime",0o755);rootdir(base/"runtime/bin",0o755)
    require(set(base.iterdir())=={base/"release",base/"runtime"} and set((base/"runtime").iterdir())=={base/"runtime/bin"} and set((base/"runtime/bin").iterdir())=={base/"runtime/bin/node"},"runtime-tree")
    actual=set()
    for d,dirs,leafs in os.walk(base/"release",followlinks=False):
        rootdir(Path(d),0o755)
        for q in dirs:rootdir(Path(d)/q,0o755)
        for q in leafs:actual.add(str((Path(d)/q).relative_to(base/"release")))
    require(actual==set(files),"stage-file-set")
    for name,h in files.items():read(base/"release"/name,0,0o444,2**20,h)
    node=base/"runtime/bin/node"
    read(node,0,0o555,200*2**20,NODE_HASH)
def stage(src,uid,files,oldbase,nextbase):
    require(absent(nextbase),"candidate-exists")
    tmp=Path(tempfile.mkdtemp(prefix=".fundraiser-web-update-",dir=nextbase.parent))
    try:
        for name,h in files.items():
            target=tmp/"release"/name;target.parent.mkdir(parents=True,exist_ok=True)
            put(target,read(src/name,uid,0o600,2**20,h),0o444)
        node=tmp/"runtime/bin/node";node.parent.mkdir(parents=True)
        put(node,read(oldbase/"runtime/bin/node",0,0o555,200*2**20,NODE_HASH),0o555)
        for d,_,_ in os.walk(tmp,topdown=False):
            Path(d).chmod(0o755);fsyncdir(Path(d))
        verify(tmp,files);require(absent(nextbase),"candidate-exists")
        tmp.rename(nextbase);fsyncdir(nextbase.parent)
    finally:
        if tmp.exists():shutil.rmtree(tmp)
def run(*args,timeout=40,extra_env=None):
    p=subprocess.run(args,env={**ENV,**(extra_env or {})},capture_output=True,timeout=timeout)
    require(p.returncode==0,"command-"+Path(args[0]).name);return p.stdout
def system(*args):return run("/usr/bin/systemctl",*args,timeout=90)
def health():
    for u in ("nginx","bitcoind","bc1q21.service"):
        require(system("is-active",u).strip()==b"active","existing-service")
    for url in ("https://www.bc1q21.com/app/","https://professional.bc1q21.com/index.html"):
        require(run("/usr/bin/curl","-qfsS","--max-time","15","-o","/dev/null","-w","%{http_code}",url).strip()==b"200","existing-product")
def unit_template(base,unit,automatic):
    suffix=".automatic.review" if automatic else ".payment.review" if unit==READER else ".review"
    return read(base/"release/infrastructure/production-candidate"/(unit+suffix),0,0o444)
def replace(p,expected,new):
    require(read(p,0,0o644)==expected,"unit-changed")
    fd,name=tempfile.mkstemp(prefix=".fundraiser-",dir=p.parent)
    try:
        with os.fdopen(fd,"wb") as f:os.fchmod(f.fileno(),0o644);f.write(new);f.flush();os.fsync(f.fileno())
        os.replace(name,p);fsyncdir(p.parent)
    finally:
        if os.path.exists(name):os.unlink(name)
def revoke():
    if not absent(WRITEPERMIT):
        s=WRITEPERMIT.lstat()
        require(stat.S_ISREG(s.st_mode) and s.st_uid==0 and s.st_gid==0 and s.st_nlink==1 and s.st_size==0 and stat.S_IMODE(s.st_mode)==0o444,"permit-identity")
        WRITEPERMIT.unlink();fsyncdir(WRITECTRL)
def quiet():
    for u in (READER,WRITER):
        p=system("show","--property=ActiveState","--property=MainPID","--property=ControlPID",u).splitlines()
        require((b"ActiveState=inactive" in p or b"ActiveState=failed" in p) and b"MainPID=0" in p and b"ControlPID=0" in p,"unit-not-stopped")
    require(absent(SOCKET) and not run("/usr/bin/ss","-H","-ltn","sport = :18767").strip(),"listener-not-stopped")
def reconcile(uid):
    pending=JOURNAL/"unresolved.json"
    if absent(pending):
        require(absent(WRITECTRL/"approval.json"),"unresolved-approval")
        return
    w=pwd.getpwnam(USER+"-write")
    x=json.loads(read(pending,w.pw_uid,0o600,8192))
    require(set(x)=={"kind","txid","digest"} and x["kind"]=="funding" and HEX.fullmatch(x["txid"]) and HEX.fullmatch(x["digest"]),"legacy-funding-record")
    # Existing immutable reconciliation helper independently confirms the exact
    # transaction and archives its proof before retiring the temporary lock.
    out=run(str(BASE/"runtime/bin/node"),str(BASE/"release/tools/reconcile-owner-web-payment.mjs"),"--owner-retire-confirmed-web-attempt",x["txid"],timeout=60,extra_env={"SUDO_UID":str(uid)})
    require(b"OWNER_WEB_CONFIRMED_ATTEMPT_RETIRED" in out and absent(pending) and absent(WRITECTRL/"approval.json"),"legacy-reconciliation")
    print("PASS: existing funded test gift reconciled; permanent records preserved",flush=True)
def probe():
    raw=read(CONF/"nginx-proxy-auth.conf",0,0o600,4096)
    m=re.fullmatch(rb'proxy_set_header Authorization "(Basic [A-Za-z0-9+/]{94}==)";\n',raw)
    require(m is not None,"private-proxy-auth")
    headers={"Host":HOST,"Authorization":m[1].decode(),"Origin":ORIGIN,"Sec-Fetch-Site":"same-origin","Content-Type":"application/json"}
    for i in range(30):
        try:
            c=http.client.HTTPConnection("127.0.0.1",18767,timeout=3)
            try:
                c.request("POST","/api/capabilities",b"{}",headers)
                r=c.getresponse();data=r.read(4096)
                if r.status==200 and json.loads(data)=={"mode":"owner-mainnet-payment-v1","data":{"network":"mainnet","paymentsEnabled":True,"automaticPayments":True}}:
                    return
            finally:c.close()
        except (OSError,ValueError,http.client.HTTPException):pass
        time.sleep(1)
    raise Stop("automatic-payment-capability")
def main():
    require(os.geteuid()==0 and re.fullmatch(r"[1-9][0-9]*",os.environ.get("SUDO_UID","")) and len(sys.argv)==4 and sys.argv[1]=="--owner-approved-corrected-pilot","explicit-owner-sudo")
    uid=int(os.environ["SUDO_UID"]);src=Path(sys.argv[2]);peer=str(ipaddress.IPv4Address(sys.argv[3]))
    require(src.is_absolute() and src.is_dir() and ipaddress.ip_address(peer).is_global,"handoff")
    os.umask(0o077)
    old=manifest(src/"old-manifest.json",uid,OLD_HASH);new=manifest(src/"tools/private-owner-web-stage-manifest.json",uid,NEW_HASH)
    require(absent(BACKUP) and absent(NEXT),"upgrade-path-collision")
    verify(BASE,old)
    oldunits={u:unit_template(BASE,u,False) for u in (READER,WRITER)}
    for u,b in oldunits.items():
        require(read(UNITS/u,0,0o644)==b,"installed-unit")
        props=system("show","--property=FragmentPath","--property=DropInPaths",u).splitlines()
        require(("FragmentPath="+str(UNITS/u)).encode() in props and b"DropInPaths=" in props,"unit-overrides")
    for directory in (CTRL,WRITECTRL):rootdir(directory,0o755)
    require(EDGE.is_symlink() and EDGE.lstat().st_uid==0 and os.readlink(EDGE)==str(VHOST),"private-edge")
    vhost=read(VHOST,0,0o644,32768)
    require(f"if ($realip_remote_addr != {peer}) {{ return 403; }}".encode() in vhost and b"proxy_pass http://127.0.0.1:18767;" in vhost and b"ssl_certificate" in vhost,"private-edge-peer")
    health();stage(src,uid,new,BASE,NEXT)
    newunits={u:unit_template(NEXT,u,True) for u in (READER,WRITER)}
    print("PASS: corrected files staged; existing site and other products unchanged",flush=True)
    switched=False
    try:
        # Stop the web entrypoint first; then revoke and stop the writer.
        system("stop",READER);revoke();system("stop",WRITER);quiet()
        reconcile(uid)
        require(absent(JOURNAL/"unresolved.json") and absent(WRITECTRL/"approval.json"),"legacy-record")
        require(absent(BACKUP) and BASE.is_dir() and NEXT.is_dir(),"upgrade-paths")
        BASE.rename(BACKUP)
        try:NEXT.rename(BASE)
        except BaseException:BACKUP.rename(BASE);raise
        switched=True;fsyncdir(BASE.parent)
        for u in (READER,WRITER):replace(UNITS/u,oldunits[u],newunits[u])
        run("/usr/bin/systemd-analyze","verify",str(UNITS/READER),str(UNITS/WRITER))
        system("daemon-reload")
        require(absent(WRITEPERMIT),"writer-permit")
        put(WRITEPERMIT,b"",0o444)
        system("start",WRITER);system("start",READER);probe()
        require(read(VHOST,0,0o644,32768)==vhost,"edge-changed")
        health()
        print("CORRECTED_OWNER_WEB_PILOT_PASS — automatic mempool workflow ready; no Bitcoin sent by installer",flush=True)
    except BaseException:
        # Always stop; retain both complete source trees and transaction proof.
        # Do not restart a legacy writer automatically after a failed upgrade.
        for u in (READER,WRITER):
            try:system("stop",u)
            except Exception:pass
        try:revoke()
        except Exception:pass
        if switched:
            try:
                quiet();BASE.rename(NEXT);BACKUP.rename(BASE);fsyncdir(BASE.parent)
                for u in (READER,WRITER):
                    if read(UNITS/u,0,0o644)==newunits[u]:replace(UNITS/u,newunits[u],oldunits[u])
                system("daemon-reload")
            except Exception:print("STOP: rollback needs review; retained both source trees",flush=True)
        raise
if __name__=="__main__":
    try:main()
    except Stop as e:raise SystemExit("CORRECTED_OWNER_WEB_PILOT_STOP: "+str(e))
    except (Exception,KeyboardInterrupt):raise SystemExit("CORRECTED_OWNER_WEB_PILOT_STOP: preserve existing gift and records; no retry or spend")
