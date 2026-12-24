"""Pure cutover/config tests: no systemd, filesystem changes or real funds."""
import hashlib
import importlib.util
from pathlib import Path
import unittest
base=Path(__file__).resolve().parents[1]
def load(name):
    spec=importlib.util.spec_from_file_location(name,base/"tools"/(name+".py"))
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
launch=load("launch-public-fundraiser")
pilot=load("activate-owner-web-pilot")
class PublicLaunch(unittest.TestCase):
    def test_exact_private_edge_to_public(self):
        old=pilot.tls_block("192.0.2.10")
        new=launch.public_edge(old)
        self.assertNotIn(b"return 403",new)
        self.assertIn(b"limit_req_zone $realip_remote_addr",new)
        self.assertIn(b"location ^~ /api/",new)
        self.assertIn(b"client_max_body_size 48k",new)
        self.assertEqual(new.count(b"include /etc/bc1q21-fundraiser-web/nginx-proxy-auth.conf;"),2)
        self.assertEqual(new.count(b"proxy_pass http://127.0.0.1:18767;"),2)
        self.assertEqual(new.count(b"ssl_certificate "),1)
        self.assertIn(pilot.http_block(True),new)
        for bad in (old.replace(b"18767",b"18768"),old.replace(b"return 403",b"return 404"),new):
            with self.assertRaises(launch.Stop):launch.public_edge(bad)
    def test_pinned_helpers_and_candidate(self):
        for name,digest in (("upgrade-owner-web-automatic.py",launch.HELPER_HASH),("private-owner-web-stage-manifest.json",launch.NEW_HASH)):
            self.assertEqual(hashlib.sha256((base/"tools"/name).read_bytes()).hexdigest(),digest)
        for role in ("reader","writer"):
            s=(base/"infrastructure/production-candidate"/f"bc1q21-fundraiser-web-{role}.service.public.review").read_text()
            self.assertIn("--owner-approved-public-web-"+role,s)
            self.assertIn("Restart=on-failure",s)
            self.assertIn("WantedBy=multi-user.target",s)
            self.assertNotIn("RuntimeMaxSec",s)
if __name__=="__main__":unittest.main()
