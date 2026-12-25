#!/usr/bin/env python3
"""7Y pure one-packet guard tests; no RPC network or real signed packet."""
import copy
from decimal import Decimal
import hashlib
import pathlib
import runpy
import unittest

m=runpy.run_path(str(pathlib.Path(__file__).resolve().parents[1]/"tools/run-owner-live-preflight.py"))
NOW=1797869000000
LOCK=NOW//1000+86400
HASH="12"*32
SOURCE="34"*32
TXID="56"*32
HEX="00"*150
WTXID=hashlib.sha256(hashlib.sha256(bytes.fromhex(HEX)).digest()).digest()[::-1].hex()
SCRIPT="0014"+"ab"*20
PACKET={"hex":HEX}
CHECKED={"txid":TXID,"digest":"78"*32,"miningFeeSats":585}

def fixture():
    tip={"chain":"main","initialblockdownload":False,"pruned":True,"blocks":981000,"headers":981000,"bestblockhash":HASH,"mediantime":NOW//1000-3600}
    utxo={"bestblock":HASH,"confirmations":80,"value":Decimal("0.00015000"),"scriptPubKey":{"hex":SCRIPT},"coinbase":False}
    return [
        tip,{"headers":981000,"chainstates":[{"validated":True,"blocks":981000,"bestblockhash":HASH}]},tip,
        utxo,{"txid":TXID,"hash":WTXID,"vsize":177},
        [{"txid":TXID,"wtxid":WTXID,"allowed":True,"vsize":177,"fees":{"base":Decimal("0.00000585")}}],
        utxo,tip,{"headers":981000,"chainstates":[{"validated":True,"blocks":981000,"bestblockhash":HASH}]},tip,
    ]

class Preflight(unittest.TestCase):
    def run_fixture(self,rows):
        calls=[]
        def transport(cred,method,params,seq,timeout):
            calls.append((cred.split(b":")[0],method,copy.deepcopy(params)))
            self.assertGreater(timeout,0);return rows.pop(0)
        call=m["rpc_scope"](b"bc1q21fundraiser:"+b"ab"*32+b"\n",b"bc1q21fundraiser-submit:"+b"cd"*32+b"\n",PACKET,SOURCE,transport=transport)
        proof=m["preflight"](call,PACKET,CHECKED,SCRIPT,LOCK,now=lambda:NOW)
        return proof,calls
    def test_exact_acceptance(self):
        proof,calls=self.run_fixture(fixture())
        self.assertTrue(proof["allowed"]);self.assertFalse(proof["broadcast"]);self.assertEqual(proof["feeSats"],585)
        self.assertEqual(len(calls),10)
        self.assertEqual([row for row in calls if row[1]=="testmempoolaccept"],[(b"bc1q21fundraiser-submit","testmempoolaccept",[[HEX],0.01])])
        self.assertEqual([row for row in calls if row[1]=="gettxout"],[(b"bc1q21fundraiser","gettxout",[SOURCE,0,True])]*2)
    def test_stops_for_mismatch(self):
        for i,replacement in [(0,{"chain":"regtest"}),(3,None),(3,{**fixture()[3],"value":Decimal("0.00014999")}),
                              (4,{**fixture()[4],"hash":"aa"*32}),(5,[{**fixture()[5][0],"allowed":False}]),
                              (5,[{**fixture()[5][0],"fees":{"base":Decimal("0.00000584")}}]),(6,None),
                              (9,{**fixture()[9],"bestblockhash":"aa"*32})]:
            with self.subTest(index=i):
                rows=fixture();rows[i]=replacement
                with self.assertRaises(m["Stop"]):self.run_fixture(rows)
    def test_rpc_cannot_send_or_call_twice(self):
        calls=[]
        def transport(*args):calls.append(args);return {}
        rpc=m["rpc_scope"](b"bc1q21fundraiser:"+b"ab"*32+b"\n",b"bc1q21fundraiser-submit:"+b"cd"*32+b"\n",PACKET,SOURCE,transport=transport)
        for role,method in [("submit","sendrawtransaction"),("reader","testmempoolaccept"),("submit","gettxout"),("reader","getnetworkinfo")]:
            with self.assertRaises(m["Stop"]):rpc(role,method)
        self.assertEqual(calls,[])
        rpc("submit","testmempoolaccept")
        with self.assertRaises(m["Stop"]):rpc("submit","testmempoolaccept")
        self.assertEqual(len(calls),1)
    def test_packet_exact_binding(self):
        ins={"inspect":lambda *_:{**CHECKED,"signatureVerified":True,"historicalReview":True,"broadcast":False}}
        with self.assertRaises(m["Stop"]):
            m["exact_packet"](ins,{}, {},LOCK,"00"*32,SOURCE,TXID,"aa"*32,b'{"hex":"00"}',NOW)
        packet,res=m["exact_packet"](ins,{}, {},LOCK,"00"*32,SOURCE,TXID,CHECKED["digest"],b'{"hex":"00"}',NOW)
        self.assertEqual(res["txid"],TXID)
if __name__=="__main__":unittest.main()
