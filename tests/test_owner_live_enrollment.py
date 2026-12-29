import datetime
import json
import runpy
import unittest
from pathlib import Path
M=runpy.run_path(str(Path(__file__).resolve().parents[1]/"tools/run-owner-live-enrollment.py"))
NOW=1797800000000
PUB="0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798"
# Public generator point only; never use/fund these fixture addresses.
FUNDING="bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4"
class Tests(unittest.TestCase):
    def setUp(self):
        date=(datetime.datetime.fromtimestamp(NOW/1000,datetime.timezone.utc).date()+datetime.timedelta(days=2)).isoformat()
        address,script,lock=M["contract_address"](PUB,date)
        self.p=dict(schema=M["SCHEMA"],scope=M["SCOPE"],network="mainnet",kind="enrollment",id="ab"*16,createdMs=NOW,
                    date=date,fundingAddress=FUNDING,contractAddress=address,publicKey=PUB,redeemScript=script)
        self.lock=lock;self.raw=M["compact"](self.p);self.sha=M["digest"](self.raw)
        self.tip=dict(network="mainnet",hash="11"*32,medianTimePast=NOW//1000-600,height=980000)
        self.window=dict(network="mainnet",fresh=True,complete=False,completenessSource="external-index-unverified",
                         coreVerifiedReturnedOutputs=True,tip={"hash":self.tip["hash"],"medianTimePast":self.tip["medianTimePast"]},
                         chainHeight=self.tip["height"],coverage="verified-known-outputs",address=FUNDING,
                         windowLimit=25,reportedOutputCount=0,reportedConfirmedCount=0,reportedPendingCount=0,
                         unverifiedReportedConfirmedCount=0,pendingCoverage="not-verified",utxos=[],
                         publicIndexAgreement=True,publicIndexes=["mempool.space","blockstream.info"])
    def test_exact_protocol_policy(self):
        self.assertEqual(M["validate"](self.raw,NOW),(self.p,self.lock,self.sha))
        for field,value in [("scope","development-fixture-only"),("fundingAddress",FUNDING[:-1]+"q"),("contractAddress","bad"),
                            ("redeemScript","00"),("publicKey","02"+"ff"*32),("createdMs",NOW-1200001),
                            ("createdMs",True),("date","2030-01-01")]:
            with self.subTest(field=field),self.assertRaises(Exception):
                M["validate"](M["compact"]({**self.p,field:value}),NOW)
        for raw in (self.raw+b" ",self.raw[:-1]+b',"words":"never"}',self.raw[:-1]+b',"kind":"enrollment"}'):
            with self.assertRaises(Exception):M["validate"](raw,NOW)
    def test_zero_observation_only_no_funding_or_complete_claim(self):
        def rb(w):return M["readback"](self.p,self.lock,self.sha,self.tip,w,NOW)
        r=rb(self.window);self.assertFalse(r["complete"]);self.assertNotIn("fundingAddress",r);self.assertEqual(r["enrollmentDigest"],self.sha)
        for field,value in [("reportedPendingCount",1),("reportedConfirmedCount",1),("utxos",[{}]),("complete",True),
                            ("publicIndexAgreement",False),("reportedOutputCount",False),("address","unexpected"),
                            ("chainHeight",980001),("fresh",False),("tip",{"hash":"22"*32,"medianTimePast":NOW//1000})]:
            with self.subTest(field=field),self.assertRaises(Exception):rb({**self.window,field:value})
    def test_only_one_enrolled_lookup_and_malformed_write_probe(self):
        calls=[]
        def request(obs,p,op):
            self.assertEqual(p,self.p);calls.append(op)
            return {"tip":(200,self.tip),"funding-window":(200,self.window),"preflight":(400,{})}[op]
        from unittest.mock import patch
        # The actual function clock is replaced only for this simulated packet.
        with patch.dict(M["observe_once"].__globals__,{"clock":lambda:NOW}):
            r=M["observe_once"]({},self.p,self.lock,self.sha,request)
        self.assertEqual(calls,["tip","funding-window","preflight"])
        self.assertFalse(r["complete"])
if __name__=="__main__":unittest.main()
