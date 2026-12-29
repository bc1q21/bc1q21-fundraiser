import hashlib
import hmac
import importlib.util
import json
import re
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch,MagicMock
BASE=Path(__file__).resolve().parents[1]
def load(name):
    spec=importlib.util.spec_from_file_location(name,BASE/"tools"/(name+".py"))
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod);return mod
sub=load("install-core-submitter")
rel=load("install-private-pilot-release")

class PreparationTests(unittest.TestCase):
    def test_manifest_exact_transitive_source_and_two_review_units(self):
        stack=[Path("tools/run-private-pilot.mjs")]
        expected=set()
        while stack:
            p=stack.pop()
            if p in expected:continue
            expected.add(p)
            for target in re.findall(r"(?:from\s+|import\(\s*)['\"](\.[^'\"]+)['\"]",(BASE/p).read_text()):
                stack.append((BASE/p.parent/target).resolve().relative_to(BASE))
        expected.update(p.relative_to(BASE) for p in (BASE/"infrastructure/production-candidate").glob("bc1q21-fundraiser-private-*.service.review"))
        self.assertEqual(set(map(str,expected)),set(rel.FILES))
        historical=BASE/"tests/fixtures/phase-7m"
        current=json.loads((BASE/"tools/private-release-v2-manifest.json").read_text())
        self.assertEqual(current["version"],2)
        self.assertEqual(current["baselineCommit"],"e01d7841ee71d9a32c148378f31cdd362cd9f444")
        self.assertEqual(set(current["files"]),set(rel.FILES))
        changed={p for p,d in rel.FILES.items() if current["files"][p]!=d}
        self.assertEqual(changed,{"server/mainnet-pilot-approval.mjs","server/private-mainnet-submission.mjs",
                                  "server/production-submission-regtest.mjs","server/restricted-core-rpc.mjs"})
        self.assertEqual({str(p.relative_to(historical)) for p in historical.rglob("*") if p.is_file()},changed)
        for p,digest in rel.FILES.items():
            # Date-limit extension does not rewrite historical pilot artifacts.
            retained=BASE/"tests/fixtures/pre-2105"/p if p=="src/contract-plan.mjs" else BASE/p
            self.assertEqual(hashlib.sha256(((historical/p) if p in changed else retained).read_bytes()).hexdigest(),digest)
            self.assertEqual(hashlib.sha256(retained.read_bytes()).hexdigest(),current["files"][p])
        self.assertEqual(len({Path(p).name for p in rel.FILES}),len(rel.FILES))
        for name in ("reader","pilot"):
            raw=(BASE/f"infrastructure/production-candidate/bc1q21-fundraiser-private-{name}.service.review").read_text()
            for line in ("RuntimeDirectoryMode=0700","InaccessiblePaths=/etc/bc1q21-fundraiser","ProtectSystem=strict","Restart=no","MemoryMax=256M","CPUQuota=25%"):
                self.assertIn(line,raw)
            self.assertNotIn("[Install]",raw)
            self.assertEqual("LoadCredential=core-submitter:" in raw,name=="pilot")
            self.assertEqual("LoadCredential=pilot-approval:" in raw,name=="pilot")
            self.assertEqual("StateDirectoryMode=0700" in raw,name=="pilot")
    def test_writer_append_only_and_no_plaintext_in_config(self):
        old=b"rpcwhitelistdefault=0\n# post-reader configuration\n"
        salt,password="12"*16,"34"*32
        candidate,cred=sub.build_candidate(old,salt,password)
        mac=hmac.new(salt.encode(),password.encode(),hashlib.sha256).hexdigest()
        self.assertEqual(candidate,old+f"\nrpcauth={sub.USER}:{salt}${mac}\nrpcwhitelist={sub.USER}:{','.join(sub.METHODS)}\n".encode())
        self.assertNotIn(password.encode(),candidate);self.assertEqual(cred,(sub.USER+":"+password+"\n").encode())
        self.assertEqual(candidate.count(b"rpcwhitelistdefault"),1)
        with self.assertRaises(sub.Guard):sub.build_candidate(old,"invalid",password)
    def test_reader_baseline_reconstructs_exact_prior_role_and_rejects_drift(self):
        reader,prep=sub.load_reader()
        acct=SimpleNamespace(pw_uid=1001,pw_gid=1001)
        old=b"rpcbind=127.0.0.1\nrpcport=8332\nrpcallowip=127.0.0.1\nrpcuser=legacy\nrpcpassword=synthetic\ndatadir=/var/lib/bitcoind\n"
        current,cred=reader["build_candidate"](old,"12"*16,"34"*32)
        state={"uid":acct.pw_uid,"gid":acct.pw_gid,"mode":0o600,"original_sha256":sub.digest(old),
               "candidate_sha256":sub.digest(current),"credential_sha256":sub.digest(cred)}
        data={"bitcoin.conf.before-reader":old,"reader-install-state.json":json.dumps(state).encode(),"core-reader":cred}
        reader["read_file"]=lambda path,*_: (data[path.name],None)
        self.assertEqual(sub.verify_reader_baseline(reader,prep,acct,current),cred)
        with self.assertRaises(sub.Guard):sub.verify_reader_baseline(reader,prep,acct,current+b"\n")
        state["candidate_sha256"]=sub.digest(current+b"\n");data["reader-install-state.json"]=json.dumps(state).encode()
        with self.assertRaises(sub.Guard):sub.verify_reader_baseline(reader,prep,acct,current+b"\n")
    def test_negative_probes_never_submit(self):
        conn=MagicMock();conn.getresponse.return_value.status=403
        with patch.object(sub.http.client,"HTTPConnection",return_value=conn):
            for role,method in (("reader","testmempoolaccept"),("writer","gettxout")):
                sub.deny(b"synthetic",role)
                self.assertEqual(json.loads(conn.request.call_args.args[2])["method"],method)
            conn.getresponse.return_value.status=200
            with self.assertRaises(sub.Guard):sub.deny(b"synthetic","reader")
    def test_failed_baseline_writes_nothing_and_restart_failure_calls_rollback(self):
        reader={"exclusive_write":MagicMock(),"atomic_replace":MagicMock(),"sync_dir":MagicMock(),"restart":MagicMock(side_effect=OSError("synthetic")),"CONF":Path("/synthetic")}
        with patch.object(sub,"baseline",side_effect=sub.Guard("baseline")):
            with self.assertRaises(sub.Guard):sub.install(reader,{})
        reader["exclusive_write"].assert_not_called();reader["restart"].assert_not_called()
        acc=SimpleNamespace(pw_uid=1001,pw_gid=1001)
        with patch.object(sub,"baseline",return_value=(acc,b"old",object(),b"reader")),patch.object(sub,"no_private_activation"),patch.object(sub,"restore") as restore,patch("builtins.print"):
            with self.assertRaises(sub.Guard):sub.install(reader,{})
            restore.assert_called_once_with(reader,{},True)
        self.assertEqual(reader["exclusive_write"].call_count,3)
        reader["restart"].assert_called_once()
    def test_expected_post_reader_collision_only(self):
        stage={"stage_baseline":MagicMock(return_value=True)}
        with patch.object(Path,"lstat",return_value=SimpleNamespace(st_mode=0o40700,st_uid=0,st_gid=0)),patch.object(rel.os,"listxattr",return_value=[]):
            self.assertTrue(rel.host_baseline(stage,{},{"colliding_paths":[str(rel.BASE),"/etc/bc1q21-fundraiser"]}))
            stage["stage_baseline"].assert_called_once_with({},{"colliding_paths":[str(rel.BASE)]})
            self.assertFalse(rel.host_baseline(stage,{},{"colliding_paths":[str(rel.BASE),"/etc/bc1q21-fundraiser","/unexpected"]}))
    def test_no_activation_even_with_owner_install_approval(self):
        stage=rel.load_stage()
        self.assertEqual(stage["SOURCE_COMMIT"],"327f1c7ba4589246c4a4de9d26f61c15fd24a96a")
        with patch.object(rel.os,"geteuid",return_value=1000),patch.object(rel,"load_stage") as load_stage:
            with self.assertRaises(rel.Guard):rel.install(Path("/tmp/private-source"))
            load_stage.assert_not_called()
    def test_rollback_uses_post_reader_backup_and_refuses_config_drift(self):
        account=SimpleNamespace(pw_uid=1001,pw_gid=1001)
        old=b"post-reader";new=b"post-reader+writer";cred=b"writer"
        state={"uid":1001,"gid":1001,"original_sha256":sub.digest(old),"candidate_sha256":sub.digest(new),"credential_sha256":sub.digest(cred)}
        conf=Path("/synthetic/bitcoin.conf")
        with tempfile.TemporaryDirectory() as td:
            root=Path(td)
            for f in sub.READER_FILES|{"bitcoin.conf.before-submitter","submitter-install-state.json","core-submitter"}:(root/f).touch()
            targets={root/"bitcoin.conf.before-submitter":old,root/"submitter-install-state.json":json.dumps(state).encode(),root/"core-submitter":cred,conf:new}
            reader={"CONF":conf,"read_file":lambda p,*_: (targets[p],None),"restart":MagicMock(),"sync_dir":MagicMock()}
            reader["atomic_replace"]=MagicMock(side_effect=lambda p,prior,st,data:targets.update({p:data}))
            with patch.object(sub,"ROOT",root),patch.object(sub,"BACKUP",root/"bitcoin.conf.before-submitter"),patch.object(sub,"STATE",root/"submitter-install-state.json"),patch.object(sub,"CREDENTIAL",root/"core-submitter"),patch.object(sub.pwd,"getpwnam",return_value=account),patch.object(sub,"paths"),patch.object(sub,"verify_reader_baseline",return_value=b"reader"),patch.object(sub,"postcheck"),patch("builtins.print"):
                targets[conf]=b"unrelated newer config"
                with self.assertRaises(sub.Guard):sub.restore(reader,{})
                reader["restart"].assert_not_called()
                targets[conf]=new
                sub.restore(reader,{})
                self.assertEqual(targets[conf],old);reader["restart"].assert_called_once()
                self.assertFalse((root/"core-submitter").exists())
if __name__=="__main__":unittest.main()
