#!/usr/bin/env python3
"""Owner-run Phase 7G runtime preflight: read-only, no secrets, no install."""
import grp
import json
import os
import platform
import pwd
import re
import shutil
import stat
import subprocess
from pathlib import Path

TOOLS = ("curl", "gpg", "gpgv", "git", "tar", "xz", "sha256sum", "systemctl", "runuser", "getconf", "python3", "nice")
ACCOUNT = "bc1q21-fundraiser"
CORE_CLI = Path("/usr/local/bin/bitcoin-cli")
CORE_READ_METHODS = frozenset(("getnetworkinfo", "getblockchaininfo"))
UNIT = ACCOUNT + "-stage.service"
PATHS = ("/opt/bc1q21-fundraiser", "/etc/bc1q21-fundraiser",
         "/var/lib/bc1q21-fundraiser", "/etc/systemd/system/" + UNIT)
ORIGINS = ("https://www.bc1q21.com/app/", "https://professional.bc1q21.com/index.html")

def run(*args):
    try:
        return subprocess.check_output(args, stderr=subprocess.DEVNULL, text=True, timeout=15).strip()
    except (OSError, subprocess.SubprocessError, UnicodeError):
        return ""

def unused_path(path):
    # lexists treats dangling symlinks as collisions. Other errors are not absence.
    try:
        os.lstat(path)
    except FileNotFoundError:
        return True
    except OSError:
        return False
    return False

def safe_parent(path):
    try:
        st = os.lstat(path)
        return stat.S_ISDIR(st.st_mode) and st.st_uid == 0 and not st.st_mode & 0o022
    except OSError:
        return False

def version_at_least(value, floor):
    m = re.search(r"(?<!\d)(\d+)\.(\d+)", value)
    return bool(m and tuple(map(int, m.groups())) >= floor)

def absent(find, name):
    try:
        find(name)
    except KeyError:
        return True
    except OSError:
        pass
    return False

def safe_core_cli():
    # Owner diagnostic established this exact native CLI location. Keep the
    # installer's restricted PATH unchanged; do not follow symlinks, use
    # alternate binaries, or execute a path with writable ancestors.
    try:
        st = CORE_CLI.lstat()
        return (stat.S_ISREG(st.st_mode) and st.st_uid == 0
                and not st.st_mode & 0o022 and os.access(CORE_CLI, os.X_OK)
                and all(safe_parent(parent) for parent in CORE_CLI.parents))
    except OSError:
        return False

def core(method):
    if method not in CORE_READ_METHODS or not safe_core_cli():
        return {}
    raw = run("/usr/sbin/runuser", "-u", "bitcoin", "--", str(CORE_CLI), "-datadir=/home/bitcoin/.bitcoin", method)
    try:
        result = json.loads(raw)
        return result if isinstance(result, dict) else {}
    except ValueError:
        return {}

def inventory():
    tools = {tool: bool(shutil.which(tool)) for tool in TOOLS}
    lib = run("getconf", "GNU_LIBC_VERSION")
    kernel = platform.release()
    arch = platform.machine()
    core_cli_safe = safe_core_cli()
    daemon = core("getnetworkinfo").get("version")
    chain = core("getblockchaininfo")
    memory_mib = 0
    for line in Path("/proc/meminfo").read_text().splitlines():
        if line.startswith("MemAvailable:"):
            memory_mib = int(line.split()[1]) // 1024
            break
    disk_gib = shutil.disk_usage("/opt").free // 2**30
    temp_mib = shutil.disk_usage("/tmp").free // 2**20
    controllers = Path("/sys/fs/cgroup/cgroup.controllers")
    cgroup = controllers.read_text().split() if controllers.is_file() else []
    missing = [path for path in PATHS if not unused_path(path)]
    parent_ok = all(safe_parent(path) for path in ("/", "/opt", "/etc", "/var", "/var/lib", "/etc/systemd", "/etc/systemd/system"))
    unit_unused = run("systemctl", "show", "--property=LoadState", "--value", UNIT) == "not-found"
    user_unused = absent(pwd.getpwnam, ACCOUNT)
    group_unused = absent(grp.getgrnam, ACCOUNT)
    services = {name: run("systemctl", "is-active", name) == "active" for name in ("nginx", "bc1q21.service")}
    http = [run("curl", "-q", "-sS", "--max-time", "10", "-o", "/dev/null", "-w", "%{http_code}", url) for url in ORIGINS]
    results = {
        "architecture": arch, "kernel": kernel, "libc": lib,
        "systemd": run("systemctl", "--version").splitlines()[:1],
        "core_cli_safe": core_cli_safe,
        "bitcoind_rpc_version": daemon if type(daemon) is int else None,
        "tools": tools, "node_on_path": bool(shutil.which("node")),
        "memory_available_MiB": memory_mib, "opt_free_GiB": disk_gib, "tmp_free_MiB": temp_mib,
        "cgroup_v2_cpu_memory_pids": all(x in cgroup for x in ("cpu", "memory", "pids")),
        "parent_directories_safe": parent_ok, "colliding_paths": missing,
        "new_user_unused": user_unused, "new_group_unused": group_unused,
        "new_unit_unused": unit_unused, "services_active": services,
        "mainnet_synced": chain.get("chain") == "main" and chain.get("initialblockdownload") is False
            and type(chain.get("blocks")) is int and chain["blocks"] == chain.get("headers"),
        "retail_http": http[0] if re.fullmatch(r"[0-9]{3}", http[0]) else "unavailable",
        "professional_http": http[1] if re.fullmatch(r"[0-9]{3}", http[1]) else "unavailable",
    }
    results["preflight_ready"] = (
        arch == "x86_64" and version_at_least(kernel, (4, 18))
        and lib.startswith("glibc ") and version_at_least(lib, (2, 28))
        and all(tools.values()) and core_cli_safe and type(daemon) is int and daemon > 0
        and memory_mib >= 4096 and disk_gib >= 20 and temp_mib >= 512 and results["cgroup_v2_cpu_memory_pids"]
        and parent_ok and not missing and unit_unused and user_unused and group_unused
        and all(services.values()) and results["mainnet_synced"] and http == ["200", "200"]
    )
    return results

if __name__ == "__main__":
    if os.geteuid() != 0:
        raise SystemExit("Run under sudo; no changes made.")
    try:
        print("=== FUNDRAISER 7G READ-ONLY RUNTIME PREFLIGHT ===")
        result = inventory()
        print(json.dumps(result, sort_keys=True, indent=2))
        print("=== END PREFLIGHT — no installation or changes ===")
        raise SystemExit(0 if result["preflight_ready"] else 1)
    except Exception:
        raise SystemExit("PREFLIGHT UNAVAILABLE — no changes made; stop and review.")
