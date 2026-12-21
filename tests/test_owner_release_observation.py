#!/usr/bin/env python3
"""Read-only release observation tests, synthetic Core data only."""
from decimal import Decimal
import hashlib
import pathlib
import runpy
import unittest
root=pathlib.Path(__file__).resolve().parents[1]
m=runpy.run_path(str(root/"tools/run-owner-release-observation.py"))
rec=m["load_reconciliation"]()
pf=runpy.run_path(str(root/"tools/run-owner-live-preflight.py"))
NOW=1797989000000;LOCK=1797984000
SOURCE="11"*32;TXID="22"*32;TIP="33"*32;BLOCK="44"*32;RAW="ab"*200;ENROLL="55"*32
DIGEST=hashlib.sha256(RAW.encode()).hexdigest();HEIGHT=981092
SRC=bytes.fromhex("0014"+"55"*20);CONTRACT=bytes.fromhex("a914"+"66"*20+"87");FEE=bytes.fromhex("0014"+"77"*20)
def fixture(mtp=LOCK+1):
    chain={"chain":"main","initialblockdownload":False,"pruned":True,"blocks":HEIGHT+200,"headers":HEIGHT+200,"bestblockhash":TIP,"mediantime":mtp}
    states={"headers":HEIGHT+200,"chainstates":[{"validated":True,"blocks":HEIGHT+200,"bestblockhash":TIP}]}
    out={"bestblock":TIP,"confirmations":201,"coinbase":False,"value":Decimal("0.00010000"),"scriptPubKey":{"hex":CONTRACT.hex()}}
    return [chain,states,chain,None,out,BLOCK,RAW,out,chain,states,chain]
class Observation(unittest.TestCase):
    def check(self,rows):
        calls=[]
        def transport(method,params,seq,timeout):
            calls.append((method,params));return rows.pop(0)
        def inspect(raw,source,src,contract,fee):
            self.assertEqual((raw,source,src,contract,fee),(bytes.fromhex(RAW),SOURCE,SRC,CONTRACT,FEE));return TXID
        call=rec["rpc_scope"](b"bc1q21fundraiser:"+b"ab"*32+b"\n",SOURCE,TXID,HEIGHT,transport=transport)
        p=m["observe"](call,pf,{"inspect_bytes":inspect},SOURCE,TXID,DIGEST,HEIGHT,BLOCK,SRC,CONTRACT,FEE,LOCK,ENROLL,now=lambda:NOW)
        return p,calls
    def test_maturity_strict(self):
        for mtp in (LOCK-1,LOCK,LOCK+1):
            proof,calls=self.check(fixture(mtp))
            self.assertEqual(proof["releaseMature"],mtp>LOCK)
            self.assertEqual("rawHex" in proof,mtp>LOCK)
            self.assertFalse(proof["complete"]);self.assertFalse(proof["broadcast"])
            self.assertEqual([a[0] for a in calls],["getblockchaininfo","getchainstates","getblockchaininfo","gettxout","gettxout","getblockhash","getrawtransaction","gettxout","getblockchaininfo","getchainstates","getblockchaininfo"])
    def test_changed_contract_or_chain_stops(self):
        for i,value in [(3,{}),(4,None),(5,"99"*32),(6,"cd"*200),(7,None),(10,{**fixture()[10],"bestblockhash":"99"*32})]:
            with self.subTest(index=i):
                rows=fixture();rows[i]=value
                with self.assertRaises((m["Stop"],pf["Stop"])):self.check(rows)
    def test_reject_write(self):
        calls=[]
        call=rec["rpc_scope"](b"bc1q21fundraiser:"+b"ab"*32+b"\n",SOURCE,TXID,HEIGHT,transport=lambda *a:calls.append(a))
        for op in ("sendrawtransaction","testmempoolaccept","getnewaddress","confirmed-raw"):
            with self.assertRaises(rec["Stop"]):call(op)
        self.assertEqual(calls,[])
if __name__=="__main__":unittest.main()
