"""Disposable fixtures only; no VPS paths, no Core RPC, no services."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

BASE=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("upgrade",BASE/"tools/upgrade-owner-web-automatic.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class UpgradeTests(unittest.TestCase):
    def test_exact_candidate_manifest(self):
        p=BASE/"tools/private-owner-web-stage-manifest.json"
        self.assertEqual(hashlib.sha256(p.read_bytes()).hexdigest(),m.NEW_HASH)
        for name,h in json.loads(p.read_text())["files"].items():
            self.assertEqual(hashlib.sha256((BASE/name).read_bytes()).hexdigest(),h)
    def test_staging_and_independent_digest_check(self):
        # Root-equivalent fixture mapping for local unprivileged tests.
        real_read=m.read
        uid=os.getuid()
        def read(p,owner,*a,**kw):return real_read(p,uid if owner==0 else owner,*a,**kw)
        def directory(p,mode):
            s=p.lstat();self.assertTrue(p.is_dir() and not p.is_symlink());self.assertEqual(s.st_uid,uid);self.assertEqual(s.st_mode&0o7777,mode)
        with tempfile.TemporaryDirectory() as td,patch.object(m,"read",read),patch.object(m,"rootdir",directory):
            root=Path(td);old=root/"old";src=root/"source";nxt=root/"next"
            (old/"runtime/bin").mkdir(parents=True);src.mkdir()
            node=b"synthetic node, never executed";p=old/"runtime/bin/node";p.write_bytes(node);p.chmod(0o555)
            p=src/"file";p.write_bytes(b"candidate");p.chmod(0o600)
            hashes={"file":hashlib.sha256(b"candidate").hexdigest()}
            with patch.object(m,"NODE_HASH",hashlib.sha256(node).hexdigest()):
                m.stage(src,uid,hashes,old,nxt)
                m.verify(nxt,hashes);self.assertEqual((nxt/"release/file").read_bytes(),b"candidate")
                self.assertEqual((old/"runtime/bin/node").read_bytes(),node)
                with self.assertRaises(m.Stop):m.stage(src,uid,hashes,old,nxt)
                p.chmod(0o600);p.write_bytes(b"tampered")
                with self.assertRaises(m.Stop):m.stage(src,uid,hashes,old,root/"bad")
                self.assertFalse((root/"bad").exists())
    def test_capabilities_only_status_probe(self):
        from unittest.mock import MagicMock
        with patch.object(m,"read",return_value=b'proxy_set_header Authorization "Basic '+b"A"*94+b'==";\n'),patch.object(m.http.client,"HTTPConnection") as connect:
            response=MagicMock();response.status=200;response.read.return_value=b'{"mode":"owner-mainnet-payment-v1","data":{"network":"mainnet","paymentsEnabled":true,"automaticPayments":true}}'
            conn=connect.return_value;conn.getresponse.return_value=response
            m.probe()
            args=conn.request.call_args.args
            self.assertEqual(args[:3],("POST","/api/capabilities",b"{}"))
            conn.close.assert_called_once()
if __name__=="__main__":unittest.main()
