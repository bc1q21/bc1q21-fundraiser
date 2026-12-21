#!/usr/bin/env python3
"""8A: one exact confirmed funding reconciliation, no transaction or marker mutation.
Uses root-held previously installed reader and known approved identifiers only.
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
import stat
import sys
import time

BROADCAST_SHA="666528a6c1a301e0ddd1baad7edc78a0f64a23da5a16a6c3361fd4325f589912"
ID=re.compile(r"[0-9a-f]{64}")
ENV={"PATH":"/usr/sbin:/usr/bin:/sbin:/bin","LANG":"C","LC_ALL":"C"}
class Stop(RuntimeError):pass
def require(ok,label):
    if not ok:raise Stop(label)
def compact(x):return json.dumps(x,separators=(",",":"),ensure_ascii=True).encode("ascii")
def digest(b):return hashlib.sha256(b).hexdigest()
def clock():return time.time_ns()//1000000
def integer(v,a,b):return type(v) is int and a<=v<=b

def load_broadcast():
    p=Path(__file__).with_name("run-owner-live-broadcast.py")
    with p.open("rb") as f:b=f.read(131073)
    require(0<len(b)<=131072 and digest(b)==BROADCAST_SHA,"broadcast-helper-hash")
    ns={"__name__":"pinned_confirmed_reconciliation","__file__":str(p)}
    exec(compile(b,str(p),"exec"),ns)
    return ns

def rpc_scope(credential,source,txid,height,*,transport=None,monotonic=time.monotonic):
    require(type(credential) is bytes and re.fullmatch(rb"bc1q21fundraiser:[0-9a-f]{64}\n",credential)
            and all(type(v) is str and ID.fullmatch(v) for v in (source,txid))
            and integer(height,1,0xffffffff),"reader-exact-scope")
    ops={"getblockchaininfo":[], "getchainstates":[], "source":[source,0,True],
         "contract":[txid,0,True],"blockhash":[height]}
    calls=0;block=None;start=monotonic()
    def wire(method,params,seq,timeout):
        c=http.client.HTTPConnection("127.0.0.1",8332,timeout=timeout)
        try:
            c.request("POST","/",compact({"jsonrpc":"2.0","id":seq,"method":method,"params":params}),
                      {"Content-Type":"application/json","Authorization":"Basic "+base64.b64encode(credential.strip()).decode("ascii")})
            r=c.getresponse();require(r.status==200,"core-read-status")
            raw=r.read(1000001);require(len(raw)<=1000000,"core-read-size")
            x=json.loads(raw,parse_float=Decimal)
            require(type(x) is dict and x.get("id")==seq and x.get("error") is None and "result" in x,"core-read-response")
            return x["result"]
        finally:c.close()
    transport=wire if transport is None else transport
    def call(op):
        nonlocal calls,block
        require(op in ops or op=="confirmed-raw","reader-operation-denied")
        if op=="confirmed-raw":
            require(type(block) is str and ID.fullmatch(block),"block-not-reviewed")
            method,params="getrawtransaction",[txid,0,block]
        else:method,params=({"source":"gettxout","contract":"gettxout","blockhash":"getblockhash"}.get(op,op),ops[op])
        calls+=1;remain=40-(monotonic()-start)
        require(calls<=12 and remain>0,"reconciliation-budget")
        x=transport(method,params,calls,min(5,remain))
        require(0<=monotonic()-start<=40,"reader-deadline")
        if op=="blockhash":
            require(type(x) is str and ID.fullmatch(x),"confirmed-blockhash")
            block=x
        return x
    return call

def reconcile(call,pf,inspector,source,txid,expected_digest,height,source_script,contract_script,fee_script,lock,*,now=clock):
    def anchor():return pf["anchor"](lambda _role,method:call(method),now)
    first=anchor()
    require(first["medianTimePast"]<lock and now()/1000<lock,"not-pre-release")
    require(call("source") is None,"source-still-unspent")
    out=call("contract")
    require(type(out) is dict and out.get("bestblock")==first["hash"] and integer(out.get("confirmations"),1,first["height"]+1)
            and first["height"]-out["confirmations"]+1==height and out.get("coinbase") is False
            and type(out.get("scriptPubKey")) is dict and out["scriptPubKey"].get("hex")==contract_script.hex()
            and pf["btc_sats"](out.get("value"))==10000,"confirmed-contract-mismatch")
    block=call("blockhash")
    require(type(block) is str and ID.fullmatch(block),"block-hash")
    raw=call("confirmed-raw")
    require(type(raw) is str and re.fullmatch(r"(?:[0-9a-f]{2}){100,1000}",raw) is not None
            and digest(raw.encode("ascii"))==expected_digest,"confirmed-raw-digest")
    require(inspector["inspect_bytes"](bytes.fromhex(raw),source,source_script,contract_script,fee_script)==txid,"confirmed-txid-or-signature")
    after=anchor()
    require(first==after and now()/1000<lock,"reconciliation-tip-or-date-changed")
    return {"schema":1,"network":"mainnet","txid":txid,"confirmed":True,"confirmations":out["confirmations"],
            "blockHeight":height,"blockHash":block,"contractVout":0,"contractSats":10000,"setupFeeSats":1000,
            "miningFeeSats":585,"changeSats":3415,"sourceSpent":True,"contractUnspent":True,
            "signedDigestMatched":True,"chainHeight":first["height"],"tip":first["hash"],
            "medianTimePast":first["medianTimePast"],"releaseLocktime":lock,
            "releaseMature":first["medianTimePast"]>lock,"broadcast":False}

def main():
    require(len(sys.argv)==8 and sys.argv[1]=="--owner-approved-confirmed-funding-reconciliation"
            and os.geteuid()==0 and int(os.environ.get("SUDO_UID","0"))>0,"explicit-owner-sudo")
    owner=int(os.environ["SUDO_UID"]);os.umask(0o077);os.environ.clear();os.environ.update(ENV)
    enrollment,enrollment_digest,source,txid,expected_digest,height_text=sys.argv[2:]
    require(all(ID.fullmatch(v) for v in (enrollment_digest,source,txid,expected_digest))
            and re.fullmatch(r"[1-9][0-9]{0,9}",height_text) is not None,"exact-identifiers")
    height=int(height_text);require(integer(height,1,0xffffffff),"confirmed-height")
    b=load_broadcast();pf=b["load_preflight"]();inspector=pf["load"]("inspect-owner-live-funding.py")
    funding=inspector["load_funding"]();r=funding["load_reader"]()
    p,lock,_=funding["historical_enrollment"](r,r["read_handoff"](Path(enrollment),owner),enrollment_digest,clock())
    source_script=inspector["funding_script"](p["fundingAddress"],r)
    contract_script=b"\xa9\x14"+inspector["hash160"](bytes.fromhex(p["redeemScript"]))+b"\x87"
    fee_script=inspector["funding_script"](r["FEE_ADDRESS"],r)
    up=pf["load"]("upgrade-private-pilot-release.py");rel=up["load"]("install-private-pilot-release.py");old,new=up["manifests"](rel)
    obs=up["load"]("run-private-reader-observation.py");stage=rel["load_stage"]();runtime=stage["pinned_runtime"]()
    sub=obs["load"]("install-core-submitter.py");monitor=obs["load"]("run-private-stage.py");reader,prep=sub["load_reader"]()
    runtime["check_fixed_tools"]();uid,gid=runtime["check_identity"]()
    state=obs["STATE"];marker=state/"submission-pending"
    require(b["marker_state"](state,uid,gid)=="pending-retained","pending-marker-required")
    def identity():
        s=marker.lstat();return (s.st_dev,s.st_ino,s.st_mtime_ns,s.st_ctime_ns)
    marker_id=identity()
    def quiet():
        require(b["marker_state"](state,uid,gid)=="pending-retained" and identity()==marker_id,"marker-changed")
        for u in (obs["UNIT"],"bc1q21-fundraiser-stage.service"):
            require(prep["run"]("systemctl","show","--property=LoadState","--value",u)=="not-found","private-unit-remains")
        require(not any(os.path.lexists(q) for q in (sub["ROOT"]/"pilot-approval",sub["ROOT"]/"stage-approval",
                obs["SOCKET_DIR"],obs["CONTROL"],Path("/run/bc1q21-fundraiser-stage-control"))),"private-activation-remains")
        require(reader["no_core_job"](),"core-job")
    orig_rel=rel["no_unit"];orig_sub=sub["no_private_activation"]
    def verify():
        # Match 7Z post-check exception only for the exact retained marker.
        rel["no_unit"]=lambda *_:quiet()
        sub["no_private_activation"]=lambda *_:quiet()
        try:
            up["safety"](rel,obs,monitor,sub,reader,prep,runtime,uid)
            require(runtime["check_identity"]()==(uid,gid),"account-changed")
            require(rel["host_baseline"](stage,runtime,runtime["preflight_inventory"]()),"host-baseline")
            rel["verify_existing"](stage,runtime,gid,True);up["verify_layout"](old,new,gid,True)
            read,submit=obs["verify_post_submitter"](sub,reader,prep)
            del submit
            up["safety"](rel,obs,monitor,sub,reader,prep,runtime,uid)
            return read
        finally:rel["no_unit"]=orig_rel;sub["no_private_activation"]=orig_sub
    private=up["PRIVATE"];up["check_dir"](private,gid)
    fd=os.open(private,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        read=verify();base,lat=monitor["establish_baseline"]()
        proof=reconcile(rpc_scope(read,source,txid,height),pf,inspector,source,txid,expected_digest,height,
                        source_script,contract_script,fee_script,lock)
        verify();monitor["require_resources"](monitor["resource_sample"](),base,"post-reconciliation-resource")
        require(all(v<=max(.5,3*lat[i]) for i,v in enumerate(monitor["product_latencies"]())),"post-reconciliation-latency")
        quiet()
        print("CORE_RETAIL_PROFESSIONAL_V2_POSTCHECK_PASS",flush=True)
        print("OWNER_CONFIRMED_FUNDING_RECONCILIATION_PASS",compact(proof).decode("ascii"),flush=True)
        print("PENDING_MARKER_RETAINED_NO_APPROVAL_UNIT_SIGNING_OR_SPEND",flush=True)
    finally:os.close(fd)
if __name__=="__main__":
    try:main()
    except Stop as e:raise SystemExit("FUNDING RECONCILIATION STOPPED: "+str(e)+" — no spend or retry")
    except (Exception,KeyboardInterrupt):raise SystemExit("FUNDING RECONCILIATION STOPPED — no spend or retry")
