"""Synthetic, offline tests; do not contact VPS or download Node."""
import importlib.util
import io
import stat
from types import SimpleNamespace
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
def load(name, path):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

pre = load("pre", "tools/vps-runtime-preflight.py")
verify = load("verify", "tools/verify-node-runtime.py")

class RuntimePreparationTests(unittest.TestCase):
    def test_version_checks(self):
        self.assertTrue(pre.version_at_least("glibc 2.39", (2, 28)))
        self.assertFalse(pre.version_at_least("glibc 2.27", (2, 28)))
        self.assertFalse(pre.version_at_least("UNKNOWN", (2, 28)))
        self.assertTrue(pre.version_at_least("6.8.0-generic", (4, 18)))

    def test_path_collision_includes_dangling_link(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "test"
            self.assertTrue(pre.unused_path(path))
            path.symlink_to(Path(d) / "missing")
            self.assertFalse(pre.unused_path(path))
            self.assertFalse(pre.safe_parent(path))

    def test_core_cli_absolute_path_no_search_and_read_only(self):
        with patch.object(pre, "safe_core_cli", return_value=True), patch.object(pre, "run", return_value='{"version":300000}') as call:
            self.assertEqual(pre.core("getnetworkinfo"), {"version":300000})
            call.assert_called_once_with("/usr/sbin/runuser", "-u", "bitcoin", "--",
                                         "/usr/local/bin/bitcoin-cli", "-datadir=/home/bitcoin/.bitcoin",
                                         "getnetworkinfo")
            self.assertEqual(pre.core("sendrawtransaction"), {})
            self.assertEqual(call.call_count, 1)
        with patch.object(pre, "safe_core_cli", return_value=False), patch.object(pre, "run") as call:
            self.assertEqual(pre.core("getblockchaininfo"), {})
            call.assert_not_called()

    def test_core_cli_requires_root_regular_executable_nonwritable_ancestry(self):
        regular = stat.S_IFREG | 0o755
        for mode, uid, parent_safe, executable, expected in (
                (regular,0,True,True,True),
                (stat.S_IFLNK | 0o777,0,True,True,False),
                (regular | 0o020,0,True,True,False),
                (regular,1000,True,True,False),
                (regular,0,False,True,False),
                (regular,0,True,False,False)):
            with patch.object(pre.Path, "lstat",return_value=SimpleNamespace(st_mode=mode,st_uid=uid)), patch.object(pre,"safe_parent",return_value=parent_safe), patch.object(pre.os,"access",return_value=executable):
                self.assertEqual(pre.safe_core_cli(),expected)
        with patch.object(pre.Path,"lstat",side_effect=FileNotFoundError):
            self.assertFalse(pre.safe_core_cli())

    def test_signature_fingerprint_exact_and_no_revoked_or_expired(self):
        fp = verify.FINGERPRINT
        good = "[GNUPG:] VALIDSIG " + fp + " synthetic remainder"
        verify.check_signature_status(good)
        for bad in ("", good.replace(fp, "F"*40), good + "\n" + good,
                    good + "\n[GNUPG:] EXPKEYSIG synthetic",
                    good + "\n[GNUPG:] REVKEYSIG synthetic"):
            with self.assertRaises(ValueError):
                verify.check_signature_status(bad)

    def test_key_and_manifest_strict_pins(self):
        fp = verify.FINGERPRINT
        good_key = "pub:::::::::\nfpr:::::::::" + fp + ":"
        verify.check_key_listing(good_key)
        for bad_key in ("", good_key.replace(fp, "F"*40), good_key+"\n"+good_key,
                        good_key.replace("pub::", "pub:r:", 1),
                        good_key.replace("pub:::::::::", "pub::::::1:::", 1)):
            with self.assertRaises(ValueError):
                verify.check_key_listing(bad_key)
        good_manifest = verify.ARCHIVE_SHA256 + "  " + verify.ARCHIVE + "\n"
        verify.check_manifest(good_manifest)
        for bad_manifest in ("", good_manifest.replace(verify.ARCHIVE_SHA256, "f"*64),
                             good_manifest*2, good_manifest.replace(verify.ARCHIVE, "other")):
            with self.assertRaises(ValueError):
                verify.check_manifest(bad_manifest)

    def test_extract_only_exact_regular_file_and_reject_duplicates_or_symlink(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            def archive(entries):
                p = root / "archive.xz"
                with tarfile.open(p, "w:xz") as t:
                    for name, content in entries:
                        info = tarfile.TarInfo(name)
                        if content is None:
                            info.type = tarfile.SYMTYPE
                            info.linkname = "/etc/passwd"
                            t.addfile(info)
                        else:
                            info.size = len(content)
                            t.addfile(info, io.BytesIO(content))
                return p
            target = root / "node"
            p = archive([(verify.MEMBER, b"synthetic binary"), ("../unrelated", b"ignored")])
            verify.extract_binary(p, target)
            self.assertEqual(target.read_bytes(), b"synthetic binary")
            self.assertFalse((root.parent / "unrelated").exists())
            self.assertEqual(target.stat().st_mode & 0o777, 0o500)
            target.unlink()
            for entries in ([(verify.MEMBER, None)], [(verify.MEMBER,b"a"),(verify.MEMBER,b"b")],
                            [("wrong",b"a")]):
                with self.assertRaises(ValueError):
                    verify.extract_binary(archive(entries), target)

    def test_preflight_nonroot_runtime_verifier_fails_before_download_on_root(self):
        with patch.object(verify.os, "geteuid", return_value=0), patch.object(verify, "fetch") as fetch:
            with self.assertRaises(ValueError):
                verify.verify()
            fetch.assert_not_called()

if __name__ == "__main__":
    unittest.main()
