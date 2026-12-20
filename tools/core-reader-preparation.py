#!/usr/bin/env python3
"""Owner-operated read-only Phase 7I preparation. No secrets or writes."""
import json
import os
import pwd
import re
import stat
import subprocess
from pathlib import Path

DATA = Path("/home/bitcoin/.bitcoin")
CONF = DATA / "bitcoin.conf"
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


def config_ready(raw):
    cfg = flat_config(raw)
    # Preserve existing legacy and cookie behavior; no default or whitelist
    # changes if any nonstandard auth, namespace, or override exists.
    expected = {"rpcbind": ["127.0.0.1"], "rpcallowip": ["127.0.0.1/32"],
                "rpcport": ["8332"]}
    if any(cfg.get(k) != v for k, v in expected.items()):
        return False
    if any(sensitive_key(k) and k not in {*expected, "rpcuser", "rpcpassword",
                                         "rpcworkqueue", "rpcthreads", "rpcclienttimeout",
                                         "rpcservertimeout"} for k in cfg):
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
    for arg in args:
        option, sep, value = arg.partition("=")
        key = option.lstrip("-")
        if sensitive_key(key):
            if sep and ((key == "datadir" and value.rstrip("/") == str(DATA))
                        or (key == "conf" and value in ("bitcoin.conf", str(CONF)))):
                continue
            return False
        if not arg.startswith("-"):
            return False
    return True


def core(method):
    if method not in ("getnetworkinfo", "getblockchaininfo", "getchainstates"):
        raise ValueError("not inventory")
    for path in (CLI, *CLI.parents):
        s = path.lstat()
        if s.st_uid != 0 or s.st_mode & 0o022 or not (stat.S_ISREG(s.st_mode) if path == CLI else stat.S_ISDIR(s.st_mode)):
            raise ValueError("unsafe CLI path")
    return json.loads(run("/usr/sbin/runuser", "-u", "bitcoin", "--", str(CLI),
                          "-datadir=" + str(DATA), method))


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


def inventory():
    uid = pwd.getpwnam("bitcoin").pw_uid
    for path in (DATA, *DATA.parents):
        s = path.lstat()
        if not stat.S_ISDIR(s.st_mode) or s.st_uid not in (0, uid) or s.st_mode & 0o022:
            raise ValueError("unsafe configuration path")
    raw, s = read_private(CONF, uid)
    result = {"primary_config_compatible": check(lambda: config_ready(raw)),
              "config_mode": format(stat.S_IMODE(s.st_mode), "04o"),
              "config_owner": "bitcoin" if s.st_uid == uid else "root"}
    try:
        settings, _ = read_private(DATA / "settings.json", uid)
        data = json.loads(settings)
        result["settings_compatible"] = isinstance(data, dict) and settings_ready(data)
    except FileNotFoundError:
        result["settings_compatible"] = True
    result["core_service"] = check(lambda: daemon_unit(uid))
    listeners = [line.split()[3] for line in run("ss", "-H", "-ltn").splitlines() if len(line.split()) >= 5]
    result["core_loopback_only"] = [x for x in listeners if x.endswith(":8332")] == ["127.0.0.1:8332"]
    info = core("getblockchaininfo")
    states = core("getchainstates").get("chainstates", [])
    result["core_synced"] = (core("getnetworkinfo").get("version") == 300000
                             and info.get("chain") == "main" and info.get("pruned") is True
                             and info.get("initialblockdownload") is False
                             and type(info.get("blocks")) is int and info["blocks"] == info.get("headers")
                             and len(states) == 1 and states[0].get("validated") is True
                             and states[0].get("blocks") == info["blocks"])
    result["retail_http"] = check(lambda: http("https://www.bc1q21.com/app/"))
    result["professional_http"] = check(lambda: http("https://professional.bc1q21.com/index.html"))
    result["retail_core_api"] = check(lambda: http("https://www.bc1q21.com/bitcoin/getblockchaininfo", body=True))
    result["existing_services_active"] = all(run("systemctl", "is-active", unit) == "active"
                                              for unit in ("nginx", "bc1q21.service"))
    result["fundraiser_configuration_absent"] = not any(os.path.lexists(p) for p in (
        "/etc/bc1q21-fundraiser", "/var/lib/bc1q21-fundraiser",
        "/etc/systemd/system/bc1q21-fundraiser-stage.service"))
    result["stage_unit_not_loaded"] = check(lambda: run(
        "systemctl", "show", "--property=LoadState", "--value",
        "bc1q21-fundraiser-stage.service") == "not-found")
    result["ready_for_installation_review"] = all(v for v in result.values() if isinstance(v, bool))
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
