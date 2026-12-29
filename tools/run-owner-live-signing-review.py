#!/usr/bin/env python3
"""7X: two matching, fresh, read-only windows of the exact 7W deposit."""
import hashlib
import os
from pathlib import Path
import re
import signal
import sys

FUNDING_SHA="c2e75aa7ecc16e0fb03083ed1c20246879f3a7556ba245477a6d9dc29ceaf08e"
SCHEMA="bc1q21-live-funding-signing-v1"
AGE=1200000
class Stop(RuntimeError):pass
def require(ok,label):
    if not ok:raise Stop(label)
def load_funding():
    q=Path(__file__).with_name("run-owner-live-funding.py")
    raw=q.read_bytes();require(hashlib.sha256(raw).hexdigest()==FUNDING_SHA,"funding-helper-hash")
    ns={"__name__":"pinned_funding","__file__":str(q)}
    exec(compile(raw,str(q),"exec"),ns)
    return ns
def request_token(value,now):
    require(type(value) is str and re.fullmatch(r"[0-9a-f]{32}:[0-9]{13}",value),"request-token")
    created=int(value.split(":")[1])
    require(now-AGE<=created<=now+30000,"request-expired")
    return created
def observe(funding,reader,obs,p,lock,sha,txid,token,deadline,request=None):
    request=reader["socket_request"] if request is None else request
    t,tip=request(obs,p,"tip");require(t==200,"tip-unavailable")
    w,a=request(obs,p,"funding-window");require(w==200,"first-window-unavailable")
    start=reader["clock"]()
    ar=funding["funded_readback"](reader,p,lock,sha,txid,tip,a,start,deadline)
    require(ar["vout"]==0,"original-outpoint-mismatch")
    w,b=request(obs,p,"funding-window");require(w==200,"second-window-unavailable")
    end=reader["clock"]()
    br=funding["funded_readback"](reader,p,lock,sha,txid,tip,b,end,deadline)
    require(start<=end<=start+90000 and br["vout"]==0 and a==b,"review-windows-changed")
    require(request(obs,p,"preflight")[0]==400,"reader-write-route")
    require(request_token(token,end)<=start+30000,"request-time")
    digest=hashlib.sha256(reader["compact"](b)).hexdigest()
    return {"schema":SCHEMA,"scope":"owner-signing-review-only","network":"mainnet","kind":"funding-review",
            "request":token,"enrollmentDigest":sha,"txid":txid,"firstObservedMs":start,
            "observedMs":end,"snapshotDigest":digest,"snapshot":b}
def main():
    require(len(sys.argv)==6 and sys.argv[1]=="--owner-approved-one-signing-review"
            and os.geteuid()==0 and int(os.environ.get("SUDO_UID","0"))>0,"explicit-owner-sudo")
    owner=int(os.environ["SUDO_UID"]);funding=load_funding();reader=funding["load_reader"]()
    os.umask(0o077);os.environ.clear();os.environ.update(reader["ENV"])
    for sig in (signal.SIGTERM,signal.SIGHUP):signal.signal(sig,reader["interrupted"])
    raw=reader["read_handoff"](Path(sys.argv[2]),owner)
    now=reader["clock"]();txid=sys.argv[4];token=sys.argv[5]
    require(funding["ID"].fullmatch(txid),"source-wallet-txid")
    p,lock,sha=funding["historical_enrollment"](reader,raw,sys.argv[3],now)
    deadline=min(now+AGE,request_token(token,now)+AGE,lock*1000)
    def run(obs,p,lock,sha):return observe(funding,reader,obs,p,lock,sha,txid,token,deadline)
    reader["supervise"](p,lock,sha,reader["load_upgrade"](),observe=run,deadline_ms=deadline,
                        pass_label="PRIVATE_LIVE_SIGNING_REVIEW_PASS",
                        readback_label="OWNER_LIVE_SIGNING_SNAPSHOT")
if __name__=="__main__":
    try:main()
    except Stop as e:raise SystemExit("LIVE SIGNING REVIEW STOPPED: "+str(e)+" — no signing or retry")
    except (Exception,KeyboardInterrupt):raise SystemExit("LIVE SIGNING REVIEW STOPPED — owner review required; no signing or retry")
