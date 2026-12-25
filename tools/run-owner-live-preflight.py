#!/usr/bin/env python3
"""7Y owner-only fixed transaction Core acceptance test. No send capability.
Root reads existing credentials in place; no delivery, permission, approval,
unit, configuration, restart, wallet RPC, external index or public route.
"""
import base64
from decimal import Decimal
import fcntl
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import signal
import stat
import sys
import time

HASHES={
    "inspect-owner-live-funding.py":"bcee8bf74299a4f6c8c3fece65861188dffcaaa8b63d526955cdd8e775d7d469",
    "upgrade-private-pilot-release.py":"08966b91bf16898fae1ec2713c3c1422fba6e02e422d852e6e2722541ee9095e",
}
ID=re.compile(r"[0-9a-f]{64}")
ENV={"PATH":"/usr/sbin:/usr/bin:/sbin:/bin","LANG":"C","LC_ALL":"C"}
MAX=1_000_000
class Stop(RuntimeError):pass
def require(ok,label):
    if not ok:raise Stop(label)
def digest(data):return hashlib.sha256(data).hexdigest()
def clock():return time.time_ns()//1000000
def integer(x,a,b):return type(x) is int and a<=x<=b
def compact(x):return json.dumps(x,separators=(",",":"),ensure_ascii=True).encode("ascii")
def load(name):
    path=Path(__file__).with_name(name)
    with path.open("rb") as f:data=f.read(131073)
    require(0<len(data)<=131072 and digest(data)==HASHES[name],"helper-hash")
    ns={"__name__":"pinned_preflight_"+name,"__file__":str(path)}
    exec(compile(data,str(path),"exec"),ns)
    return ns

def signed_handoff(path,owner):
    require(path.is_absolute() and path.name=="signed.json" and path.parent.resolve()==path.parent,"signed-path")
    st=path.parent.lstat()
    require(stat.S_ISDIR(st.st_mode) and st.st_uid==owner and stat.S_IMODE(st.st_mode)==0o700
            and not os.listxattr(path.parent,follow_symlinks=False),"signed-parent")
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC)
    with os.fdopen(fd,"rb") as f:
        a=os.fstat(f.fileno())
        require(stat.S_ISREG(a.st_mode) and a.st_uid==owner and a.st_nlink==1
                and stat.S_IMODE(a.st_mode)==0o600 and not os.listxattr(f.fileno()) and 0<a.st_size<=8193,"signed-file")
        b=f.read(8194);c=os.fstat(f.fileno())
        require(len(b)==a.st_size and (a.st_dev,a.st_ino,a.st_mtime_ns,a.st_ctime_ns)==
                (c.st_dev,c.st_ino,c.st_mtime_ns,c.st_ctime_ns),"signed-file-changed")
    return b[:-1] if b.endswith(b"\n") else b

def exact_packet(inspector,reader,p,lock,d,source,expected_txid,expected_digest,raw,now):
    require(all(type(x) is str and ID.fullmatch(x) for x in (source,expected_txid,expected_digest)),"owner-exact-identifiers")
    result=inspector["inspect"](reader,p,lock,d,source,raw,now)
    packet=json.loads(raw)
    require(result["txid"]==expected_txid and result["digest"]==expected_digest
            and result["signatureVerified"] is True and result["historicalReview"] is True
            and result["broadcast"] is False and result["miningFeeSats"]==585,"independently-inspected-packet-mismatch")
    return packet,result

def btc_sats(n):
    require(type(n) in (int,Decimal),"amount-type")
    n=Decimal(n)*100_000_000
    require(n.is_finite() and n==n.to_integral_value() and 0<=n<=21_000_000*100_000_000,"amount-range")
    return int(n)

def rpc_scope(read,submit,packet,source,*,transport=None,monotonic=time.monotonic):
    """Exact packet-bound, finite local RPC capability. No mutable caller
    parameters enter the wire request. Only root holds the credentials."""
    hex_=packet["hex"]
    require(re.fullmatch(r"(?:[0-9a-f]{2}){100,1000}",hex_) is not None and ID.fullmatch(source),"raw-packet")
    ops={
        ("reader","gettxout"):[source,0,True],
        ("submit","getblockchaininfo"):[],
        ("submit","getchainstates"):[],
        ("submit","decoderawtransaction"):[hex_],
        ("submit","testmempoolaccept"):[[hex_],0.01],
    }
    accounts={"reader":read,"submit":submit}
    for k,prefix in (("reader",b"bc1q21fundraiser:"),("submit",b"bc1q21fundraiser-submit:")):
        require(type(accounts[k]) is bytes and re.fullmatch(re.escape(prefix)+rb"[0-9a-f]{64}\n",accounts[k]),"credential-format")
    start=monotonic();calls=0;accept_calls=0
    def wire(credential,method,params,seq,timeout):
        conn=http.client.HTTPConnection("127.0.0.1",8332,timeout=timeout)
        try:
            conn.request("POST","/",json.dumps({"jsonrpc":"2.0","id":seq,"method":method,"params":params}),
                         {"Content-Type":"application/json","Authorization":"Basic "+base64.b64encode(credential.strip()).decode("ascii")})
            response=conn.getresponse()
            require(response.status==200,"core-rpc-status")
            raw=response.read(MAX+1);require(len(raw)<=MAX,"core-response-size")
            body=json.loads(raw,parse_float=Decimal)
            require(type(body) is dict and body.get("id")==seq and body.get("error") is None and "result" in body,"core-rpc-response")
            return body["result"]
        finally:conn.close()
    transport=wire if transport is None else transport
    def call(role,method):
        nonlocal calls,accept_calls
        require((role,method) in ops,"preflight-method-denied")
        calls+=1
        if method=="testmempoolaccept":accept_calls+=1
        remain=40-(monotonic()-start)
        require(calls<=10 and accept_calls<=1 and remain>0,"preflight-rpc-budget")
        value=transport(accounts[role],method,ops[(role,method)],calls,min(5,remain))
        require(0<=monotonic()-start<=40,"preflight-deadline")
        return value
    return call

def anchor(call,now):
    b=call("submit","getblockchaininfo");s=call("submit","getchainstates");after=call("submit","getblockchaininfo")
    def shape(x):
        return (type(x) is dict and x.get("chain")=="main" and x.get("initialblockdownload") is False
                and x.get("pruned") is True and integer(x.get("blocks"),1,0xffffffff)
                and x.get("headers")==x["blocks"] and type(x.get("bestblockhash")) is str
                and ID.fullmatch(x["bestblockhash"]) and integer(x.get("mediantime"),500000000,0xffffffff))
    require(shape(b) and shape(after),"mainnet-chain-readiness")
    fields=("blocks","bestblockhash","mediantime")
    require(all(b[k]==after[k] for k in fields) and type(s) is dict and s.get("headers")==b["blocks"]
            and type(s.get("chainstates")) is list and len(s["chainstates"])==1,"chain-anchor-changed")
    cs=s["chainstates"][0]
    require(type(cs) is dict and cs.get("validated") is True and cs.get("blocks")==b["blocks"] and cs.get("bestblockhash")==b["bestblockhash"],"chainstate-not-validated")
    t=now()
    require(integer(t,1,2**53-1) and -7200<=t/1000-b["mediantime"]<=21600,"mainnet-tip-age")
    return {"network":"mainnet","hash":b["bestblockhash"],"height":b["blocks"],"medianTimePast":b["mediantime"],"validated":True}

def source_output(call,tip,source_script):
    x=call("reader","gettxout")
    require(type(x) is dict and x.get("bestblock")==tip["hash"] and integer(x.get("confirmations"),1,tip["height"]+1)
            and x.get("coinbase") is False and type(x.get("scriptPubKey")) is dict
            and x["scriptPubKey"].get("hex")==source_script and btc_sats(x.get("value"))==15000,"source-spent-or-mismatch")
    return x["confirmations"]

def preflight(call,packet,inspected,source_script,lock,*,now=clock):
    start=now();tip=anchor(call,now)
    require(tip["medianTimePast"]<lock and start/1000<lock,"release-date-reached")
    confirmations=source_output(call,tip,source_script)
    dec=call("submit","decoderawtransaction")
    wtxid=hashlib.sha256(hashlib.sha256(bytes.fromhex(packet["hex"])).digest()).digest()[::-1].hex()
    require(type(dec) is dict and dec.get("txid")==inspected["txid"] and dec.get("hash")==wtxid
            and integer(dec.get("vsize"),1,195),"core-decoder-mismatch")
    result=call("submit","testmempoolaccept")
    require(type(result) is list and len(result)==1 and type(result[0]) is dict,"acceptance-result")
    a=result[0]
    require(a.get("txid")==inspected["txid"] and a.get("wtxid")==wtxid and a.get("allowed") is True,"core-rejected-transaction")
    require(a.get("vsize")==dec["vsize"] and type(a.get("fees")) is dict
            and btc_sats(a["fees"].get("base"))==inspected["miningFeeSats"]==585,"core-fee-or-vsize-mismatch")
    require(source_output(call,tip,source_script)==confirmations,"source-anchor-changed")
    after=anchor(call,now);end=now()
    require(after==tip and 0<=end-start<=40000 and end/1000<lock,"preflight-anchor-or-deadline")
    return {"schema":1,"purpose":"owner-live-acceptance-review-only","network":"mainnet","txid":inspected["txid"],
            "digest":inspected["digest"],"feeSats":585,"vsize":dec["vsize"],"sourceSats":15000,
            "confirmations":confirmations,"reviewTip":tip["hash"],"reviewHeight":tip["height"],
            "reviewMedianTimePast":tip["medianTimePast"],"reviewedMs":end,"allowed":True,"broadcast":False}

def main():
    require(len(sys.argv)==8 and sys.argv[1]=="--owner-approved-one-live-preflight-only"
            and os.geteuid()==0 and int(os.environ.get("SUDO_UID","0"))>0,"explicit-owner-sudo")
    owner=int(os.environ["SUDO_UID"]);os.umask(0o077);os.environ.clear();os.environ.update(ENV)
    def interrupted(*_):raise KeyboardInterrupt
    for sig in (signal.SIGTERM,signal.SIGHUP):signal.signal(sig,interrupted)
    enrollment,source_d,source,expected_txid,expected_digest,signed=sys.argv[2:]
    require(Path(enrollment).parent==Path(signed).parent,"single-handoff")
    inspector=load("inspect-owner-live-funding.py");funding=inspector["load_funding"]();r=funding["load_reader"]()
    p,lock,d=funding["historical_enrollment"](r,r["read_handoff"](Path(enrollment),owner),source_d,clock())
    packet,checked=exact_packet(inspector,r,p,lock,d,source,expected_txid,expected_digest,signed_handoff(Path(signed),owner),clock())
    script=inspector["funding_script"](p["fundingAddress"],r).hex()
    # Installed V2 and root-only submitter state must be exactly as reviewed.
    up=load("upgrade-private-pilot-release.py");rel=up["load"]("install-private-pilot-release.py");old,new=up["manifests"](rel)
    obs=up["load"]("run-private-reader-observation.py");stage=rel["load_stage"]();runtime=stage["pinned_runtime"]()
    sub=obs["load"]("install-core-submitter.py");monitor=obs["load"]("run-private-stage.py");reader,prep=sub["load_reader"]()
    runtime["check_fixed_tools"]();uid,gid=runtime["check_identity"]()
    def verify():
        up["safety"](rel,obs,monitor,sub,reader,prep,runtime,uid)
        require(runtime["check_identity"]()==(uid,gid),"private-account-changed")
        require(rel["host_baseline"](stage,runtime,runtime["preflight_inventory"]()),"host-baseline")
        rel["verify_existing"](stage,runtime,gid,True);up["verify_layout"](old,new,gid,True)
        creds=obs["verify_post_submitter"](sub,reader,prep)
        up["safety"](rel,obs,monitor,sub,reader,prep,runtime,uid)
        return creds
    private=up["PRIVATE"];up["check_dir"](private,gid)
    fd=os.open(private,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        read,submit=verify();base,lat=monitor["establish_baseline"]()
        monitor["require_resources"](monitor["resource_sample"](),base,"preflight-resources")
        require(clock()/1000<lock,"release-date-reached")
        proof=None;failed=None
        try:proof=preflight(rpc_scope(read,submit,packet,source),packet,checked,script,lock)
        except (Exception,KeyboardInterrupt) as e:failed=str(e) if isinstance(e,Stop) else "private-preflight-unavailable"
        finally:
            del read,submit,packet
            verify()
            monitor["require_resources"](monitor["resource_sample"](),base,"post-preflight-resources")
            require(all(v<=max(.5,3*lat[i]) for i,v in enumerate(monitor["product_latencies"]())),"post-preflight-latency")
            print("CORE_RETAIL_PROFESSIONAL_V2_POSTCHECK_PASS",flush=True)
        require(failed is None and proof is not None,failed or "no-proof")
        require(0<=clock()-proof["reviewedMs"]<=300000 and clock()/1000<lock,"preflight-review-expired")
        print("OWNER_LIVE_PREFLIGHT_PASS",compact(proof).decode("ascii"),flush=True)
        print("NO_APPROVAL_WRITER_UNIT_CORE_RESTART_OR_BROADCAST",flush=True)
    finally:os.close(fd)

if __name__=="__main__":
    try:main()
    except Stop as e:raise SystemExit("LIVE PREFLIGHT STOPPED: "+str(e)+" — no broadcast or retry")
    except (Exception,KeyboardInterrupt):raise SystemExit("LIVE PREFLIGHT STOPPED — no broadcast or retry")
