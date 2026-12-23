#!/usr/bin/env python3
"""8F-A: supervised, read-only readiness gate after a completed owner pilot.
Reuses the exact 8D health/role and 7U artifact checks. No address, wallet,
transaction or signed-packet query; no new approval, service or RPC write.
This is an inventory, not an authorization to deploy or spend.
"""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

CONFIRMED_SHA = "95c960ddbcfd559562584dc06f5f3d3433c546592381a93db07e747669cbb6ed"
ENV = {"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LANG": "C", "LC_ALL": "C"}
class Stop(RuntimeError): pass

def require(ok, label):
    if not ok:
        raise Stop(label)

def load_confirmed():
    p = Path(__file__).resolve().with_name("run-owner-confirmed-release.py")
    raw = p.read_bytes()
    require(0 < len(raw) <= 131072 and hashlib.sha256(raw).hexdigest() == CONFIRMED_SHA,
            "confirmed-helper-hash")
    ns = {"__name__": "pinned_confirmed_release", "__file__": str(p)}
    exec(compile(raw, str(p), "exec"), ns)
    return ns

def components():
    c = load_confirmed()
    lr = c["load_release"]()
    ro = lr["load"]("run-owner-release-observation.py", lr["OBSERVATION_SHA"])
    rec = ro["load_reconciliation"]()
    b = rec["load_broadcast"]()
    pf = b["load_preflight"]()
    up = pf["load"]("upgrade-private-pilot-release.py")
    rel = up["load"]("install-private-pilot-release.py")
    old, new = up["manifests"](rel)
    obs = up["load"]("run-private-reader-observation.py")
    stage = rel["load_stage"]()
    runtime = stage["pinned_runtime"]()
    sub = obs["load"]("install-core-submitter.py")
    monitor = obs["load"]("run-private-stage.py")
    reader, prep = sub["load_reader"]()
    ro["bind_current_product_checks"](reader)
    return c, lr, b, up, rel, old, new, obs, stage, runtime, sub, monitor, reader, prep

def retained_snapshot(c, lr, b, state, archive, uid, gid):
    """Record the currently retained marker identities and archive bytes.
    Does not claim historical chain receipt or that the recipient is unspent.
    Prior 8D owner reconciliation is not repeated or used to spend again.
    """
    require(b["marker_state"](state, uid, gid) == "pending-retained", "release-marker-missing")
    marker_id = lr["identity"](state / "submission-pending")
    record = c["read_archive"](archive)
    x = json.loads(record)
    f, p = x["funding"], x["acceptance"]
    # The existing reviewed validator checks internal linkage and accounting.
    c["validate_record"](record, f["enrollmentDigest"], f["fundingTxid"], f["fundingDigest"],
                         x["signedReleaseTxid"], x["signedReleaseDigest"], f["locktime"],
                         x["destination"], p["feeSats"])
    archive_id = lr["identity"](archive / "funding-state" / "submission-pending")
    require(lr["verify_archive"](archive, b["marker_state"], uid, gid, archive_id, record),
            "funding-archive-invalid")
    require(marker_id[:2] != archive_id[:2], "marker-identity-collision")
    return marker_id, archive_id, hashlib.sha256(record).digest()

def edge_clear(nginx_config, listeners):
    # A tentative isolated port and namespace. Include any mention of
    # Fundraiser in effective configuration as a blocker for manual review.
    require(isinstance(nginx_config, str) and "server" in nginx_config and
            not re.search(r"fundraiser|18767", nginx_config, re.I), "edge-namespace-collision")
    endpoints = [line.split()[3] for line in listeners.splitlines() if len(line.split()) >= 5]
    require(endpoints and not any(s.endswith(":18767") for s in endpoints), "candidate-port-collision")

def edge():
    def run(*args):
        return subprocess.run(args, env=ENV, stdin=subprocess.DEVNULL, capture_output=True,
                              text=True, check=True, timeout=20).stdout
    edge_clear(run("/usr/sbin/nginx", "-T"), run("/usr/bin/ss", "-H", "-ltn"))

def main():
    require(sys.argv[1:] == ["--owner-approved-readiness-only"] and os.geteuid() == 0
            and int(os.environ.get("SUDO_UID", "0")) > 0, "explicit-owner-sudo")
    os.umask(0o077)
    os.environ.clear()
    os.environ.update(ENV)
    print("=== PHASE 8F-A READ-ONLY READINESS ===", flush=True)
    (c, lr, b, up, rel, old, new, obs, stage, runtime, sub, monitor, reader, prep) = components()
    runtime["check_fixed_tools"]()
    uid, gid = runtime["check_identity"]()
    state, archive = obs["STATE"], lr["ARCHIVE"]
    private = up["PRIVATE"]
    up["check_dir"](private, gid)
    fd = os.open(private, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        retained = retained_snapshot(c, lr, b, state, archive, uid, gid)

        def quiet(*_):
            require(retained == retained_snapshot(c, lr, b, state, archive, uid, gid),
                    "retained-pilot-changed")
            require(obs["unit_absent"]() and monitor["unit_absent"](), "prior-unit-present")
            require(not any(os.path.lexists(p) for p in (
                sub["ROOT"]/"pilot-approval", sub["ROOT"]/"stage-approval", obs["SOCKET_DIR"],
                obs["CONTROL"], Path("/run/bc1q21-fundraiser-stage-control"))), "prior-activation-present")
            require(reader["no_core_job"](), "core-job-in-progress")

        # Reconcile only the known retained markers, as in the 8D confirmed
        # receipt check. Never run or alter the historical installers.
        def verify():
            orig_rel, orig_sub = rel["no_unit"], sub["no_private_activation"]
            rel["no_unit"] = sub["no_private_activation"] = quiet
            try:
                up["safety"](rel, obs, monitor, sub, reader, prep, runtime, uid)
                require(runtime["check_identity"]() == (uid, gid), "account-changed")
                require(rel["host_baseline"](stage, runtime, runtime["preflight_inventory"]()),
                        "host-baseline")
                rel["verify_existing"](stage, runtime, gid, True)
                up["verify_layout"](old, new, gid, True)
                # Only the existing read-only role/denial probes. No
                # credentials are delivered or emitted, no real tx is used.
                obs["verify_post_submitter"](sub, reader, prep)
                up["safety"](rel, obs, monitor, sub, reader, prep, runtime, uid)
            finally:
                rel["no_unit"], sub["no_private_activation"] = orig_rel, orig_sub

        verify()
        print("PASS: previous pilot archive, retained markers, V1/V2/runtime and role policy", flush=True)
        print("PASS: Core validated/mainnet/synced, Retail and Professional, retired routes remain 410", flush=True)
        edge()
        print("PASS: tentative Fundraiser edge namespace and port clear", flush=True)
        base, lat = monitor["establish_baseline"]()
        verify()
        edge()
        monitor["require_resources"](monitor["resource_sample"](), base, "post-readiness-resource")
        require(all(v <= max(.5, 3 * lat[i]) for i, v in enumerate(monitor["product_latencies"]())),
                "post-readiness-latency")
        quiet()
        print("PHASE_8F_A_READINESS_PASS -- no install, activation, configuration change, or spend", flush=True)
    finally:
        os.close(fd)

if __name__ == "__main__":
    try:
        main()
    except BaseException as exc:
        # Only the fixed local labels can be printed. Nested exceptions may
        # contain paths/diagnostic details; never emit their contents.
        if isinstance(exc, Stop):
            print("STOP: " + str(exc), file=sys.stderr)
        else:
            print("STOP: readiness guard failed; no raw diagnostic output", file=sys.stderr)
        raise SystemExit(1)
