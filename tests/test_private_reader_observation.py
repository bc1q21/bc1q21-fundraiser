import importlib.util
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch,MagicMock

BASE=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("observe",BASE/"tools/run-private-reader-observation.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

def fixture():
    tip={"network":"mainnet","height":123,"hash":"aa"*32,"medianTimePast":1700000000}
    row={"txid":"bb"*32,"vout":0,"value":23000,"confirmed":True,"unspent":True,"coinbase":False,
         "confirmations":2,"rawHex":"abcd"}
    window={"network":"mainnet","address":m.FIXTURE,"complete":False,"coverage":"verified-known-outputs",
            "completenessSource":"external-index-unverified","publicIndexAgreement":True,
            "coreVerifiedReturnedOutputs":True,"pendingCoverage":"not-verified",
            "publicIndexes":["mempool.space","blockstream.info"],"fresh":True,
            "tip":{"hash":tip["hash"],"medianTimePast":tip["medianTimePast"]},"chainHeight":tip["height"],
            "reportedOutputCount":1,"reportedConfirmedCount":1,"reportedPendingCount":0,
            "unverifiedReportedConfirmedCount":0,"utxos":[row]}
    return tip,window

class Tests(unittest.TestCase):
    def test_pinned_dependencies_and_reader_variant(self):
        for file,digest in m.HASHES.items():self.assertEqual(hashlib.sha256((BASE/"tools"/file).read_bytes()).hexdigest(),digest)
        rel=m.load("install-private-pilot-release.py")
        raw=(BASE/m.UNIT_REL).read_bytes()
        self.assertEqual(m.approve_unit(raw,rel["FILES"][m.UNIT_REL]),raw)
        pilot=(BASE/m.UNIT_REL.replace("-reader.","-pilot.")).read_bytes()
        with self.assertRaises(m.Guard):m.approve_unit(pilot,m.digest(pilot))
    def test_public_aggregate_exact_and_no_raw_or_credentials(self):
        tip,window=fixture()
        proof=m.aggregate(tip,window)
        self.assertEqual(proof["totalSats"],23000);self.assertEqual(proof["verifiedOutputs"],1)
        self.assertFalse(proof["complete"]);self.assertNotIn("utxos",proof)
        self.assertNotIn("rawHex",json.dumps(proof))
        for change in ({"complete":True},{"reportedPendingCount":1},{"address":"different"},
                       {"confirmedComplete":None},{"publicIndexAgreement":False},{"chainHeight":122}):
            with self.subTest(change=change),self.assertRaises(m.Guard):m.aggregate(tip,{**window,**change})
        window["utxos"]*=2;window["reportedOutputCount"]=window["reportedConfirmedCount"]=2
        with self.assertRaises(m.Guard):m.aggregate(tip,window)
    def test_only_fixed_reads_and_empty_denial_probe(self):
        for op,body in (("broadcast",{}),("funding-window",{"address":m.FIXTURE}),("release-window",{"address":"other"}),("preflight",{"hex":"abcd"})):
            with patch.object(m,"UnixHTTP") as conn,self.assertRaises(m.Guard):m.socket_request(op,body)
            conn.assert_not_called()
        tip,window=fixture()
        with patch.object(m,"socket_request",side_effect=[(200,tip),(200,window),(400,{})]) as call:
            self.assertEqual(m.fixed_probe()["totalSats"],23000)
            self.assertEqual([a.args for a in call.call_args_list],[("tip",{}),("release-window",{"address":m.FIXTURE}),("preflight",{})])
        with patch.object(m,"socket_request",side_effect=[(200,tip),(200,window),(200,{})]):
            with self.assertRaises(m.Guard):m.fixed_probe()
    def test_exact_post_submitter_guard(self):
        sub=m.load("install-core-submitter.py");reader,prep=sub["load_reader"]()
        account=SimpleNamespace(pw_uid=1001,pw_gid=1001)
        original=b"rpcbind=127.0.0.1\nrpcport=8332\nrpcallowip=127.0.0.1\nrpcuser=legacy\nrpcpassword=synthetic\ndatadir=/var/lib/bitcoind\n"
        post_reader,cred=reader["build_candidate"](original,"12"*16,"34"*32)
        post_writer,writer=sub["build_candidate"](post_reader,"56"*16,"78"*32)
        rs={"uid":1001,"gid":1001,"mode":0o600,"original_sha256":m.digest(original),"candidate_sha256":m.digest(post_reader),"credential_sha256":m.digest(cred)}
        ws={"uid":1001,"gid":1001,"original_sha256":m.digest(post_reader),"candidate_sha256":m.digest(post_writer),"credential_sha256":m.digest(writer)}
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);files={"bitcoin.conf.before-reader":original,"reader-install-state.json":json.dumps(rs).encode(),
                "core-reader":cred,"bitcoin.conf.before-submitter":post_reader,"submitter-install-state.json":json.dumps(ws).encode(),"core-submitter":writer}
            for p in files:(root/p).touch()
            files["bitcoin.conf"]=post_writer
            reader["read_file"]=lambda p,*args:(files[p.name],None)
            # The imported submitter verifies the actual reader data through
            # its own pinned function; only its fixed path root is substituted.
            sub["ROOT"]=root;sub["paths"]=MagicMock()
            sub["BACKUP"]=root/"bitcoin.conf.before-submitter";sub["STATE"]=root/"submitter-install-state.json";sub["CREDENTIAL"]=root/"core-submitter"
            with patch.object(m.pwd,"getpwnam",return_value=account),patch.object(m,"verify_roles") as roles:
                self.assertEqual(m.verify_post_submitter(sub,reader,prep),(cred,writer))
                roles.assert_called_once()
                files["bitcoin.conf"]=post_writer+b"\n"
                with self.assertRaises(m.Guard):m.verify_post_submitter(sub,reader,prep)
    def test_stop_before_unload_and_cleanup_on_probe_failure(self):
        tip,window=fixture()
        for failing in (False,True):
            with self.subTest(failing=failing),tempfile.TemporaryDirectory() as d:
                root=Path(d);control=root/"control";permit=control/"permit-read";unitpath=root/"unit"
                sd=root/"runtime";sd.mkdir();sock=sd/"owner.sock";sock.touch()
                rel=m.load("install-private-pilot-release.py")
                rel["RELEASE"]=BASE
                runtime={"check_fixed_tools":MagicMock(),"check_identity":lambda:(1001,1001),"preflight_inventory":lambda:{}}
                stage={"pinned_runtime":lambda:runtime}
                rel.update(load_stage=lambda:stage,host_baseline=lambda *a:True,verify_existing=MagicMock(),verify_tree=MagicMock(),no_unit=MagicMock())
                sub={"load_reader":lambda:({}, {})}
                mon={"establish_baseline":lambda:({},[1,1]),"require_resources":MagicMock(),"resource_sample":lambda:{},
                     "cgroup_sample":lambda:(123,0),"cpu_sample":lambda *a:(90,0),"product_latencies":lambda:[.1,.1]}
                mods=dict(zip(m.HASHES,[rel,sub,mon]))
                commands=[]
                def run(*args,**kw):
                    commands.append(args)
                    if "NeedDaemonReload" in args:return "no"
                    return ""
                def stop():
                    commands.append(("stop",));sock.unlink();sd.rmdir()
                with patch.multiple(m,CONTROL=control,PERMIT=permit,UNIT_PATH=unitpath,SOCKET_DIR=sd,SOCKET=sock,STATE=root/"state"),\
                     patch.object(m,"load",side_effect=lambda n:mods[n]),patch.object(m,"verify_post_submitter",return_value=(b"r",b"w")),\
                     patch.object(m,"unit_absent",return_value=True),patch.object(m,"root_directory",return_value=True),patch.object(m,"run",side_effect=run),\
                     patch.object(m,"effective_unit"),patch.object(m,"verify_socket"),patch.object(m,"stop_unit",side_effect=stop),\
                     patch.object(m,"verified_file",side_effect=lambda p,data,mode:p.read_bytes()==data),\
                     patch.object(m,"fixed_probe",side_effect=m.Guard("synthetic-failure") if failing else None,return_value=m.aggregate(tip,window)),\
                     patch.object(m,"socket_request",return_value=(503,{})),patch("builtins.print"):
                    if failing:
                        with self.assertRaises(m.Guard):m.supervise()
                    else:m.supervise()
                self.assertFalse(control.exists());self.assertFalse(unitpath.exists());self.assertFalse(sd.exists())
                self.assertEqual(len([x for x in commands if "start" in x]),1)
                self.assertIn(("stop",),commands)
if __name__=="__main__":unittest.main()
