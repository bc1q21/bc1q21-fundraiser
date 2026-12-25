import importlib.util
import json
import os
import subprocess
import tempfile
import shutil
import unittest
from pathlib import Path
from unittest.mock import patch, MagicMock

spec = importlib.util.spec_from_file_location(
    "private_stage", Path(__file__).resolve().parents[1] / "tools/run-private-stage.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
REVIEW = Path(__file__).resolve().parents[1] / mod.UNIT_RELATIVE
REVIEW_SHA = "3a65a1539d3d6f11acbda8136fef80cad1dd832f9c3f3e81cad758f3d78e7e7d"


class PrivateStageTests(unittest.TestCase):
    def historical_release(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        root = Path(d.name)
        for rel in mod.load("install-stage-release.py")["FILES"]:
            archive = REVIEW.parents[2]/"tests/fixtures/phase-7h"/rel
            source = archive if archive.is_file() else REVIEW.parents[2]/rel
            target = root/rel
            target.parent.mkdir(parents=True,exist_ok=True)
            shutil.copyfile(source,target)
        return root

    def test_render_only_readonly_bind_and_preload_no_enablement(self):
        old = REVIEW.read_bytes()
        rendered = mod.render_unit(old, REVIEW_SHA)
        self.assertEqual(rendered.replace(b"--import=" + str(mod.DIAGNOSTIC).encode() + b" ", b""), old + mod.BIND_LINE + mod.overlay_lines())
        self.assertIn(b"--import=" + str(mod.DIAGNOSTIC).encode() + b" ", rendered)
        self.assertIn(b"LoadCredential=core-reader:/etc/bc1q21-fundraiser/core-reader", rendered)
        self.assertIn(b"LoadCredential=stage-approval:/etc/bc1q21-fundraiser/stage-approval", rendered)
        self.assertNotIn(b"[Install]", rendered)
        with self.assertRaises(mod.Guard):
            mod.render_unit(old + b"ExecStart=/bin/sh\n", REVIEW_SHA)

    def test_credential_overlays_are_exact_pinned_changes(self):
        stage = mod.load("install-stage-release.py")
        stage["RELEASE"] = self.historical_release()
        files = mod.credential_overlays(stage)
        self.assertEqual({p.name for p in files}, {mod.ACL_HELPER_NAME,
                         Path(mod.RUNNER_REL).name, Path(mod.RPC_REL).name})
        self.assertEqual(mod.digest(files[mod.CONTROL/mod.ACL_HELPER_NAME]),mod.ACL_HELPER_SHA)
        for relative in (mod.RUNNER_REL,mod.RPC_REL):
            original = (stage["RELEASE"]/relative).read_bytes()
            self.assertEqual(mod.digest(original),stage["FILES"][relative])
            patched = files[mod.CONTROL/Path(relative).name]
            self.assertIn(b"await validStageCredential",patched)
            subprocess.run(["node","--input-type=module","--check"],input=patched,check=True)
        fake = dict(stage, FILES={**stage["FILES"],mod.RPC_REL:"0"*64})
        with self.assertRaises(mod.Guard):
            mod.credential_overlays(fake)
        self.assertIn(b"BindReadOnlyPaths=",mod.overlay_lines())
        self.assertEqual(mod.overlay_lines().count(b"BindReadOnlyPaths="),2)

    def test_diagnostic_preload_preserves_fetch_and_redacts(self):
        source = Path(mod.__file__).with_name("stage-diagnostics.mjs")
        self.assertEqual(mod.digest(mod.diagnostic_source()), mod.DIAGNOSTIC_SHA)
        code = """
const secret='synthetic-secret-must-not-appear';
const url='http://127.0.0.1:8332/';
const options={method:'POST',headers:{authorization:secret},body:JSON.stringify({method:'getblockchaininfo',params:[secret]})};
const response={status:200};
globalThis.fetch=async(u,o)=>{if(u!==url||o!==options)throw Error('changed request');return response;};
await import(SOURCE);
if(await fetch(url,options)!==response)throw Error('changed response');
""".replace("SOURCE", json.dumps(source.as_uri()))
        p = subprocess.run(["node", "--input-type=module", "-e", code], capture_output=True, text=True, check=True)
        self.assertNotIn("synthetic-secret", p.stderr + p.stdout)
        line = next(x for x in p.stderr.splitlines() if x.startswith("FIXED_READONLY_STAGE_DIAGNOSTIC "))
        result = json.loads(line.split(" ", 1)[1])
        self.assertEqual(result["lastRequest"], {"kind":"core", "method":"getblockchaininfo", "httpStatus":200, "error":None})
        self.assertEqual(result["requestCount"], 1)
        journal = json.dumps({"_SYSTEMD_UNIT":mod.UNIT,"_UID":"1001","MESSAGE":line})
        with patch.object(mod,"run",return_value=journal):
            self.assertEqual(mod.read_diagnostic(1,1001),result)
        result["lastRequest"]["method"]="synthetic-secret"
        journal = json.dumps({"_SYSTEMD_UNIT":mod.UNIT,"_UID":"1001","MESSAGE":"FIXED_READONLY_STAGE_DIAGNOSTIC "+json.dumps(result)})
        with patch.object(mod,"run",return_value=journal), self.assertRaises(mod.Guard):
            mod.read_diagnostic(1,1001)

    def test_exact_approval(self):
        self.assertEqual(json.loads(mod.approved_marker(1800000000000)),
                         {"schema": 1, "purpose": "bc1q21-fundraiser-fixed-readonly-stage-v1",
                          "expiresMs": 1800000180000})

    def test_result_schema_and_bounds(self):
        result = {"scope": "fixed-public-fixture-only", "verifiedOutputs": 9, "totalSats": 318987,
                  "elapsedMs": 1000, "coreCalls": 40, "indexRequests": 22,
                  "complete": False, "totalElapsedMs": 1300}
        def msg(**updates):
            return "FIXED_READONLY_STAGE_PASS " + json.dumps({**result, **updates})
        self.assertEqual(mod.validated_aggregate(msg()), result)
        for alteration in ({"verifiedOutputs": 0}, {"coreCalls": 73}, {"indexRequests": 29},
                           {"complete": True}, {"secret": "synthetic"}, {"totalElapsedMs": 900}):
            with self.assertRaises(mod.Guard):
                mod.validated_aggregate(msg(**alteration))

    def test_exclusive_approval_file(self):
        with tempfile.TemporaryDirectory() as directory:
            p = Path(directory) / "approval"
            mod.exclusive(p, b"synthetic", 0o600)
            self.assertEqual(p.stat().st_mode & 0o777, 0o600)
            with self.assertRaises(FileExistsError):
                mod.exclusive(p, b"different", 0o600)
            self.assertEqual(p.read_bytes(), b"synthetic")

    def test_resource_abort_guards(self):
        base = {"mem": mod.MEM_MIN, "disk": mod.DISK_MIN, "swap": (2, 3),
                "cpu": (0, 0, 0, 0, 0, 0, 0, 0)}
        self.assertTrue(mod.resources_ok(base, base))
        for delta in ({"mem": mod.MEM_MIN-1}, {"disk": mod.DISK_MIN-1},
                      {"swap": (2, 3 + mod.SWAP_OUT_MAX // mod.PAGE_SIZE + 1)}):
            self.assertFalse(mod.resources_ok({**base, **delta}, base))
        self.assertEqual(mod.cpu_sample(base, {**base, "cpu": (20, 0, 0, 75, 5, 0, 0, 0)}),
                         (75.0, 5.0))

    def test_bounded_cumulative_swap_readbacks_and_writes(self):
        base = {"mem": mod.MEM_MIN, "disk": mod.DISK_MIN, "swap": (1000, 100)}
        budget = mod.SWAP_IN_MAX // mod.PAGE_SIZE
        out_budget = mod.SWAP_OUT_MAX // mod.PAGE_SIZE
        for delta in (23, 34, 63, 120, budget):
            self.assertTrue(mod.resources_ok({**base, "swap": (1000+delta, 100)}, base))
        # Exact owner-reported 158 swap-ins, 2 swap-outs, and budget edges.
        for counters in ((1158, 102), (1000+budget, 100+out_budget), (1000, 101)):
            self.assertTrue(mod.resources_ok({**base, "swap": counters}, base))
        for counters in ((1000+budget+1, 100), (1001, 100+out_budget+1),
                         (999, 100), (1000, 99)):
            with self.subTest(counters=counters), patch("builtins.print") as output:
                bad = {**base, "swap": counters}
                self.assertFalse(mod.resources_ok(bad, base))
                with self.assertRaisesRegex(mod.Guard, "synthetic-resource-review"):
                    mod.require_resources(bad, base, "synthetic-resource-review")
                report = json.loads(output.call_args.args[2])
                self.assertFalse(report["swapOK"])
                self.assertTrue(report["memoryOK"])
                self.assertTrue(report["diskOK"])
                self.assertEqual(report["swapOutBudgetKiB"], 4096)
        # Cap is cumulative from the original sample, not renewed per interval.
        self.assertFalse(mod.resources_ok({**base, "swap": (1000+budget+1, 100)}, base))
        self.assertFalse(mod.resources_ok({**base, "swap": (1000, 100+out_budget+1)}, base))

    def test_baseline_separates_probe_burst_from_quiet_capacity(self):
        original = {"mem": mod.MEM_MIN, "disk": mod.DISK_MIN, "swap": (0, 0),
                    "cpu": (0,)*8}
        # Owner observed ~48% idle while issuing consecutive HTTPS requests.
        after_probes = {**original, "swap": (158, 2), "cpu": (52, 0, 0, 48, 0, 0, 0, 0)}
        after_quiet = {**original, "swap": (192, 3), "cpu": (72, 0, 0, 1028, 0, 0, 0, 0)}
        with patch.object(mod, "resource_sample", side_effect=[original, after_probes, after_quiet]), \
             patch.object(mod, "product_latencies", side_effect=[[.1, .2]]*5) as probes, \
             patch.object(mod.time, "sleep") as sleep, patch("builtins.print"):
            self.assertEqual(mod.establish_baseline(), (original, [.1, .2]))
            self.assertEqual(probes.call_count, 5)
            sleep.assert_called_once_with(5)

    def test_baseline_still_rejects_sustained_cpu_wait_or_resource_pressure(self):
        original = {"mem": mod.MEM_MIN, "disk": mod.DISK_MIN, "swap": (0, 0),
                    "cpu": (0,)*8}
        healthy = {**original, "cpu": (2, 0, 0, 98, 0, 0, 0, 0)}
        for probe in ({**original, "swap": (0, mod.SWAP_OUT_MAX // mod.PAGE_SIZE + 1)},
                      {**original, "swap": (mod.SWAP_IN_MAX // mod.PAGE_SIZE + 1, 0)},
                      {**original, "mem": mod.MEM_MIN-1},
                      {**original, "disk": mod.DISK_MIN-1}):
            with self.subTest(probe=probe), \
                 patch.object(mod, "resource_sample", side_effect=[original, probe]), \
                 patch.object(mod, "product_latencies", return_value=[.1, .1]), \
                 patch.object(mod.time, "sleep") as sleep, patch("builtins.print"):
                with self.assertRaisesRegex(mod.Guard, "shared-host-baseline-probe-resources"):
                    mod.establish_baseline()
                sleep.assert_not_called()
        for after in ({**healthy, "cpu": (51, 0, 0, 49, 0, 0, 0, 0)},
                      {**healthy, "cpu": (1, 0, 0, 88, 11, 0, 0, 0)},
                      {**healthy, "swap": (0, mod.SWAP_OUT_MAX // mod.PAGE_SIZE + 1)},
                      {**healthy, "swap": (mod.SWAP_IN_MAX // mod.PAGE_SIZE + 1, 0)},
                      {**healthy, "mem": mod.MEM_MIN-1},
                      {**healthy, "disk": mod.DISK_MIN-1}):
            with self.subTest(after=after), \
                 patch.object(mod, "resource_sample", side_effect=[original, original, after]), \
                 patch.object(mod, "product_latencies", return_value=[.1, .1]), \
                 patch.object(mod.time, "sleep"), patch("builtins.print"):
                with self.assertRaisesRegex(mod.Guard, "shared-host-baseline-load"):
                    mod.establish_baseline()

    def test_one_start_cleanup_on_failure_or_success(self):
        for failed in (True, False):
            with self.subTest(failed=failed), tempfile.TemporaryDirectory() as directory:
                d = Path(directory)
                private, control, unit_path = d/"private", d/"control", d/mod.UNIT
                private.mkdir()
                approval, marker = private/"stage-approval", control/"stage-stop"
                diagnostic = control/"stage-diagnostics.mjs"
                runtime = {"check_identity": lambda: (1001, 1001), "VERSION": "v24.24.0",
                           "run": lambda *a, **k: "v24.24.0"}
                stage = {"pinned_runtime": lambda: runtime, "check_runtime_tree": lambda *a: None,
                         "check_release": lambda *a: None, "NODE": Path("/synthetic/node"),
                         "RELEASE": self.historical_release(), "FILES": mod.load("install-stage-release.py")["FILES"]}
                reader = {"prep_module": lambda: {}, "read_file": lambda p, *a: (p.read_bytes(), None),
                          "product_checks": lambda *a: None}
                sample = {"mem": mod.MEM_MIN, "disk": mod.DISK_MIN, "swap": (0, 0),
                          "cpu": (0,)*8}
                calls = []
                def command(*args, **kwargs):
                    calls.append(args)
                    if "--property=NeedDaemonReload" in args:
                        return "no"
                    if "--property=ActiveState" in args:
                        return "failed" if failed and ("systemctl","reset-failed",mod.UNIT) not in calls else "inactive"
                    if "--property=MainPID" in args or "--property=ControlPID" in args:
                        return "0"
                    return ""
                process = MagicMock()
                process.wait.return_value = 1 if failed else 0
                with patch.multiple(mod, PRIVATE=private, CONTROL=control, UNIT_PATH=unit_path,
                                    APPROVAL=approval, MARKER=marker, DIAGNOSTIC=diagnostic, RELEASE_PATH=stage["RELEASE"]), \
                     patch.object(mod, "load", side_effect=[stage, reader]), \
                     patch.object(mod, "verify_reader_state", return_value=b"synthetic"), \
                     patch.object(mod, "unit_absent", return_value=True), \
                     patch.object(mod, "root_dir", return_value=True), \
                     patch.object(mod, "effective_unit", return_value=True), \
                     patch.object(mod, "resource_sample", return_value=sample), \
                     patch.object(mod, "cpu_sample", return_value=(90, 0)), \
                     patch.object(mod, "product_latencies", return_value=[.1, .1]), \
                     patch.object(mod.time, "sleep"), \
                     patch.object(mod, "run", side_effect=command), \
                     patch.object(mod.subprocess, "Popen", return_value=process) as start, \
                     patch.object(mod, "observe", side_effect=mod.Guard("synthetic") if failed else None,
                                  return_value={"cgroupLimitsObserved": True}), \
                     patch.object(mod, "read_aggregate", return_value={"scope": "synthetic"}), \
                     patch.object(mod, "read_diagnostic", return_value={"context": "synthetic"}), \
                     patch("builtins.print"):
                    if failed:
                        with self.assertRaises(mod.Guard):
                            mod.supervise()
                    else:
                        mod.supervise()
                    start.assert_called_once()
                    self.assertEqual(start.call_args.args[0], ["systemctl", "--no-ask-password", "start", mod.UNIT])
                    self.assertEqual(calls.count(("systemctl", "--no-ask-password", "stop", mod.UNIT)), 1)
                    self.assertEqual(calls.count(("systemctl", "reset-failed", mod.UNIT)), int(failed))
                    self.assertFalse(any("restart" in call or "enable" in call for call in calls))
                    self.assertFalse(any(p.exists() for p in (unit_path, approval, control)))

    def test_pinned_dependencies(self):
        stage = mod.load("install-stage-release.py")
        reader = mod.load("install-core-reader.py")
        self.assertEqual(stage["FILES"][mod.UNIT_RELATIVE], REVIEW_SHA)
        self.assertEqual(stage["pinned_runtime"]()["VERSION"], "v24.24.0")
        self.assertEqual(reader["prep_module"]()["DATA"], Path("/var/lib/bitcoind"))

    def test_cleanup_does_not_reset_live_process_or_job(self):
        for main_pid, job in (("3", ""), ("0", mod.UNIT)):
            def cmd(*args, **kwargs):
                if "--property=MainPID" in args:
                    return main_pid
                if "--property=ControlPID" in args:
                    return "0"
                if "list-jobs" in args:
                    return job
                return "failed" if "--property=ActiveState" in args else ""
            with self.subTest(main_pid=main_pid, job=job), patch.object(mod,"run",side_effect=cmd) as call:
                with self.assertRaises(mod.Guard):
                    mod.ensure_stopped()
                self.assertFalse(any("reset-failed" in x.args for x in call.call_args_list))

    def test_short_cgroup_observation_before_first_host_interval(self):
        sample = {"mem":mod.MEM_MIN,"disk":mod.DISK_MIN,"swap":(0,0),"cpu":(0,)*8}
        proc = MagicMock()
        proc.poll.side_effect = [None, 0]
        proc.wait.return_value = 0
        with patch.object(mod,"resource_sample",return_value=sample), \
             patch.object(mod,"cgroup_sample",return_value=(123456,1000)), \
             patch.object(mod.time,"sleep"), patch.object(mod.time,"monotonic",return_value=1):
            result = mod.observe(sample,[.1,.1],proc)
            self.assertTrue(result["cgroupLimitsObserved"])
            self.assertEqual(result["observedCpuUseMs"],1)

    def test_effective_unit_rejects_dropin(self):
        good = {"FragmentPath": str(mod.UNIT_PATH), "DropInPaths": "", "LoadState": "loaded",
                "Type": "oneshot", "User": mod.ACCOUNT, "Group": mod.ACCOUNT, "ActiveState": "inactive",
                "UnitFileState": "static", "Restart": "no", "MemoryMax": str(256 * 2**20),
                "MemoryHigh": str(192 * 2**20), "TasksMax": "32", "LimitNOFILE": "128"}
        with patch.object(mod, "props", return_value=good):
            self.assertTrue(mod.effective_unit())
        with patch.object(mod, "props", return_value={**good, "DropInPaths": "/etc/unexpected.conf"}):
            self.assertFalse(mod.effective_unit())


if __name__ == "__main__":
    unittest.main()
