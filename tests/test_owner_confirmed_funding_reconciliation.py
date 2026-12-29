#!/usr/bin/env python3
"""8A exact confirmed receipt tests; no actual node, funds or signed packet."""
from decimal import Decimal
import hashlib
import pathlib
import runpy
import unittest
root=pathlib.Path(__file__).resolve().parents[1]
m=runpy.run_path(str(root/"tools/run-owner-confirmed-funding-reconciliation.py"))
pf=runpy.run_path(str(root/"tools/run-owner-live-preflight.py"))
NOW=1797872000000;LOCK=NOW//1000+86400
SOURCE="11"*32;TXID="22"*32;TIP="33"*32;BLOCK="44"*32;RAW="ab"*200
DIGEST=hashlib.sha256(RAW.encode()).hexdigest()
HEIGHT=980001
SRC=bytes.fromhex("0014"+"55"*20);CONTRACT=bytes.fromhex("a914"+"66"*20+"87");FEE=bytes.fromhex("0014"+"77"*20)
def fixture():
    chain={"chain":"main","initialblockdownload":False,"pruned":True,"blocks":HEIGHT+2,"headers":HEIGHT+2,"bestblockhash":TIP,"mediantime":NOW//1000-3600}
    states={"headers":HEIGHT+2,"chainstates":[{"validated":True,"blocks":HEIGHT+2,"bestblockhash":TIP}]}
    out={"bestblock":TIP,"confirmations":3,"coinbase":False,"value":Decimal("0.00010000"),"scriptPubKey":{"hex":CONTRACT.hex()}}
    return [chain,states,chain,None,out,BLOCK,RAW,chain,states,chain]
class Confirmed(unittest.TestCase):
    def check(self,rows,txid=TXID):
        calls=[]
        def transport(method,params,seq,timeout):
            calls.append((method,params));return rows.pop(0)
        def inspect(raw,source,src,contract,fee):
            self.assertEqual((raw,source,src,contract,fee),(bytes.fromhex(RAW),SOURCE,SRC,CONTRACT,FEE))
            return txid
        call=m["rpc_scope"](b"bc1q21fundraiser:"+b"ab"*32+b"\n",SOURCE,TXID,HEIGHT,transport=transport)
        p=m["reconcile"](call,pf,{"inspect_bytes":inspect},SOURCE,TXID,DIGEST,HEIGHT,SRC,CONTRACT,FEE,LOCK,now=lambda:NOW)
        return p,calls
    def test_confirmed_only(self):
        p,calls=self.check(fixture())
        self.assertEqual(p["confirmations"],3);self.assertEqual(p["blockHeight"],HEIGHT);self.assertEqual(p["contractSats"],10000)
        self.assertFalse(p["releaseMature"]);self.assertFalse(p["broadcast"])
        self.assertEqual([x for x in calls if x[0]=="gettxout"],[("gettxout",[SOURCE,0,True]),("gettxout",[TXID,0,True])])
        self.assertEqual([x for x in calls if x[0]=="getrawtransaction"],[("getrawtransaction",[TXID,0,BLOCK])])
    def test_closed_on_mismatch(self):
        for i,replacement in [(3,{}),(4,None),(4,{**fixture()[4],"confirmations":0}),(4,{**fixture()[4],"confirmations":2}),
                              (4,{**fixture()[4],"value":Decimal("0.00009999")}),(6,"cd"*200),(9,{**fixture()[9],"bestblockhash":"99"*32})]:
            with self.subTest(index=i):
                rows=fixture();rows[i]=replacement
                with self.assertRaises((m["Stop"],pf["Stop"])):self.check(rows)
        with self.assertRaises(m["Stop"]):self.check(fixture(),txid="ff"*32)
    def test_read_capability(self):
        calls=[]
        rpc=m["rpc_scope"](b"bc1q21fundraiser:"+b"ab"*32+b"\n",SOURCE,TXID,HEIGHT,transport=lambda *a:calls.append(a))
        for op in ("sendrawtransaction","testmempoolaccept","confirmed-raw","getnewaddress"):
            with self.assertRaises(m["Stop"]):rpc(op)
        self.assertEqual(calls,[])
if __name__=="__main__":unittest.main()
