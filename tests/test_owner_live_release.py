#!/usr/bin/env python3
"""8C acceptance/one-shot/archive guards; synthetic only, no RPC network."""
from decimal import Decimal
import hashlib
import os
from pathlib import Path
import runpy
import tempfile
import unittest
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
m=runpy.run_path(str(ROOT/"tools/run-owner-live-release.py"))
ro=m["load"]("run-owner-release-observation.py",m["OBSERVATION_SHA"])
rec=ro["load_reconciliation"]()
b=rec["load_broadcast"]()
pf=b["load_preflight"]()
NOW=1797989000000;LOCK=1797984000
TIP="33"*32;FUNDING="22"*32;TXID="44"*32;ED="55"*32;FD="66"*32;HEIGHT=981092
HEX="ab"*180;DIGEST=hashlib.sha256(HEX.encode()).hexdigest();SCRIPT="a914"+"12"*20+"87"
PACKET={"hex":HEX,"fundingTxid":FUNDING,"fundingDigest":FD,"enrollmentDigest":ED}
CHECKED={"txid":TXID,"digest":DIGEST,"signatureVerified":True,"broadcast":False,"inputSats":10000,"feeSats":630,"outputSats":9370,"vsize":180}
FUND={"releaseMature":True,"sourceSpent":True,"contractUnspent":True,"fundingTxid":FUNDING,"fundingDigest":FD,"enrollmentDigest":ED,
      "locktime":LOCK,"height":HEIGHT+200,"tip":TIP,"medianTimePast":LOCK+1,"observedMs":NOW-500,"confirmations":201,"blockHeight":HEIGHT}
def fixture(mtp=LOCK+1):
    tip={"chain":"main","initialblockdownload":False,"pruned":True,"blocks":HEIGHT+200,"headers":HEIGHT+200,"bestblockhash":TIP,"mediantime":mtp}
    state={"headers":HEIGHT+200,"chainstates":[{"validated":True,"blocks":HEIGHT+200,"bestblockhash":TIP}]}
    utxo={"bestblock":TIP,"confirmations":201,"value":Decimal("0.00010000"),"scriptPubKey":{"hex":SCRIPT},"coinbase":False}
    return [tip,state,tip,utxo,{"txid":TXID,"hash":TXID,"vsize":180},
            [{"txid":TXID,"wtxid":TXID,"allowed":True,"vsize":180,"fees":{"base":Decimal("0.00000630")}}],utxo,tip,state,tip]
class Release(unittest.TestCase):
    def check(self,rows,fund=FUND,now=NOW):
        calls=[]
        def wire(cred,method,params,seq,timeout):
            calls.append((cred.split(b":")[0],method,params));return rows.pop(0)
        call=pf["rpc_scope"](b"bc1q21fundraiser:"+b"ab"*32+b"\n",b"bc1q21fundraiser-submit:"+b"cd"*32+b"\n",PACKET,FUNDING,transport=wire)
        return m["release_preflight"](call,pf,PACKET,CHECKED,SCRIPT,LOCK,fund,now=lambda:now),calls
    def test_exact_preflight(self):
        proof,calls=self.check(fixture())
        self.assertEqual((proof["allowed"],proof["broadcast"],proof["sourceSats"],proof["feeSats"],proof["outputSats"]),(True,False,10000,630,9370))
        self.assertEqual([r for r in calls if r[1]=="gettxout"],[(b"bc1q21fundraiser","gettxout",[FUNDING,0,True])]*2)
        self.assertEqual([r for r in calls if r[1]=="testmempoolaccept"],[(b"bc1q21fundraiser-submit","testmempoolaccept",[[HEX],0.01])])
    def test_maturity_funding_chain_fee_and_signature_metadata(self):
        for change in ({"releaseMature":False},{"fundingDigest":"00"*32},{"contractUnspent":False},{"tip":"00"*32},{"observedMs":NOW-40001}):
            with self.subTest(change=change),self.assertRaises(m["Stop"]):self.check(fixture(),{**FUND,**change})
        with self.assertRaises(m["Stop"]):self.check(fixture(LOCK),{**FUND,"medianTimePast":LOCK})
        for i,value in [(3,None),(3,{**fixture()[3],"confirmations":200}),(4,{**fixture()[4],"hash":"00"*32}),
                        (5,[{**fixture()[5][0],"allowed":False}]),(5,[{**fixture()[5][0],"fees":{"base":Decimal("0.00000631")}}]),
                        (6,None),(9,{**fixture()[9],"bestblockhash":"00"*32})]:
            with self.subTest(index=i),self.assertRaises((m["Stop"],pf["Stop"])):
                rows=fixture();rows[i]=value;self.check(rows)
    def test_approval_and_one_dispatch(self):
        proof,_=self.check(fixture());a=m["approval_for"](proof,CHECKED,LOCK,NOW)
        body={"hex":HEX,"txid":TXID,"feeSats":630};calls=[];attempts=[]
        def respond(op,data):
            calls.append((op,data))
            return (200,{"allowed":True,"txid":TXID,"feeSats":630}) if op=="preflight" else (200,{"accepted":True,"txid":TXID})
        m["send_once"](respond,body,a,lambda:True,lambda:attempts.append(True),now=lambda:NOW)
        self.assertEqual(calls,[("preflight",body),("broadcast",{**body,"approved":True})]);self.assertEqual(attempts,[True])
        for bad in ({**proof,"reviewMedianTimePast":LOCK},{**proof,"digest":"00"*32},{**proof,"reviewedMs":NOW-30001}):
            with self.assertRaises(m["Stop"]):m["approval_for"](bad,CHECKED,LOCK,NOW)
        calls.clear();attempts.clear()
        for changed,guard,now in [({**body,"feeSats":631},lambda:True,NOW),(body,lambda:False,NOW),(body,lambda:True,NOW+300001)]:
            with self.assertRaises(m["Stop"]):m["send_once"](respond,changed,a,guard,lambda:attempts.append(True),now=lambda:now)
        self.assertEqual(calls,[]);self.assertEqual(attempts,[])
        def uncertain(op,data):
            if op=="broadcast":calls.append((op,data));raise TimeoutError
            return respond(op,data)
        with self.assertRaises(TimeoutError):m["send_once"](uncertain,body,a,lambda:True,lambda:attempts.append(True),now=lambda:NOW)
        self.assertEqual(len(calls),2);self.assertEqual(attempts,[True])
    def test_archive_preserves_original_marker_and_prevents_second_attempt(self):
        with tempfile.TemporaryDirectory() as d:
            state=Path(d)/"state";archive=Path(d)/"archive";state.mkdir(mode=0o700)
            mk=state/"submission-pending";mk.touch(mode=0o600)
            uid,gid=os.getuid(),os.getgid();old=m["identity"](mk);record=b'{"synthetic":true}'
            m["archive_funding_marker"](state,archive,b["marker_state"],uid,gid,old,record)
            self.assertFalse(state.exists());self.assertTrue(m["verify_archive"](archive,b["marker_state"],uid,gid,old,record))
            self.assertEqual(m["identity"](archive/"funding-state"/"submission-pending"),old)
            state.mkdir(mode=0o700);(state/"submission-pending").touch(mode=0o600)
            with self.assertRaises(m["Stop"]):m["archive_funding_marker"](state,archive,b["marker_state"],uid,gid,m["identity"](state/"submission-pending"),record)
            self.assertTrue((state/"submission-pending").exists())
            (archive/"release-attempt.json").write_bytes(b"changed")
            with self.assertRaises(m["Stop"]):m["verify_archive"](archive,b["marker_state"],uid,gid,old,record)
    def test_interrupted_archive_never_auto_clears_or_retries(self):
        with tempfile.TemporaryDirectory() as d:
            state=Path(d)/"state";archive=Path(d)/"archive";state.mkdir(mode=0o700)
            mk=state/"submission-pending";mk.touch(mode=0o600)
            uid,gid=os.getuid(),os.getgid();old=m["identity"](mk);record=b'{"synthetic":true}'
            with patch.object(os,"rename",side_effect=OSError("synthetic interruption")):
                with self.assertRaises(OSError):m["archive_funding_marker"](state,archive,b["marker_state"],uid,gid,old,record)
            self.assertTrue(mk.exists());self.assertTrue((archive/"release-attempt.json").exists())
            with self.assertRaises(m["Stop"]):m["archive_funding_marker"](state,archive,b["marker_state"],uid,gid,old,record)
    def test_exact_release_packet_expected_ids(self):
        raw=b'{"hex":"abcd"}'
        ins={"inspect":lambda *_:CHECKED}
        packet,proof=m["exact_signed"](ins,{}, {},{},LOCK,ED,FUNDING,FD,"synthetic",3,630,raw,NOW,TXID,DIGEST)
        self.assertEqual(proof,CHECKED)
        for tx,di in (("00"*32,DIGEST),(TXID,"00"*32)):
            with self.assertRaises(m["Stop"]):m["exact_signed"](ins,{},{},{},LOCK,ED,FUNDING,FD,"synthetic",3,630,raw,NOW,tx,di)
if __name__=="__main__":unittest.main()
