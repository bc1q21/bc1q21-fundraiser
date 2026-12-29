"""Private stage installation guard tests on temporary synthetic trees only."""
import hashlib
import importlib.util
import os
from pathlib import Path
import stat
import tempfile
import unittest
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("webstage",ROOT/"tools/install-owner-web-stage.py")
stage=importlib.util.module_from_spec(spec);spec.loader.exec_module(stage)
sha=lambda x:hashlib.sha256(x).hexdigest()
class StageTest(unittest.TestCase):
    def test_release_manifest_exact(self):
        files=stage.read_manifest((ROOT/"tools/private-owner-web-stage-manifest.json").read_bytes())
        for p,h in files.items():self.assertEqual(sha((ROOT/p).read_bytes()),h,p)
        self.assertIn("tools/reconcile-owner-web-payment.mjs",files)
        self.assertNotIn("web/fundraiser.mjs",files)
        with self.assertRaises(stage.Stop):stage.read_manifest(b"{}")
    def test_exclusive_copy_and_fail_closed(self):
        with tempfile.TemporaryDirectory() as parent:
            p=Path(parent);source=p/"source";source.mkdir();(source/"web").mkdir()
            f=source/"web/example.mjs";f.write_bytes(b"synthetic public code");f.chmod(0o600)
            old=p/"node";old.write_bytes(b"synthetic runtime");old.chmod(0o550)
            initial=stage.NODE_SHA;stage.NODE_SHA=sha(old.read_bytes())
            try:
                base=p/"stage"
                with self.assertRaises(stage.Stop):stage.stage(source,base,old,os.getuid(),{"web/example.mjs":"0"*64})
                self.assertFalse(base.exists())
                self.assertFalse(any(p.glob(".fundraiser-web-stage-*")))
                files={"web/example.mjs":sha(f.read_bytes())}
                stage.stage(source,base,old,os.getuid(),files)
                self.assertEqual((base/"release/web/example.mjs").read_bytes(),f.read_bytes())
                self.assertEqual(stat.S_IMODE((base/"release/web/example.mjs").stat().st_mode),0o444)
                self.assertEqual(stat.S_IMODE((base/"runtime/bin/node").stat().st_mode),0o555)
                with self.assertRaises(stage.Stop):stage.stage(source,base,old,os.getuid(),files)
                self.assertEqual(old.read_bytes(),b"synthetic runtime")
            finally:stage.NODE_SHA=initial
if __name__=="__main__":unittest.main()
