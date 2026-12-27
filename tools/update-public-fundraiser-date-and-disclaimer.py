#!/usr/bin/env python3
"""Owner-operated Fundraiser date-limit and disclaimer update; only Fundraiser services restart."""
import ctypes
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile

OLD="640fa750de0646d3e25a32a8133d946c245fe2595136d007349a08d607df108e"
NEW="e551a870802d31018ddcb293ebe7611e4923496fc6c16a88048ca9e286c231f3"
BASE=Path("/opt/bc1q21-fundraiser-web/release")
CHANGED={"src/contract-plan.mjs","src/owner-web-policy.mjs","web/fundraiser.css","web/materials.mjs",
         "web/owner-web-payment-ui.mjs","web/owner-web-payment.html","web/owner-web-readiness.html","web/public-fundraiser.html"}
READER="bc1q21-fundraiser-web-reader.service"
WRITER="bc1q21-fundraiser-web-writer.service"
UNITS=Path("/etc/systemd/system")
class Stop(Exception):pass
def require(ok,label):
    if not ok:raise Stop(label)
def digest(b):return hashlib.sha256(b).hexdigest()
def read(path,uid,mode,expected):
    with os.fdopen(os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),"rb") as f:
        s=os.fstat(f.fileno())
        require(stat.S_ISREG(s.st_mode) and s.st_uid==uid and s.st_nlink==1 and stat.S_IMODE(s.st_mode)==mode and 0<s.st_size<=2**20,"file-identity")
        b=f.read(2**20+1);t=os.fstat(f.fileno())
        require((s.st_size,s.st_mtime_ns,s.st_ctime_ns)==(t.st_size,t.st_mtime_ns,t.st_ctime_ns) and len(b)==s.st_size and digest(b)==expected,"file-digest")
        return b
def manifest(path,uid,hash_):
    m=json.loads(read(path,uid,0o600,hash_))
    require(set(m)=={"schema","purpose","files"} and m["schema"]==1 and m["purpose"]=="private-owner-web-stage-only","manifest")
    files=m["files"];require(type(files) is dict and 1<=len(files)<=100,"manifest-size")
    for p,h in files.items():
        require(re.fullmatch(r"[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*",p) and not {".",".."}&set(p.split("/")) and re.fullmatch(r"[a-f0-9]{64}",h),"manifest-entry")
    return files
def directory(p):
    s=p.lstat();require(stat.S_ISDIR(s.st_mode) and s.st_uid==0 and s.st_gid==0 and stat.S_IMODE(s.st_mode)==0o755,"directory-identity")
def verify_release(files,base=None):
    base=BASE if base is None else base
    directory(base);actual=set()
    for d,dirs,names in os.walk(base,followlinks=False):
        directory(Path(d))
        for x in dirs:directory(Path(d)/x)
        for x in names:actual.add((Path(d)/x).relative_to(base).as_posix())
    require(actual==set(files),"release-file-set")
    for p,h in files.items():read(base/p,0,0o444,h)
def exchange(a,b):
    # Linux renameat2 atomically exchanges two complete directory trees.
    libc=ctypes.CDLL(None,use_errno=True)
    fn=libc.renameat2;fn.argtypes=[ctypes.c_int,ctypes.c_char_p,ctypes.c_int,ctypes.c_char_p,ctypes.c_uint];fn.restype=ctypes.c_int
    if fn(-100,os.fsencode(a),-100,os.fsencode(b),2)!=0:raise OSError(ctypes.get_errno(),"atomic directory exchange failed")
def syncdir(p):
    fd=os.open(p,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:os.fsync(fd)
    finally:os.close(fd)
def https(path):
    return subprocess.run(["/usr/bin/curl","-qfsS","--max-time","15","--max-filesize","2097152","--proto","=https","--resolve","fundraiser.bc1q21.com:443:127.0.0.1","--noproxy","*","https://fundraiser.bc1q21.com"+path],capture_output=True,check=True,timeout=20).stdout
def verify_public(files):
    for url,name in [("/web/index.html","web/public-fundraiser.html"),("/web/fundraiser.css","web/fundraiser.css"),("/web/owner-web-payment-ui.mjs","web/owner-web-payment-ui.mjs"),("/web/materials.mjs","web/materials.mjs"),("/src/contract-plan.mjs","src/contract-plan.mjs"),("/src/owner-web-policy.mjs","src/owner-web-policy.mjs")]:
        require(digest(https(url))==files[name],"public-byte-check")
def run(*args,timeout=90):
    result=subprocess.run(args,capture_output=True,check=True,timeout=timeout,
                          env={"PATH":"/usr/sbin:/usr/bin:/sbin:/bin","LANG":"C","LC_ALL":"C"})
    return result.stdout
def system(*args):return run("/usr/bin/systemctl",*args)
def other_health():
    for url in ("https://www.bc1q21.com/app/","https://professional.bc1q21.com/index.html"):
        require(run("/usr/bin/curl","-qfsS","--max-time","15","-o","/dev/null","-w","%{http_code}",url).strip()==b"200","existing-product")
def verify_units(files):
    for unit in (READER,WRITER):
        name="infrastructure/production-candidate/"+unit+".public.review"
        # Installed units are copies of the already approved public units.
        require(read(UNITS/unit,0,0o644,files[name])==read(BASE/name,0,0o444,files[name]),"public-unit")
        props=system("show","--property=FragmentPath","--property=DropInPaths",unit).splitlines()
        require(("FragmentPath="+str(UNITS/unit)).encode() in props and b"DropInPaths=" in props,"unit-overrides")
def capabilities():
    raw=run("/usr/bin/curl","-qfsS","--max-time","12","--proto","=https","--resolve",
            "fundraiser.bc1q21.com:443:127.0.0.1","--noproxy","*",
            "-H","Origin: https://fundraiser.bc1q21.com","-H","Sec-Fetch-Site: same-origin",
            "-H","Content-Type: application/json","--data","{}",
            "https://fundraiser.bc1q21.com/api/capabilities")
    require(json.loads(raw)=={"mode":"public-mainnet-payment-v1","data":{"network":"mainnet","paymentsEnabled":True,"automaticPayments":True,"publicPayments":True}},"public-capabilities")
def wait_ready(files):
    import time
    for i in range(25):
        try:
            capabilities();verify_public(files);return
        except (Stop,ValueError,OSError,subprocess.SubprocessError):
            if i<24:time.sleep(1)
    raise Stop("public-health")
def stage(src,uid,old,new):
    backup=Path(tempfile.mkdtemp(prefix="bc1q21-fundraiser-date-backup-",dir=BASE.parent.parent))
    candidate=backup/"release";candidate.mkdir(mode=0o755);candidate.chmod(0o755)
    for p,h in new.items():
        content=read(src/p,uid,0o600,h) if p in CHANGED else read(BASE/p,0,0o444,h)
        out=candidate/p;out.parent.mkdir(parents=True,exist_ok=True)
        with os.fdopen(os.open(out,os.O_WRONLY|os.O_EXCL|os.O_CREAT|os.O_NOFOLLOW,0o444),"wb") as f:
            os.fchmod(f.fileno(),0o444);f.write(content);f.flush();os.fsync(f.fileno())
    for d,_,_ in os.walk(candidate,topdown=False):
        Path(d).chmod(0o755);syncdir(Path(d))
    syncdir(backup);verify_release(new,candidate)
    return candidate
def stop_units():
    system("stop",READER);system("stop",WRITER)
    for unit in (READER,WRITER):
        require(system("show","--property=ActiveState","--value",unit).strip()==b"inactive","unit-not-stopped")
def start_units():
    system("start",WRITER);system("start",READER)
def switch(candidate,old,new):
    switched=False
    try:
        stop_units()
        verify_release(old)
        exchange(BASE,candidate);switched=True
        syncdir(BASE.parent);syncdir(candidate.parent)
        verify_release(new);start_units();wait_ready(new);other_health()
    except BaseException:
        # Never touch payment journals or permits. Durable attempt records
        # preserve no-replay semantics even if a request was in flight.
        stop_units()
        if switched:
            exchange(BASE,candidate);syncdir(BASE.parent);syncdir(candidate.parent)
        verify_release(old);start_units();wait_ready(old)
        print("FUNDRAISER_DATE_UPDATE_ROLLBACK — previous release restored; records retained",flush=True)
        raise
def main():
    require(os.geteuid()==0 and re.fullmatch(r"[1-9][0-9]*",os.environ.get("SUDO_UID","")) and len(sys.argv)==3 and sys.argv[1]=="--owner-approved-date-and-disclaimer-update","owner-sudo")
    uid=int(os.environ["SUDO_UID"]);src=Path(sys.argv[2]);require(src.is_absolute() and src.is_dir(),"source")
    os.umask(0o077)
    old=manifest(src/"old-manifest.json",uid,OLD);new=manifest(src/"tools/private-owner-web-stage-manifest.json",uid,NEW)
    require(set(old)==set(new) and {p for p in old if old[p]!=new[p]}==CHANGED,"exact-date-and-disclaimer-diff")
    verify_release(old);verify_units(old);verify_public(old);capabilities();other_health()
    candidate=stage(src,uid,old,new)
    print("PASS: exact candidate staged; no payment or configuration change",flush=True)
    switch(candidate,old,new)
    print("FUNDRAISER_DATE_AND_DISCLAIMER_UPDATE_PASS — 2105 ceiling; Fundraiser only; no Bitcoin sent by installer",flush=True)
if __name__=="__main__":
    try:main()
    except Stop as e:print("STOP: "+str(e),flush=True);sys.exit(1)
    except BaseException:print("STOP: update failed; check service and release before retrying",flush=True);sys.exit(1)
