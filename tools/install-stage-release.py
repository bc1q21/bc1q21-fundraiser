#!/usr/bin/env python3
"""7H: download then install only the fixed, immutable read-only stage files.

No app execution (Node --check only), unit, credential, RPC change, restart,
network listener, or production deployment. Root entry requires owner approval.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess
import sys

SOURCE_COMMIT = "327f1c7ba4589246c4a4de9d26f61c15fd24a96a"
RAW = "https://raw.githubusercontent.com/bc1q21/bc1q21-fundraiser/" + SOURCE_COMMIT + "/"
FILES = {
    "tools/run-fixed-mainnet-stage.mjs": "9c0d046f494004bc63a97c572e837edfffedf6c0fc80ef32ca284c7ead1318e4",
    "server/fixed-stage-probe.mjs": "e36e62cb3285933f2c84e1b6de6a56e21afdbffc2cf969b9d3e8c1b3b4773cbc",
    "tools/public-mainnet-fixture.mjs": "a288fe38f99b06241f5089e6f813961213c2176025951df107be4b7142872b56",
    "server/restricted-core-rpc.mjs": "d18398ee14ab1853d5a0278f6f5918cbe6c38d03751f70cb573871ef07338bfb",
    "server/regtest-rpc.mjs": "86e9a6195636da948b2f14e5c628bf57197fa6693ccbb045c213ea51522a3fcb",
    "server/mainnet-readonly-candidate.mjs": "e4292854135bb5f0d08101f3461e2a9f464683d4e40c68d8ffa0371144f68dad",
    "server/public-request.mjs": "31e914b8105cfde731e6584cbef3cbbf364528a6ed11e82da43264eea5a5da31",
    "server/corroborated-discovery.mjs": "da58b5250655b377df2bdc5557fbff388a5640f2c27e8fe4b2619b50b653e031",
    "server/indexed-discovery.mjs": "80e3482f0186962068337adb99c89ff3bffe69385ae6d6142879bf2727dd6f0a",
    "server/mempool-index.mjs": "d98a89c86543e266f960861b75289a2f98e046055f404b67da7aaa74d9a66696",
    "infrastructure/production-candidate/bc1q21-fundraiser-stage.service.review": "3a65a1539d3d6f11acbda8136fef80cad1dd832f9c3f3e81cad758f3d78e7e7d",
}
RUNTIME_HELPER_SHA = "054b1edce0e2b826bd9eead6ac3fa89b72786da3eaca5ddad694c129255e28a5"
BASE = Path("/opt/bc1q21-fundraiser")
RUNTIME = BASE / "runtime"
NODE = RUNTIME / "bin/node"
STAGE = BASE / "stage"
RELEASE = STAGE / "release"
ACCOUNT = "bc1q21-fundraiser"
ENV = {"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LANG": "C", "LC_ALL": "C"}
MAX_FILE = 128 * 1024

class GuardError(RuntimeError):
    pass

def require(value, label):
    if not value:
        raise GuardError(label)

def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def flat_name(relative):
    return Path(relative).name  # manifest names must be unique

def private_dir(directory, uid):
    st = directory.lstat()
    return (directory.is_absolute() and directory.resolve() == directory
            and stat.S_ISDIR(st.st_mode) and st.st_uid == uid
            and stat.S_IMODE(st.st_mode) == 0o700)

def prepare(handoff):
    uid = os.geteuid()
    require(uid != 0 and handoff.name == "stage-source" and private_dir(handoff.parent, uid), "private-unprivileged-preparation")
    require(len({flat_name(f) for f in FILES}) == len(FILES), "manifest-name-collision")
    os.umask(0o077)
    handoff.mkdir(mode=0o700)  # no reuse or overwrite
    for relative, expected in FILES.items():
        target = handoff / flat_name(relative)
        subprocess.run(["/usr/bin/curl", "-q", "--fail", "--silent", "--show-error",
                        "--proto", "=https", "--tlsv1.2", "--max-time", "30",
                        "--max-filesize", str(MAX_FILE), "--output", str(target),
                        RAW + relative], check=True, env=ENV, stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, timeout=35)
        require(0 < target.stat().st_size <= MAX_FILE and digest(target) == expected, "download-hash")
    print("STAGE_SOURCE_VERIFIED", SOURCE_COMMIT, len(FILES), flush=True)

def verify_handoff(handoff, uid):
    require(handoff.name == "stage-source" and private_dir(handoff.parent, uid)
            and private_dir(handoff, uid), "private-handoff")
    require({p.name for p in handoff.iterdir()} == {flat_name(f) for f in FILES}, "handoff-file-set")

def copy_verified(source, target, uid, expected):
    # Never execute source from an owner-writable directory. Hash only the
    # exact bounded bytes copied; destination is exclusive in a fresh root tree.
    fd = os.open(source, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
    with os.fdopen(fd, "rb") as f:
        st = os.fstat(f.fileno())
        require(stat.S_ISREG(st.st_mode) and st.st_uid == uid and st.st_nlink == 1
                and stat.S_IMODE(st.st_mode) == 0o600 and 0 < st.st_size <= MAX_FILE, "source-file")
        data = f.read(MAX_FILE + 1)
        require(len(data) == st.st_size and len(data) <= MAX_FILE
                and hashlib.sha256(data).hexdigest() == expected, "source-hash")
        with target.open("xb") as dst:
            dst.write(data)
            dst.flush()
            os.fsync(dst.fileno())

def pinned_runtime():
    path = Path(__file__).with_name("install-private-runtime.py")
    data = path.read_bytes()
    require(hashlib.sha256(data).hexdigest() == RUNTIME_HELPER_SHA, "runtime-helper-hash")
    module = {"__name__": "pinned_runtime", "__file__": str(path)}
    exec(compile(data, "pinned-runtime", "exec"), module)
    return module

def stage_baseline(runtime, result):
    # Normal preflight_ready expects the namespace unused. Now exactly the
    # installed runtime namespace/account must exist; all OTHER checks stay.
    return (runtime["healthy"](result) and result.get("architecture") == "x86_64"
            and runtime_baseline_compatibility(result)
            and result.get("colliding_paths") == [str(BASE)]
            and result.get("new_user_unused") is False and result.get("new_group_unused") is False
            and result.get("new_unit_unused") is True and result.get("node_on_path") is False)

def runtime_baseline_compatibility(result):
    import re
    def at_least(s, floor):
        m = re.search(r"(?<!\d)(\d+)\.(\d+)", s or "")
        return bool(m and tuple(map(int, m.groups())) >= floor)
    tools = result.get("tools", {})
    return (at_least(result.get("kernel"), (4,18))
            and (result.get("libc") or "").startswith("glibc ")
            and at_least(result.get("libc"), (2,28))
            and all(tools.get(t) is True for t in ("curl","gpg","gpgv","git","tar","xz","sha256sum","systemctl","runuser","getconf","python3","nice"))
            and result.get("memory_available_MiB",0) >= 4096 and result.get("opt_free_GiB",0) >= 20
            and result.get("tmp_free_MiB",0) >= 512 and result.get("cgroup_v2_cpu_memory_pids") is True
            and result.get("parent_directories_safe") is True)

def check_dir(path, gid):
    st = path.lstat()
    require(stat.S_ISDIR(st.st_mode) and st.st_uid == 0 and st.st_gid == gid
            and stat.S_IMODE(st.st_mode) == 0o750, "directory-mode")

def check_runtime_tree(runtime, gid, installed):
    for p in (BASE, RUNTIME, NODE.parent):
        check_dir(p, gid)
    st = NODE.lstat()
    require(stat.S_ISREG(st.st_mode) and st.st_uid == 0 and st.st_gid == gid
            and stat.S_IMODE(st.st_mode) == 0o550 and st.st_nlink == 1, "runtime-mode")
    require(set(BASE.iterdir()) == ({RUNTIME, STAGE} if installed else {RUNTIME})
            and set(RUNTIME.iterdir()) == {NODE.parent} and set(NODE.parent.iterdir()) == {NODE}, "runtime-tree")
    require(digest(NODE) == runtime["BINARY_SHA256"], "runtime-hash")

def expected_dirs():
    dirs = {STAGE, RELEASE}
    for relative in FILES:
        parent = (RELEASE / relative).parent
        while parent != RELEASE:
            dirs.add(parent)
            parent = parent.parent
    return dirs

def check_release(gid):
    dirs = expected_dirs()
    for path in dirs:
        check_dir(path, gid)
        expected = {p for p in dirs if p.parent == path}
        expected.update(RELEASE / f for f in FILES if (RELEASE / f).parent == path)
        require(set(path.iterdir()) == expected, "release-tree")
    for relative, expected in FILES.items():
        target = RELEASE / relative
        st = target.lstat()
        require(stat.S_ISREG(st.st_mode) and st.st_uid == 0 and st.st_gid == gid
                and stat.S_IMODE(st.st_mode) == 0o440 and st.st_nlink == 1
                and 0 < st.st_size <= MAX_FILE and digest(target) == expected, "release-file")

class StageInstall:
    def __init__(self):
        self.dirs = []
        self.files = []

    def install(self, handoff, uid, gid, runtime):
        for directory in sorted(expected_dirs(), key=lambda p: (len(p.parts), str(p))):
            directory.mkdir(mode=0o700)
            self.dirs.append(directory)
        for relative, expected in FILES.items():
            target = RELEASE / relative
            self.files.append(target)  # fresh root-only tree; cleanup partial writes
            copy_verified(handoff / flat_name(relative), target, uid, expected)
            os.chown(target, 0, gid)
            target.chmod(0o440)
        for directory in reversed(self.dirs):
            os.chown(directory, 0, gid)
            directory.chmod(0o750)
        check_release(gid)
        check_runtime_tree(runtime, gid, True)
        for relative in FILES:
            if relative.endswith(".mjs"):
                # Parse only; no imports, module execution, credential access,
                # public address query or network listener.
                runtime["run"]("/usr/sbin/runuser", "-u", ACCOUNT, "--", "/usr/bin/env", "-i",
                               "PATH=/usr/bin:/bin", "LANG=C", str(NODE), "--check",
                               str(RELEASE / relative), timeout=15)
        check_release(gid)
        check_runtime_tree(runtime, gid, True)

    def rollback(self):
        # Do not touch runtime, identity, systemd or Core; never recurse.
        clean = True
        for file in reversed(self.files):
            try:
                file.unlink(missing_ok=True)
            except OSError:
                clean = False
        for directory in reversed(self.dirs):
            try:
                directory.rmdir()
            except OSError:
                clean = False
        return clean

def install(handoff):
    uid = int(os.environ.get("SUDO_UID", "0"))
    require(os.geteuid() == 0 and uid > 0, "owner-sudo-required")
    verify_handoff(handoff, uid)
    os.umask(0o077)
    os.environ.clear()
    os.environ.update(ENV)
    runtime = pinned_runtime()
    runtime["check_fixed_tools"]()
    before = runtime["preflight_inventory"]()
    if not stage_baseline(runtime, before):
        print("STAGE_BASELINE_REVIEW", json.dumps(before, sort_keys=True), flush=True)
    require(stage_baseline(runtime, before), "existing-host-baseline")
    service_uid, gid = runtime["check_identity"]()
    check_runtime_tree(runtime, gid, False)
    # The same exact runtime version should still run under the same locked user.
    require(runtime["run"]("/usr/sbin/runuser", "-u", ACCOUNT, "--", "/usr/bin/env", "-i",
                           "PATH=/usr/bin:/bin", "LANG=C", str(NODE), "--version", timeout=15)
            == runtime["VERSION"], "runtime-version")
    print("STAGE_PRE_INSTALL_BASELINE_PASS", flush=True)
    tx = StageInstall()
    try:
        tx.install(handoff, uid, gid, runtime)
        require(runtime["check_identity"]() == (service_uid,gid), "identity-changed")
        after = runtime["preflight_inventory"]()
        require(stage_baseline(runtime, after), "existing-host-postcheck")
    except (Exception, KeyboardInterrupt) as exc:
        clean = tx.rollback()
        reason = str(exc) if isinstance(exc, GuardError) else "unexpected-operation-error"
        print("STAGE_INSTALL_FAILED", reason, "ROLLBACK_COMPLETED" if clean else "MANUAL_RECONCILIATION_REQUIRED", flush=True)
        try:
            print("POST_FAILURE_EXISTING_HEALTH", "PASS" if runtime["healthy"](runtime["preflight_inventory"]()) else "REVIEW_REQUIRED", flush=True)
        except Exception:
            print("POST_FAILURE_EXISTING_HEALTH REVIEW_REQUIRED", flush=True)
        return 1
    print("STAGE_SOURCE_INSTALLED", SOURCE_COMMIT, len(FILES))
    print("STAGE_SOURCE_HASH_MODE_AND_JS_SYNTAX_PASS", sum(f.endswith(".mjs") for f in FILES))
    print("RETAIL_PROFESSIONAL_CORE_POSTCHECK_PASS")
    print("NO_UNIT_CREDENTIAL_CONFIG_OR_APPLICATION_ACTIVATION")
    return 0

def main():
    parser = argparse.ArgumentParser(allow_abbrev=False)
    modes = parser.add_mutually_exclusive_group(required=True)
    modes.add_argument("--prepare-source-only", action="store_true")
    modes.add_argument("--owner-approved-stage-files-only", action="store_true")
    parser.add_argument("--handoff", required=True, type=Path)
    args = parser.parse_args()
    if args.prepare_source_only:
        prepare(args.handoff)
        return 0
    return install(args.handoff)

if __name__ == "__main__":
    try:
        sys.exit(main())
    except GuardError as exc:
        sys.exit("STAGE PREPARATION/INSTALL NOT STARTED OR INCOMPLETE — " + str(exc) + " — stop and review")
    except (Exception, KeyboardInterrupt):
        sys.exit("STAGE PREPARATION/INSTALL NOT STARTED OR INCOMPLETE — unexpected-error — stop and review")
