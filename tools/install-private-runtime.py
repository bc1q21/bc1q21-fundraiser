#!/usr/bin/env python3
"""Phase 7G.2 candidate: owner-only, runtime and account, no app/service/RPC changes.

Run only after explicit owner approval, using the checksum-pinned review command.
No network download or execution of Node as root. No system package changes.
"""
import argparse
import grp
import hashlib
import json
import os
from pathlib import Path
import pwd
import stat
import subprocess
import sys

ACCOUNT = "bc1q21-fundraiser"
BASE = Path("/opt/bc1q21-fundraiser")
RUNTIME = BASE / "runtime"
BIN = RUNTIME / "bin"
NODE = BIN / "node"
STAGING = BIN / ".verified-node.pending"
PREFLIGHT_SHA256 = "ad2cad6a498b9801e01bca4abaea51800f2b89e91f16a88c3a8f2803cf9031b3"
BINARY_SHA256 = "33a44002e9325102d5c6b62ded489d780fa5de598991538bc3c83187718ce48f"
VERSION = "v24.24.0"
APPROVAL = "--owner-approved-runtime-install-only"
ENV = {"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LANG": "C", "LC_ALL": "C"}
MAX_BINARY = 200 * 2**20
UTILITIES = ("/usr/sbin/groupadd", "/usr/sbin/groupdel", "/usr/sbin/useradd", "/usr/sbin/userdel", "/usr/sbin/nologin", "/usr/sbin/runuser", "/usr/bin/getent", "/usr/bin/env")


class InstallGuardError(RuntimeError):
    """Fixed internal guard label; never includes arbitrary command output."""

def require(condition, label):
    if not condition:
        raise InstallGuardError(label)


def run(*args, timeout=30):
    return subprocess.check_output(args, cwd="/", env=ENV, timeout=timeout,
                                   stderr=subprocess.DEVNULL, text=True).strip()


def preflight_inventory():
    # Execute only the exact previously reviewed preflight bytes; no module
    # resolution from a user-writable directory or inherited Python path.
    source = Path(__file__).with_name("vps-runtime-preflight.py").read_bytes()
    require(hashlib.sha256(source).hexdigest() == PREFLIGHT_SHA256, "preflight-hash")
    module = {"__name__": "pinned_preflight"}
    exec(compile(source, "pinned-preflight", "exec"), module)
    return module["inventory"]()


def healthy(result):
    return (result.get("core_cli_safe") is True
            and result.get("mainnet_synced") is True
            and result.get("bitcoind_rpc_version") == 300000
            and result.get("services_active") == {"nginx": True, "bc1q21.service": True}
            and result.get("retail_http") == result.get("professional_http") == "200")


def fresh(result):
    return (result.get("preflight_ready") is True and healthy(result)
            and result.get("node_on_path") is False)


def check_fixed_tools():
    for path in UTILITIES:
        st = Path(path).stat()
        require(stat.S_ISREG(st.st_mode) and st.st_uid == 0 and not st.st_mode & 0o022
                and os.access(path, os.X_OK), "system-tool")


def verified_copy(source, target, owner_uid, expected=BINARY_SHA256):
    """Read one owner-owned regular handoff; publish only checked immutable bytes.
    Target must be a new path inside a private root-controlled directory.
    Return only after digest and fsync. The caller owns rollback of target.
    """
    fd = os.open(source, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
    with os.fdopen(fd, "rb") as src:
        st = os.fstat(src.fileno())
        require(stat.S_ISREG(st.st_mode) and st.st_uid == owner_uid and st.st_nlink == 1
                and stat.S_IMODE(st.st_mode) == 0o600 and 0 < st.st_size <= MAX_BINARY,
                "handoff-file")
        h = hashlib.sha256()
        copied = 0
        with target.open("xb") as dst:
            while chunk := src.read(1024 * 1024):
                copied += len(chunk)
                require(copied <= MAX_BINARY, "handoff-size")
                h.update(chunk)
                dst.write(chunk)
            require(copied == st.st_size and h.hexdigest() == expected, "binary-digest")
            dst.flush()
            os.fsync(dst.fileno())


def check_identity():
    user = pwd.getpwnam(ACCOUNT)
    group = grp.getgrnam(ACCOUNT)
    require(user.pw_uid != 0 and group.gr_gid != 0 and user.pw_gid == group.gr_gid
            and user.pw_dir == "/nonexistent" and user.pw_shell == "/usr/sbin/nologin"
            and set(os.getgrouplist(ACCOUNT, user.pw_gid)) == {user.pw_gid}
            and not group.gr_mem, "restricted-account")
    # Never print shadow contents or include them in exceptions.
    shadow = run("/usr/bin/getent", "shadow", ACCOUNT).split(":")
    require(len(shadow) == 9 and shadow[0] == ACCOUNT and shadow[1].startswith("!"), "locked-account")
    return user.pw_uid, group.gr_gid


def check_tree(gid):
    for directory in (BASE, RUNTIME, BIN):
        st = directory.lstat()
        require(stat.S_ISDIR(st.st_mode) and st.st_uid == 0 and st.st_gid == gid
                and stat.S_IMODE(st.st_mode) == 0o750, "directory-permissions")
    st = NODE.lstat()
    require(stat.S_ISREG(st.st_mode) and st.st_uid == 0 and st.st_gid == gid
            and stat.S_IMODE(st.st_mode) == 0o550 and st.st_nlink == 1, "binary-permissions")
    require(set(BASE.iterdir()) == {RUNTIME} and set(RUNTIME.iterdir()) == {BIN}
            and set(BIN.iterdir()) == {NODE}, "unexpected-install-content")
    with NODE.open("rb") as f:
        require(hashlib.file_digest(f, "sha256").hexdigest() == BINARY_SHA256, "installed-hash")


class NewInstall:
    def __init__(self):
        self.dirs = []
        self.files = []
        self.group_gid = None
        self.user_uid = None
        self.account_command_incomplete = False

    def mkdir(self, path):
        path.mkdir(mode=0o700)  # exclusive, fail on every existing path
        self.dirs.append(path)

    def create_account(self):
        self.account_command_incomplete = True
        run("/usr/sbin/groupadd", "--system", ACCOUNT)
        self.group_gid = grp.getgrnam(ACCOUNT).gr_gid
        run("/usr/sbin/useradd", "--system", "--no-create-home", "--home-dir", "/nonexistent",
            "--shell", "/usr/sbin/nologin", "--gid", ACCOUNT, "--no-user-group",
            "--password", "!", "--no-log-init", ACCOUNT)
        self.user_uid = pwd.getpwnam(ACCOUNT).pw_uid
        self.account_command_incomplete = False
        require(check_identity() == (self.user_uid, self.group_gid), "identity-changed")

    def install(self, source, uid):
        self.mkdir(BASE)
        self.mkdir(RUNTIME)
        self.mkdir(BIN)
        # BIN is root-only and freshly created: this path cannot be supplied
        # by the calling user. Track it before copying for partial-file cleanup.
        self.files.append(STAGING)
        verified_copy(source, STAGING, uid)
        self.create_account()
        os.chown(STAGING, 0, self.group_gid)
        STAGING.chmod(0o550)
        # Atomic file publication, hard link refuses to replace a destination.
        os.link(STAGING, NODE, follow_symlinks=False)
        self.files.append(NODE)
        STAGING.unlink()
        self.files.remove(STAGING)
        for directory in reversed(self.dirs):
            os.chown(directory, 0, self.group_gid)
            directory.chmod(0o750)
        check_tree(self.group_gid)
        require(run("/usr/sbin/runuser", "-u", ACCOUNT, "--", "/usr/bin/env", "-i",
                    "PATH=/usr/bin:/bin", "LANG=C", str(NODE), "--version", timeout=15) == VERSION,
                "restricted-runtime-smoke")
        check_tree(self.group_gid)
        require(check_identity() == (self.user_uid, self.group_gid), "identity-after-smoke")
        after = preflight_inventory()
        require(healthy(after) and after.get("node_on_path") is False and after.get("new_unit_unused") is True,
                "existing-service-postcheck")

    def rollback(self):
        # No recursive delete, no removal of pre-existing paths, no forced userdel.
        clean = not self.account_command_incomplete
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
        # If account utilities failed or state was ambiguous, stop for manual
        # reconciliation rather than guessing whether a partial user exists.
        if clean and self.user_uid is not None:
            try:
                require(pwd.getpwnam(ACCOUNT).pw_uid == self.user_uid, "rollback-user-changed")
                run("/usr/sbin/userdel", ACCOUNT)
            except Exception:
                clean = False
        if clean and self.group_gid is not None:
            try:
                try:
                    group = grp.getgrnam(ACCOUNT)
                except KeyError:
                    # userdel may remove its now-empty same-name primary group.
                    group = None
                if group is not None:
                    require(group.gr_gid == self.group_gid, "rollback-group-changed")
                    run("/usr/sbin/groupdel", ACCOUNT)
            except Exception:
                clean = False
        return clean


def main():
    parser = argparse.ArgumentParser(allow_abbrev=False)
    parser.add_argument(APPROVAL, action="store_true", dest="approved")
    parser.add_argument("--binary", required=True, type=Path)
    args = parser.parse_args()
    uid = int(os.environ.get("SUDO_UID", "0"))
    require(args.approved and os.geteuid() == 0 and uid > 0, "owner-approval-required")
    require(args.binary.is_absolute() and args.binary.name == "verified-node", "handoff-path")
    parent = args.binary.parent.lstat()
    require(stat.S_ISDIR(parent.st_mode) and parent.st_uid == uid and stat.S_IMODE(parent.st_mode) == 0o700
            and args.binary.parent.resolve() == args.binary.parent, "private-handoff-directory")
    os.umask(0o077)
    check_fixed_tools()
    # Strip inherited env, incl. PYTHON/NODE options and HTTP(S) proxy settings.
    os.environ.clear()
    os.environ.update(ENV)
    before = preflight_inventory()
    if not fresh(before):
        print("PRE_INSTALL_BASELINE_REVIEW", json.dumps(before, sort_keys=True), flush=True)
    require(fresh(before), "pre-install-baseline")
    print("PRE_INSTALL_BASELINE_PASS", flush=True)
    transaction = NewInstall()
    try:
        transaction.install(args.binary, uid)
    except (Exception, KeyboardInterrupt) as exc:
        clean = transaction.rollback()
        reason = str(exc) if isinstance(exc, InstallGuardError) else "unexpected-operation-error"
        print("RUNTIME_INSTALL_FAILED", reason, "ROLLBACK_COMPLETED" if clean else "MANUAL_RECONCILIATION_REQUIRED", flush=True)
        try:
            state = preflight_inventory()
            print("POST_FAILURE_EXISTING_HEALTH", "PASS" if healthy(state) else "REVIEW_REQUIRED", flush=True)
        except Exception:
            print("POST_FAILURE_EXISTING_HEALTH REVIEW_REQUIRED", flush=True)
        return 1
    print("PRIVATE_RUNTIME_INSTALLED", VERSION)
    print("BINARY_SHA256", BINARY_SHA256)
    print("RESTRICTED_ACCOUNT_PASS")
    print("RETAIL_PROFESSIONAL_CORE_POSTCHECK_PASS")
    print("NO_APP_SERVICE_OR_CORE_CONFIGURATION_INSTALLED")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except InstallGuardError as exc:
        sys.exit("RUNTIME INSTALL NOT STARTED — " + str(exc) + " — stop and review")
    except (Exception, KeyboardInterrupt):
        sys.exit("RUNTIME INSTALL NOT STARTED — unexpected-pre-install-error — stop and review")
