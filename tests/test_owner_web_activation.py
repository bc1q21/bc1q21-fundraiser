"""Test private HTTPS reader installation guards without host changes."""
import importlib.util
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("activate",ROOT/"tools/activate-owner-web-reader.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class TestOwnerActivation(unittest.TestCase):
    def test_cleartext_has_no_proxy(self):
        conf=m.http_block().decode()
        self.assertIn("listen 80;",conf)
        self.assertIn("return 404;",conf)
        self.assertIn("acme-challenge",conf)
        self.assertNotIn("proxy_pass",conf)
    def test_tls_only_explicit_host_and_loopback(self):
        conf=m.tls_block().decode()
        self.assertEqual(conf.count("proxy_pass"),1)
        for expected in ("listen 443 ssl;","proxy_pass http://127.0.0.1:18767;",
                         "if ($http_host != fundraiser.bc1q21.com)","if ($ssl_server_name != fundraiser.bc1q21.com)",
                         "proxy_cache off;","proxy_request_buffering off;","proxy_buffering off;",
                         "proxy_max_temp_file_size 0;","proxy_intercept_errors off;","client_max_body_size 24k;"):
            self.assertIn(expected,conf)
        self.assertEqual(conf.count("access_log off;"),2)
        self.assertNotIn("default_server",conf)
    def test_curl_auth_never_in_argv_or_url(self):
        token="a"*64
        def adapter(*args,**kw):
            raw=" ".join(args)
            self.assertNotIn(token,raw)
            self.assertNotIn("Authorization",raw)
            self.assertIn(b"Authorization: Basic",kw["input"])
            self.assertIn(b"Sec-Fetch-Site: same-origin",kw["input"])
            return subprocess.CompletedProcess(args,0,b"HTTP/1.1 200 OK\r\nCache-Control: no-store\r\n\r\n{}\n200",b"")
        with patch.object(m,"run",adapter):
            status,headers,body=m.curl_request("/api/capabilities",token=token,post=True)
            self.assertEqual((status,body),(200,b"{}"))
            self.assertIn(b"cache-control: no-store",headers)
    def test_dns_mismatch_never_accepted(self):
        with patch.object(m,"run",return_value=subprocess.CompletedProcess([],0,b"192.0.2.1 STREAM x\n",b"")):
            with self.assertRaisesRegex(m.Stop,"dns-address-mismatch"):
                m.dns("192.0.2.2")
    def test_exclusive_root_file_creation(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"new"
            m.write_new(p,b"original",0o600)
            with self.assertRaises(FileExistsError):m.write_new(p,b"changed",0o600)
            self.assertEqual(p.read_bytes(),b"original")
            self.assertEqual(p.stat().st_mode&0o777,0o600)
if __name__=="__main__":unittest.main()
