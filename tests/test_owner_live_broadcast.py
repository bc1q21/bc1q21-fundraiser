#!/usr/bin/env python3
"""Focused pure 7Z guards; no transactions or RPC sent by these tests."""
from decimal import Decimal
import hashlib
import os
from pathlib import Path
import runpy
import tempfile
import unittest
ROOT=Path(__file__).resolve().parents[1]
m=runpy.run_path(str(ROOT/"tools/run-owner-live-broadcast.py"))
pf=runpy.run_path(str(ROOT/"tools/run-owner-live-preflight.py"))
NOW=1797869000000
TXID="aa"*32
HEX="abcd"
DIGEST=hashlib.sha256(HEX.encode()).hexdigest()
CHECKED={"txid":TXID,"digest":DIGEST,"miningFeeSats":585,"signatureVerified":True}
BODY={"hex":HEX,"txid":TXID,"feeSats":585}
PROOF={"schema":1,"purpose":"owner-live-acceptance-review-only","network":"mainnet","allowed":True,"broadcast":False,
       "txid":TXID,"digest":DIGEST,"feeSats":585,"sourceSats":15000,"reviewTip":"bb"*32,
       "reviewHeight":980000,"reviewMedianTimePast":NOW//1000-1200,"reviewedMs":NOW}
class Broadcast(unittest.TestCase):
    def setUp(self):
        self.a=m["approval_for"](PROOF,CHECKED,NOW//1000+86400,NOW)
        self.calls=[];self.attempts=0
    def mark(self):self.attempts+=1
    def respond(self,op,body):
        self.calls.append((op,body))
        return (200,{"allowed":True,"txid":TXID,"feeSats":585}) if op=="preflight" else (200,{"accepted":True,"txid":TXID})
    def test_exact_one_preflight_and_send(self):
        m["send_once"](self.respond,BODY,self.a,lambda:True,self.mark,now=lambda:NOW)
        self.assertEqual(self.calls,[("preflight",BODY),("broadcast",{**BODY,"approved":True})]);self.assertEqual(self.attempts,1)
    def test_rejected_or_changed_never_sends(self):
        for body,a,guard,now in [({**BODY,"hex":"aabb"},self.a,lambda:True,NOW),
                                 (BODY,self.a,lambda:False,NOW),(BODY,self.a,lambda:True,NOW+300001)]:
            with self.assertRaises(m["Stop"]):m["send_once"](self.respond,body,a,guard,self.mark,now=lambda:now)
        self.assertEqual(self.calls,[]);self.assertEqual(self.attempts,0)
        with self.assertRaises(m["Stop"]):
            m["send_once"](lambda *_:(503,{}),BODY,self.a,lambda:True,self.mark,now=lambda:NOW)
        self.assertEqual(self.attempts,0)
    def test_uncertain_no_retry(self):
        def call(op,body):
            if op=="broadcast":self.calls.append((op,body));raise TimeoutError
            return self.respond(op,body)
        with self.assertRaises(TimeoutError):m["send_once"](call,BODY,self.a,lambda:True,self.mark,now=lambda:NOW)
        self.assertEqual(len(self.calls),2);self.assertEqual(self.attempts,1)
    def test_approval_expiry_and_policy(self):
        self.assertEqual(self.a["expiresMs"],NOW+300000)
        for bad in ({**PROOF,"allowed":False},{**PROOF,"digest":"00"*32},{**PROOF,"reviewedMs":NOW-30001}):
            with self.assertRaises(m["Stop"]):m["approval_for"](bad,CHECKED,NOW//1000+86400,NOW)
    def test_retained_marker_and_unit_pin(self):
        with tempfile.TemporaryDirectory() as d:
            q=Path(d)/"state"
            self.assertEqual(m["marker_state"](q,os.getuid(),os.getgid()),"absent")
            q.mkdir(mode=0o700);self.assertEqual(m["marker_state"](q,os.getuid(),os.getgid()),"empty")
            f=q/"submission-pending";f.touch(mode=0o600)
            self.assertEqual(m["marker_state"](q,os.getuid(),os.getgid()),"pending-retained")
            f.write_text("changed")
            with self.assertRaises(m["Stop"]):m["marker_state"](q,os.getuid(),os.getgid())
            self.assertTrue(f.exists())
        unit=(ROOT/m["UNIT_REL"]).read_bytes()
        self.assertEqual(m["approved_unit"](unit,hashlib.sha256(unit).hexdigest()),unit)
        with self.assertRaises(m["Stop"]):m["approved_unit"](unit,"00"*32)
    def test_readonly_receipt_exact_outpoints(self):
        script=("a914"+"11"*20+"87","0014"+"22"*20,"0014"+"33"*20)
        outputs=((10000,script[0]),(1000,script[1]),(3415,script[2]))
        calls=[]
        def wire(t,v,s):
            calls.append((t,v,s))
            if t!=TXID:return None
            n,sp=outputs[v]
            return {"bestblock":"bb"*32,"confirmations":0,"coinbase":False,
                    "value":Decimal(n)/100000000,"scriptPubKey":{"hex":sp}}
        cred=b"bc1q21fundraiser:"+b"ab"*32+b"\n"
        r=m["read_receipt"](cred,{"txid":TXID},"dd"*32,outputs,pf["btc_sats"],transport=wire)
        self.assertEqual(r["confirmations"],0)
        self.assertEqual(calls,[("dd"*32,0,1),(TXID,0,2),(TXID,1,3),(TXID,2,4)])
        with self.assertRaises(m["Stop"]):m["read_receipt"](cred,{"txid":TXID},"dd"*32,outputs,pf["btc_sats"],transport=lambda *_:None)
if __name__=="__main__":unittest.main()
