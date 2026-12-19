#!/usr/bin/env python3
"""Phase 7E owner-operated inventory. Read only; output contains counts,
booleans and fixed labels, never raw configs, user names, args, passwords,
rpcauth hashes, cookies, IPs, wallet data, logs or transaction IDs.
Run as root on the existing VPS only after reviewing this source.
"""
import json
import os
import re
import shutil
import subprocess
from pathlib import Path

CONF = Path("/home/bitcoin/.bitcoin/bitcoin.conf")
DATA = CONF.parent
AUTH = {"rpcuser", "rpcpassword", "rpcauth", "rpcwhitelist", "rpcwhitelistdefault"}
ROLE_NAMES = {"bc1q21fundraiser", "bc1q21fundraiser-submit"}
# Observed public baseline as of 19 Dec; these fixed URLs are observations,
# not a substitute for the independent product's approved access policy.
HEALTH_URLS = (
    ("RETAIL_HTTP", "https://www.bc1q21.com/app/"),
    ("PROFESSIONAL_HTTP", "https://professional.bc1q21.com/index.html"),
)

def summarize_config(raw):
    # This is a conservative inventory, NOT a substitute for Core's parser.
    # Any includes, scoped settings, ambiguous syntax or duplicate defaults
    # require manual reconciliation before production changes.
    options = {k: [] for k in AUTH | {"includeconf"}}
    sections = False
    ambiguous = False
    scope = ""
    for line in raw.splitlines():
        line = line.split("#", 1)[0].strip()
        if not line:
            continue
        if line.startswith("["):
            scope = line
            continue
        if "=" not in line:
            if any(k in line.lower() for k in options):
                ambiguous = True
            continue
        key, value = map(str.strip, line.split("=", 1))
        key = key.lower().lstrip("-")
        bare = key.rsplit(".", 1)[-1]
        if bare.startswith("no") and bare[2:] in options:
            ambiguous = True
            continue
        if bare not in options:
            continue
        sections |= bool(scope or "." in key)
        if not value:
            ambiguous = True
        options[bare].append(value)
    legacy = options["rpcuser"]
    auth = [v.split(":", 1)[0] for v in options["rpcauth"] if ":" in v]
    whitelisted = [v.split(":", 1)[0] for v in options["rpcwhitelist"] if ":" in v]
    users = set(legacy + auth)
    defaults = options["rpcwhitelistdefault"]
    default = "not specified" if not defaults else (
        defaults[0] if len(defaults) == 1 and defaults[0] in ("0", "1") else "ambiguous")
    ambiguous |= len(auth) != len(options["rpcauth"]) or len(whitelisted) != len(options["rpcwhitelist"]) or len(legacy) > 1 or default == "ambiguous"
    return {
        "legacy_user_entries": len(legacy),
        "legacy_password_entries": len(options["rpcpassword"]),
        "rpcauth_entries": len(options["rpcauth"]),
        "whitelist_entries": len(options["rpcwhitelist"]),
        "configured_named_users": len(users),
        "named_users_with_whitelist": len(users.intersection(whitelisted)),
        "cookie_whitelist_present": "__cookie__" in whitelisted,
        "proposed_role_name_collision": bool(ROLE_NAMES.intersection(users | set(whitelisted))),
        "whitelist_default_in_primary_config": default,
        "includes_in_primary_config": len(options["includeconf"]),
        "scoped_auth_or_include_options": sections,
        "ambiguous_auth_syntax": ambiguous,
        "manual_reconciliation_required": bool(sections or ambiguous or options["includeconf"]),
    }

def summarize_processes(argv_sets):
    auth_overrides = config_overrides = 0
    for argv in argv_sets:
        for value in argv[1:]:
            option, _, param = value.partition("=")
            k = option.lstrip("-").lower().rsplit(".", 1)[-1]
            k = k[2:] if k.startswith("no") and k[2:] in AUTH else k
            if k in AUTH or k == "includeconf":
                auth_overrides += 1
            if k == "conf" and param not in ("bitcoin.conf", str(CONF)):
                config_overrides += 1
            if k == "datadir" and param.rstrip("/") != str(DATA):
                config_overrides += 1
    return {"bitcoind_processes": len(argv_sets), "auth_or_include_command_line_options": auth_overrides,
            "other_config_or_data_path_options": config_overrides,
            "manual_reconciliation_required": len(argv_sets) != 1 or bool(auth_overrides or config_overrides)}

def summarize_nginx(raw):
    # All nginx -T output stays local in memory; matches are hints, not
    # proof of effective inheritance or live configuration after reload.
    locations = re.findall(r"(?m)^\s*location\s+([^\n{]+)\{", raw)
    loc = [x.lower().strip() for x in locations]
    return {"retail_app_location_seen": any("/app/" in x for x in loc),
            "bitcoin_api_location_seen": any("/bitcoin/" in x for x in loc),
            "professional_location_seen": any("professional" in x for x in loc),
            "professional_host_seen": bool(re.search(r"(?m)^\s*server_name\s+[^;]*(?<!\S)professional\.bc1q21\.com(?:\s|;)", raw)),
            "fundraiser_location_seen": any("fundraiser" in x for x in loc),
            "auth_basic_directive_seen": bool(re.search(r"(?m)^\s*auth_basic\s+", raw)),
            "canonical_host_seen": bool(re.search(r"(?m)^\s*server_name\s+[^;]*\bwww\.bc1q21\.com(?:\s|;)", raw))}

def summarize_ports(raw):
    local = [line.split()[3] for line in raw.splitlines() if len(line.split()) >= 5]
    core = [x.rsplit(":", 1)[0] for x in local if x.endswith(":8332")]
    return {"proposed_port_18767_in_use": any(x.endswith(":18767") for x in local),
            "core_8332_listener_count": len(core),
            "core_8332_loopback_only": bool(core) and all(x in ("127.0.0.1", "[::1]", "::1") for x in core)}

def run(*args, timeout=12):
    # Never echo stderr, stdout or commands on failure.
    try:
        p = subprocess.run(args, capture_output=True, text=True, check=False, timeout=timeout)
        return p.stdout if p.returncode == 0 else None
    except (OSError, subprocess.SubprocessError, UnicodeError):
        return None

def core(method):
    value = run("runuser", "-u", "bitcoin", "--", "bitcoin-cli", "-datadir=" + str(DATA), method)
    if value is None:
        return None
    try:
        return json.loads(value)
    except ValueError:
        return None

def version(cmd, pattern):
    raw = run(*cmd)
    m = re.search(pattern, raw or "")
    return m.group(1) if m else "unavailable"

def report(label, data):
    print(label + " " + json.dumps(data, sort_keys=True), flush=True)

def main():
    if os.geteuid() != 0:
        print("STOP: run under sudo in the existing VPS session")
        return 1
    print("=== PHASE 7E SANITIZED READ-ONLY INVENTORY ===", flush=True)
    report("VERSIONS", {"bitcoin_cli": version(("bitcoin-cli", "--version"), r"version v?(\d+\.\d+(?:\.\d+)?)"),
                        "node": version(("node", "--version"), r"^v(\d+\.\d+\.\d+)")})
    report("SERVICES", {unit: (run("systemctl", "is-active", unit) or "").strip() == "active"
                        for unit in ("nginx", "bc1q21.service")})
    mem = {}
    for line in Path("/proc/meminfo").read_text().splitlines():
        key, _, value = line.partition(":")
        if key in {"MemTotal", "MemAvailable", "SwapTotal", "SwapFree"}:
            mem[key + "_MiB"] = int(value.split()[0]) // 1024
    report("CAPACITY", {"cpu_count": os.cpu_count(), **mem,
                        "root_free_GiB": shutil.disk_usage("/").free // 2**30})
    info, states, indexes = core("getblockchaininfo"), core("getchainstates"), core("getindexinfo")
    if isinstance(info, dict) and isinstance(states, dict):
        cs = states.get("chainstates", [])
        report("CORE", {"mainnet": info.get("chain") == "main", "height": info.get("blocks"),
                        "synced": info.get("blocks") == info.get("headers") and info.get("initialblockdownload") is False,
                        "pruned": info.get("pruned"), "one_validated_chainstate": len(cs) == 1 and cs[0].get("validated") is True and cs[0].get("blocks") == info.get("blocks"),
                        "index_count": len(indexes) if isinstance(indexes, dict) else None})
    else:
        report("CORE", {"available": False})
    try:
        report("PRIMARY_CORE_CONFIG", summarize_config(CONF.read_text()))
    except (OSError, UnicodeError):
        report("PRIMARY_CORE_CONFIG", {"readable": False, "manual_reconciliation_required": True})
    argv_sets = []
    for proc in Path("/proc").glob("[0-9]*"):
        try:
            if (proc / "comm").read_text().strip() == "bitcoind":
                argv_sets.append((proc / "cmdline").read_bytes().decode("utf-8", "replace").split("\0"))
        except OSError:
            continue
    report("CORE_PROCESS", summarize_processes(argv_sets))
    ss = run("ss", "-H", "-ltn")
    report("PORTS", summarize_ports(ss) if ss is not None else {"available": False})
    # nginx -T tests/dumps config without reloading it. Capture internally.
    nginx = run("nginx", "-T")
    report("NGINX_CONFIG", {"syntax_ok": nginx is not None, **(summarize_nginx(nginx) if nginx is not None else {})})
    # At most one ordinary GET per known existing site, no auth or redirects.
    # Never display body or headers; one response is not proof of all
    # access policy or deployed artifact integrity.
    for label, url in HEALTH_URLS:
        value = run("curl", "-q", "-sS", "--max-time", "10", "-o", "/dev/null",
                    "-w", "%{http_code} %{time_total}", url)
        m = re.fullmatch(r"(\d{3}) (\d+\.\d+)", value or "")
        report(label, {"status": int(m[1]), "seconds": round(float(m[2]), 3)} if m else {"available": False})
    print("=== END READ-ONLY INVENTORY (no configuration changes or restarts) ===", flush=True)
    return 0

if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception:
        # Do not print exception locals/tracebacks from config parsing.
        print("STOP: inventory incomplete; no raw diagnostic output emitted")
        raise SystemExit(1)
