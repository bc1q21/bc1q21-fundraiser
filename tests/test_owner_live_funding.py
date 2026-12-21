import copy
import runpy
import unittest
from pathlib import Path
from unittest.mock import patch
import test_owner_live_enrollment as E
NOW=E.NOW

F=runpy.run_path(str(Path(__file__).resolve().parents[1]/"tools/run-owner-live-funding.py"))
R=F["load_reader"]()
TXID="23"*32
class FundingTests(unittest.TestCase):
    def setUp(self):
        f=E.Tests();f.setUp()
        self.p,self.lock,self.sha,self.raw,self.tip=f.p,f.lock,f.sha,f.raw,f.tip
        self.now=NOW+3600000;self.deadline=self.now+1200000
        self.tip={**self.tip,"medianTimePast":self.now//1000-600}
        self.window={**f.window,"tip":{"hash":self.tip["hash"],"medianTimePast":self.tip["medianTimePast"]},
                     "reportedOutputCount":1,"reportedConfirmedCount":1,
                     "utxos":[dict(txid=TXID,vout=1,value=15000,confirmed=True,unspent=True,confirmations=1,coinbase=False,rawHex="abcd")]}
    def proof(self,w=None,txid=TXID,tip=None):
        return F["funded_readback"](R,self.p,self.lock,self.sha,txid,self.tip if tip is None else tip,
                                   self.window if w is None else w,self.now,self.deadline)
    def test_historical_not_a_new_enrollment(self):
        self.assertEqual(F["historical_enrollment"](R,self.raw,self.sha,self.now),(self.p,self.lock,self.sha))
        for digest,now in [("00"*32,self.now),(self.sha,NOW-1),(self.sha,self.lock*1000)]:
            with self.subTest(now=now,digest=digest),self.assertRaises(Exception):
                F["historical_enrollment"](R,self.raw,digest,now)
        with self.assertRaises(Exception):R["validate"](self.raw,self.now)
    def test_exact_single_confirmed_receipt(self):
        r=self.proof()
        self.assertEqual((r["txid"],r["valueSats"],r["vout"],r["confirmations"]),(TXID,15000,1,1))
        self.assertEqual(r["enrollmentDigest"],self.sha);self.assertIs(r["complete"],False)
        self.assertNotIn("address",r);self.assertNotIn("rawHex",r)
        for k,v in [("reportedOutputCount",2),("reportedPendingCount",1),("reportedConfirmedCount",0),
                    ("unverifiedReportedConfirmedCount",1),("complete",True),("publicIndexAgreement",False),
                    ("address","wrong"),("utxos",[]),("fresh",False)]:
            with self.subTest(k=k),self.assertRaises(Exception):self.proof({**self.window,k:v})
        for k,v in [("txid","34"*32),("value",14999),("confirmed",False),("unspent",False),("confirmations",0),
                    ("coinbase",True),("rawHex","x"),("vout",True)]:
            w=copy.deepcopy(self.window);w["utxos"][0][k]=v
            with self.subTest(k=k),self.assertRaises(Exception):self.proof(w)
        with self.assertRaises(Exception):self.proof(txid="34"*32)
        with self.assertRaises(Exception):self.proof(tip={**self.tip,"height":self.tip["height"]+1})
    def test_one_read_only_window_and_empty_write_denial(self):
        calls=[]
        def request(obs,p,op):
            self.assertEqual(p,self.p);calls.append(op)
            return {"tip":(200,self.tip),"funding-window":(200,self.window),"preflight":(400,{})}[op]
        with patch.dict(R,{"clock":lambda:self.now}):
            r=F["observe_funded"](R,{},self.p,self.lock,self.sha,TXID,self.deadline,request)
        self.assertEqual(calls,["tip","funding-window","preflight"])
        self.assertEqual(r["valueSats"],15000)

if __name__=="__main__":unittest.main()
