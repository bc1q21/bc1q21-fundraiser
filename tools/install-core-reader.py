#!/usr/bin/env python3
"""7I: separately owner-approved Core reader config + controlled restart.
No application/unit/route installation, no transaction or wallet RPC.
All credentials, original config bytes, and raw diagnostics stay on host.
"""
import base64
import hashlib
import hmac
import http.client
import json
import os
import pwd
import secrets
import stat
import subprocess
import tempfile
import time
from pathlib import Path

PREP_SHA = "5825461e39e207ef19d9316874478899d48b362c05d5e13d9c1b3d889c6b8b67"
CONF = Path("/home/bitcoin/.bitcoin/bitcoin.conf")
ROOT = Path("/etc/bc1q21-fundraiser")
BACKUP = ROOT / "bitcoin.conf.before-reader"
CREDENTIAL = ROOT / "core-reader"
STATE = ROOT / "reader-install-state.json"
UNIT = "bitcoind.service"
USER = "bc1q21fundraiser"
METHODS = ("getblockchaininfo", "getchainstates", "validateaddress",
           "getblockhash", "getrawtransaction", "decoderawtransaction", "gettxout")
ENV = {"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LANG": "C", "LC_ALL": "C"}
MAX = 131072


class Guard(RuntimeError):
    pass


def require(ok, label):
    if not ok:
        raise Guard(label)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def prep_module():
    data = Path(__file__).with_name("core-reader-preparation.py").read_bytes()
    require(digest(data) == PREP_SHA, "preparation-helper-hash")
    namespace = {"__name__": "pinned_preparation", "__file__": "core-reader-preparation.py"}
    exec(compile(data, namespace["__file__"], "exec"), namespace)
    require(tuple(namespace["METHODS"]) == METHODS, "reader-method-set")
    return namespace


def read_file(path, uid, gid, mode=0o600):
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as f:
        s = os.fstat(f.fileno())
        require(stat.S_ISREG(s.st_mode) and s.st_nlink == 1 and s.st_uid == uid
                and s.st_gid == gid and stat.S_IMODE(s.st_mode) == mode
                and not os.listxattr(f.fileno()), "file-identity")
        data = f.read(MAX + 1)
        require(0 < len(data) <= MAX and len(data) == s.st_size, "file-size")
    return data, s


def build_candidate(original, salt, password):
    require(len(salt) == 32 and len(password) == 64 and
            all(c in "0123456789abcdef" for c in salt + password), "credential-format")
    hashed = hmac.new(salt.encode("ascii"), password.encode("ascii"), hashlib.sha256).hexdigest()
    lines = ("\nrpcwhitelistdefault=0\n"
             f"rpcauth={USER}:{salt}${hashed}\n"
             f"rpcwhitelist={USER}:{','.join(METHODS)}\n").encode("ascii")
    return original + lines, (USER + ":" + password + "\n").encode("ascii")


def sync_dir(path):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def exclusive_write(path, data):
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600), "wb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())


def same_stat(a, b):
    return (a.st_dev, a.st_ino, a.st_uid, a.st_gid, a.st_mode, a.st_nlink, a.st_size, a.st_mtime_ns, a.st_ctime_ns) == (
        b.st_dev, b.st_ino, b.st_uid, b.st_gid, b.st_mode, b.st_nlink, b.st_size, b.st_mtime_ns, b.st_ctime_ns)


def atomic_replace(path, previous, previous_stat, new):
    # Exclusive temporary file in same directory. The trusted bitcoin owner
    # can already edit its own config; check for concurrent change immediately
    # before replacement. Root administrator concurrency is not supported.
    fd, name = tempfile.mkstemp(prefix=".fundraiser-reader-", dir=path.parent)
    temp = Path(name)
    try:
        with os.fdopen(fd, "wb") as f:
            os.fchown(f.fileno(), previous_stat.st_uid, previous_stat.st_gid)
            os.fchmod(f.fileno(), stat.S_IMODE(previous_stat.st_mode))
            f.write(new)
            f.flush()
            os.fsync(f.fileno())
        current, current_stat = read_file(path, previous_stat.st_uid, previous_stat.st_gid)
        require(current == previous and same_stat(previous_stat, current_stat), "concurrent-config-change")
        os.replace(temp, path)
        sync_dir(path.parent)
    finally:
        temp.unlink(missing_ok=True)


def safe_root():
    for path in (Path("/"), Path("/etc"), ROOT):
        s = path.lstat()
        require(stat.S_ISDIR(s.st_mode) and s.st_uid == 0 and s.st_gid == 0
                and not s.st_mode & 0o022 and not os.listxattr(path, follow_symlinks=False)
                and (path != ROOT or stat.S_IMODE(s.st_mode) == 0o700), "private-backup-directory")


def check_live_group(uid, gid):
    # In addition to enumerated account membership, reject a currently
    # running process with the bitcoin group but an unrelated UID.
    for task in Path("/proc").glob("[0-9]*/status"):
        try:
            values = dict(line.split(":", 1) for line in task.read_text().splitlines() if ":" in line)
        except (FileNotFoundError, ProcessLookupError):
            continue
        if not all(k in values for k in ("Uid", "Gid", "Groups")):
            raise Guard("process-group-inventory")
        uids = set(map(int, values["Uid"].split()))
        gids = set(map(int, values["Gid"].split() + values["Groups"].split()))
        require(gid not in gids or uids <= {0, uid}, "other-process-bitcoin-group")


def no_core_job():
    p = subprocess.run(["systemctl", "list-jobs", "--no-legend", "--no-pager", "--plain"],
                       env=ENV, capture_output=True, text=True, timeout=15, check=True)
    return not any(UNIT in line.split() for line in p.stdout.splitlines())


def restart():
    require(no_core_job(), "core-job-in-progress")
    # The observed unit has a 10 min stop timeout and 90 sec start timeout.
    # Never kill bitcoind directly or issue repeated restart attempts.
    subprocess.run(["systemctl", "--no-ask-password", "restart", UNIT],
                   env=ENV, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                   timeout=720, check=True)


def reader_rpc(credential, method):
    require(method in ("getblockchaininfo", "getchainstates", "getnetworkinfo"), "probe-method")
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": []})
    conn = http.client.HTTPConnection("127.0.0.1", 8332, timeout=5)
    try:
        conn.request("POST", "/", body, {"Content-Type": "application/json",
                     "Authorization": "Basic " + base64.b64encode(credential.strip()).decode("ascii")})
        response = conn.getresponse()
        if method == "getnetworkinfo":
            require(response.status == 403, "reader-whitelist-denial")
            return True
        require(response.status == 200, "reader-http-status")
        raw = response.read(1000001)
        require(len(raw) <= 1000000, "reader-response-limit")
        value = json.loads(raw)
        require(value.get("id") == 1 and not value.get("error") and
                isinstance(value.get("result"), dict), "reader-rpc-result")
        return value["result"]
    finally:
        conn.close()


def reader_checks(credential):
    info = reader_rpc(credential, "getblockchaininfo")
    states = reader_rpc(credential, "getchainstates").get("chainstates", [])
    require(info.get("chain") == "main" and info.get("initialblockdownload") is False
            and info.get("pruned") is True and type(info.get("blocks")) is int
            and info["blocks"] == info.get("headers") and len(states) == 1
            and states[0].get("validated") is True and states[0].get("blocks") == info["blocks"]
            and states[0].get("bestblockhash") == info.get("bestblockhash"), "reader-chainstate")
    reader_rpc(credential, "getnetworkinfo")


def product_checks(prep, credential=None):
    uid = pwd.getpwnam("bitcoin").pw_uid
    require(prep["daemon_unit"](uid)["unit"] == UNIT and prep["core_synced"](), "legacy-core")
    require(prep["config_path_review"](uid)["compatible"] and prep["data_path_review"](uid)["compatible"]
            and prep["settings_summary"](uid)["compatible"], "post-restart-core-paths-settings")
    require(all(prep["run"]("systemctl", "is-active", unit) == "active"
                for unit in ("nginx", "bc1q21.service")), "existing-services")
    listeners = [line.split()[3] for line in prep["run"]("ss", "-H", "-ltn").splitlines()
                 if len(line.split()) >= 5 and line.split()[3].endswith(":8332")]
    require(listeners == ["127.0.0.1:8332"], "loopback")
    require(prep["http"]("https://www.bc1q21.com/bitcoin/getblockchaininfo", body=True)
            and prep["http"]("https://www.bc1q21.com/app/")
            and prep["http"]("https://professional.bc1q21.com/index.html"), "existing-product-http")
    if credential is not None:
        reader_checks(credential)


def wait_healthy(prep, credential=None):
    deadline = time.monotonic() + 300
    while True:
        try:
            product_checks(prep, credential)
            return
        except Exception:
            if time.monotonic() >= deadline:
                raise Guard("post-restart-health")
            time.sleep(5)


def restore(prep, restart_needed):
    # No restoration while a systemd job is still pending, and do not
    # overwrite a config edited by another administrator in the meantime.
    require(no_core_job(), "rollback-core-job-in-progress")
    safe_root()
    require(set(ROOT.iterdir()) in ({BACKUP, STATE, CREDENTIAL}, {BACKUP, STATE})
            and not os.path.lexists("/etc/systemd/system/bc1q21-fundraiser-stage.service")
            and not os.path.lexists("/var/lib/bc1q21-fundraiser"), "rollback-later-stage-present")
    old, _ = read_file(BACKUP, 0, 0)
    state_bytes, _ = read_file(STATE, 0, 0)
    state = json.loads(state_bytes)
    account = pwd.getpwnam("bitcoin")
    require(state["uid"] == account.pw_uid and state["gid"] == account.pw_gid
            and state["mode"] == 0o600 and digest(old) == state["original_sha256"]
            and prep["config_ready"](old.decode("utf-8"))
            and prep["config_path_review"](account.pw_uid)["compatible"]
            and prep["data_path_review"](account.pw_uid)["compatible"]
            and prep["settings_summary"](account.pw_uid)["compatible"], "rollback-backup")
    if prep["run"]("systemctl", "show", "--property=LoadState", "--value",
                   "bc1q21-fundraiser-stage.service") != "not-found":
        raise Guard("rollback-stage-unit-present")
    check_live_group(account.pw_uid, account.pw_gid)
    current, current_stat = read_file(CONF, account.pw_uid, account.pw_gid)
    require(digest(current) in (state["candidate_sha256"], state["original_sha256"]),
            "rollback-concurrent-config-change")
    if current == old and not os.path.lexists(CREDENTIAL):
        product_checks(prep)
        print("ORIGINAL_CONFIG_ALREADY_RESTORED_NO_RESTART", flush=True)
        return
    if current != old:
        atomic_replace(CONF, current, current_stat, old)
    if restart_needed:
        restart()
    wait_healthy(prep)
    restored, _ = read_file(CONF, account.pw_uid, account.pw_gid)
    require(restored == old, "rollback-config-verification")
    if os.path.lexists(CREDENTIAL):
        secret, _ = read_file(CREDENTIAL, 0, 0)
        require(digest(secret) == state["credential_sha256"], "rollback-credential-identity")
        CREDENTIAL.unlink()
        sync_dir(ROOT)
    print("ORIGINAL_CONFIG_AND_EXISTING_PRODUCTS_RESTORED", flush=True)
    print("ROOT_ONLY_BACKUP_RETAINED_FOR_OWNER_REVIEW", flush=True)


def install(prep):
    baseline = prep["inventory"]()
    if not (baseline["ready_for_installation_review"] and
            baseline["core_service"] == {"unit": UNIT, "stop_timeout": "10min", "start_timeout": "1min 30s"}):
        # inventory() returns only reviewed, sanitized observations and
        # configuration option names, never credential values or raw logs.
        print("PRE_INSTALL_BASELINE_REVIEW", flush=True)
        print(json.dumps(baseline, sort_keys=True, indent=2), flush=True)
        raise Guard("pre-install-baseline")
    account = pwd.getpwnam("bitcoin")
    require(prep["config_path_review"](account.pw_uid)["compatible"]
            and prep["data_path_review"](account.pw_uid)["compatible"]
            and prep["settings_summary"](account.pw_uid)["compatible"], "core-paths-settings")
    check_live_group(account.pw_uid, account.pw_gid)
    require(no_core_job(), "core-job-in-progress")
    old, st = read_file(CONF, account.pw_uid, account.pw_gid)
    require(prep["config_ready"](old.decode("utf-8")), "current-config")
    candidate, credential = build_candidate(old, secrets.token_hex(16), secrets.token_hex(32))
    require(len(candidate) <= MAX, "candidate-size")
    for parent in (Path("/"), Path("/etc")):
        s = parent.lstat()
        require(stat.S_ISDIR(s.st_mode) and s.st_uid == s.st_gid == 0 and
                not s.st_mode & 0o022 and not os.listxattr(parent), "backup-parent")
    ROOT.mkdir(mode=0o700)  # exclusive; never reuse pending state
    safe_root()
    restart_attempted = False
    state_ready = False
    try:
        exclusive_write(BACKUP, old)
        exclusive_write(CREDENTIAL, credential)
        state = {"uid": st.st_uid, "gid": st.st_gid, "mode": stat.S_IMODE(st.st_mode),
                 "original_sha256": digest(old), "candidate_sha256": digest(candidate),
                 "credential_sha256": digest(credential)}
        exclusive_write(STATE, json.dumps(state).encode("ascii") + b"\n")
        sync_dir(ROOT)
        sync_dir(ROOT.parent)
        state_ready = True
        atomic_replace(CONF, old, st, candidate)
        print("READER_CONFIG_INSTALLED_ROOT_ONLY_BACKUP_READY", flush=True)
        print("CONTROLLED_CORE_RESTART_STARTED", flush=True)
        restart_attempted = True
        restart()
        wait_healthy(prep, credential)
        current, _ = read_file(CONF, account.pw_uid, account.pw_gid)
        require(current == candidate and read_file(CREDENTIAL, 0, 0)[0] == credential, "final-config")
        print("CORE_SYNC_LEGACY_RPC_RETAIL_PROFESSIONAL_PASS", flush=True)
        print("READER_AUTHORIZED_READ_AND_FORBIDDEN_METHOD_403_PASS", flush=True)
        print("NO_FUNDRAISER_UNIT_OR_PUBLIC_ACTIVATION", flush=True)
    except Exception:
        if state_ready:
            print("INSTALLATION_FAILED_ATTEMPTING_APPROVED_ROLLBACK_IF_SAFE", flush=True)
            try:
                restore(prep, restart_attempted)
            except Exception:
                print("ROLLBACK_REQUIRES_OWNER_REVIEW_BACKUP_RETAINED", flush=True)
        else:
            print("BACKUP_PREPARATION_INCOMPLETE_CORE_CONFIG_UNCHANGED", flush=True)
        raise Guard("installation-not-completed")


if __name__ == "__main__":
    # Only exact single-argument approvals are accepted; no default action.
    import sys
    if len(sys.argv) != 2 or sys.argv[1] not in ("--owner-approved-reader-install-restart", "--owner-approved-reader-rollback"):
        raise SystemExit("Explicit owner-approved action required; no changes made.")
    try:
        require(os.geteuid() == 0 and int(os.environ.get("SUDO_UID", "0")) > 0, "owner-sudo")
        os.umask(0o077)
        os.environ.clear()
        os.environ.update(ENV)
        prep = prep_module()
        if sys.argv[1] == "--owner-approved-reader-install-restart":
            install(prep)
        else:
            restore(prep, True)
    except Guard as exc:
        # Guard labels are fixed literals only. Never report exceptions from
        # HTTP, file IO, JSON or subprocesses verbatim.
        raise SystemExit("READER INSTALLATION STOPPED: " + str(exc))
    except Exception:
        raise SystemExit("READER INSTALLATION STOPPED — owner review required; no raw diagnostics.")
