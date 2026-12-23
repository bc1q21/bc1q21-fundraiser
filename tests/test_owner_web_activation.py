"""Test private HTTPS reader installation guards without host changes."""
import importlib.util
import os
from types import SimpleNamespace
from contextlib import ExitStack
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
    def test_late_failure_keeps_only_challenge_and_certificate(self):
        # Everything lives in this synthetic tree; no subprocess/root actions.
        with tempfile.TemporaryDirectory() as td:
            d=Path(td)
            vhost=d/"available"/m.USER;link=d/"enabled"/m.USER
            cert=d/"cert";renewal=d/"renewal";unit=d/"units"/m.UNIT
            conf=d/"conf";control=d/"control";permit=control/"permit-read"
            web=d/"web";challenge=web/".well-known/acme-challenge"
            for p in (vhost.parent,link.parent,unit.parent,challenge):p.mkdir(parents=True)
            calls=[]
            def fake_run(*args,**kw):
                calls.append(args)
                if args[0].endswith("nginx") and args[-1]=="-T":
                    out=b"include /etc/nginx/sites-enabled/*;"
                elif args[0].endswith("certbot"):
                    cert.mkdir();(cert/"fullchain.pem").write_bytes(b"cert");(cert/"privkey.pem").write_bytes(b"key")
                    renewal.write_bytes(b"renewal");out=b""
                elif args[0].endswith("ss"):out=b'LISTEN 0 100 127.0.0.1:18767 0.0.0.0:* users:(("node",pid=123,fd=4))'
                elif args[0].endswith("systemctl") and "show" in args:out=b"123"
                elif args[0].endswith("systemctl") and "is-active" in args:out=b"active"
                else:out=b""
                return subprocess.CompletedProcess(args,0,out,b"")
            def fake_curl(path,**kw):
                self.assertTrue(path.startswith("/.well-known/acme-challenge/"))
                return 200,b"", (challenge/path.split("/")[-1]).read_bytes()
            def fake_replace(p,old,new):
                self.assertEqual(p.read_bytes(),old);p.write_bytes(new)
            patches={"VHOST":vhost,"LINK":link,"CERT":cert,"RENEWAL":renewal,"UNITFILE":unit,"CONF":conf,
                     "CONTROL":control,"PERMIT":permit,"WEBROOT":web,"manifest_verify":lambda *a:b"synthetic unit",
                     "health":lambda:None,"dns":lambda ip:None,"socket_clear":lambda:True,
                     "load_state":lambda unit:b"not-found","account_absent":lambda:None,
                     "rootdir":lambda path,*a:None,"run":fake_run,"curl_request":fake_curl,
                     "replace_owned":fake_replace}
            with ExitStack() as stack:
                for k,v in patches.items():stack.enter_context(patch.object(m,k,v))
                stack.enter_context(patch.object(m,"probe_tls",side_effect=m.Stop("synthetic TLS failure")))
                stack.enter_context(patch.object(m.os,"geteuid",return_value=0))
                stack.enter_context(patch.object(m.os,"umask"))
                stack.enter_context(patch.dict(m.os.environ,{"SUDO_UID":"1000"}))
                stack.enter_context(patch.object(m.sys,"argv",["activate","--owner-approved-private-reader",str(d/"manifest"),"8.8.8.8"]))
                stack.enter_context(patch.object(m.pwd,"getpwnam",return_value=SimpleNamespace(pw_uid=1001,pw_gid=1001,pw_shell="/usr/sbin/nologin",pw_dir="/nonexistent")))
                stack.enter_context(patch.object(m.grp,"getgrnam",return_value=SimpleNamespace(gr_gid=1001,gr_mem=[])))
                with self.assertRaisesRegex(m.Stop,"synthetic TLS failure"):m.main()
                self.assertEqual(vhost.read_bytes(),m.http_block())
            self.assertTrue(link.is_symlink())
            self.assertTrue(cert.is_dir())
            self.assertTrue(renewal.is_file())
            for p in (unit,conf,control,permit):self.assertFalse(p.exists())
            self.assertTrue(any("stop" in x and m.UNIT in x for x in calls))
            self.assertFalse(any("start" in x and m.WRITER in x for x in calls))
if __name__=="__main__":unittest.main()
