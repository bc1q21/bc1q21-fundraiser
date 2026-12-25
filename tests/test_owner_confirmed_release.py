#!/usr/bin/env python3
"""8C prepared post-release read-only confirmation: synthetic data only."""
from decimal import Decimal
import hashlib
import pathlib
import runpy
import unittest
ROOT=pathlib.Path(__file__).resolve().parents[1]
m=runpy.run_path(str(ROOT/"tools/run-owner-confirmed-release.py"))
lr=m["load_release"]();ro=lr["load"]("run-owner-release-observation.py",lr["OBSERVATION_SHA"])
rec=ro["load_reconciliation"]();pf=rec["load_broadcast"]()["load_preflight"]()
NOW=1797989000000;LOCK=1797984000;HEIGHT=981300
FUND="11"*32;TXID="22"*32;TIP="33"*32;BLOCK="44"*32;ED="55"*32;FD="66"*32
RAW="ab"*180;DIGEST=hashlib.sha256(RAW.encode()).hexdigest();SCRIPT=bytes.fromhex("0014"+"77"*20)
FEE=630;DEST="synthetic"
def fixture():
    chain={"chain":"main","initialblockdownload":False,"pruned":True,"blocks":HEIGHT+2,"headers":HEIGHT+2,"bestblockhash":TIP,"mediantime":LOCK+1}
    states={"headers":HEIGHT+2,"chainstates":[{"validated":True,"blocks":HEIGHT+2,"bestblockhash":TIP}]}
    out={"bestblock":TIP,"confirmations":3,"value":Decimal("0.00009370"),"scriptPubKey":{"hex":SCRIPT.hex()},"coinbase":False}
    return [chain,states,chain,None,out,BLOCK,RAW,out,chain,states,chain]
class ConfirmRelease(unittest.TestCase):
    def check(self,rows):
        calls=[]
        def transport(method,params,seq,timeout):calls.append((method,params));return rows.pop(0)
        def inspect(raw,txid,redeem,pub,lock,script,fee,crypto):
            self.assertEqual((raw,txid,lock,script,fee),(bytes.fromhex(RAW),FUND,LOCK,SCRIPT,FEE))
            return {"txid":TXID,"signatureVerified":True,"outputSats":9370}
        call=rec["rpc_scope"](b"bc1q21fundraiser:"+b"ab"*32+b"\n",FUND,TXID,HEIGHT,transport=transport)
        return m["confirm"](call,pf,{"inspect_bytes":inspect},{},FUND,TXID,DIGEST,HEIGHT,BLOCK,b"r",b"p",LOCK,SCRIPT,FEE,now=lambda:NOW),calls
    def test_receipt_exact(self):
        proof,calls=self.check(fixture())
        self.assertEqual((proof["confirmed"],proof["recipientSats"],proof["miningFeeSats"],proof["contractSpent"],proof["broadcast"]),(True,9370,630,True,False))
        self.assertEqual([c for c in calls if c[0]=="gettxout"],[("gettxout",[FUND,0,True]),("gettxout",[TXID,0,True]),("gettxout",[TXID,0,True])])
        self.assertEqual([c for c in calls if c[0]=="getrawtransaction"],[("getrawtransaction",[TXID,0,BLOCK])])
    def test_reject_changed_receipt(self):
        for i,value in [(3,{}),(4,None),(4,{**fixture()[4],"value":Decimal("0.00009369")}),(5,"00"*32),
                        (6,"cd"*180),(7,None),(10,{**fixture()[10],"bestblockhash":"ff"*32})]:
            with self.subTest(i=i),self.assertRaises((m["Stop"],pf["Stop"])):
                rows=fixture();rows[i]=value;self.check(rows)
    def test_archive_record_scope(self):
        record={"schema":1,"purpose":"owner-approved-one-release-attempt","signedReleaseTxid":TXID,"signedReleaseDigest":DIGEST,
                "destination":DEST,"funding":{"enrollmentDigest":ED,"fundingTxid":FUND,"fundingDigest":FD,"locktime":LOCK,
                "releaseMature":True,"contractUnspent":True,"sourceSpent":True,"valueSats":10000,"vout":0,"broadcast":False,
                "tip":TIP,"height":HEIGHT-1},"acceptance":{"txid":TXID,"digest":DIGEST,"feeSats":FEE,"outputSats":9370,
                "allowed":True,"broadcast":False,"reviewMedianTimePast":LOCK+1,"reviewTip":TIP,"reviewHeight":HEIGHT-1}}
        validate=lambda x:m["validate_record"](m["compact"](x),ED,FUND,FD,TXID,DIGEST,LOCK,DEST,FEE)
        self.assertTrue(validate(record))
        for bad in ({**record,"destination":"different"},{**record,"signedReleaseDigest":"00"*32},
                    {**record,"acceptance":{**record["acceptance"],"allowed":False}}):
            with self.assertRaises(m["Stop"]):validate(bad)
if __name__=="__main__":unittest.main()
