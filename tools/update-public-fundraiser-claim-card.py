#!/usr/bin/env python3
"""Owner-operated static Fundraiser private claim-card update. No service or payment changes."""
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

OLD="d330ea59c101123588f8dd4e2295ff953b1475b68bc22288fc2fe42a3eac82a2"
NEW="1e6a0da77b54502077723342538ac79d1c9405f72fe69d9521e5a542692abff3"
BASE=Path("/opt/bc1q21-fundraiser-web/release")
CHANGED={"web/owner-web-materials.mjs","web/owner-web-payment-ui.mjs","web/owner-web-payment.html","web/public-fundraiser.html"}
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
def verify_release(files):
    directory(BASE);actual=set()
    for d,dirs,names in os.walk(BASE,followlinks=False):
        directory(Path(d))
        for x in dirs:directory(Path(d)/x)
        for x in names:actual.add((Path(d)/x).relative_to(BASE).as_posix())
    require(actual==set(files),"release-file-set")
    for p,h in files.items():read(BASE/p,0,0o444,h)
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
    for url,name in [("/web/index.html","web/public-fundraiser.html"),("/web/fundraiser.css","web/fundraiser.css"),("/web/owner-web-payment-ui.mjs","web/owner-web-payment-ui.mjs"),("/web/materials.mjs","web/materials.mjs"),("/web/owner-web-materials.mjs","web/owner-web-materials.mjs")]:
        require(digest(https(url))==files[name],"public-byte-check")
def main():
    require(os.geteuid()==0 and re.fullmatch(r"[1-9][0-9]*",os.environ.get("SUDO_UID","")) and len(sys.argv)==3 and sys.argv[1]=="--owner-approved-claim-card-update","owner-sudo")
    uid=int(os.environ["SUDO_UID"]);src=Path(sys.argv[2]);require(src.is_absolute() and src.is_dir(),"source")
    os.umask(0o077)
    old=manifest(src/"old-manifest.json",uid,OLD);new=manifest(src/"tools/private-owner-web-stage-manifest.json",uid,NEW)
    require(set(old)==set(new) and {p for p in old if old[p]!=new[p]}==CHANGED,"static-only-diff")
    verify_release(old);verify_public(old)
    candidate=Path(tempfile.mkdtemp(prefix="bc1q21-fundraiser-claim-card-backup-",dir=BASE.parent.parent))
    staged=candidate/"web";staged.mkdir(mode=0o755);staged.chmod(0o755)
    switched=False
    try:
        for p,h in new.items():
            if not p.startswith("web/"):continue
            tail=Path(p).relative_to("web");require(len(tail.parts)==1,"web-path")
            content=read(src/p,uid,0o600,h) if p in CHANGED else read(BASE/p,0,0o444,h)
            out=staged/tail
            with os.fdopen(os.open(out,os.O_WRONLY|os.O_EXCL|os.O_CREAT|os.O_NOFOLLOW,0o444),"wb") as f:
                os.fchmod(f.fileno(),0o444);f.write(content);f.flush();os.fsync(f.fileno())
        syncdir(staged);syncdir(candidate)
        verify_release(old)
        exchange(BASE/"web",staged);switched=True
        syncdir(BASE);syncdir(candidate)
        verify_release(new);verify_public(new)
        print("FUNDRAISER_CLAIM_CARD_UPDATE_PASS — public static files only; no payment, service restart, or routing change",flush=True)
    except BaseException:
        if switched:
            exchange(BASE/"web",staged);syncdir(BASE);syncdir(candidate)
            verify_release(old);verify_public(old)
        print("FUNDRAISER_CLAIM_CARD_UPDATE_STOP — previous web files preserved or restored",flush=True)
        raise
    finally:
        # Retain the previous exact web directory on success or the candidate
        # after rollback. There are no keys, personal details, or journals here.
        pass
if __name__=="__main__":
    try:main()
    except Stop as e:print("STOP: "+str(e),flush=True);sys.exit(1)
    except BaseException:print("STOP: static update failed; verify before retrying",flush=True);sys.exit(1)
