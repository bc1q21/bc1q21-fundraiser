import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "preparation", Path(__file__).resolve().parents[1] / "tools/core-reader-preparation.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
BASE = "rpcbind=127.0.0.1\nrpcallowip=127.0.0.1/32\nrpcport=8332\nrpcuser=legacy\nrpcpassword=synthetic\nprune=30000\n"


class PreparationTests(unittest.TestCase):
    def test_compatible_existing_config(self):
        self.assertTrue(mod.config_ready(BASE))
        self.assertTrue(mod.config_ready(BASE + "# preserved comment\n"))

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

    def test_cli(self):
        self.assertTrue(mod.args_ready(["-daemon", "-datadir=/home/bitcoin/.bitcoin",
                                        "-conf=bitcoin.conf"]))
        for arg in ("-rpcwhitelistdefault=1", "-norpcwhitelistdefault", "-conf=/tmp/other",
                    "-datadir=/tmp", "-settings=other.json", "-regtest", "-main.rpcuser=x"):
            self.assertFalse(mod.args_ready([arg]))

    def test_settings(self):
        self.assertTrue(mod.settings_ready({"wallet": []}))
        self.assertFalse(mod.settings_ready({"main": {"rpcuser": "synthetic"}}))
        self.assertFalse(mod.settings_ready({"settings": "other"}))

if __name__ == "__main__":
    unittest.main()
