#!/usr/bin/env python3
"""Owner-operated read-only Phase 7I preparation. No secrets or writes."""
import grp
import json
import os
import pwd
import re
import stat
import subprocess
from pathlib import Path

CONFIG_DIR = Path("/home/bitcoin/.bitcoin")
DATA = Path("/var/lib/bitcoind")
CONF = CONFIG_DIR / "bitcoin.conf"
CLI = Path("/usr/local/bin/bitcoin-cli")
ROLES = {"bc1q21fundraiser", "bc1q21fundraiser-submit"}
METHODS = ("getblockchaininfo", "getchainstates", "validateaddress",
           "getblockhash", "getrawtransaction", "decoderawtransaction", "gettxout")
ENV = {"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LANG": "C", "LC_ALL": "C"}


def run(*args):
    p = subprocess.run(args, capture_output=True, text=True, env=ENV, timeout=20)
    if p.returncode:
        raise ValueError("command failed")
    return p.stdout.strip()


def read_private(path, uid):
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as f:
        s = os.fstat(f.fileno())
        if not stat.S_ISREG(s.st_mode) or s.st_nlink != 1 or s.st_uid not in (0, uid) or s.st_mode & 0o022:
            raise ValueError("unsafe file")
        data = f.read(131073)
        if len(data) > 131072:
            raise ValueError("oversized file")
        return data.decode("utf-8"), s


def flat_config(raw):
    result = {}
    for line in raw.splitlines():
        line = line.partition("#")[0].strip()
        if not line:
            continue
        key, sep, value = line.partition("=")
        key, value = key.strip(), value.strip()
        if not sep or not re.fullmatch("[a-z][a-z0-9]*", key) or not value:
            raise ValueError("unsupported config")
        result.setdefault(key, []).append(value)
    return result


def sensitive_key(key):
    key = key.lower().lstrip("-").rsplit(".", 1)[-1]
    key = key[2:] if key.startswith("no") else key
    return key.startswith("rpc") or key in {
        "includeconf", "conf", "datadir", "settings", "chain", "testnet", "testnet4",
        "regtest", "signet"
    }


def config_data_path_ready(cfg):
    # Owner verified the daemon loads CONF and uses a distinct DATA path.
    # Require the explicit known path; no omission or alternate data root.
    return cfg.get("datadir") in ([str(DATA)], [str(DATA) + "/"])


def unexpected_sensitive_options(cfg):
    allowed = {"rpcbind", "rpcport", "rpcallowip", "rpcuser", "rpcpassword", "datadir",
               "rpcworkqueue", "rpcthreads", "rpcclienttimeout", "rpcservertimeout"}
    return sorted(k for k in cfg if sensitive_key(k) and k not in allowed)


def config_ready(raw):
    cfg = flat_config(raw)
    # Preserve existing legacy and cookie behavior; no default or whitelist
    # changes if any nonstandard auth, namespace, or override exists.
    expected = {"rpcbind": ["127.0.0.1"], "rpcport": ["8332"]}
    if (any(cfg.get(k) != v for k, v in expected.items()) or
            cfg.get("rpcallowip") not in (["127.0.0.1"], ["127.0.0.1/32"])):
        return False
    if not config_data_path_ready(cfg) or unexpected_sensitive_options(cfg):
        return False
    return (len(cfg.get("rpcuser", [])) == len(cfg.get("rpcpassword", [])) == 1
            and cfg["rpcuser"][0] not in ROLES)


def settings_ready(value):
    if isinstance(value, dict):
        return all(not sensitive_key(k) and settings_ready(v) for k, v in value.items())
    if isinstance(value, list):
        return all(settings_ready(v) for v in value)
    return True


def args_ready(args):
    conf_count = data_count = 0
    for arg in args:
        option, sep, value = arg.partition("=")
        key = option.lstrip("-")
        if sensitive_key(key):
            if sep and key == "conf" and value == str(CONF):
                conf_count += 1
                continue
            if sep and key == "datadir" and value in (str(DATA), str(DATA) + "/"):
                data_count += 1
                continue
            return False
        if not arg.startswith("-"):
            return False
    return conf_count == 1 and data_count <= 1


def active_data_locks(proc):
    # Read fd symlink targets only, never data or logs. Require the active
    # daemon lock and chainstate lock in the actual mainnet data directory.
    targets = set()
    for fd in (proc / "fd").iterdir():
        try:
            targets.add(os.readlink(fd))
        except OSError:
            continue
    return {str(DATA / ".lock"), str(DATA / "chainstate/LOCK")} <= targets


def core(method):
    if method not in ("getnetworkinfo", "getblockchaininfo", "getchainstates"):
        raise ValueError("not inventory")
    for path in (CLI, *CLI.parents):
        s = path.lstat()
        if s.st_uid != 0 or s.st_mode & 0o022 or not (stat.S_ISREG(s.st_mode) if path == CLI else stat.S_ISDIR(s.st_mode)):
            raise ValueError("unsafe CLI path")
    return json.loads(run("/usr/sbin/runuser", "-u", "bitcoin", "--", str(CLI),
                          "-conf=" + str(CONF), "-datadir=" + str(DATA), method))


def daemon_unit(uid):
    procs = []
    for proc in Path("/proc").glob("[0-9]*"):
        try:
            if (proc / "comm").read_text().strip() == "bitcoind":
                procs.append(proc)
        except (OSError, UnicodeError):
            continue
    if len(procs) != 1:
        raise ValueError("daemon identity")
    proc = procs[0]
    args = (proc / "cmdline").read_bytes().decode().rstrip("\0").split("\0")
    if proc.stat().st_uid != uid or not args_ready(args[1:]):
        raise ValueError("daemon override")
    if not active_data_locks(proc):
        raise ValueError("unexpected active data directory")
    cgroup = (proc / "cgroup").read_text()
    m = re.search(r"(?m)^0::/system.slice/([A-Za-z0-9_.@-]+\.service)$", cgroup)
    if not m:
        raise ValueError("daemon unit unknown")
    unit = m.group(1)
    props = dict(line.split("=", 1) for line in run(
        "systemctl", "show", "--property=MainPID,ActiveState,SubState,User,TimeoutStopUSec,TimeoutStartUSec,NeedDaemonReload", unit
    ).splitlines() if "=" in line)
    if (props.get("MainPID") != proc.name or props.get("ActiveState") != "active"
            or props.get("SubState") != "running" or props.get("NeedDaemonReload") != "no"
            or props.get("User") != "bitcoin"):
        raise ValueError("unexpected unit state")
    return {"unit": unit, "stop_timeout": props["TimeoutStopUSec"],
            "start_timeout": props["TimeoutStartUSec"]}


def http(url, body=False):
    raw = run("curl", "-q", "-sS", "--proto", "=https", "--tlsv1.2",
              "--max-time", "10", "--max-filesize", "1000000",
              *([] if body else ["-o", "/dev/null"]), "-w", "\n%{http_code}", url)
    if not body:
        return raw == "200"
    payload, _, status = raw.rpartition("\n")
    if status != "200":
        return False
    result = json.loads(payload)
    if isinstance(result, dict) and isinstance(result.get("result"), dict):
        result = result["result"]
    return isinstance(result, dict) and result.get("chain") == "main" and type(result.get("blocks")) is int


def check(fn):
    # Expose only a fixed false marker on a failed observation; no raw
    # subprocess output, exception details, credentials or configuration.
    try:
        return fn()
    except Exception:
        return False


def config_path_review(uid):
    # The configuration directory (not blockchain data) is 0775. A
    # group-write exception is confined to this directory and the exclusive
    # bitcoin primary group. Do not chmod either directory.
    account = pwd.getpwnam("bitcoin")
    ancestors_ok = all(
        stat.S_ISDIR(s.st_mode) and s.st_uid in (0, uid) and not s.st_mode & 0o022
        for s in (path.lstat() for path in CONFIG_DIR.parents)
    )
    s = CONFIG_DIR.lstat()
    identity_ok = (ancestors_ok and stat.S_ISDIR(s.st_mode)
                   and s.st_uid == uid and not s.st_mode & 0o002)
    group_write = bool(s.st_mode & 0o020)
    group_match = s.st_gid == account.pw_gid
    acl_absent = not any(x in ("system.posix_acl_access", "system.posix_acl_default")
                         for x in os.listxattr(CONFIG_DIR, follow_symlinks=False))
    exclusive = False
    if group_match:
        group = grp.getgrgid(s.st_gid)
        members = {entry.pw_uid for entry in pwd.getpwall()
                   if s.st_gid in os.getgrouplist(entry.pw_name, entry.pw_gid)}
        members.update(pwd.getpwnam(name).pw_uid for name in group.gr_mem)
        exclusive = members <= {0, uid}
    return {"identity_safe": identity_ok, "data_mode": format(stat.S_IMODE(s.st_mode), "04o"),
            "group_write": group_write, "bitcoin_primary_group": group_match,
            "group_exclusive_to_bitcoin_and_root": exclusive, "posix_acl_absent": acl_absent,
            "compatible": identity_ok and acl_absent and
            (not group_write or (group_match and exclusive))}



def data_path_review(uid):
    # Actual blockchain and active settings directory, observed 0700.
    # Since it is owner-only, group identity does not confer access.
    ancestors_ok = all(stat.S_ISDIR(s.st_mode) and s.st_uid in (0, uid)
                       and not s.st_mode & 0o022
                       for s in (path.lstat() for path in DATA.parents))
    s = DATA.lstat()
    identity_ok = ancestors_ok and stat.S_ISDIR(s.st_mode) and s.st_uid == uid
    acl_absent = not any(x in ("system.posix_acl_access", "system.posix_acl_default")
                         for x in os.listxattr(DATA, follow_symlinks=False))
    return {"identity_safe": identity_ok, "data_mode": format(stat.S_IMODE(s.st_mode), "04o"),
            "posix_acl_absent": acl_absent,
            "compatible": identity_ok and acl_absent and stat.S_IMODE(s.st_mode) == 0o700}


def settings_summary(uid):
    # The running node's mainnet settings are under DATA, not CONFIG_DIR.
    # Require the exact observed split; neither alternate file may appear.
    layout_ok = not os.path.lexists(CONFIG_DIR / "settings.json") and not os.path.lexists(DATA / "bitcoin.conf")
    raw, st = read_private(DATA / "settings.json", uid)
    info = json.loads(raw)
    return {"layout_matches": layout_ok, "settings_file_private": stat.S_IMODE(st.st_mode) == 0o600,
            "no_sensitive_overrides": isinstance(info, dict) and settings_ready(info),
            "compatible": layout_ok and stat.S_IMODE(st.st_mode) == 0o600
                          and isinstance(info, dict) and settings_ready(info)}


def config_summary(raw):
    cfg = flat_config(raw)
    return {"rpcbind_matches": cfg.get("rpcbind") == ["127.0.0.1"],
            "rpcallowip_matches": cfg.get("rpcallowip") in (["127.0.0.1"], ["127.0.0.1/32"]),
            "rpcport_matches": cfg.get("rpcport") == ["8332"],
            "legacy_pair_present": len(cfg.get("rpcuser", [])) == len(cfg.get("rpcpassword", [])) == 1,
            "legacy_role_collision": bool(set(cfg.get("rpcuser", [])) & ROLES),
            "datadir_matches": config_data_path_ready(cfg),
            "unexpected_sensitive_option_names": unexpected_sensitive_options(cfg),
            "compatible": config_ready(raw)}


def core_synced():
    info = core("getblockchaininfo")
    states = core("getchainstates").get("chainstates", [])
    return (core("getnetworkinfo").get("version") == 300000
            and info.get("chain") == "main" and info.get("pruned") is True
            and info.get("initialblockdownload") is False
            and type(info.get("blocks")) is int and info["blocks"] == info.get("headers")
            and len(states) == 1 and states[0].get("validated") is True
            and states[0].get("blocks") == info["blocks"])


def inventory():
    uid = pwd.getpwnam("bitcoin").pw_uid
    result = {}
    failures = {}

    def observe(label, fn):
        try:
            value = fn()
        except Exception as exc:
            # Fixed function name and line in this reviewed script only;
            # no raw messages, paths, subprocess output or arguments.
            tb = exc.__traceback__
            frames = []
            while tb:
                if tb.tb_frame.f_code.co_filename == __file__:
                    frames.append(f"{tb.tb_frame.f_code.co_name}:{tb.tb_lineno}")
                tb = tb.tb_next
            failures[label] = {"type": type(exc).__name__, "locations": frames}
            value = False
        result[label] = value
        return value

    config_path = observe("config_path", lambda: config_path_review(uid))
    data_path = observe("data_path", lambda: data_path_review(uid))
    result["config_path_compatible"] = bool(config_path and config_path["compatible"])
    result["data_path_compatible"] = bool(data_path and data_path["compatible"])

    def primary():
        raw, s = read_private(CONF, uid)
        return {"mode": format(stat.S_IMODE(s.st_mode), "04o"),
                "owner": "bitcoin" if s.st_uid == uid else "root",
                **config_summary(raw)}

    # Independently report both path checks and the actual settings file.
    # Never traverse either unexpected directory identity.
    if config_path and config_path["identity_safe"]:
        cfg = observe("primary_config", primary)
        result["primary_config_compatible"] = bool(cfg and cfg["compatible"])
    else:
        result["primary_config_compatible"] = False
    if config_path and config_path["identity_safe"] and data_path and data_path["identity_safe"]:
        settings = observe("effective_settings", lambda: settings_summary(uid))
        result["settings_compatible"] = bool(settings and settings["compatible"])
    else:
        result["settings_compatible"] = False

    observe("core_service", lambda: daemon_unit(uid))

    def loopback_only():
        local = [line.split()[3] for line in run("ss", "-H", "-ltn").splitlines()
                 if len(line.split()) >= 5 and line.split()[3].endswith(":8332")]
        return local == ["127.0.0.1:8332"]

    observe("core_loopback_only", loopback_only)
    observe("core_synced", core_synced)
    observe("retail_http", lambda: http("https://www.bc1q21.com/app/"))
    observe("professional_http", lambda: http("https://professional.bc1q21.com/index.html"))
    observe("retail_core_api", lambda: http("https://www.bc1q21.com/bitcoin/getblockchaininfo", body=True))
    observe("existing_services_active", lambda: all(run("systemctl", "is-active", unit) == "active"
                                                     for unit in ("nginx", "bc1q21.service")))
    observe("fundraiser_configuration_absent", lambda: not any(os.path.lexists(p) for p in (
        "/etc/bc1q21-fundraiser", "/var/lib/bc1q21-fundraiser",
        "/etc/systemd/system/bc1q21-fundraiser-stage.service")))
    observe("stage_unit_not_loaded", lambda: run(
        "systemctl", "show", "--property=LoadState", "--value",
        "bc1q21-fundraiser-stage.service") == "not-found")
    result["ready_for_installation_review"] = not failures and all(
        v for v in result.values() if isinstance(v, bool))
    result["diagnostic_failures"] = failures
    return result


if __name__ == "__main__":
    if os.geteuid() != 0:
        raise SystemExit("Run with sudo; no changes made.")
    print("=== FUNDRAISER 7I READ-ONLY CORE PREPARATION ===", flush=True)
    try:
        result = inventory()
        print(json.dumps(result, indent=2, sort_keys=True))
        print("=== END PREPARATION — no changes or restart ===")
        raise SystemExit(0 if result["ready_for_installation_review"] else 1)
    except Exception:
        raise SystemExit("PREPARATION NEEDS REVIEW — no changes made; no raw diagnostics emitted.")
