#!/usr/bin/env python3
"""Independent owner-only funding packet decoding and ECDSA verification.
No network, RPC, signing, approval, credential or submission functionality.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys

FUNDING_SHA="c2e75aa7ecc16e0fb03083ed1c20246879f3a7556ba245477a6d9dc29ceaf08e"
P=2**256-2**32-977
N=0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141
G=(0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798,
   0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8)
ID=re.compile(r"[0-9a-f]{64}")
SCHEMA="bc1q21-live-funding-signing-v1"
class Stop(RuntimeError):pass
def require(ok,label):
    if not ok:raise Stop(label)
def sha(x):return hashlib.sha256(x).digest()
def hash256(x):return sha(sha(x))
def hash160(x):return hashlib.new("ripemd160",sha(x)).digest()
def little(x,n):return x.to_bytes(n,"little")
def compact(x):return json.dumps(x,separators=(",",":"),ensure_ascii=True).encode("ascii")
def int_(v,lo,hi):return type(v) is int and lo<=v<=hi
def add(a,b):
    if a is None:return b
    if b is None:return a
    x,y=a;u,v=b
    if x==u:
        if (y+v)%P==0:return None
        slope=(3*x*x*pow(2*y,-1,P))%P
    else:slope=((v-y)*pow((u-x)%P,-1,P))%P
    w=(slope*slope-x-u)%P
    return w,(slope*(x-w)-y)%P
def mul(n,a):
    q=None
    while n:
        if n&1:q=add(q,a)
        a=add(a,a);n>>=1
    return q
def pubpoint(pub):
    require(len(pub)==33 and pub[0] in (2,3),"compressed-pubkey")
    x=int.from_bytes(pub[1:],"big");require(x<P,"public-point")
    a=(x*x*x+7)%P;y=pow(a,(P+1)//4,P)
    require(y*y%P==a and y!=0,"public-point")
    if y%2!=pub[0]%2:y=P-y
    return x,y
def verify_sig(sig,pub,msg):
    require(9<=len(sig)<=73 and sig[-1]==1,"sighash-all")
    der=sig[:-1];require(der[0]==0x30 and der[1]==len(der)-2,"der-sequence")
    def number(i):
        require(i+2<=len(der) and der[i]==2,"der-integer")
        n=der[i+1];end=i+2+n
        require(1<=n<=33 and end<=len(der),"der-length")
        b=der[i+2:end]
        require(not b[0]&128 and not (len(b)>1 and b[0]==0 and b[1]<128),"der-canonical")
        return int.from_bytes(b,"big"),end
    r,i=number(2);s,end=number(i)
    require(end==len(der) and 1<=r<N and 1<=s<=N//2,"der-range-or-high-s")
    inv=pow(s,-1,N);z=int.from_bytes(msg,"big")
    q=add(mul((z*inv)%N,G),mul((r*inv)%N,pubpoint(pub)))
    require(q is not None and q[0]%N==r,"independent-signature")
def funding_script(address,reader):
    # Already validated native v0 Bech32 enrollment or immutable fee address.
    require(type(address) is str and address.startswith("bc1q") and len(address)==42,"p2wpkh-address")
    v=[reader["BC"].index(c) for c in address[4:-6]]
    require(len(v)==32,"p2wpkh-data")
    bits=0
    for d in v:bits=(bits<<5)|d
    return b"\x00\x14"+bits.to_bytes(20,"big")
def inspect_bytes(raw,source_txid,source_script,contract_script,fee_script):
    require(100<=len(raw)<=1000,"transaction-size")
    i=0
    def take(n):
        nonlocal i
        require(type(n) is int and n>=0 and i+n<=len(raw),"truncated-transaction")
        b=raw[i:i+n];i+=n;return b
    def count():
        n=take(1)[0];require(n<253,"noncanonical-varint");return n
    version=take(4);require(version==little(2,4) and take(2)==b"\x00\x01","version-witness")
    inp_start=i;require(count()==1,"input-count")
    outpoint=take(36);require(outpoint==bytes.fromhex(source_txid)[::-1]+little(0,4),"source-outpoint")
    require(count()==0,"scriptsig")
    seq=take(4);require(seq==little(0xfffffffd,4),"sequence")
    inputs=raw[inp_start:i];out_start=i;require(count()==3,"output-count")
    for value,script in ((10000,contract_script),(1000,fee_script),(3415,source_script)):
        require(take(8)==little(value,8) and take(count())==script,"exact-output")
    outputs=raw[out_start:i]
    require(count()==2,"witness-count")
    sig=take(count());pub=take(count())
    require(b"\x00\x14"+hash160(pub)==source_script,"funding-witness-key")
    lock=take(4);require(lock==b"\x00"*4 and i==len(raw),"locktime-or-trailing-data")
    scriptcode=b"\x19\x76\xa9\x14"+source_script[2:]+b"\x88\xac"
    pre=version+hash256(outpoint)+hash256(seq)+outpoint+scriptcode+little(15000,8)+seq+hash256(outputs[1:])+lock+little(1,4)
    verify_sig(sig,pub,hash256(pre))
    txid=hash256(version+inputs+outputs+lock)[::-1].hex()
    return txid
def load_funding():
    q=Path(__file__).with_name("run-owner-live-funding.py");b=q.read_bytes()
    require(sha(b).hex()==FUNDING_SHA,"funding-helper-hash")
    m={"__name__":"pinned_funding","__file__":str(q)};exec(compile(b,str(q),"exec"),m);return m
def inspect(reader,p,lock,digest,source_txid,raw,now):
    require(type(raw) is bytes and 0<len(raw)<=8192 and all(32<=c<=126 for c in raw),"packet-size")
    x=json.loads(raw)
    keys=("schema","scope","network","kind","purpose","enrollmentDigest","sourceTxid","sourceVout",
          "snapshotDigest","reviewTip","reviewHeight","reviewMedianTimePast","reviewedMs","createdMs","txid","digest","feeSats","hex")
    require(type(x) is dict and tuple(x)==keys and raw==compact(x),"canonical-packet")
    require(x["schema"]==SCHEMA and x["scope"] in ("owner-signed-funding-only","owner-signed-funding-historical-review-only") and x["network"]=="mainnet"
            and x["kind"]=="signed-funding" and x["purpose"]=="initial-funding"
            and x["enrollmentDigest"]==digest and x["sourceTxid"]==source_txid and int_(x["sourceVout"],0,0)
            and all(type(x[k]) is str and ID.fullmatch(x[k]) for k in ("snapshotDigest","reviewTip","txid","digest"))
            and int_(x["reviewHeight"],1,0xffffffff) and int_(x["reviewMedianTimePast"],500000000,0xffffffff)
            and int_(x["reviewedMs"],1,2**53-1) and int_(x["createdMs"],x["reviewedMs"]-30000,x["reviewedMs"]+(86400000 if x["scope"]=="owner-signed-funding-historical-review-only" else 300000))
            and x["createdMs"]<=now+30000 and x["reviewMedianTimePast"]<lock and now/1000<lock
            and int_(x["feeSats"],585,585) and type(x["hex"]) is str
            and 0<len(x["hex"])<=2000 and len(x["hex"])%2==0 and re.fullmatch(r"[0-9a-f]+",x["hex"])
            and sha(x["hex"].encode("ascii")).hex()==x["digest"],"signed-packet-policy")
    source=funding_script(p["fundingAddress"],reader)
    fee=funding_script(reader["FEE_ADDRESS"],reader)
    contract=b"\xa9\x14"+hash160(bytes.fromhex(p["redeemScript"]))+b"\x87"
    actual=inspect_bytes(bytes.fromhex(x["hex"]),source_txid,source,contract,fee)
    require(actual==x["txid"],"independent-txid")
    return {"txid":actual,"digest":x["digest"],"inputSats":15000,"contractSats":10000,"setupFeeSats":1000,
            "miningFeeSats":585,"changeSats":3415,"signatureVerified":True,"historicalReview":x["scope"]=="owner-signed-funding-historical-review-only","broadcast":False}
def read_signed(path):
    require(path.is_absolute() and path.name=="signed.json" and path.parent.resolve()==path.parent,"signed-path")
    a=path.parent.lstat();require(stat.S_ISDIR(a.st_mode) and a.st_uid==os.getuid() and stat.S_IMODE(a.st_mode)==0o700,"signed-parent")
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
    with os.fdopen(fd,"rb") as f:
        a=os.fstat(f.fileno());require(stat.S_ISREG(a.st_mode) and a.st_uid==os.getuid() and a.st_nlink==1
             and stat.S_IMODE(a.st_mode)==0o600 and 0<a.st_size<=8193,"signed-file")
        b=f.read(8194);c=os.fstat(f.fileno())
        require(len(b)==a.st_size and (a.st_dev,a.st_ino,a.st_mtime_ns,a.st_ctime_ns)==
                (c.st_dev,c.st_ino,c.st_mtime_ns,c.st_ctime_ns),"signed-file-changed")
    return b[:-1] if b.endswith(b"\n") else b
def main():
    require(len(sys.argv)==6 and sys.argv[1]=="--owner-inspect-only" and os.getuid()!=0,"owner-non-root")
    f=load_funding();r=f["load_reader"]();t=r["clock"]();txid=sys.argv[4]
    require(ID.fullmatch(txid),"source-txid")
    enrollment=r["read_handoff"](Path(sys.argv[2]),os.getuid())
    p,l,d=f["historical_enrollment"](r,enrollment,sys.argv[3],t)
    result=inspect(r,p,l,d,txid,read_signed(Path(sys.argv[5])),t)
    print("OWNER_SIGNED_FUNDING_INDEPENDENT_INSPECTION_PASS",compact(result).decode("ascii"))
    print("NO_CORE_RPC_APPROVAL_WRITER_OR_BROADCAST")
if __name__=="__main__":
    try:main()
    except Stop as e:raise SystemExit("SIGNED FUNDING INSPECTION STOPPED: "+str(e)+" — no broadcast")
    except Exception:raise SystemExit("SIGNED FUNDING INSPECTION STOPPED — no broadcast")
