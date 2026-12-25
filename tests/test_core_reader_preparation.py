import importlib.util
import unittest
import stat
import os
import tempfile
from types import SimpleNamespace
from unittest.mock import patch
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "preparation", Path(__file__).resolve().parents[1] / "tools/core-reader-preparation.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
BASE_NO_DATA = "rpcbind=127.0.0.1\nrpcallowip=127.0.0.1/32\nrpcport=8332\nrpcuser=legacy\nrpcpassword=synthetic\nprune=30000\n"
BASE = BASE_NO_DATA + "datadir=/var/lib/bitcoind\n"


class PreparationTests(unittest.TestCase):
    def test_compatible_existing_config(self):
        self.assertTrue(mod.config_ready(BASE))
        self.assertTrue(mod.config_ready(BASE + "# preserved comment\n"))
        self.assertTrue(mod.config_ready(BASE.replace("127.0.0.1/32", "127.0.0.1")))
        self.assertFalse(mod.config_ready(BASE.replace("127.0.0.1/32", "0.0.0.0/0")))

    def test_existing_datadir(self):
        for entry in ("datadir=/var/lib/bitcoind", "datadir=/var/lib/bitcoind/"):
            self.assertTrue(mod.config_ready(BASE_NO_DATA + entry))
            self.assertTrue(mod.config_summary(BASE_NO_DATA + entry)["datadir_matches"])
        for entry in ("", "datadir=/home/bitcoin/.bitcoin", "datadir=/tmp/other",
                      "datadir=/var/lib/bitcoind\ndatadir=/var/lib/bitcoind", "nodatadir=1"):
            with self.subTest(entry=entry):
                self.assertFalse(mod.config_ready(BASE_NO_DATA + entry))
        self.assertEqual(mod.config_summary(BASE + "rpcwhitelistdefault=0")[
            "unexpected_sensitive_option_names"], ["rpcwhitelistdefault"])

    def test_unsafe_config(self):
        for extra in ("rpcwhitelistdefault=0", "rpcauth=other:abc", "rpcwhitelist=other:help",
                      "norpcwhitelistdefault=1", "includeconf=another", "rpcuser=other",
                      "rpcbind=0.0.0.0", "rpcport=1234", "chain=signet"):
            with self.subTest(extra=extra):
                self.assertFalse(mod.config_ready(BASE + extra))
        for extra in ("[main]\nrpcuser=other", "main.rpcuser=other", "rpcpassword"):
            with self.assertRaises(ValueError):
                mod.config_ready(BASE + extra)
        self.assertFalse(mod.config_ready(BASE.replace("legacy", "bc1q21fundraiser")))

    def test_config_path_group_gate(self):
        bitcoin = SimpleNamespace(pw_uid=1001, pw_gid=1001, pw_name="bitcoin")
        root = SimpleNamespace(pw_uid=0, pw_gid=0, pw_name="root")
        other = SimpleNamespace(pw_uid=1002, pw_gid=1002, pw_name="other")
        def fake_stat(path):
            return SimpleNamespace(st_mode=stat.S_IFDIR | (0o775 if path == mod.CONFIG_DIR else 0o755),
                                   st_uid=1001 if path == mod.CONFIG_DIR else 0,
                                   st_gid=1001 if path == mod.CONFIG_DIR else 0)
        def evaluate(accounts, group_list, acl=()):
            with patch.object(Path, "lstat", fake_stat), \
                 patch.object(mod.pwd, "getpwnam", return_value=bitcoin), \
                 patch.object(mod.grp, "getgrgid", return_value=SimpleNamespace(gr_mem=[])), \
                 patch.object(mod.pwd, "getpwall", return_value=accounts), \
                 patch.object(mod.os, "getgrouplist", side_effect=group_list), \
                 patch.object(mod.os, "listxattr", return_value=acl):
                return mod.config_path_review(1001)
        self.assertTrue(evaluate([root, bitcoin], lambda name, gid: [gid])["compatible"])
        self.assertFalse(evaluate([root, bitcoin, other], lambda name, gid: [gid, 1001])["compatible"])
        self.assertFalse(evaluate([root, bitcoin], lambda name, gid: [gid],
                                  ["system.posix_acl_access"])["compatible"])


    def test_actual_data_path_gate(self):
        def evaluate(mode, acl=()):
            def fake_stat(path):
                return SimpleNamespace(st_mode=stat.S_IFDIR | (mode if path == mod.DATA else 0o755),
                                       st_uid=1001 if path == mod.DATA else 0, st_gid=0)
            with patch.object(Path, "lstat", fake_stat), patch.object(mod.os, "listxattr", return_value=acl):
                return mod.data_path_review(1001)
        self.assertTrue(evaluate(0o700)["compatible"])
        self.assertFalse(evaluate(0o775)["compatible"])
        self.assertFalse(evaluate(0o700, ["system.posix_acl_access"])["compatible"])

    def test_actual_settings_and_no_alternate_files(self):
        with tempfile.TemporaryDirectory() as d:
            confdir, datadir = Path(d) / "config", Path(d) / "data"
            confdir.mkdir()
            datadir.mkdir()
            settings = datadir / "settings.json"
            settings.write_text('{"wallet":[]}')
            settings.chmod(0o600)
            with patch.object(mod, "CONFIG_DIR", confdir), patch.object(mod, "DATA", datadir):
                self.assertTrue(mod.settings_summary(os.getuid())["compatible"])
                settings.write_text('{"rpcwhitelistdefault":false}')
                self.assertFalse(mod.settings_summary(os.getuid())["compatible"])
                settings.write_text('{"wallet":[]}')
                (confdir / "settings.json").touch()
                self.assertFalse(mod.settings_summary(os.getuid())["compatible"])
                (confdir / "settings.json").unlink()
                (datadir / "bitcoin.conf").touch()
                self.assertFalse(mod.settings_summary(os.getuid())["compatible"])

    def test_active_data_locks(self):
        with tempfile.TemporaryDirectory() as d:
            proc = Path(d)
            fd = proc / "fd"
            fd.mkdir()
            (fd / "0").symlink_to(mod.DATA / ".lock")
            (fd / "1").symlink_to(mod.DATA / "chainstate/LOCK")
            self.assertTrue(mod.active_data_locks(proc))
            (fd / "1").unlink()
            (fd / "1").symlink_to(mod.CONFIG_DIR / "chainstate/LOCK")
            self.assertFalse(mod.active_data_locks(proc))

    def test_cli(self):
        conf = "-conf=/home/bitcoin/.bitcoin/bitcoin.conf"
        self.assertTrue(mod.args_ready(["-daemon", conf]))
        self.assertTrue(mod.args_ready([conf, "-datadir=/var/lib/bitcoind"]))
        self.assertFalse(mod.args_ready(["-daemon"]))
        for arg in ("-rpcwhitelistdefault=1", "-norpcwhitelistdefault", "-conf=/tmp/other",
                    "-datadir=/tmp", "-datadir=/home/bitcoin/.bitcoin", "-settings=other.json",
                    "-regtest", "-main.rpcuser=x", conf):
            self.assertFalse(mod.args_ready([conf, arg]))

    def test_settings(self):
        self.assertTrue(mod.settings_ready({"wallet": []}))
        self.assertFalse(mod.settings_ready({"main": {"rpcuser": "synthetic"}}))
        self.assertFalse(mod.settings_ready({"settings": "other"}))

if __name__ == "__main__":
    unittest.main()
