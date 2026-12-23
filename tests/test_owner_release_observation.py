#!/usr/bin/env python3
"""Read-only release observation tests, synthetic Core data only."""
from decimal import Decimal
import hashlib
import pathlib
import runpy
import unittest
from types import SimpleNamespace
from unittest.mock import patch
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
class CurrentProductHealth(unittest.TestCase):
    def check(self, *, retired=("410","410"), price='{"btc_usd":90000,"stale":false,"source":"fixture"}\n200',
              core=True, paths=True, active=True, listener="127.0.0.1:8332", pages=True, credential=b"synthetic-reader",
              reader_ok=True):
        calls=[]
        def run(*args):
            if args[0]=="systemctl":return "active" if active else "inactive"
            if args[0]=="ss":return "LISTEN 0 1 "+listener+" 0.0.0.0:*"
            self.assertEqual(args[0],"curl")
            self.assertIn("=https",args)
            self.assertNotIn("-L",args)
            url=args[-1];calls.append(url)
            if url.endswith("/getblockchaininfo"):return retired[0]
            if url.endswith("/scan-utxos"):return retired[1]
            if url.endswith("/price-usd"):return price
            self.fail("unexpected probe")
        def reader_check(cred):
            self.assertEqual(cred,credential);calls.append("local-core-reader")
            if not reader_ok:raise RuntimeError("reader denied")
        def http(url,body=False):
            self.assertFalse(body);calls.append(url);return pages
        reader={"UNIT":"bitcoind.service","reader_checks":reader_check}
        prep={"run":run,"http":http,"daemon_unit":lambda uid:{"unit":"bitcoind.service"},
              "core_synced":lambda:core,"config_path_review":lambda uid:{"compatible":paths},
              "data_path_review":lambda uid:{"compatible":paths},"settings_summary":lambda uid:{"compatible":paths}}
        m["bind_current_product_checks"](reader)
        with patch.object(m["pwd"],"getpwnam",return_value=SimpleNamespace(pw_uid=1000)):
            reader["product_checks"](prep,credential)
        return calls
    def test_retired_410_and_current_backend_required(self):
        self.assertEqual(self.check(),[
            "https://www.bc1q21.com/bitcoin/getblockchaininfo",
            "https://www.bc1q21.com/bitcoin/scan-utxos",
            "https://www.bc1q21.com/bitcoin/price-usd",
            "https://www.bc1q21.com/app/",
            "https://professional.bc1q21.com/index.html","local-core-reader"])
    def test_retired_routes_fail_closed(self):
        for statuses in (("200","410"),("410","200"),("404","410"),("410","503")):
            with self.subTest(statuses=statuses),self.assertRaisesRegex(m["Stop"],"retired-public-core-route"):
                self.check(retired=statuses)
    def test_current_api_failure(self):
        for body in ('{}\n200','not-json\n200','{}\n503',
                     '{"btc_usd":true,"stale":false,"source":"fixture"}\n200',
                     '{"btc_usd":NaN,"stale":false,"source":"fixture"}\n200'):
            with self.subTest(body=body),self.assertRaises(m["Stop"]):self.check(price=body)
        self.assertEqual(self.check(price='{"btc_usd":90000,"stale":true,"source":"fixture"}\n200')[-1],"local-core-reader")
    def test_existing_local_and_product_guards_remain(self):
        for kw in ({"core":False},{"paths":False},{"active":False},{"listener":"0.0.0.0:8332"},
                   {"pages":False},{"credential":None}):
            with self.subTest(guard=kw),self.assertRaises(m["Stop"]):self.check(**kw)
        with self.assertRaisesRegex(RuntimeError,"reader denied"):self.check(reader_ok=False)

if __name__=="__main__":unittest.main()
