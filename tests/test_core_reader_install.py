import hashlib
import stat
from types import SimpleNamespace
import hmac
import importlib.util
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch, MagicMock, ANY

spec = importlib.util.spec_from_file_location(
    "reader_install", Path(__file__).resolve().parents[1] / "tools/install-core-reader.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


class ReaderInstallTests(unittest.TestCase):
    def test_candidate(self):
        old = b"rpcuser=legacy\nrpcpassword=synthetic\nrpcallowip=127.0.0.1"
        salt, password = "17"*16, "42"*32
        new, credential = mod.build_candidate(old, salt, password)
        self.assertTrue(new.startswith(old + b"\n"))
        self.assertEqual(credential, b"bc1q21fundraiser:" + password.encode() + b"\n")
        hashed = hmac.new(salt.encode(), password.encode(), hashlib.sha256).hexdigest()
        self.assertIn(f"rpcauth=bc1q21fundraiser:{salt}${hashed}\n".encode(), new)
        self.assertNotIn(password.encode(), new)
        self.assertEqual(new[len(old):].splitlines()[-1],
                         ("rpcwhitelist=bc1q21fundraiser:" + ",".join(mod.METHODS)).encode())
        self.assertIn(b"rpcwhitelistdefault=0", new)
        self.assertNotIn(b"sendrawtransaction", new)
        self.assertNotIn(b"scantxoutset", new)
        with self.assertRaises(mod.Guard):
            mod.build_candidate(old, "bad", password)

    def test_atomic_restore_and_concurrent_change(self):
        with tempfile.TemporaryDirectory() as directory:
            p = Path(directory) / "bitcoin.conf"
            mod.exclusive_write(p, b"original")
            old, st = mod.read_file(p, os.getuid(), os.getgid())
            mod.atomic_replace(p, old, st, b"candidate")
            new, st2 = mod.read_file(p, os.getuid(), os.getgid())
            self.assertEqual(new, b"candidate")
            mod.atomic_replace(p, new, st2, old)
            original, st3 = mod.read_file(p, os.getuid(), os.getgid())
            self.assertEqual(original, b"original")
            p.write_bytes(b"concurrent")
            with self.assertRaises(mod.Guard):
                mod.atomic_replace(p, original, st3, b"must not overwrite")
            self.assertEqual(p.read_bytes(), b"concurrent")
            self.assertEqual(list(Path(directory).iterdir()), [p])

    def test_private_file_rejects_symlink_and_overwrite(self):
        with tempfile.TemporaryDirectory() as directory:
            p = Path(directory) / "original"
            mod.exclusive_write(p, b"data")
            with self.assertRaises(FileExistsError):
                mod.exclusive_write(p, b"other")
            l = p.with_name("link")
            l.symlink_to(p)
            with self.assertRaises(OSError):
                mod.read_file(l, os.getuid(), os.getgid())
            p.chmod(0o644)
            with self.assertRaises(mod.Guard):
                mod.read_file(p, os.getuid(), os.getgid())

    def test_reader_positive_and_negative(self):
        conn = MagicMock()
        reply = conn.getresponse.return_value
        reply.status = 200
        reply.read.return_value = b'{"id":1,"result":{"chain":"main"}}'
        with patch.object(mod.http.client, "HTTPConnection", return_value=conn):
            self.assertEqual(mod.reader_rpc(b"test:synthetic", "getblockchaininfo"), {"chain":"main"})
            reply.status = 403
            self.assertTrue(mod.reader_rpc(b"test:synthetic", "getnetworkinfo"))
            reply.status = 200
            with self.assertRaises(mod.Guard):
                mod.reader_rpc(b"test:synthetic", "getnetworkinfo")
            with self.assertRaises(mod.Guard):
                mod.reader_rpc(b"test:synthetic", "sendrawtransaction")

    def test_no_restart_with_pending_job(self):
        with patch.object(mod, "no_core_job", return_value=False), patch.object(mod.subprocess, "run") as run:
            with self.assertRaises(mod.Guard):
                mod.restart()
            run.assert_not_called()

    def test_failed_baseline_reports_and_never_writes(self):
        baseline = {"ready_for_installation_review": False,
                    "primary_config_compatible": False, "core_service": False}
        with patch("builtins.print") as output, patch.object(mod, "exclusive_write") as write, \
             patch.object(mod, "atomic_replace") as replace, patch.object(mod, "restart") as restart:
            with self.assertRaises(mod.Guard):
                mod.install({"inventory": lambda: baseline})
            self.assertEqual(output.call_count, 2)
            self.assertIn("primary_config_compatible", output.call_args.args[0])
            write.assert_not_called()
            replace.assert_not_called()
            restart.assert_not_called()

    def test_failed_restart_requests_one_rollback(self):
        account = SimpleNamespace(pw_uid=1001, pw_gid=1001)
        old = b"original"
        st = SimpleNamespace(st_uid=1001, st_gid=1001, st_mode=stat.S_IFREG | 0o600)
        baseline = {"ready_for_installation_review": True, "core_service":
                    {"unit": mod.UNIT, "stop_timeout": "10min", "start_timeout": "1min 30s"}}
        prep = {"inventory": lambda: baseline, "data_path_review": lambda uid: {"compatible": True},
                "config_path_review": lambda uid: {"compatible": True},
                "settings_summary": lambda uid: {"compatible": True},
                "config_ready": lambda raw: True}
        directory = MagicMock()
        with patch.object(mod, "ROOT", directory), \
             patch.object(mod.pwd, "getpwnam", return_value=account), \
             patch.object(mod, "check_live_group"), patch.object(mod, "no_core_job", return_value=True), \
             patch.object(mod, "read_file", return_value=(old, st)), \
             patch.object(Path, "lstat", return_value=SimpleNamespace(
                 st_mode=stat.S_IFDIR | 0o755, st_uid=0, st_gid=0)), \
             patch.object(mod.os, "listxattr", return_value=[]), \
             patch.object(mod, "safe_root"), patch.object(mod, "exclusive_write"), \
             patch.object(mod, "sync_dir"), patch.object(mod, "atomic_replace") as replace, \
             patch.object(mod, "restart", side_effect=OSError("synthetic")) as restart, \
             patch.object(mod, "restore") as restore, patch("builtins.print"):
            with self.assertRaises(mod.Guard):
                mod.install(prep)
            replace.assert_called_once_with(mod.CONF, old, st, ANY)
            restart.assert_called_once()
            restore.assert_called_once_with(prep, True)

    def test_pinned_preparation(self):
        self.assertEqual(mod.prep_module()["METHODS"], mod.METHODS)


if __name__ == "__main__":
    unittest.main()
