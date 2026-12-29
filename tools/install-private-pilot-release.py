#!/usr/bin/env python3
"""Prepare/install exact immutable private release bytes only. No activation,
credential change, Core restart, systemd unit install or public route."""
import argparse
import hashlib
import json
import os
import re
import stat
import subprocess
from pathlib import Path
import sys
STAGE_HELPER_SHA="5dd2513cbe7f8314b1d9f3c639c79af73b2ac369dca0e8fde88b0aa513ddccce"
BASE=Path("/opt/bc1q21-fundraiser")
PRIVATE=BASE/"private"
RELEASE=PRIVATE/"release"
ACCOUNT="bc1q21-fundraiser"
ENV={"PATH":"/usr/sbin:/usr/bin:/sbin:/bin","LANG":"C","LC_ALL":"C"}
MAX=128*1024
FILES = {
    "infrastructure/production-candidate/bc1q21-fundraiser-private-pilot.service.review": "063a1841dd09d2105d42b94b53bfa7aeef9bebc4a1eec4901b5a3d2ffcd580a8",
    "infrastructure/production-candidate/bc1q21-fundraiser-private-reader.service.review": "6b83c65395ace76c12fa3743e1c7e566404a7fa18f4b0c3394796e414437a1a2",
    "server/corroborated-discovery.mjs": "da58b5250655b377df2bdc5557fbff388a5640f2c27e8fe4b2619b50b653e031",
    "server/indexed-discovery.mjs": "80e3482f0186962068337adb99c89ff3bffe69385ae6d6142879bf2727dd6f0a",
    "server/mainnet-pilot-approval.mjs": "9ba7989e35f78f38ed27a2195fa9822815e8ef7a9bcb6940daa347dc981aba23",
    "server/mainnet-readonly-candidate.mjs": "e4292854135bb5f0d08101f3461e2a9f464683d4e40c68d8ffa0371144f68dad",
    "server/mempool-index.mjs": "d98a89c86543e266f960861b75289a2f98e046055f404b67da7aaa74d9a66696",
    "server/private-mainnet-reader.mjs": "d30247bd9847666738080f93e1c02403784410ffcf618ca3682a10417dc68696",
    "server/private-mainnet-submission.mjs": "87fce2f666715ea2ee69534a84ec120b70cf802bca9d4b2ecf56d5365ca94bd8",
    "server/private-pilot-transport.mjs": "5688aa03ca518d61979c630856727d18932fa0b0fd66fcd8be17f2b3cd645833",
    "server/production-candidate-regtest.mjs": "64327c3ef99d8b4467c8857fbe9782036f55f6da898b3b34d4abc3c703317206",
    "server/production-submission-regtest.mjs": "75b8d09dcc71af924ace1ac0588f40c68977acd479145f0692947965c01c809f",
    "server/public-request.mjs": "31e914b8105cfde731e6584cbef3cbbf364528a6ed11e82da43264eea5a5da31",
    "server/regtest-rpc.mjs": "86e9a6195636da948b2f14e5c628bf57197fa6693ccbb045c213ea51522a3fcb",
    "server/restricted-core-rpc.mjs": "f15099b4152e1dde08e19ac8a54e872bae6632de0fdd182ff7eba3455c3ba133",
    "server/submission-interlock.mjs": "5d05a397c63cadb846784247db4abffcfafeb01447b0e35d6001080d714154a5",
    "server/systemd-reader-credential.mjs": "1f0e5e5e2c6c1c43ac6822b6d8c2864764eaf9ebbd0e656c2aadbacb85474fb9",
    "src/core-discovery.mjs": "132518ace3fa18b849b86c926226e6cc5249e42a35016efa8bfc55a112a8333d",
    "tools/run-private-pilot.mjs": "36dfa68b6f2037bc1dd4d2ae44620f614a77e9b2c61e1b3c27cdcffbfe453296",
}

class Guard(RuntimeError):
    pass

def require(ok,label):
    if not ok:raise Guard(label)

def load_stage():
    p=Path(__file__).with_name("install-stage-release.py")
    data=p.read_bytes()
    require(hashlib.sha256(data).hexdigest()==STAGE_HELPER_SHA,"stage-helper-hash")
    module={"__name__":"pinned_stage","__file__":str(p)}
    exec(compile(data,str(p),"exec"),module)
    return module

def private_dir(path,uid):
    st=path.lstat()
    return path.is_absolute() and path.resolve()==path and stat.S_ISDIR(st.st_mode) and st.st_uid==uid and stat.S_IMODE(st.st_mode)==0o700

def verify_handoff(handoff,uid,stage):
    require(handoff.name=="private-source" and private_dir(handoff.parent,uid) and private_dir(handoff,uid),"handoff-path")
    require(len({Path(p).name for p in FILES})==len(FILES) and {p.name for p in handoff.iterdir()}=={Path(p).name for p in FILES},"handoff-file-set")

def prepare(handoff,commit):
    uid=os.geteuid()
    require(uid!=0 and handoff.name=="private-source" and private_dir(handoff.parent,uid)
            and re.fullmatch("[0-9a-f]{40}",commit),"prepare-input")
    os.umask(0o077)
    handoff.mkdir(mode=0o700)
    for relative,expected in FILES.items():
        dest=handoff/Path(relative).name
        subprocess.run(["/usr/bin/curl","-q","--fail","--silent","--show-error","--proto","=https",
                        "--tlsv1.2","--max-time","30","--max-filesize",str(MAX),"--output",str(dest),
                        "https://raw.githubusercontent.com/bc1q21/bc1q21-fundraiser/"+commit+"/"+relative],
                       env=ENV,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=35,check=True)
        data=dest.read_bytes()
        require(0<len(data)<=MAX and hashlib.sha256(data).hexdigest()==expected,"source-hash")
    print("PRIVATE_RELEASE_SOURCE_VERIFIED",commit,len(FILES),flush=True)

def dirs():
    result={PRIVATE,RELEASE}
    for p in FILES:
        parent=(RELEASE/p).parent
        while parent!=RELEASE:
            result.add(parent);parent=parent.parent
    return result

def verify_tree(gid,stage):
    for path in dirs():
        stage["check_dir"](path,gid)
        expected={p for p in dirs() if p.parent==path}
        expected.update(RELEASE/p for p in FILES if (RELEASE/p).parent==path)
        require(set(path.iterdir())==expected,"private-tree")
    for p,expected in FILES.items():
        target=RELEASE/p
        st=target.lstat()
        require(stat.S_ISREG(st.st_mode) and st.st_uid==0 and st.st_gid==gid and st.st_nlink==1
                and stat.S_IMODE(st.st_mode)==0o440 and 0<st.st_size<=MAX and stage["digest"](target)==expected,"private-file")

def verify_existing(stage,runtime,gid,installed):
    # 7H release and binary remain byte-for-byte verified. Only the new
    # private namespace is permitted; old tools retain their strict inputs.
    stage["check_release"](gid)
    if not installed:
        stage["check_runtime_tree"](runtime,gid,True)
    else:
        require(set(BASE.iterdir())=={stage["RUNTIME"],stage["STAGE"],PRIVATE},"base-tree")
        for path in (BASE,stage["RUNTIME"],stage["NODE"].parent):
            stage["check_dir"](path,gid)
        node=stage["NODE"];st=node.lstat()
        require(stat.S_ISREG(st.st_mode) and st.st_uid==0 and st.st_gid==gid and st.st_nlink==1
                and stat.S_IMODE(st.st_mode)==0o550 and stage["digest"](node)==runtime["BINARY_SHA256"]
                and set(stage["RUNTIME"].iterdir())=={node.parent} and set(node.parent.iterdir())=={node},"runtime-tree")

def host_baseline(stage,runtime,result):
    # 7I created the root-only credential directory after 7H. Preserve
    # every other original runtime preflight requirement and explicitly
    # reconcile this expected additional path, never drop arbitrary paths.
    root=Path("/etc/bc1q21-fundraiser")
    if result.get("colliding_paths")!=[str(BASE),str(root)]:return False
    st=root.lstat()
    if not (stat.S_ISDIR(st.st_mode) and st.st_uid==st.st_gid==0
            and stat.S_IMODE(st.st_mode)==0o700 and not os.listxattr(root,follow_symlinks=False)):return False
    return stage["stage_baseline"](runtime,{**result,"colliding_paths":[str(BASE)]})

def no_unit(runtime):
    for unit in ("bc1q21-fundraiser-private.service","bc1q21-fundraiser-stage.service"):
        require(runtime["run"]("systemctl","show","--property=LoadState","--value",unit)=="not-found","unit-present")
    require(not any(os.path.lexists(p) for p in (
        "/run/bc1q21-fundraiser-private","/run/bc1q21-fundraiser-private-control",
        "/var/lib/bc1q21-fundraiser-private","/etc/bc1q21-fundraiser/pilot-approval")),"private-state-present")

class ReleaseInstall:
    def __init__(self):self.created_dirs=[];self.created_files=[]
    def install(self,handoff,uid,gid,stage,runtime):
        for p in sorted(dirs(),key=lambda p:(len(p.parts),str(p))):
            p.mkdir(mode=0o700);self.created_dirs.append(p)
        for p,expected in FILES.items():
            target=RELEASE/p
            self.created_files.append(target)
            stage["copy_verified"](handoff/Path(p).name,target,uid,expected)
            os.chown(target,0,gid);target.chmod(0o440)
        for p in reversed(self.created_dirs):
            os.chown(p,0,gid);p.chmod(0o750)
        verify_tree(gid,stage)
        verify_existing(stage,runtime,gid,True)
        for p in FILES:
            if p.endswith(".mjs"):
                runtime["run"]("/usr/sbin/runuser","-u",ACCOUNT,"--","/usr/bin/env","-i",
                               "PATH=/usr/bin:/bin","LANG=C",str(stage["NODE"]),"--check",str(RELEASE/p),timeout=15)
        verify_tree(gid,stage)
    def rollback(self):
        # Only paths created by this attempt, never recursive deletion.
        clean=True
        for p in reversed(self.created_files):
            try:p.unlink(missing_ok=True)
            except OSError:clean=False
        for p in reversed(self.created_dirs):
            try:p.rmdir()
            except OSError:clean=False
        return clean

def install(handoff):
    uid=int(os.environ.get("SUDO_UID","0"))
    require(os.geteuid()==0 and uid>0,"owner-sudo")
    os.umask(0o077)
    os.environ.clear();os.environ.update(ENV)
    stage=load_stage();verify_handoff(handoff,uid,stage)
    runtime=stage["pinned_runtime"]();runtime["check_fixed_tools"]()
    require(host_baseline(stage,runtime,runtime["preflight_inventory"]()),"host-baseline")
    no_unit(runtime)
    service_uid,gid=runtime["check_identity"]()
    verify_existing(stage,runtime,gid,False)
    require(runtime["run"]("/usr/sbin/runuser","-u",ACCOUNT,"--","/usr/bin/env","-i","PATH=/usr/bin:/bin","LANG=C",
                           str(stage["NODE"]),"--version",timeout=15)==runtime["VERSION"],"runtime-version")
    tx=ReleaseInstall()
    try:
        tx.install(handoff,uid,gid,stage,runtime)
        require(runtime["check_identity"]()==(service_uid,gid),"identity-changed")
        require(host_baseline(stage,runtime,runtime["preflight_inventory"]()),"postcheck")
        no_unit(runtime);verify_existing(stage,runtime,gid,True);verify_tree(gid,stage)
    except (Exception,KeyboardInterrupt):
        print("PRIVATE_RELEASE_INSTALL_FAILED","ROLLBACK_COMPLETED" if tx.rollback() else "MANUAL_REVIEW_REQUIRED",flush=True)
        raise Guard("installation-not-completed")
    print("PRIVATE_RELEASE_HASH_MODE_SYNTAX_EXISTING_PRODUCTS_PASS",len(FILES),flush=True)
    print("NO_UNIT_CREDENTIAL_CONFIG_OR_APPLICATION_ACTIVATION",flush=True)

def main():
    parser=argparse.ArgumentParser(allow_abbrev=False)
    actions=parser.add_mutually_exclusive_group(required=True)
    actions.add_argument("--prepare-source-only",action="store_true")
    actions.add_argument("--owner-approved-private-files-only",action="store_true")
    parser.add_argument("--handoff",type=Path,required=True)
    parser.add_argument("--source-commit")
    args=parser.parse_args()
    if args.prepare_source_only:
        require(args.source_commit is not None,"source-commit-required")
        prepare(args.handoff,args.source_commit)
    else:
        require(args.source_commit is None,"unexpected-source-commit")
        install(args.handoff)
if __name__=="__main__":
    try:main()
    except Guard as e:raise SystemExit("PRIVATE RELEASE STOPPED: "+str(e))
    except (Exception,KeyboardInterrupt):raise SystemExit("PRIVATE RELEASE STOPPED — owner review required; no raw diagnostics")
