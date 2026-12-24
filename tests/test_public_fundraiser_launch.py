"""Pure cutover/config tests: no systemd, filesystem changes or real funds."""
import hashlib
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import Mock, patch
from types import SimpleNamespace
import stat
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
    def test_reload_wait_is_read_only(self):
        probe=Mock(side_effect=[(403,b"private"),(502,b"unavailable"),launch.Stop("command-curl"),(200,b"data-public-fundraiser")]);pause=Mock()
        launch.wait_public_page(probe,pause)
        self.assertEqual(probe.call_count,4);self.assertEqual(pause.call_count,3)
        with self.assertRaisesRegex(launch.Stop,"public-page-http-403"):
            launch.wait_public_page(lambda:(403,b"private"),lambda _:None)
        with self.assertRaisesRegex(launch.Stop,"public-page-content"):
            launch.wait_public_page(lambda:(200,b"PRIVATE OWNER PILOT"),lambda _:None)
    def test_resume_reuses_only_exact_candidate_and_empty_journal(self):
        candidate=Mock();backup=Mock();control=Mock();journal=Mock();verify=Mock();quiet=Mock()
        absent=lambda p:p is backup
        control.lstat.return_value=SimpleNamespace(st_mode=stat.S_IFDIR|0o755,st_uid=0,st_gid=0)
        journal.lstat.return_value=SimpleNamespace(st_mode=stat.S_IFDIR|0o700,st_uid=1001,st_gid=1002)
        control.iterdir.return_value=[];journal.iterdir.return_value=[]
        with patch.object(launch.pwd,"getpwnam",return_value=SimpleNamespace(pw_uid=1001,pw_gid=1002)):
            launch.resume_state(candidate,control,journal,backup,{"test":"hash"},verify,quiet,absent)
            quiet.assert_called_once();verify.assert_called_once_with(candidate,{"test":"hash"})
            journal.iterdir.return_value=["attempt.json"]
            with self.assertRaisesRegex(launch.Stop,"resume-public-journal-not-empty"):
                launch.resume_state(candidate,control,journal,backup,{},verify,quiet,absent)
            journal.iterdir.return_value=[];control.iterdir.return_value=["permit-write"]
            with self.assertRaisesRegex(launch.Stop,"resume-control"):
                launch.resume_state(candidate,control,journal,backup,{},verify,quiet,absent)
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
