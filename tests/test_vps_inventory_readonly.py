import importlib.util
import json
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("inventory", Path(__file__).resolve().parents[1] / "tools/vps-inventory-readonly.py")
inventory = importlib.util.module_from_spec(spec)
spec.loader.exec_module(inventory)

class InventoryTests(unittest.TestCase):
    def test_auth_counts_and_no_secrets(self):
        raw = "rpcuser=legacySECRET\nrpcpassword=PASSSECRET\nrpcauth=otherSECRET:saltHASH$hashSECRET\nrpcwhitelist=otherSECRET:getblockchaininfo\nrpcwhitelistdefault=0\n"
        s = inventory.summarize_config(raw)
        self.assertEqual(s["configured_named_users"], 2)
        self.assertEqual(s["named_users_with_whitelist"], 1)
        self.assertEqual(s["whitelist_default_in_primary_config"], "0")
        for secret in ("legacySECRET", "PASSSECRET", "otherSECRET", "saltHASH", "hashSECRET"):
            self.assertNotIn(secret, json.dumps(s))
    def test_ambiguous_configs_require_manual_reconciliation(self):
        for raw in ("includeconf=SECRET\n", "[main]\nrpcwhitelistdefault=0\n",
                    "main.rpcwhitelistdefault=1\n", "rpcwhitelistdefault=0\nrpcwhitelistdefault=1\n",
                    "norpcwhitelistdefault=1\n", "rpcauth=badSECRET\n"):
            self.assertTrue(inventory.summarize_config(raw)["manual_reconciliation_required"])
        self.assertTrue(inventory.summarize_config("rpcauth=bc1q21fundraiser:secretHASH")["proposed_role_name_collision"])
    def test_command_line_does_not_print_secrets(self):
        a = inventory.summarize_processes([["bitcoind", "-datadir=/home/bitcoin/.bitcoin", "-rpcpassword=SECRET"]])
        self.assertEqual(a["auth_or_include_command_line_options"], 1)
        self.assertTrue(a["manual_reconciliation_required"])
        self.assertNotIn("SECRET", json.dumps(a))
        self.assertTrue(inventory.summarize_processes([["bitcoind", "-conf=/different/SECRET"]])["manual_reconciliation_required"])
    def test_fixed_public_health_urls(self):
        self.assertEqual(inventory.HEALTH_URLS, (
            ("RETAIL_HTTP", "https://www.bc1q21.com/app/"),
            ("PROFESSIONAL_HTTP", "https://professional.bc1q21.com/index.html"),
        ))
        self.assertTrue(inventory.summarize_nginx(
            "server_name professional.bc1q21.com;\nlocation / {\n"
        )["professional_host_seen"])
        self.assertFalse(inventory.summarize_nginx(
            "server_name notprofessional.bc1q21.com;\n"
        )["professional_host_seen"])
    def test_nginx_location_and_listener_redaction(self):
        n = inventory.summarize_nginx('server_name www.bc1q21.com;\nlocation ^~ /app/ {\nlocation /professional/ {\nauth_basic "SECRET";\n')
        self.assertTrue(n["professional_location_seen"])
        self.assertTrue(n["auth_basic_directive_seen"])
        self.assertFalse(n["fundraiser_location_seen"])
        self.assertNotIn("SECRET", json.dumps(n))
        self.assertTrue(inventory.summarize_ports("LISTEN 0 10 127.0.0.1:8332 0.0.0.0:*\n")["core_8332_loopback_only"])
        self.assertFalse(inventory.summarize_ports("LISTEN 0 10 0.0.0.0:8332 0.0.0.0:*\n")["core_8332_loopback_only"])
        self.assertTrue(inventory.summarize_ports("LISTEN 0 10 127.0.0.1:18767 0.0.0.0:*\n")["proposed_port_18767_in_use"])

if __name__ == "__main__":
    unittest.main()
