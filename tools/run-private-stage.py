#!/usr/bin/env python3
"""7J owner-approved one bounded private read-only systemd stage.
No persistent unit, enablement, writer, public route or Core restart.
"""
import hashlib
import json
import os
from pathlib import Path
import shutil
import stat
import statistics
import subprocess
import sys
import time

ACCOUNT = "bc1q21-fundraiser"
UNIT = ACCOUNT + "-stage.service"
UNIT_PATH = Path("/run/systemd/system") / UNIT
CONTROL = Path("/run/bc1q21-fundraiser-stage-control")
PRIVATE = Path("/etc/bc1q21-fundraiser")
APPROVAL = PRIVATE / "stage-approval"
MARKER = CONTROL / "stage-stop"
DIAGNOSTIC = CONTROL / "stage-diagnostics.mjs"
ACL_HELPER_SHA = "bc2231ffabfe5a8492042ac6b5cb7187a391058f9f718fc1ed449b8aa8c5037f"
ACL_HELPER_NAME = "stage-credential-access.mjs"
RUNNER_REL = "tools/run-fixed-mainnet-stage.mjs"
RPC_REL = "server/restricted-core-rpc.mjs"
RELEASE_PATH = Path("/opt/bc1q21-fundraiser/stage/release")
DIAGNOSTIC_SHA = "f130830592664194cd1c942ecdd5dd456c7edd4378e521ea09367c1f763f4a8c"
ENV = {"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LANG": "C", "LC_ALL": "C"}
HASHES = {
    "install-stage-release.py": "5dd2513cbe7f8314b1d9f3c639c79af73b2ac369dca0e8fde88b0aa513ddccce",
    "install-core-reader.py": "a25e32009398a032316a0d5e8e3810e46b634266a4e24d846a2014188156604d",
}
UNIT_RELATIVE = "infrastructure/production-candidate/bc1q21-fundraiser-stage.service.review"
BIND_LINE = b"BindReadOnlyPaths=/run/bc1q21-fundraiser-stage-control:/etc/bc1q21-fundraiser\n"
URLS = ("https://www.bc1q21.com/app/", "https://professional.bc1q21.com/index.html")
MEM_MIN = 4096 * 2**20
DISK_MIN = 20 * 2**30
PAGE_SIZE = os.sysconf("SC_PAGE_SIZE")
SWAP_IN_MAX = 16 * 2**20  # whole observation including HTTP probes and cleanup
SWAP_OUT_MAX = 4 * 2**20  # same cumulative window; tolerate tiny background activity


class Guard(RuntimeError):
    pass


def require(value, label):
    if not value:
        raise Guard(label)


def run(*args, timeout=15):
    p = subprocess.run(args, env=ENV, stdin=subprocess.DEVNULL, capture_output=True,
                       text=True, timeout=timeout, check=True)
    return p.stdout.strip()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def load(name):
    path = Path(__file__).with_name(name)
    data = path.read_bytes()
    require(digest(data) == HASHES[name], "helper-hash")
    mod = {"__name__": "pinned_" + name, "__file__": str(path)}
    exec(compile(data, str(path), "exec"), mod)
    return mod


def render_unit(review, expected):
    require(digest(review) == expected and review.endswith(b"\n") and
            b"[Install]" not in review and b"BindReadOnlyPaths=" not in review,
            "review-unit")
    # Credentials are loaded before unit-specific namespace setup in systemd
    # v255. Inside only this unit, a root-owned read-only control view
    # hides the real credential/backup directory. Do not chmod the latter.
    command = b"ExecStart=/opt/bc1q21-fundraiser/runtime/bin/node --max-old-space-size=128 "
    require(review.count(command) == 1 and b"--import" not in review, "review-exec-start")
    return (review.replace(command, command + b"--import=" + str(DIAGNOSTIC).encode() + b" ")
            + BIND_LINE + overlay_lines())


def overlay_lines():
    # Bind only the two changed source files into the temporary unit's mount
    # namespace. The installed release and all credential files stay intact.
    return b"".join(b"BindReadOnlyPaths=" + str(CONTROL / Path(rel).name).encode()
                    + b":" + str(RELEASE_PATH / rel).encode() + b"\n"
                    for rel in (RUNNER_REL, RPC_REL))


def once(data, old, new):
    require(data.count(old) == 1, "credential-overlay-source")
    return data.replace(old, new, 1)


def credential_overlays(stage):
    helper = Path(__file__).with_name(ACL_HELPER_NAME).read_bytes()
    require(digest(helper) == ACL_HELPER_SHA, "credential-helper-hash")
    runner, rpc = [(stage["RELEASE"] / rel).read_bytes() for rel in (RUNNER_REL, RPC_REL)]
    require(all(digest(data) == stage["FILES"][rel] for rel, data in
                ((RUNNER_REL, runner), (RPC_REL, rpc))), "credential-overlay-original-hash")
    helper_import = b"import {validStageCredential} from '" + str(CONTROL / ACL_HELPER_NAME).encode() + b"';\n"
    runner = helper_import + once(runner,
        b"(st.mode&0o077)||\n      (st.uid!==0&&st.uid!==process.getuid())",
        b"!(await validStageCredential(f,DIR+'/stage-approval',st))")
    rpc = helper_import + once(rpc,
        b"(st.mode&0o077)!==0||\n      (typeof process.getuid==='function'&&st.uid!==0&&st.uid!==process.getuid())",
        b"((st.mode&0o077)!==0||\n      (typeof process.getuid==='function'&&st.uid!==0&&st.uid!==process.getuid()))&&\n      !(user==='bc1q21fundraiser'&&await validStageCredential(f,path,st))")
    return {CONTROL / ACL_HELPER_NAME: helper, CONTROL / Path(RUNNER_REL).name: runner,
            CONTROL / Path(RPC_REL).name: rpc}


def diagnostic_source():
    data = Path(__file__).with_name("stage-diagnostics.mjs").read_bytes()
    require(digest(data) == DIAGNOSTIC_SHA, "diagnostic-source-hash")
    return data


def root_dir(path):
    s = path.lstat()
    return stat.S_ISDIR(s.st_mode) and s.st_uid == 0 and not s.st_mode & 0o022


def exclusive(path, data, mode):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, mode)
    try:
        with os.fdopen(fd, "wb") as f:
            os.fchmod(f.fileno(), mode)
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
    except (Exception, KeyboardInterrupt):
        # Only remove our O_EXCL-created partial file, never a preexisting one.
        path.unlink(missing_ok=True)
        raise


def unit_absent():
    return (run("systemctl", "show", "--property=LoadState", "--value", UNIT) == "not-found"
            and not any(os.path.lexists(p) for p in (
                UNIT_PATH, Path("/etc/systemd/system") / UNIT,
                Path("/etc/systemd/system") / (UNIT + ".d"),
                Path("/run/systemd/system") / (UNIT + ".d"))))


def props():
    keys = "FragmentPath,DropInPaths,LoadState,Type,User,Group,ActiveState,UnitFileState,Restart,MemoryMax,MemoryHigh,TasksMax,LimitNOFILE"
    return dict(line.split("=", 1) for line in run("systemctl", "show", "--all", "--property=" + keys, UNIT).splitlines()
                if "=" in line)


def effective_unit():
    p = props()
    expected = {"FragmentPath": str(UNIT_PATH), "DropInPaths": "", "LoadState": "loaded",
                "Type": "oneshot", "User": ACCOUNT, "Group": ACCOUNT, "ActiveState": "inactive",
                "UnitFileState": "static", "Restart": "no", "MemoryMax": str(256 * 2**20),
                "MemoryHigh": str(192 * 2**20), "TasksMax": "32", "LimitNOFILE": "128"}
    # Fixed review file plus no drop-ins; check essential effective properties.
    mismatches = sorted(k for k, v in expected.items() if p.get(k) != v)
    if mismatches:
        print("STAGE_EFFECTIVE_UNIT_REVIEW", json.dumps(mismatches), flush=True)
    return not mismatches


def verify_reader_state(reader, prep):
    reader["safe_root"]()
    require(set(PRIVATE.iterdir()) == {reader["BACKUP"], reader["CREDENTIAL"], reader["STATE"]},
            "unexpected-private-state")
    old, _ = reader["read_file"](reader["BACKUP"], 0, 0)
    credential, _ = reader["read_file"](reader["CREDENTIAL"], 0, 0)
    data, _ = reader["read_file"](reader["STATE"], 0, 0)
    state = json.loads(data)
    current, _ = reader["read_file"](reader["CONF"], state["uid"], state["gid"])
    require(state["mode"] == 0o600 and digest(old) == state["original_sha256"]
            and digest(current) == state["candidate_sha256"] and digest(credential) == state["credential_sha256"]
            and prep["config_ready"](old.decode("utf-8")), "reader-state-integrity")
    reader["product_checks"](prep, credential)
    return credential


def resource_sample():
    available = int(next(line.split()[1] for line in Path("/proc/meminfo").read_text().splitlines()
                         if line.startswith("MemAvailable:"))) * 1024
    swap = dict(line.split() for line in Path("/proc/vmstat").read_text().splitlines()
                if line.startswith(("pswpin ", "pswpout ")))
    cpu = tuple(map(int, Path("/proc/stat").read_text().splitlines()[0].split()[1:9]))
    return {"mem": available, "disk": shutil.disk_usage("/opt").free, "swap": (int(swap["pswpin"]), int(swap["pswpout"])),
            "cpu": cpu}


def cpu_sample(previous, current):
    delta = [b-a for a, b in zip(previous["cpu"], current["cpu"])]
    total = sum(delta)
    require(total > 0 and all(n >= 0 for n in delta), "resource-sample")
    return 100 * delta[3] / total, 100 * delta[4] / total


def resource_report(sample, base):
    swap_in, swap_out = (b-a for a, b in zip(base["swap"], sample["swap"]))
    return {"availableMiB": sample["mem"] // 2**20,
            "diskFreeGiB": sample["disk"] // 2**30,
            "swapInPages": swap_in, "swapOutPages": swap_out,
            "swapInKiB": swap_in * PAGE_SIZE // 1024,
            "swapInBudgetKiB": SWAP_IN_MAX // 1024,
            "swapOutKiB": swap_out * PAGE_SIZE // 1024,
            "swapOutBudgetKiB": SWAP_OUT_MAX // 1024,
            "memoryOK": sample["mem"] >= MEM_MIN,
            "diskOK": sample["disk"] >= DISK_MIN,
            "swapOK": (0 <= swap_in * PAGE_SIZE <= SWAP_IN_MAX and
                       0 <= swap_out * PAGE_SIZE <= SWAP_OUT_MAX)}


def resources_ok(sample, base):
    report = resource_report(sample, base)
    return all(report[key] for key in ("memoryOK", "diskOK", "swapOK"))


def require_resources(sample, base, label):
    if not resources_ok(sample, base):
        print("PRIVATE_STAGE_RESOURCE_REVIEW", label,
              json.dumps(resource_report(sample, base), sort_keys=True), flush=True)
        raise Guard(label)


def product_latencies():
    result = []
    for url in URLS:
        raw = run("curl", "-q", "-sS", "--proto", "=https", "--tlsv1.2", "--max-time", "4",
                  "-o", "/dev/null", "-w", "%{http_code} %{time_total}", url, timeout=6)
        code, elapsed = raw.split()
        require(code == "200", "product-http")
        duration = float(elapsed)
        require(0 <= duration <= 4.5, "product-latency")
        result.append(duration)
    return result


def establish_baseline():
    # HTTP probes themselves create CPU load on the shared host. Keep their
    # latency and resource checks, but measure quiet capacity separately.
    base = resource_sample()
    require_resources(base, base, "shared-host-baseline")
    observations = [product_latencies() for _ in range(5)]
    baseline = [statistics.median(row[i] for row in observations) for i in range(2)]
    quiet_start = resource_sample()
    require_resources(quiet_start, base, "shared-host-baseline-probe-resources")
    time.sleep(5)
    before = resource_sample()
    idle, wait = cpu_sample(quiet_start, before)
    print("PRIVATE_STAGE_QUIET_BASELINE", json.dumps({
        "cpuIdlePct": round(idle, 2), "ioWaitPct": round(wait, 2),
        **resource_report(before, base),
        "resourcesOK": resources_ok(before, base),
    }, sort_keys=True), flush=True)
    require(resources_ok(before, base) and idle >= 50 and wait <= 10,
            "shared-host-baseline-load")
    return base, baseline


def cgroup_sample():
    group = Path("/sys/fs/cgroup/system.slice") / UNIT
    try:
        # A newly allocated or already drained cgroup is not evidence of a
        # running service. Don't race the manager setting limits before it
        # attaches the process; require an actual populated observation.
        events_state = dict(line.split() for line in (group / "cgroup.events").read_text().splitlines())
        if events_state["populated"] == "0":
            return None
        require(events_state["populated"] == "1", "cgroup-population")
        require((group / "memory.max").read_text().strip() == str(256 * 2**20)
                and (group / "memory.high").read_text().strip() == str(192 * 2**20)
                and (group / "pids.max").read_text().strip() == "32", "effective-cgroup-limits")
        quota, period = map(int, (group / "cpu.max").read_text().split())
        require(quota > 0 and period > 0 and quota * 4 == period, "effective-cpu-limit")
        events = dict(line.split() for line in (group / "memory.events").read_text().splitlines())
        require(int(events["oom"]) == int(events["oom_kill"]) == 0, "stage-oom")
        peak_file = group / "memory.peak"
        mem = int((peak_file if peak_file.exists() else group / "memory.current").read_text())
        cpu = int(dict(line.split() for line in (group / "cpu.stat").read_text().splitlines())["usage_usec"])
        return mem, cpu
    except FileNotFoundError:
        return None  # short-lived cgroup may disappear during a sample


def approved_marker(now_ms):
    return json.dumps({"schema": 1, "purpose": "bc1q21-fundraiser-fixed-readonly-stage-v1",
                       "expiresMs": now_ms + 180000}, separators=(",", ":")).encode() + b"\n"


def validated_aggregate(message):
    prefix = "FIXED_READONLY_STAGE_PASS "
    require(message.startswith(prefix), "stage-result-prefix")
    v = json.loads(message[len(prefix):])
    require(set(v) == {"scope", "verifiedOutputs", "totalSats", "elapsedMs", "coreCalls",
                       "indexRequests", "complete", "totalElapsedMs"}
            and v["scope"] == "fixed-public-fixture-only" and v["complete"] is False, "stage-result-shape")
    for k, lo, hi in (("verifiedOutputs", 1, 16), ("totalSats", 1, 2100000000000000),
                      ("elapsedMs", 0, 40000), ("coreCalls", 1, 72),
                      ("indexRequests", 1, 28), ("totalElapsedMs", 0, 70000)):
        require(type(v[k]) is int and lo <= v[k] <= hi, "stage-result-budget")
    require(v["totalElapsedMs"] >= v["elapsedMs"], "stage-result-timing")
    return v


def read_aggregate(since, uid):
    raw = run("journalctl", "--unit", UNIT, "--since", "@" + str(since), "--lines=100",
              "--output=json", "--no-pager", timeout=15)
    messages = []
    for line in raw.splitlines():
        item = json.loads(line)
        msg = item.get("MESSAGE")
        if (item.get("_SYSTEMD_UNIT") == UNIT and item.get("_UID") == str(uid)
                and isinstance(msg, str) and msg.startswith("FIXED_READONLY_STAGE_PASS ")):
            messages.append(msg)
    require(len(messages) == 1, "single-stage-aggregate")
    return validated_aggregate(messages[0])


def read_diagnostic(since, uid):
    # Emit only allowlisted keys/types from the dedicated service journal.
    raw = run("journalctl", "--unit", UNIT, "--since", "@" + str(since), "--lines=100",
              "--output=json", "--no-pager", timeout=15)
    prefix = "FIXED_READONLY_STAGE_DIAGNOSTIC "
    messages = []
    for line in raw.splitlines():
        item = json.loads(line)
        msg = item.get("MESSAGE")
        if (item.get("_SYSTEMD_UNIT") == UNIT and item.get("_UID") == str(uid)
                and isinstance(msg, str) and msg.startswith(prefix)):
            messages.append(json.loads(msg[len(prefix):]))
    require(len(messages) == 1, "single-stage-diagnostic")
    v = messages[0]
    require(isinstance(v, dict) and set(v) == {"context", "approval", "reader", "control",
            "stopMarker", "requestCount", "lastRequest", "exitCode"}, "diagnostic-shape")
    errors = {"ENOENT", "EACCES", "EPERM", "ECONNREFUSED", "ETIMEDOUT", "ENETUNREACH", "ENOTFOUND",
              "EAI_AGAIN", "CERT_HAS_EXPIRED", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "SELF_SIGNED_CERT_IN_CHAIN",
              "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_SOCKET", "AbortError", "TimeoutError", "other"}
    c = v["context"]
    require(isinstance(c, dict) and set(c) == {"node24", "nonRoot", "credentialDirMatches", "expectedArgument"}
            and all(type(x) is bool for x in c.values()), "diagnostic-context")
    for key in ("approval", "reader", "control", "stopMarker"):
        m = v[key]
        require(isinstance(m, dict) and type(m.get("present")) is bool, "diagnostic-metadata")
        if m["present"]:
            bools = {"present", "regular", "directory", "privateMode", "rootOwned", "serviceOwned", "notGroupWorldWritable"}
            require(set(m) == bools | {"size"} and all(type(m[k]) is bool for k in bools)
                    and (m["size"] is None or type(m["size"]) is int and 0 <= m["size"] <= 2**30), "diagnostic-metadata")
        else:
            require(set(m) == {"present", "error"} and m["error"] in errors, "diagnostic-metadata-error")
    require(type(v["requestCount"]) is int and 0 <= v["requestCount"] <= 128 and
            type(v["exitCode"]) is int and 0 <= v["exitCode"] <= 255, "diagnostic-count")
    req = v["lastRequest"]
    require((req is None and v["requestCount"] == 0) or (isinstance(req, dict) and v["requestCount"] > 0
            and set(req) == {"kind", "method", "httpStatus", "error"}
            and req["kind"] in {"core", "mempool.space", "blockstream.info", "other"}
            and req["method"] in {None, "other", "getblockchaininfo", "getchainstates", "validateaddress", "getblockhash",
                    "getrawtransaction", "decoderawtransaction", "gettxout", "getnetworkinfo"}
            and (req["httpStatus"] is None or type(req["httpStatus"]) is int and 100 <= req["httpStatus"] <= 599)
            and (req["error"] is None or req["error"] in errors)), "diagnostic-request")
    return v


def ensure_stopped():
    run("systemctl", "--no-ask-password", "stop", UNIT, timeout=15)
    for prop in ("MainPID", "ControlPID"):
        require(run("systemctl", "show", "--property=" + prop, "--value", UNIT) == "0", "stage-process-remains")
    require(UNIT not in run("systemctl", "list-jobs", "--no-legend"), "stage-job-remains")
    if run("systemctl", "show", "--property=ActiveState", "--value", UNIT) == "failed":
        run("systemctl", "reset-failed", UNIT, timeout=15)
    require(run("systemctl", "show", "--property=ActiveState", "--value", UNIT) == "inactive", "stage-not-inactive")


def observe(base, baseline, started):
    # One start only; never reissue it if the process fails or reports unavailable.
    previous = resource_sample()
    require_resources(previous, base, "shared-host-resources")
    bad_cpu = 0
    bad_latency = [0, 0]
    min_mem = previous["mem"]
    peak_mem = peak_cpu = 0
    observed = False
    until = time.monotonic() + 78
    next_host = time.monotonic() + 1
    next_http = next_host
    while started.poll() is None:
        require(time.monotonic() < until, "stage-observer-deadline")
        # Observe a short-lived cgroup promptly, but preserve one-second CPU intervals.
        c = cgroup_sample()
        if c is not None:
            observed = True
            peak_mem, peak_cpu = max(peak_mem, c[0]), max(peak_cpu, c[1])
        if time.monotonic() >= next_host:
            current = resource_sample()
            require_resources(current, base, "shared-host-resources")
            idle, wait = cpu_sample(previous, current)
            previous = current
            bad_cpu = bad_cpu + 1 if idle < 50 or wait > 10 else 0
            require(bad_cpu < 3, "shared-host-cpu-or-io")
            min_mem = min(min_mem, current["mem"])
            next_host = time.monotonic() + 1
        if time.monotonic() >= next_http and started.poll() is None:
            for i, elapsed in enumerate(product_latencies()):
                bad_latency[i] = bad_latency[i] + 1 if elapsed > max(.5, 3 * baseline[i]) else 0
                require(bad_latency[i] < 2, "shared-product-latency")
            next_http = time.monotonic() + 2
        time.sleep(.1)
    require(started.wait(timeout=5) == 0, "stage-start-failed")
    require(observed, "stage-cgroup-not-observed")
    return {"observedMemoryPeakMiB": round(peak_mem / 2**20, 2),
            "observedCpuUseMs": round(peak_cpu / 1000, 2),
            "minSharedAvailableMiB": min_mem // 2**20, "cgroupLimitsObserved": True}


def supervise():
    stage, reader = load("install-stage-release.py"), load("install-core-reader.py")
    runtime, prep = stage["pinned_runtime"](), reader["prep_module"]()
    service_uid, gid = runtime["check_identity"]()
    stage["check_runtime_tree"](runtime, gid, True)
    stage["check_release"](gid)
    require(runtime["run"]("/usr/sbin/runuser", "-u", ACCOUNT, "--", "/usr/bin/env", "-i",
                           "PATH=/usr/bin:/bin", "LANG=C", str(stage["NODE"]), "--version", timeout=15)
            == runtime["VERSION"], "private-runtime-version")
    credential = verify_reader_state(reader, prep)
    require(unit_absent() and not os.path.lexists(CONTROL) and not os.path.lexists(APPROVAL)
            and root_dir(Path("/run")) and root_dir(Path("/run/systemd"))
            and root_dir(UNIT_PATH.parent), "stage-activation-path-collision")
    require(all(run("systemctl", "show", "--property=NeedDaemonReload", "--value", u) == "no"
                for u in ("bitcoind.service", "bc1q21.service", "nginx.service")), "existing-unit-reload-pending")
    review = (stage["RELEASE"] / UNIT_RELATIVE).read_bytes()
    unit = render_unit(review, stage["FILES"][UNIT_RELATIVE])
    require(stage["RELEASE"] == RELEASE_PATH, "credential-overlay-release-path")
    diagnostic = diagnostic_source()
    overlays = credential_overlays(stage)
    base, baseline = establish_baseline()

    control_created = diagnostic_created = unit_created = approval_created = loaded = False
    created_overlays = {}
    started = None
    approval = b""
    failure = None
    aggregate = measurements = None
    phase = "control-directory"
    try:
        CONTROL.mkdir(mode=0o700)
        control_created = True
        CONTROL.chmod(0o755)
        require(root_dir(CONTROL), "private-control-identity")
        exclusive(DIAGNOSTIC, diagnostic, 0o444)
        diagnostic_created = True
        phase = "credential-overlay-files"
        for path, data in overlays.items():
            exclusive(path, data, 0o444)
            created_overlays[path] = data
            # Syntax check only; no stage code or credential access.
            runtime["run"]("/usr/sbin/runuser", "-u", ACCOUNT, "--", "/usr/bin/env", "-i",
                           "PATH=/usr/bin:/bin", "LANG=C", str(stage["NODE"]), "--check", str(path), timeout=15)
        phase = "temporary-unit"
        exclusive(UNIT_PATH, unit, 0o644)
        unit_created = True
        phase = "unit-syntax"
        run("systemd-analyze", "verify", str(UNIT_PATH), timeout=30)
        phase = "manager-reload"
        run("systemctl", "daemon-reload", timeout=30)
        loaded = True
        phase = "effective-unit"
        require(effective_unit(), "effective-stage-unit")
        require_resources(resource_sample(), base, "pre-stage-host-resources")
        phase = "short-lived-approval"
        approval = approved_marker(int(time.time() * 1000))
        exclusive(APPROVAL, approval, 0o600)
        approval_created = True
        since = int(time.time())
        print("PRIVATE_STAGE_BASELINE_PASS_ONE_BOUNDED_START", flush=True)
        phase = "stage-start-observation"
        started = subprocess.Popen(["systemctl", "--no-ask-password", "start", UNIT],
                                   env=ENV, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        measurements = observe(base, baseline, started)
        phase = "aggregate-evidence"
        aggregate = read_aggregate(since, service_uid)
    except (Exception, KeyboardInterrupt) as exc:
        failure = str(exc) if isinstance(exc, Guard) else "stage-operation-unavailable"
        print("PRIVATE_STAGE_PHASE_REVIEW", phase, failure, flush=True)
    finally:
        # Revoke stage only, not Core or either live product. Independent
        # steps ensure a marker or approval cleanup error never skips stop.
        clean = True
        if control_created:
            try:
                if not os.path.lexists(MARKER):
                    exclusive(MARKER, b"", 0o644)
            except Exception:
                clean = False
        if approval_created:
            try:
                require(reader["read_file"](APPROVAL, 0, 0)[0] == approval, "approval-changed")
                APPROVAL.unlink()
            except Exception:
                clean = False
        stopped = True
        if loaded or started is not None:
            try:
                ensure_stopped()
                if started is not None:
                    started.wait(timeout=5)
            except Exception:
                clean = stopped = False
        if started is not None:
            try:
                print("PRIVATE_STAGE_START_DIAGNOSTIC", json.dumps(read_diagnostic(since, service_uid), sort_keys=True), flush=True)
            except Exception:
                print("PRIVATE_STAGE_DIAGNOSTIC_UNAVAILABLE", flush=True)
        if unit_created and stopped:
            try:
                require(UNIT_PATH.read_bytes() == unit, "stage-unit-changed")
                UNIT_PATH.unlink()
                run("systemctl", "daemon-reload", timeout=30)
                require(unit_absent(), "stage-unit-remains")
            except Exception:
                clean = False
        if control_created and clean and stopped:
            try:
                expected = {MARKER} | set(created_overlays) | ({DIAGNOSTIC} if diagnostic_created else set())
                require(set(CONTROL.iterdir()) == expected
                        and stat.S_ISREG(MARKER.lstat().st_mode), "unexpected-stage-control-content")
                if diagnostic_created:
                    require(stat.S_ISREG(DIAGNOSTIC.lstat().st_mode) and DIAGNOSTIC.read_bytes() == diagnostic,
                            "diagnostic-file-changed")
                    DIAGNOSTIC.unlink()
                for path, data in created_overlays.items():
                    require(stat.S_ISREG(path.lstat().st_mode) and path.read_bytes() == data,
                            "credential-overlay-changed")
                    path.unlink()
                MARKER.unlink()
                CONTROL.rmdir()
            except Exception:
                clean = False
        if clean:
            print("PRIVATE_STAGE_APPROVAL_REMOVED_UNIT_UNLOADED", flush=True)
        else:
            failure = "stage-cleanup-review-required"
            print("STAGE_REQUIRES_OWNER_CLEANUP_REVIEW", flush=True)
    try:
        reader["product_checks"](prep, credential)
        require_resources(resource_sample(), base, "post-stage-host-resources")
        require(all(lat <= max(.5, 3 * baseline[i]) for i, lat in enumerate(product_latencies())),
                "post-stage-product-latency")
        final_resources = resource_sample()
        require_resources(final_resources, base, "post-stage-host-resources")
        print("PRIVATE_STAGE_FINAL_RESOURCES", json.dumps(resource_report(final_resources, base),
                                                          sort_keys=True), flush=True)
        print("CORE_RETAIL_PROFESSIONAL_POSTCHECK_PASS", flush=True)
    except Exception:
        failure = "post-stage-health-review-required"
    if failure:
        raise Guard(failure)
    print("PRIVATE_FIXED_READONLY_STAGE_PASS", json.dumps(aggregate, sort_keys=True))
    print("PRIVATE_STAGE_OBSERVATION", json.dumps(measurements, sort_keys=True))
    print("NO_WRITER_PUBLIC_ROUTE_OR_CORE_RESTART")


if __name__ == "__main__":
    try:
        require(sys.argv[1:] == ["--owner-approved-one-shot-stage"] and os.geteuid() == 0
                and int(os.environ.get("SUDO_UID", "0")) > 0, "explicit-owner-approval-required")
        os.umask(0o077)
        os.environ.clear()
        os.environ.update(ENV)
        supervise()
    except Guard as exc:
        raise SystemExit("PRIVATE STAGE STOPPED — " + str(exc) + " — no automatic retry")
    except (Exception, KeyboardInterrupt):
        raise SystemExit("PRIVATE STAGE STOPPED — owner review required; no raw diagnostics or automatic retry")
