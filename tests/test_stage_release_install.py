"""Focused offline tests for 7H. No VPS, sudo, network or app execution."""
import hashlib
import importlib.util
import os
from pathlib import Path
import stat
import tempfile
import unittest
from contextlib import ExitStack
from unittest.mock import patch
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("stage", ROOT/"tools/install-stage-release.py")
stage = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stage)
def historical_source(relative):
    archived = ROOT/"tests/fixtures/phase-7h"/relative
    return archived if archived.is_file() else ROOT/relative

DATA = b"synthetic file"
HASH = hashlib.sha256(DATA).hexdigest()
GOOD = {
    "architecture":"x86_64","kernel":"6.8.0-147-generic","libc":"glibc 2.39",
    "tools":dict.fromkeys(("curl","gpg","gpgv","git","tar","xz","sha256sum","systemctl","runuser","getconf","python3","nice"),True),
    "memory_available_MiB":6419,"opt_free_GiB":98,"tmp_free_MiB":101148,
    "cgroup_v2_cpu_memory_pids":True,"parent_directories_safe":True,
    "colliding_paths":[str(stage.BASE)],"new_user_unused":False,"new_group_unused":False,
    "new_unit_unused":True,"node_on_path":False,
    "core_cli_safe":True,"mainnet_synced":True,"bitcoind_rpc_version":300000,
    "services_active":{"nginx":True,"bc1q21.service":True},"retail_http":"200","professional_http":"200"
}

class StageTests(unittest.TestCase):
    def test_manifest_and_pinned_helpers(self):
        self.assertEqual(len(stage.FILES),11)
        self.assertEqual(len({stage.flat_name(f) for f in stage.FILES}),11)
        self.assertEqual(sum(f.endswith(".mjs") for f in stage.FILES),10)
        for name, expected in stage.FILES.items():
            self.assertEqual(stage.digest(historical_source(name)),expected,name)
        self.assertEqual(stage.digest(ROOT/"tools/install-private-runtime.py"),stage.RUNTIME_HELPER_SHA)
        r=stage.pinned_runtime()
        self.assertEqual(stage.digest(ROOT/"tools/vps-runtime-preflight.py"),r["PREFLIGHT_SHA256"])
        self.assertEqual(r["BINARY_SHA256"],"33a44002e9325102d5c6b62ded489d780fa5de598991538bc3c83187718ce48f")

    def test_stage_baseline_retains_health_and_expected_collisions(self):
        r = stage.pinned_runtime()
        self.assertTrue(stage.stage_baseline(r,GOOD))
        for key,bad in (("core_cli_safe",False),("mainnet_synced",False),("bitcoind_rpc_version",290000),
                        ("retail_http","503"),("professional_http","404"),("memory_available_MiB",2048),
                        ("new_unit_unused",False),("node_on_path",True),("new_user_unused",True),
                        ("new_group_unused",True),("colliding_paths",[]),("colliding_paths",[str(stage.BASE),"/etc/bc1q21-fundraiser"]),
                        ("parent_directories_safe",False),("cgroup_v2_cpu_memory_pids",False)):
            self.assertFalse(stage.stage_baseline(r,{**GOOD,key:bad}),key)

    def test_verified_copy_refuses_unsafe_or_wrong_files_and_replacement(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d); src=p/"source"; dst=p/"target"
            src.write_bytes(DATA); src.chmod(0o600)
            stage.copy_verified(src,dst,os.getuid(),HASH)
            self.assertEqual(dst.read_bytes(),DATA)
            with self.assertRaises(FileExistsError):
                stage.copy_verified(src,dst,os.getuid(),HASH)
            dst.unlink()
            with self.assertRaises(stage.GuardError):
                stage.copy_verified(src,dst,os.getuid(),"0"*64)
            src.chmod(0o644)
            with self.assertRaises(stage.GuardError):
                stage.copy_verified(src,dst,os.getuid(),HASH)
            src.chmod(0o600)
            link=p/"link"; link.symlink_to(src)
            with self.assertRaises(OSError):
                stage.copy_verified(link,dst,os.getuid(),HASH)
            os.link(src,p/"hardlink")
            with self.assertRaises(stage.GuardError):
                stage.copy_verified(src,dst,os.getuid(),HASH)
            self.assertFalse(dst.exists())

    def test_private_handoff_exact_file_set(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"stage-source";p.mkdir(mode=0o700)
            for rel in stage.FILES:
                (p/stage.flat_name(rel)).write_bytes(DATA)
            stage.verify_handoff(p,os.getuid())
            (p/"unexpected").write_bytes(DATA)
            with self.assertRaises(stage.GuardError):
                stage.verify_handoff(p,os.getuid())

    def test_stage_install_success_and_failure_only_synthetic_files(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d); base=p/"base"; base.mkdir()
            runtime=base/"runtime";runtime.mkdir()
            handoff=p/"stage-source";handoff.mkdir(mode=0o700)
            for rel in stage.FILES:
                src=handoff/stage.flat_name(rel)
                src.write_bytes(historical_source(rel).read_bytes());src.chmod(0o600)
            staging=base/"stage";release=staging/"release"
            with ExitStack() as stack:
                for k,v in dict(BASE=base,RUNTIME=runtime,NODE=runtime/"bin/node",STAGE=staging,RELEASE=release).items():
                    stack.enter_context(patch.object(stage,k,v))
                stack.enter_context(patch.object(stage.os,"chown"))
                # Emulate root ownership only for this synthetic tree so the
                # real release tree, mode, size and digest checks run.
                original_lstat = Path.lstat
                def fake_lstat(path, *args, **kwargs):
                    st = original_lstat(path, *args, **kwargs)
                    if path.is_relative_to(staging):
                        return SimpleNamespace(st_mode=st.st_mode,st_uid=0,
                                               st_gid=os.getgid(),st_nlink=st.st_nlink,
                                               st_size=st.st_size)
                    return st
                stack.enter_context(patch.object(Path,"lstat",fake_lstat))
                stack.enter_context(patch.object(stage,"check_runtime_tree"))
                calls=[]
                def syntax(*args,**kwargs):
                    calls.append(args)
                    self.assertEqual(args[-2],"--check")
                    self.assertNotIn("--owner-approved-fixed-readonly-stage",args)
                tx=stage.StageInstall()
                tx.install(handoff,os.getuid(),os.getgid(),{"run":syntax})
                self.assertEqual(len(calls),10)
                for f,digest in stage.FILES.items():
                    self.assertEqual(stage.digest(release/f),digest)
                    self.assertEqual(stat.S_IMODE((release/f).stat().st_mode),0o440)
                unexpected=release/"unexpected"
                unexpected.write_bytes(DATA)
                with self.assertRaises(stage.GuardError):
                    stage.check_release(os.getgid())
                unexpected.unlink()
                self.assertTrue(tx.rollback())
                self.assertFalse(staging.exists())
                self.assertTrue(runtime.exists())

                tx=stage.StageInstall()
                def failure(*args,**kwargs):raise RuntimeError("synthetic syntax failure")
                with self.assertRaises(RuntimeError):
                    tx.install(handoff,os.getuid(),os.getgid(),{"run":failure})
                self.assertTrue(tx.rollback())
                self.assertFalse(staging.exists())
                self.assertTrue(runtime.exists())

                staging.mkdir()
                (staging/"existing").write_text("preserve")
                tx=stage.StageInstall()
                with self.assertRaises(FileExistsError):
                    tx.install(handoff,os.getuid(),os.getgid(),{"run":syntax})
                self.assertTrue(tx.rollback())
                self.assertEqual((staging/"existing").read_text(),"preserve")

    def test_privileged_install_refused_without_sudo_and_prepare_refused_as_root(self):
        with patch.object(stage.os,"geteuid",return_value=1000),patch.object(stage,"verify_handoff") as check:
            with self.assertRaises(stage.GuardError):
                stage.install(Path("/tmp/stage-source"))
            check.assert_not_called()
        with patch.object(stage.os,"geteuid",return_value=0),patch.object(stage.subprocess,"run") as fetch:
            with self.assertRaises(stage.GuardError):
                stage.prepare(Path("/tmp/stage-source"))
            fetch.assert_not_called()

if __name__ == "__main__":
    unittest.main()
