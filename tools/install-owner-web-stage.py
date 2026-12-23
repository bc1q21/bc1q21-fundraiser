#!/usr/bin/env python3
"""Owner-only stage of pinned executable/source bytes. NO services/edge/credentials."""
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

BASE=Path("/opt/bc1q21-fundraiser-web")
OLD_NODE=Path("/opt/bc1q21-fundraiser/runtime/bin/node")
NODE_SHA="33a44002e9325102d5c6b62ded489d780fa5de598991538bc3c83187718ce48f"
MANIFEST_SHA="467172f402d79d3e413f16ec15aceb64fa2f621573f7fd7b914c9395c615b4e3"
ENV={"PATH":"/usr/sbin:/usr/bin:/sbin:/bin","LANG":"C","LC_ALL":"C"}
ID=re.compile(r"[0-9a-f]{64}")
class Stop(Exception):pass
def require(ok,label):
    if not ok:raise Stop(label)

def read_manifest(raw):
    require(len(raw)<32768 and hashlib.sha256(raw).hexdigest()==MANIFEST_SHA,"manifest-digest")
    obj=json.loads(raw)
    require(type(obj) is dict and set(obj)=={"schema","purpose","files"} and obj["schema"]==1 and obj["purpose"]=="private-owner-web-stage-only","manifest-schema")
    files=obj["files"]
    require(type(files) is dict and 1<=len(files)<=100,"manifest-files")
    for name,h in files.items():
        require(type(name) is str and re.fullmatch(r"[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*",name)
                and all(x not in (".","..") for x in name.split("/")) and type(h) is str and ID.fullmatch(h),"manifest-entry")
    return files

def copy_verified(source,target,uid,expected,limit,mode,*,runtime=False):
    fd=os.open(source,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
    with os.fdopen(fd,"rb") as f:
        a=os.fstat(f.fileno())
        require(stat.S_ISREG(a.st_mode) and a.st_uid==uid and a.st_nlink==1 and 0<a.st_size<=limit
                and (stat.S_IMODE(a.st_mode)==0o550 if runtime else stat.S_IMODE(a.st_mode)==0o600),"handoff-file")
        h=hashlib.sha256();total=0
        with target.open("xb") as out:
            while chunk:=f.read(1024*1024):
                total+=len(chunk);require(total<=limit,"copy-size");h.update(chunk);out.write(chunk)
            b=os.fstat(f.fileno())
            require(total==a.st_size and h.hexdigest()==expected and
                    (a.st_dev,a.st_ino,a.st_size,a.st_mtime_ns,a.st_ctime_ns)==(b.st_dev,b.st_ino,b.st_size,b.st_mtime_ns,b.st_ctime_ns),"copy-digest")
            os.fchmod(out.fileno(),mode);out.flush();os.fsync(out.fileno())

def fsync_dir(p):
    fd=os.open(p,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:os.fsync(fd)
    finally:os.close(fd)

def stage(source,base,old_node,uid,files):
    require(not os.path.lexists(base),"stage-already-exists")
    parent=base.parent.stat()
    require(stat.S_ISDIR(parent.st_mode) and parent.st_uid==os.geteuid() and not parent.st_mode&0o022,"stage-parent")
    tmp=Path(tempfile.mkdtemp(prefix=".fundraiser-web-stage-",dir=base.parent))
    published=False
    try:
        rel=tmp/"release";rel.mkdir(mode=0o700)
        runtime=tmp/"runtime"/"bin";runtime.mkdir(parents=True,mode=0o700)
        for name,h in files.items():
            dest=rel/name;dest.parent.mkdir(parents=True,exist_ok=True)
            copy_verified(source/name,dest,uid,h,2**20,0o444)
        copy_verified(old_node,runtime/"node",os.geteuid(),NODE_SHA,200*2**20,0o555,runtime=True)
        for directory,_,_ in os.walk(tmp,topdown=False):
            p=Path(directory);p.chmod(0o755);fsync_dir(p)
        require(not os.path.lexists(base),"stage-collision")
        tmp.rename(base);published=True;fsync_dir(base.parent)
    finally:
        if not published:shutil.rmtree(tmp)

def main():
    require(os.geteuid()==0 and re.fullmatch(r"[1-9][0-9]*",os.environ.get("SUDO_UID","")) and len(sys.argv)==3
            and sys.argv[1]=="--owner-approved-stage-only","explicit-owner-sudo")
    uid=int(os.environ["SUDO_UID"]);os.umask(0o077)
    src=Path(sys.argv[2])
    require(src.is_absolute() and src.is_dir(),"handoff-directory")
    manifest=src/"tools/private-owner-web-stage-manifest.json"
    with os.fdopen(os.open(manifest,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),"rb") as f:
        s=os.fstat(f.fileno());require(stat.S_ISREG(s.st_mode) and s.st_uid==uid and s.st_nlink==1 and stat.S_IMODE(s.st_mode)==0o600 and 0<s.st_size<32768,"manifest-file")
        raw=f.read(32768)
    files=read_manifest(raw)
    # Previous runtime must still be immutable and be the exact verified binary.
    for p in (OLD_NODE.parent,OLD_NODE.parent.parent,OLD_NODE.parent.parent.parent):
        s=p.lstat();require(stat.S_ISDIR(s.st_mode) and s.st_uid==0 and stat.S_IMODE(s.st_mode)==0o750,"prior-runtime-tree")
    for p in (Path("/etc/bc1q21-fundraiser-web"),Path("/var/lib/bc1q21-fundraiser-web-write"),Path("/var/lib/bc1q21-fundraiser-web-reconciled"),
              Path("/run/bc1q21-fundraiser-web-control"),Path("/run/bc1q21-fundraiser-web-write-control")):
        require(not os.path.lexists(p),"private-web-namespace")
    for u in ("bc1q21-fundraiser-web-reader.service","bc1q21-fundraiser-web-writer.service"):
        r=subprocess.run(["/usr/bin/systemctl","show","--property=LoadState","--value",u],env=ENV,capture_output=True,text=True,timeout=10,check=True)
        require(r.stdout.strip()=="not-found","private-web-unit")
    stage(src,BASE,OLD_NODE,uid,files)
    print("PRIVATE_OWNER_WEB_STAGE_PASS — immutable files only; no accounts, credentials, services, DNS, proxy or spend")

if __name__=="__main__":
    try:main()
    except Stop as e:raise SystemExit("PRIVATE_OWNER_WEB_STAGE_STOP: "+str(e))
    except (Exception,KeyboardInterrupt):raise SystemExit("PRIVATE_OWNER_WEB_STAGE_STOP — no activation or spend")
