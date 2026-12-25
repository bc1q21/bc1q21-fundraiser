"""Password-free private pilot guard tests, synthetic local data only."""
import importlib.util
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("pilot",ROOT/"tools/activate-owner-web-pilot.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class TestPrivatePilot(unittest.TestCase):
    def test_no_cleartext_app_or_token(self):
        x=m.http_block().decode()
        self.assertIn("return 404;",x);self.assertNotIn("proxy_pass",x)
        self.assertNotIn("Authorization",x)
    def test_original_tcp_peer_not_forwarded_ip(self):
        x=m.tls_block("192.0.2.1").decode()
        for required in ("if ($realip_remote_addr != 192.0.2.1) { return 403; }",
                         "if ($http_host != fundraiser.bc1q21.com)",
                         "if ($ssl_server_name != fundraiser.bc1q21.com)",
                         "include /etc/bc1q21-fundraiser-web/nginx-proxy-auth.conf;",
                         "proxy_pass http://127.0.0.1:18767;",
                         "proxy_cache off;","proxy_request_buffering off;","proxy_buffering off;"):
            self.assertIn(required,x)
        self.assertNotIn("$http_authorization",x)
        self.assertNotIn("Basic ",x)
        self.assertEqual(x.count("proxy_pass"),1)
        self.assertEqual(x.count("access_log off;"),2)
        with self.assertRaises(ValueError):m.tls_block("192.0.2.1; return 200")
    def test_payment_capability_and_invalid_intent(self):
        from json import dumps
        def fake(path,**kw):
            self.assertFalse("token" in kw)
            h=b"content-security-policy: x\r\ncache-control: no-store\r\nstrict-transport-security: x\r\n"
            if not kw.get("tls",True):return 308,h,b""
            if path=="/web/index.html":return 200,h,b"<!doctype html>"
            if kw.get("origin")=="https://example.invalid":return 403,h,b""
            if path=="/api/capabilities":return 200,h,dumps({"mode":"owner-mainnet-payment-v1","data":{"network":"mainnet","paymentsEnabled":True}}).encode()
            if path=="/vendor/btc-signer.js":return 200,h,b""
            if path=="/api/submit-intent":return 400,h,b""
            self.fail(path)
        with patch.object(m,"curl_request",fake):
            m.probe_tls(True)
            with self.assertRaisesRegex(m.Stop,"https-capability"):m.probe_tls(False)
    def test_curl_transient_retry_and_specific_failure(self):
        failed=subprocess.CompletedProcess([],60,b"",b"private data never printed")
        good=subprocess.CompletedProcess([],0,b"good",b"")
        with patch.object(m,"run",side_effect=[failed,good]) as run,patch.object(m.time,"sleep"):
            self.assertIs(m.curl_run("https-page","curl",attempts=2),good)
            self.assertEqual(run.call_count,2)
        with patch.object(m,"run",return_value=failed),patch.object(m.time,"sleep"):
            with self.assertRaisesRegex(m.Stop,"^curl-https-page-exit-60$"):
                m.curl_run("https-page","curl",attempts=2)
    def test_wait_for_nginx_reload(self):
        with patch.object(m,"curl_request",side_effect=[(404,b"",b""),(200,b"header",b"page")]) as curl,patch.object(m.time,"sleep"):
            self.assertEqual(m.wait_page(lambda x:x[0]==200)[0],200)
            self.assertEqual(curl.call_count,2)
    def test_retained_http_site_rejects_changed_bytes(self):
        with patch.object(m,"checked_file",return_value=b"other"):
            with self.assertRaisesRegex(m.Stop,"retained-http-site"):
                m.retained_http_site(m.http_block())
    def test_wrong_dns_refused(self):
        with patch.object(m,"run",return_value=subprocess.CompletedProcess([],0,b"192.0.2.1 STREAM x\n",b"")):
            with self.assertRaisesRegex(m.Stop,"dns-address-mismatch"):m.dns("192.0.2.2")
    def test_credential_file_exclusive(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"secret";m.write_new(p,b"synthetic",0o600)
            self.assertEqual(p.stat().st_mode&0o777,0o600)
            with self.assertRaises(FileExistsError):m.write_new(p,b"replace",0o600)
            self.assertEqual(p.read_bytes(),b"synthetic")
if __name__=="__main__":unittest.main()
