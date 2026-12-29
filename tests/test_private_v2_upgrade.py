"""Real Linux directory exchange and exact-tree tests (root ownership
cases also run on a disposable CI runner, no production paths or services).
"""
import hashlib
import importlib.util
import os
from pathlib import Path
import pwd
import subprocess
import tempfile
import unittest
from unittest.mock import patch

BASE=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("upgrade",BASE/"tools/upgrade-private-pilot-release.py")
up=importlib.util.module_from_spec(spec);spec.loader.exec_module(up)
def digest(b):return hashlib.sha256(b).hexdigest()

class ManifestTests(unittest.TestCase):
    def test_v2_and_v1_pins_are_exact_and_existing_helper_is_immutable(self):
        rel=up.load("install-private-pilot-release.py")
        old,new=up.manifests(rel)
        self.assertEqual(set(old),set(new))
        self.assertEqual({p for p in old if old[p]!=new[p]},up.CHANGED)
        for p,sha in new.items():
            retained=BASE/"tests/fixtures/pre-2105"/p if p=="src/contract-plan.mjs" else BASE/p
            self.assertEqual(digest(retained.read_bytes()),sha)
    def test_actual_atomic_exchange_even_without_root(self):
        with tempfile.TemporaryDirectory() as td:
            a,b=Path(td)/"a",Path(td)/"b"
            a.mkdir();b.mkdir();(a/"old").write_bytes(b"old");(b/"new").write_bytes(b"new")
            old,new=up.inode(a),up.inode(b)
            up.atomic_exchange(a,b)
            self.assertEqual((up.inode(a),up.inode(b)),(new,old))
            self.assertEqual((a/"new").read_bytes(),b"new")
            up.atomic_exchange(a,b)
            self.assertEqual((up.inode(a),up.inode(b)),(old,new))

@unittest.skipUnless(os.geteuid()==0,"exact root ownership checks require disposable root CI")
class RealTreeTests(unittest.TestCase):
    def setUp(self):
        self.t=tempfile.TemporaryDirectory()
        self.addCleanup(self.t.cleanup)
        self.root=Path(self.t.name)
        self.root.chmod(0o755)
        self.private=self.root/"private";self.private.mkdir(mode=0o750)
        self.release=self.private/"release"
        self.backup=self.private/"release-v1-disabled"
        self.candidate=self.backup/"release"
        self.handoff=self.root/"handoff";self.handoff.mkdir(mode=0o700)
        self.owner=pwd.getpwnam("nobody").pw_uid
        self.gid=pwd.getpwnam("nobody").pw_gid
        os.chown(self.private,0,self.gid)
        os.chown(self.handoff,self.owner,self.gid)
        for name,path in (("PRIVATE",self.private),("RELEASE",self.release),("BACKUP",self.backup),("CANDIDATE",self.candidate)):
            p=patch.object(up,name,path);p.start();self.addCleanup(p.stop)
        old_bytes={"server/a.mjs":b"export const a=1;\n","tools/b.mjs":b"export const b=2;\n"}
        new_bytes={**old_bytes,"server/a.mjs":b"export const a=3;\n"}
        self.old={p:digest(b) for p,b in old_bytes.items()}
        self.new={p:digest(b) for p,b in new_bytes.items()}
        for p in sorted(up.tree_dirs(self.release,self.old),key=lambda p:len(p.parts)):
            p.mkdir(mode=0o750);os.chown(p,0,self.gid);p.chmod(0o750)
        for rel,data in old_bytes.items():
            p=self.release/rel;p.write_bytes(data);os.chown(p,0,self.gid);p.chmod(0o440)
        for rel,data in new_bytes.items():
            p=self.handoff/Path(rel).name;p.write_bytes(data);os.chown(p,self.owner,self.gid);p.chmod(0o600)
        self.stage=up.load("install-private-pilot-release.py")["load_stage"]()
        up.verify_layout(self.old,self.new,self.gid)
    def tx(self):return up.Upgrade(self.old,self.new,self.gid,self.stage)
    def test_install_exchange_exact_and_backup_unreadable_by_service_group(self):
        tx=self.tx();tx.stage_files(self.handoff,self.owner);tx.exchange()
        up.verify_layout(self.old,self.new,self.gid,True)
        self.assertEqual(up.inode(self.release),tx.new_inode)
        self.assertEqual(up.inode(self.candidate),tx.old_inode)
        self.assertEqual(subprocess.run(["/usr/sbin/runuser","-u","nobody","--","/usr/bin/test","-r",str(self.release/"server/a.mjs")]).returncode,0)
        self.assertNotEqual(subprocess.run(["/usr/sbin/runuser","-u","nobody","--","/usr/bin/test","-r",str(self.candidate/"server/a.mjs")]).returncode,0)
        tx.rollback(lambda:None)
        up.verify_layout(self.old,self.new,self.gid)
    def test_failed_fsync_after_swap_uses_actual_inode_and_restores(self):
        tx=self.tx();tx.stage_files(self.handoff,self.owner)
        with patch.object(up,"sync_dir",side_effect=OSError("synthetic interrupted fsync")):
            with self.assertRaises(OSError):tx.exchange()
        self.assertFalse(tx.is_original())
        tx.rollback(lambda:None)
        up.verify_layout(self.old,self.new,self.gid)
    def test_bad_handoff_never_exchanges_and_partial_tree_removed(self):
        tx=self.tx();(self.handoff/"a.mjs").write_bytes(b"bad")
        with self.assertRaises(Exception):tx.stage_files(self.handoff,self.owner)
        self.assertTrue(tx.is_original())
        tx.rollback(lambda:None)
        up.verify_layout(self.old,self.new,self.gid)
    def test_unexpected_original_file_and_symlink_are_refused(self):
        p=self.release/"extra";p.write_bytes(b"unexpected")
        with self.assertRaises(up.Guard):up.verify_layout(self.old,self.new,self.gid)
        p.unlink();p.symlink_to(self.release/"server/a.mjs")
        with self.assertRaises(up.Guard):up.verify_layout(self.old,self.new,self.gid)
    def test_rollback_refuses_new_activation(self):
        tx=self.tx();tx.stage_files(self.handoff,self.owner);tx.exchange()
        def blocked():raise up.Guard("permission present")
        with self.assertRaises(up.Guard):tx.rollback(blocked)
        up.verify_layout(self.old,self.new,self.gid,True)
    def test_exchange_not_supported_preserves_old_release(self):
        tx=self.tx();tx.stage_files(self.handoff,self.owner)
        with patch.object(up,"atomic_exchange",side_effect=OSError("unsupported")):
            with self.assertRaises(OSError):tx.exchange()
        self.assertTrue(tx.is_original())
        tx.rollback(lambda:None)
        up.verify_layout(self.old,self.new,self.gid)

if __name__=="__main__":unittest.main()
