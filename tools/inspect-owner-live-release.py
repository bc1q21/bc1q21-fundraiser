#!/usr/bin/env python3
"""Independent exact P2SH CLTV release parser/legacy ECDSA verifier. No RPC."""
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import time

INSPECTOR_SHA="bcee8bf74299a4f6c8c3fece65861188dffcaaa8b63d526955cdd8e775d7d469"
OBSERVATION_SHA="05300cea6b13da00d3877cfe695a1ea6df58f01c91e476226ae64ecbb2b58e42"
ID=re.compile(r"[0-9a-f]{64}")
class Stop(RuntimeError):pass
def require(ok,label):
    if not ok:raise Stop(label)
def integer(x,a,b):return type(x) is int and a<=x<=b
def load(name,sha):
    p=Path(__file__).with_name(name);raw=p.read_bytes()
    require(len(raw)<=131072 and hashlib.sha256(raw).hexdigest()==sha,"pinned-inspector")
    ns={"__name__":"pinned_release_inspector","__file__":str(p)}
    exec(compile(raw,str(p),"exec"),ns);return ns

def inspect_bytes(raw,txid,redeem,pub,lock,output_script,fee,crypto):
    require(type(raw) is bytes and 100<=len(raw)<=210 and integer(fee,210,1890),"release-size-fee")
    i=0
    def take(n):
        nonlocal i
        require(type(n) is int and n>=0 and i+n<=len(raw),"truncated-release")
        b=raw[i:i+n];i+=n;return b
    def little(n,k):return n.to_bytes(k,"little")
    version=take(4);require(version==little(2,4) and take(1)==b"\x01","release-version-input-count")
    outpoint=take(36);require(outpoint==bytes.fromhex(txid)[::-1]+little(0,4),"release-input")
    n=take(1)[0];script=take(n)
    require(1<=n<253 and len(script)>1,"release-scriptsig")
    siglen=script[0]
    require(9<=siglen<=73 and len(script)==1+siglen+1+len(redeem) and script[1+siglen]==len(redeem)
            and script[2+siglen:]==redeem,"minimal-cltv-pushes")
    sig=script[1:1+siglen]
    sequence=take(4);require(sequence==little(0xfffffffd,4),"release-sequence")
    outputs=take(1+8+1+len(output_script))
    require(outputs==b"\x01"+little(10000-fee,8)+bytes([len(output_script)])+output_script,"release-output")
    lockbytes=take(4);require(lockbytes==little(lock,4) and i==len(raw),"release-locktime")
    pre=version+b"\x01"+outpoint+bytes([len(redeem)])+redeem+sequence+outputs+lockbytes+little(1,4)
    crypto["verify_sig"](sig,pub,crypto["hash256"](pre))
    return {"txid":crypto["hash256"](raw)[::-1].hex(),"vsize":len(raw),"inputSats":10000,
            "feeSats":fee,"outputSats":10000-fee,"signatureVerified":True,"broadcast":False}

def inspect(crypto,reader,p,lock,enrollment_digest,funding_txid,funding_digest,destination,fee_rate,max_fee,raw,now):
    require(type(raw) is bytes and 0<len(raw)<=8192 and all(32<=c<=126 for c in raw),"release-packet-size")
    x=json.loads(raw)
    keys=("schema","scope","network","kind","enrollmentDigest","fundingTxid","fundingVout","fundingDigest",
          "snapshotDigest","reviewTip","reviewHeight","reviewMedianTimePast","reviewedMs","createdMs","locktime",
          "destination","inputSats","feeSats","outputSats","txid","digest","hex")
    require(type(x) is dict and tuple(x)==keys and crypto["compact"](x)==raw,"canonical-release-packet")
    require(x["schema"]=="bc1q21-owner-live-release-v1" and x["scope"]=="owner-signed-release-only" and x["network"]=="mainnet"
            and x["kind"]=="signed-release" and x["enrollmentDigest"]==enrollment_digest and x["fundingTxid"]==funding_txid
            and x["fundingDigest"]==funding_digest and integer(x["fundingVout"],0,0)
            and all(type(x[k]) is str and ID.fullmatch(x[k]) for k in ("snapshotDigest","reviewTip","txid","digest"))
            and integer(x["reviewHeight"],1,0xffffffff) and integer(x["reviewMedianTimePast"],lock+1,0xffffffff)
            and integer(x["reviewedMs"],lock*1000+1,2**53-1)
            and -7200<=x["reviewedMs"]/1000-x["reviewMedianTimePast"]<=21600
            and integer(x["createdMs"],x["reviewedMs"]-30000,x["reviewedMs"]+1800000)
            and x["createdMs"]<=now+30000 and now/1000>lock and x["locktime"]==lock
            and x["destination"]==destination and reader["p2wpkh"](destination)
            and integer(fee_rate,1,9) and integer(max_fee,210*fee_rate,2000)
            and integer(x["inputSats"],10000,10000) and integer(x["feeSats"],210*fee_rate,210*fee_rate)
            and integer(x["outputSats"],10000-x["feeSats"],10000-x["feeSats"])
            and type(x["hex"]) is str and re.fullmatch(r"(?:[0-9a-f]{2}){100,210}",x["hex"])
            and hashlib.sha256(x["hex"].encode("ascii")).hexdigest()==x["digest"],"release-packet-policy")
    proof=inspect_bytes(bytes.fromhex(x["hex"]),funding_txid,bytes.fromhex(p["redeemScript"]),bytes.fromhex(p["publicKey"]),
                 lock,crypto["funding_script"](destination,reader),x["feeSats"],crypto)
    require(proof["txid"]==x["txid"] and proof["feeSats"]>=proof["vsize"]*fee_rate,"release-txid-fee-rate")
    return {**proof,"digest":x["digest"],"locktime":lock,"destination":destination}

def main():
    require(len(sys.argv)==10 and sys.argv[1]=="--owner-inspect-release-only" and os.getuid()!=0,"owner-non-root")
    enrollment,ed,txid,fd,destination,rate,cap,packet=sys.argv[2:]
    require(all(ID.fullmatch(v) for v in (ed,txid,fd)) and re.fullmatch(r"[1-9]",rate) and re.fullmatch(r"[1-9][0-9]{0,3}",cap),"exact-policy")
    crypto=load("inspect-owner-live-funding.py",INSPECTOR_SHA);obs=load("run-owner-release-observation.py",OBSERVATION_SHA)
    f=crypto["load_funding"]();r=f["load_reader"]();now=time.time_ns()//1000000
    p,lock=obs["validated_original_enrollment"](r,r["read_handoff"](Path(enrollment),os.getuid()),ed,now)
    proof=inspect(crypto,r,p,lock,ed,txid,fd,destination,int(rate),int(cap),crypto["read_signed"](Path(packet)),now)
    print("OWNER_SIGNED_RELEASE_INDEPENDENT_INSPECTION_PASS",crypto["compact"](proof).decode("ascii"))
    print("NO_CORE_RPC_APPROVAL_WRITER_OR_BROADCAST")
if __name__=="__main__":
    try:main()
    except Stop as e:raise SystemExit("SIGNED RELEASE INSPECTION STOPPED: "+str(e)+" — no broadcast")
    except Exception:raise SystemExit("SIGNED RELEASE INSPECTION STOPPED — no broadcast")
