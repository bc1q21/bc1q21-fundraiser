#!/usr/bin/env python3
"""7U: install exactly the reviewed V2 private files; never activate a unit,
issue approval, change Core configuration, restart a service or submit Bitcoin.
Linux atomic directory exchange; both complete releases retained until verified.
"""
import argparse
import ctypes
import fcntl
import hashlib
import json
import os
from pathlib import Path
import signal
import stat
import subprocess
import sys

BASE=Path("/opt/bc1q21-fundraiser")
PRIVATE=BASE/"private"
RELEASE=PRIVATE/"release"
BACKUP=PRIVATE/"release-v1-disabled"
CANDIDATE=BACKUP/"release"
SOURCE_COMMIT="cf935253bee10b30e39aef371fac379e9d25f37d"
V2_MANIFEST_SHA="242636b1514d65bb680b9e4de66e61f34b83e392b74f78cc5fd54411b632da68"
HASHES={
    "install-private-pilot-release.py":"96903885d3ffae0df6e9eafa56c5dc29d826c9eba37164296af7cf4e12947c4d",
    "run-private-reader-observation.py":"582452ad2b286d92552ea607072d3c317d100ee1053105a8e21f020f57a8cb39",
}
ENV={"PATH":"/usr/sbin:/usr/bin:/sbin:/bin","LANG":"C","LC_ALL":"C"}
MAX=131072
CHANGED={"server/mainnet-pilot-approval.mjs","server/private-mainnet-submission.mjs",
         "server/production-submission-regtest.mjs","server/restricted-core-rpc.mjs"}

class Guard(RuntimeError):pass

def require(ok,label):
    if not ok:raise Guard(label)

def digest(data):return hashlib.sha256(data).hexdigest()

def pinned(name,expected):
    # Execute/read only the exact bytes verified in memory, not a second
    # open of an owner-writable pathname. Nested helpers verify their pins.
    p=Path(__file__).with_name(name)
    with p.open("rb") as f:data=f.read(MAX+1)
    require(0<len(data)<=MAX and digest(data)==expected,"pinned-input")
    return data

def load(name):
    data=pinned(name,HASHES[name])
    p=Path(__file__).with_name(name)
    ns={"__name__":"pinned_"+name,"__file__":str(p)}
    exec(compile(data,str(p),"exec"),ns)
    return ns

def manifests(rel):
    v=json.loads(pinned("private-release-v2-manifest.json",V2_MANIFEST_SHA))
    old,new=rel["FILES"],v["files"]
    require(set(v)=={"version","baselineCommit","files"} and v["version"]==2
            and v["baselineCommit"]=="e01d7841ee71d9a32c148378f31cdd362cd9f444"
            and len(old)==len(new)==19 and set(old)==set(new)
            and {p for p in old if old[p]!=new[p]}==CHANGED
            and len({Path(p).name for p in new})==19,"release-manifest")
    return old,new

def inode(p):
    s=p.lstat()
    return (s.st_dev,s.st_ino)

def sync_dir(p):
    fd=os.open(p,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC)
    try:os.fsync(fd)
    finally:os.close(fd)

def check_dir(p,gid,mode=0o750):
    s=p.lstat()
    require(stat.S_ISDIR(s.st_mode) and s.st_uid==0 and s.st_gid==gid
            and stat.S_IMODE(s.st_mode)==mode and not os.listxattr(p,follow_symlinks=False)
            and not os.path.ismount(p),"release-directory")

def tree_dirs(root,files):
    dirs={root}
    for rel in files:
        p=(root/rel).parent
        while p!=root:
            dirs.add(p);p=p.parent
    return dirs

def verify_tree(root,files,gid):
    dirs=tree_dirs(root,files)
    for p in sorted(dirs,key=lambda a:(len(a.parts),str(a))):
        check_dir(p,gid)
        require(p.lstat().st_dev==root.lstat().st_dev,"release-device")
        expected={d for d in dirs if d.parent==p}
        expected.update(root/r for r in files if (root/r).parent==p)
        require(set(p.iterdir())==expected,"release-tree-set")
    for rel,sha in files.items():
        p=root/rel
        fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
        with os.fdopen(fd,"rb") as f:
            s=os.fstat(f.fileno())
            require(stat.S_ISREG(s.st_mode) and s.st_uid==0 and s.st_gid==gid
                    and s.st_nlink==1 and stat.S_IMODE(s.st_mode)==0o440
                    and s.st_dev==root.lstat().st_dev and not os.listxattr(f.fileno())
                    and 0<s.st_size<=MAX,"release-file-identity")
            data=f.read(MAX+1)
            require(len(data)==s.st_size and digest(data)==sha,"release-file-hash")

def verify_layout(old,new,gid,upgraded=False):
    check_dir(PRIVATE,gid)
    require(set(PRIVATE.iterdir())==({RELEASE,BACKUP} if upgraded else {RELEASE}),"private-layout")
    verify_tree(RELEASE,new if upgraded else old,gid)
    if upgraded:
        check_dir(BACKUP,0,0o700)
        require(set(BACKUP.iterdir())=={CANDIDATE},"disabled-backup-layout")
        verify_tree(CANDIDATE,old,gid)

def prepare(handoff,rel,new):
    uid=os.geteuid()
    require(uid>0 and handoff.name=="private-source-v2" and rel["private_dir"](handoff.parent,uid),"unprivileged-handoff")
    os.umask(0o077)
    handoff.mkdir(mode=0o700)
    for path,sha in new.items():
        dest=handoff/Path(path).name
        subprocess.run(["/usr/bin/curl","-q","--fail","--silent","--show-error","--proto","=https",
                        "--tlsv1.2","--max-time","30","--max-filesize",str(MAX),"--output",str(dest),
                        "https://raw.githubusercontent.com/bc1q21/bc1q21-fundraiser/"+SOURCE_COMMIT+"/"+path],
                       env=ENV,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,
                       check=True,timeout=35)
        data=dest.read_bytes()
        require(0<len(data)<=MAX and digest(data)==sha,"download-hash")
    print("PRIVATE_V2_SOURCE_VERIFIED",SOURCE_COMMIT,len(new),flush=True)

def check_handoff(handoff,uid,rel,new):
    require(handoff.name=="private-source-v2" and rel["private_dir"](handoff.parent,uid)
            and rel["private_dir"](handoff,uid) and {p.name for p in handoff.iterdir()}=={Path(p).name for p in new},
            "owner-handoff")

def atomic_exchange(a,b):
    # No non-atomic fallback. renameat2 is available on the reviewed Linux
    # host; an unsupported filesystem fails before either tree moves.
    fn=ctypes.CDLL(None,use_errno=True).renameat2
    fn.argtypes=(ctypes.c_int,ctypes.c_char_p,ctypes.c_int,ctypes.c_char_p,ctypes.c_uint)
    fn.restype=ctypes.c_int
    if fn(-100,os.fsencode(a),-100,os.fsencode(b),2)!=0:
        raise OSError(ctypes.get_errno(),"atomic exchange failed")

class Upgrade:
    def __init__(self,old,new,gid,stage):
        self.old,self.new,self.gid,self.stage=old,new,gid,stage
        self.dirs=[];self.files=[];self.old_inode=inode(RELEASE);self.new_inode=None
    def stage_files(self,handoff,uid):
        BACKUP.mkdir(mode=0o700);self.dirs.append(BACKUP)
        check_dir(BACKUP,0,0o700)
        for p in sorted(tree_dirs(CANDIDATE,self.new),key=lambda a:(len(a.parts),str(a))):
            p.mkdir(mode=0o700);self.dirs.append(p)
        self.new_inode=inode(CANDIDATE)
        for rel,sha in self.new.items():
            p=CANDIDATE/rel;self.files.append(p)
            self.stage["copy_verified"](handoff/Path(rel).name,p,uid,sha)
            os.chown(p,0,self.gid);p.chmod(0o440)
            fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW)
            try:os.fsync(fd)
            finally:os.close(fd)
        for p in reversed(self.dirs[1:]):
            os.chown(p,0,self.gid);p.chmod(0o750);sync_dir(p)
        sync_dir(BACKUP);sync_dir(PRIVATE)
        verify_tree(CANDIDATE,self.new,self.gid)
    def is_original(self):
        return inode(RELEASE)==self.old_inode
    def exchange(self):
        require(inode(RELEASE)==self.old_inode and inode(CANDIDATE)==self.new_inode,"exchange-identity")
        require(RELEASE.lstat().st_dev==CANDIDATE.lstat().st_dev,"same-filesystem")
        atomic_exchange(RELEASE,CANDIDATE)
        sync_dir(BACKUP);sync_dir(PRIVATE)
        require(inode(RELEASE)==self.new_inode and inode(CANDIDATE)==self.old_inode,"exchange-result")
    def rollback(self,safety):
        # Inspect actual inode pair: a signal/fsync failure after the atomic
        # syscall cannot fool an in-memory 'swapped' flag. Never overwrite
        # unknown state or switch trees if permissions/units are present.
        safety()
        if not self.is_original():
            require(self.new_inode is not None and inode(RELEASE)==self.new_inode
                    and inode(CANDIDATE)==self.old_inode,"rollback-identity")
            verify_tree(RELEASE,self.new,self.gid);verify_tree(CANDIDATE,self.old,self.gid)
            atomic_exchange(RELEASE,CANDIDATE);sync_dir(BACKUP);sync_dir(PRIVATE)
        require(self.is_original(),"rollback-original")
        verify_tree(RELEASE,self.old,self.gid)
        if self.new_inode is not None:
            require(inode(CANDIDATE)==self.new_inode,"rollback-candidate-identity")
        # Only recorded paths under the inactive root-only directory.
        for p in reversed(self.files):p.unlink(missing_ok=True)
        for p in reversed(self.dirs):p.rmdir()
        sync_dir(PRIVATE)
        verify_layout(self.old,self.new,self.gid)

def safety(rel,obs,monitor,sub,reader,prep,runtime,uid):
    rel["no_unit"](runtime);sub["no_private_activation"](reader,prep)
    require(obs["unit_absent"]() and monitor["unit_absent"](),"unit-path-or-dropin")
    require(not any(os.path.lexists(p) for p in ("/run/bc1q21-fundraiser-stage",
            "/run/credentials/bc1q21-fundraiser-private.service","/run/credentials/bc1q21-fundraiser-stage.service")),"runtime-state")
    require(all(runtime["run"]("systemctl","show","-p","NeedDaemonReload","--value",u)=="no"
                for u in ("bitcoind.service","bc1q21.service","nginx.service")),"manager-reload-required")
    jobs=runtime["run"]("systemctl","list-jobs","--no-legend","--no-pager")
    require(not any(u in jobs for u in ("bc1q21-fundraiser-private.service","bc1q21-fundraiser-stage.service")),"private-job")
    for p in Path("/proc").glob("[0-9]*/status"):
        try:lines=p.read_text().splitlines()
        except (FileNotFoundError,ProcessLookupError):continue
        uids=[s for s in lines if s.startswith("Uid:")]
        require(len(uids)==1 and uid not in map(int,uids[0].split()[1:]),"private-account-process")

def staged_syntax(stage,new):
    # The staged tree is beneath a root-only wrapper; parse each checked
    # byte sequence on stdin as the locked service account before exchange.
    # No imports or application execution.
    for p,sha in new.items():
        if p.endswith(".mjs"):
            data=(CANDIDATE/p).read_bytes()
            require(0<len(data)<=MAX and digest(data)==sha,"staged-syntax-hash")
            subprocess.run(["/usr/sbin/runuser","-u","bc1q21-fundraiser","--","/usr/bin/env","-i",
                            "PATH=/usr/bin:/bin","LANG=C",str(stage["NODE"]),"--input-type=module","--check"],
                           input=data,cwd="/",env=ENV,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,
                           check=True,timeout=15)

def syntax(stage,runtime,new):
    for p in new:
        if p.endswith(".mjs"):
            runtime["run"]("/usr/sbin/runuser","-u","bc1q21-fundraiser","--","/usr/bin/env","-i",
                           "PATH=/usr/bin:/bin","LANG=C",str(stage["NODE"]),"--check",str(RELEASE/p),timeout=15)

def install(handoff,owner,rel,old,new,verify_only=False):
    obs=load("run-private-reader-observation.py")
    sub=obs["load"]("install-core-submitter.py")
    monitor=obs["load"]("run-private-stage.py")
    stage=rel["load_stage"]();runtime=stage["pinned_runtime"]()
    reader,prep=sub["load_reader"]()
    runtime["check_fixed_tools"]()
    uid,gid=runtime["check_identity"]()
    def quiet():safety(rel,obs,monitor,sub,reader,prep,runtime,uid)
    def baseline(upgraded):
        quiet()
        require(runtime["check_identity"]()==(uid,gid),"identity-changed")
        require(rel["host_baseline"](stage,runtime,runtime["preflight_inventory"]()),"host-health")
        rel["verify_existing"](stage,runtime,gid,True)
        verify_layout(old,new,gid,upgraded)
        # Reconstruct exact two-role Core configuration and check permitted
        # read-only/denied RPC plus Retail/Professional. No secrets printed.
        obs["verify_post_submitter"](sub,reader,prep)
        quiet()
    check_dir(PRIVATE,gid)
    fd=os.open(PRIVATE,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        if verify_only:
            baseline(True);syntax(stage,runtime,new);baseline(True)
            print("PRIVATE_V2_VERIFIED_DISABLED_V1_BACKUP_NO_ACTIVATION",flush=True)
            return
        check_handoff(handoff,owner,rel,new)
        baseline(False)
        print("PRIVATE_V1_HASH_MODE_CORE_RETAIL_PROFESSIONAL_BASELINE_PASS",flush=True)
        tx=Upgrade(old,new,gid,stage)
        try:
            tx.stage_files(handoff,owner)
            staged_syntax(stage,new)
            quiet()
            verify_tree(RELEASE,old,gid);verify_tree(CANDIDATE,new,gid)
            check_dir(BACKUP,0,0o700)
            require(set(PRIVATE.iterdir())=={RELEASE,BACKUP} and set(BACKUP.iterdir())=={CANDIDATE},"pre-exchange-layout")
            tx.exchange()
            syntax(stage,runtime,new)
            baseline(True)
        except (Exception,KeyboardInterrupt):
            print("PRIVATE_V2_UPGRADE_FAILED_CONDITIONAL_ROLLBACK",flush=True)
            try:
                # Block ordinary termination signals while performing the
                # compensating exchange. SIGKILL/power loss cannot be caught.
                prior=signal.pthread_sigmask(signal.SIG_BLOCK,{signal.SIGINT,signal.SIGTERM,signal.SIGHUP})
                try:tx.rollback(quiet);baseline(False)
                finally:signal.pthread_sigmask(signal.SIG_SETMASK,prior)
                print("PRIVATE_V1_RESTORED_CORE_RETAIL_PROFESSIONAL_PASS",flush=True)
            except (Exception,KeyboardInterrupt):
                print("PRIVATE_UPGRADE_MANUAL_REVIEW_REQUIRED_DO_NOT_ACTIVATE",flush=True)
            raise Guard("upgrade-not-completed")
        print("PRIVATE_V2_19_FILES_HASH_MODE_SYNTAX_PASS_V1_ROOT_ONLY_BACKUP",flush=True)
        print("CORE_RETAIL_PROFESSIONAL_ROLE_POSTCHECK_PASS",flush=True)
        print("NO_UNIT_PERMISSION_CREDENTIAL_CONFIG_RESTART_OR_TRANSACTION_ACTIVATION",flush=True)
    finally:os.close(fd)

def interrupted(*_):raise KeyboardInterrupt

def main():
    p=argparse.ArgumentParser(allow_abbrev=False)
    modes=p.add_mutually_exclusive_group(required=True)
    modes.add_argument("--prepare-source-only",action="store_true")
    modes.add_argument("--owner-approved-private-v2-upgrade",action="store_true")
    modes.add_argument("--owner-approved-verify-v2-only",action="store_true")
    p.add_argument("--handoff",type=Path)
    a=p.parse_args()
    os.umask(0o077)
    if a.prepare_source_only:
        require(os.geteuid()>0 and a.handoff is not None,"unprivileged-preparation")
        rel=load("install-private-pilot-release.py");_,new=manifests(rel)
        prepare(a.handoff,rel,new)
    else:
        owner=int(os.environ.get("SUDO_UID","0"))
        require(os.geteuid()==0 and owner>0 and ((a.handoff is None)==a.owner_approved_verify_v2_only),"owner-approved-sudo")
        os.environ.clear();os.environ.update(ENV)
        for sig in (signal.SIGTERM,signal.SIGHUP):signal.signal(sig,interrupted)
        rel=load("install-private-pilot-release.py");old,new=manifests(rel)
        install(a.handoff,owner,rel,old,new,a.owner_approved_verify_v2_only)

if __name__=="__main__":
    try:main()
    except Guard as e:raise SystemExit("PRIVATE V2 UPGRADE STOPPED: "+str(e))
    except (Exception,KeyboardInterrupt):raise SystemExit("PRIVATE V2 UPGRADE STOPPED — owner review required; do not activate")
