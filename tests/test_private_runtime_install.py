"""Offline tests; no root, actual account changes, network or VPS access."""
import hashlib
import importlib.util
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from contextlib import ExitStack
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
def load(name, file):
    spec = importlib.util.spec_from_file_location(name, ROOT / "tools" / file)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod

installer = load("installer", "install-private-runtime.py")
verify = load("verify", "verify-node-runtime.py")
DATA = b"synthetic runtime bytes"
HASH = hashlib.sha256(DATA).hexdigest()
GOOD = dict(preflight_ready=True, core_cli_safe=True, mainnet_synced=True, bitcoind_rpc_version=300000,
            services_active={"nginx": True, "bc1q21.service": True},
            retail_http="200", professional_http="200", node_on_path=False, new_unit_unused=True)

class InstallTests(unittest.TestCase):
    def test_only_healthy_fresh_baseline(self):
        self.assertTrue(installer.fresh(GOOD))
        for k, v in (("preflight_ready",False), ("core_cli_safe",False), ("node_on_path",True), ("mainnet_synced",False),
                     ("bitcoind_rpc_version",290000), ("retail_http","503"),
                     ("professional_http","404"), ("services_active",{"nginx":True})):
            self.assertFalse(installer.fresh({**GOOD,k:v}))

    def test_installer_preflight_pin_and_restricted_path_unchanged(self):
        self.assertEqual(installer.PREFLIGHT_SHA256,
                         hashlib.sha256((ROOT/"tools/vps-runtime-preflight.py").read_bytes()).hexdigest())
        self.assertEqual(installer.ENV["PATH"], "/usr/sbin:/usr/bin:/sbin:/bin")

    def test_verified_copy_strict_source_and_no_replace(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)
            source = p/"source"
            source.write_bytes(DATA)
            source.chmod(0o600)
            target = p/"target"
            installer.verified_copy(source,target,os.getuid(),HASH)
            self.assertEqual(target.read_bytes(),DATA)
            with self.assertRaises(FileExistsError):
                installer.verified_copy(source,target,os.getuid(),HASH)
            self.assertEqual(target.read_bytes(),DATA)
            target.unlink()
            for mode in (0o644,0o400):
                source.chmod(mode)
                with self.assertRaises(RuntimeError):
                    installer.verified_copy(source,target,os.getuid(),HASH)
                self.assertFalse(target.exists())
            source.chmod(0o600)
            with self.assertRaises(RuntimeError):
                installer.verified_copy(source,target,os.getuid()+1,HASH)
            with self.assertRaises(RuntimeError):
                installer.verified_copy(source,target,os.getuid(),"0"*64)
            target.unlink()
            link = p/"symlink"
            link.symlink_to(source)
            with self.assertRaises(OSError):
                installer.verified_copy(link,target,os.getuid(),HASH)
            self.assertFalse(target.exists())
            os.link(source,link := p/"hardlink")
            with self.assertRaises(RuntimeError):
                installer.verified_copy(source,target,os.getuid(),HASH)
            link.unlink()
            os.mkfifo(p/"fifo",0o600)
            with self.assertRaises(RuntimeError):
                installer.verified_copy(p/"fifo",target,os.getuid(),HASH)

    def test_stage_verified_binary_pin_and_exclusive_owner_directory(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)
            binary = p/"synthetic"
            binary.write_bytes(DATA)
            output = p/"verified-node"
            old = os.umask(0o077)
            try:
                with patch.object(verify,"QUALIFIED_BINARY_SHA256",HASH):
                    verify.stage_verified_binary(binary,output)
                    self.assertEqual(output.read_bytes(),DATA)
                    self.assertEqual(output.stat().st_mode & 0o777,0o600)
                    with self.assertRaises(FileExistsError):
                        verify.stage_verified_binary(binary,output)
                    output.unlink()
                    p.chmod(0o755)
                    with self.assertRaises(ValueError):
                        verify.stage_verified_binary(binary,output)
                    p.chmod(0o700)
                with self.assertRaises(ValueError):
                    verify.stage_verified_binary(binary,output)
                self.assertFalse(output.exists())
            finally:
                os.umask(old)

    def transaction(self, directory, source, fail_smoke=False, fail_health=False):
        base = directory/"fundraiser"
        runtime = base/"runtime"
        bin_dir = runtime/"bin"
        node = bin_dir/"node"
        pending = bin_dir/".verified-node.pending"
        tx = installer.NewInstall()
        # Only local fixture files created. Identity, privileged utilities and
        # VPS health callbacks mocked; no real /opt or account changes.
        def fake_account():
            tx.group_gid = os.getgid()
            tx.user_uid = os.getuid()
        with ExitStack() as stack:
            for k,v in dict(BASE=base,RUNTIME=runtime,BIN=bin_dir,NODE=node,STAGING=pending).items():
                stack.enter_context(patch.object(installer,k,v))
            stack.enter_context(patch.object(tx,"create_account",side_effect=fake_account))
            stack.enter_context(patch.object(installer,"verified_copy",
                side_effect=lambda src,dst,uid: real_copy(src,dst,uid,HASH)))
            stack.enter_context(patch.object(installer.os,"chown"))
            stack.enter_context(patch.object(installer,"check_tree"))
            stack.enter_context(patch.object(installer,"check_identity",return_value=(os.getuid(),os.getgid())))
            stack.enter_context(patch.object(installer.pwd,"getpwnam",return_value=SimpleNamespace(pw_uid=os.getuid())))
            stack.enter_context(patch.object(installer.grp,"getgrnam",return_value=SimpleNamespace(gr_gid=os.getgid())))
            stack.enter_context(patch.object(installer,"preflight_inventory",return_value={**GOOD,"retail_http":"503"} if fail_health else GOOD))
            commands = stack.enter_context(patch.object(installer,"run",return_value="unexpected" if fail_smoke else installer.VERSION))
            if fail_smoke or fail_health:
                with self.assertRaises(RuntimeError):
                    tx.install(source,os.getuid())
                self.assertTrue(tx.rollback())
                self.assertFalse(base.exists())
                self.assertTrue(any(c.args[0]=="/usr/sbin/userdel" for c in commands.call_args_list))
                self.assertTrue(any(c.args[0]=="/usr/sbin/groupdel" for c in commands.call_args_list))
            else:
                tx.install(source,os.getuid())
                self.assertEqual(node.read_bytes(),DATA)
                self.assertEqual(node.stat().st_mode & 0o777,0o550)
                self.assertFalse(pending.exists())
                self.assertEqual(commands.call_count,1)
                self.assertTrue(tx.rollback())
                self.assertFalse(base.exists())

    def test_install_success_and_rollback_in_synthetic_tree(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)
            source=p/"verified-node"
            source.write_bytes(DATA)
            source.chmod(0o600)
            self.transaction(p,source)

    def test_smoke_and_health_failure_roll_back(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)
            source=p/"verified-node"
            source.write_bytes(DATA)
            source.chmod(0o600)
            self.transaction(p,source,fail_smoke=True)
            self.transaction(p,source,fail_health=True)

    def test_existing_directory_and_unknown_contents_preserved(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)
            collision=p/"existing"
            collision.mkdir()
            tx=installer.NewInstall()
            with self.assertRaises(FileExistsError):
                tx.mkdir(collision)
            self.assertTrue(tx.rollback())
            self.assertTrue(collision.exists())
            new=p/"new"
            tx.mkdir(new)
            (new/"unexpected").write_text("preserve")
            self.assertFalse(tx.rollback())
            self.assertEqual((new/"unexpected").read_text(),"preserve")

    def test_account_ambiguity_does_not_delete_accounts(self):
        tx=installer.NewInstall()
        tx.group_gid=123
        tx.account_command_incomplete=True
        with patch.object(installer,"run") as run:
            self.assertFalse(tx.rollback())
            run.assert_not_called()

    def test_no_privilege_or_approval_no_install(self):
        with patch.object(installer.sys,"argv",["install","--binary","/tmp/verified-node"]), patch.object(installer,"check_fixed_tools") as check:
            with self.assertRaises(RuntimeError):
                installer.main()
            check.assert_not_called()

    def test_userdel_already_removed_group_is_ok(self):
        tx=installer.NewInstall()
        tx.user_uid=123
        tx.group_gid=456
        with patch.object(installer.pwd,"getpwnam",return_value=SimpleNamespace(pw_uid=123)), patch.object(installer.grp,"getgrnam",side_effect=KeyError), patch.object(installer,"run") as run:
            self.assertTrue(tx.rollback())
            run.assert_called_once_with("/usr/sbin/userdel",installer.ACCOUNT)

real_copy = installer.verified_copy
if __name__ == "__main__":
    unittest.main()
