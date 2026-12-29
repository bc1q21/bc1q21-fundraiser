import copy
import runpy
import unittest
from pathlib import Path
from unittest.mock import patch
import test_owner_live_funding as F
M=runpy.run_path(str(Path(__file__).resolve().parents[1]/"tools/run-owner-live-signing-review.py"))
class ReviewTests(unittest.TestCase):
    def setUp(self):
        f=F.FundingTests();f.setUp()
        self.f=f;self.funding=M["load_funding"]();self.reader=self.funding["load_reader"]()
        self.token="ab"*16+":"+str(f.now)
        self.f.window["utxos"][0]["vout"]=0
        self.calls=[]
    def observe(self,second=None):
        f=self.f;windows=[f.window,f.window if second is None else second]
        def request(obs,p,op):
            self.calls.append(op);self.assertEqual(p,f.p)
            if op=="tip":return 200,f.tip
            if op=="preflight":return 400,{}
            return 200,windows.pop(0)
        with patch.dict(self.reader,{"clock":lambda:f.now}):
            return M["observe"](self.funding,self.reader,{},f.p,f.lock,f.sha,F.TXID,self.token,f.deadline,request)
    def test_matching_two_windows_only(self):
        r=self.observe();self.assertEqual(self.calls,["tip","funding-window","funding-window","preflight"])
        self.assertEqual(r["request"],self.token);self.assertEqual(r["snapshot"],self.f.window)
        self.assertEqual(r["snapshotDigest"],self.reader["digest"](self.reader["compact"](self.f.window)))
    def test_changed_window_and_wrong_outpoint(self):
        second=copy.deepcopy(self.f.window);second["utxos"][0]["rawHex"]="beef"
        with self.assertRaises(Exception):self.observe(second)
        self.f.window["utxos"][0]["vout"]=1
        with self.assertRaises(Exception):self.observe()
    def test_expiry_and_token(self):
        for token in ("bad","ab"*16+":"+str(self.f.now-1200001),"ab"*16+":"+str(self.f.now+30001)):
            with self.assertRaises(Exception):M["request_token"](token,self.f.now)
if __name__=="__main__":unittest.main()
