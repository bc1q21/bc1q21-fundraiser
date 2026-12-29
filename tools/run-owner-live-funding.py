#!/usr/bin/env python3
"""7W: one read-only receipt of the owner's exact 15,000-sat temporary deposit.

Does not perform the deposit, sign, install a credential, or enable a writer.
The prior accepted enrollment digest and the source-wallet txid must match.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import sys

READER_SHA="1e8533c30519520ff6908e9ed60fb8a5e078b0d063522a79bdaaba6f9b90e701"
AMOUNT=15000
ID=re.compile(r"[0-9a-f]{64}")
class Stop(RuntimeError):pass
def require(ok,label):
    if not ok:raise Stop(label)

def load_reader():
    q=Path(__file__).with_name("run-owner-live-enrollment.py")
    raw=q.read_bytes()
    require(hashlib.sha256(raw).hexdigest()==READER_SHA,"reader-helper-hash")
    ns={"__name__":"pinned_enrollment","__file__":str(q)}
    exec(compile(raw,str(q),"exec"),ns)
    return ns

def historical_enrollment(reader,raw,expected_digest,now):
    require(type(expected_digest) is str and ID.fullmatch(expected_digest)
            and hashlib.sha256(raw).hexdigest()==expected_digest,"prior-enrollment-digest")
    require(type(raw) is bytes and 0<len(raw)<=4096,"enrollment-size")
    created=json.loads(raw).get("createdMs")
    require(reader["integer"](created,1,2**53-1) and 0<=now-created<=14*86400000,"enrollment-age")
    # Revalidate every original field using the original creation time. Its
    # 20-minute observation lifetime is not a spending authorization; the
    # independently accepted historical hash is used only for this receipt.
    p,lock,sha=reader["validate"](raw,created)
    require(sha==expected_digest and now/1000<lock,"release-date-or-digest")
    return p,lock,sha

def funded_readback(reader,p,lock,sha,txid,tip,window,now,deadline_ms):
    reader["validate_window"](p,lock,tip,window,now,deadline_ms)
    integer=reader["integer"]
    require(type(txid) is str and ID.fullmatch(txid),"source-wallet-txid")
    require(all(integer(window[k],1,1) for k in ("reportedOutputCount","reportedConfirmedCount"))
            and all(integer(window[k],0,0) for k in ("reportedPendingCount","unverifiedReportedConfirmedCount"))
            and type(window["utxos"]) is list and len(window["utxos"])==1,"exactly-one-confirmed-output-required")
    row=window["utxos"][0]
    require(type(row) is dict and set(row)=={"txid","vout","value","rawHex","unspent","confirmed","confirmations","coinbase"}
            and row["txid"]==txid and integer(row["vout"],0,0xfffffffe)
            and integer(row["value"],AMOUNT,AMOUNT) and row["unspent"] is True and row["confirmed"] is True
            and row["coinbase"] is False and integer(row["confirmations"],1,tip["height"]+1)
            and type(row["rawHex"]) is str and 0<len(row["rawHex"])<=2000000 and len(row["rawHex"])%2==0
            and re.fullmatch(r"[0-9a-f]+",row["rawHex"]),"unexpected-deposit-or-prevout")
    # The pinned V2 reader checks raw parent txid, script, amount, chain
    # block and Core gettxout. Only the correlated aggregate leaves here.
    return {"schema":reader["SCHEMA"],"scope":"owner-funded-receipt-only","network":"mainnet",
            "kind":"funded-readback","enrollmentDigest":sha,"observedMs":now,"height":tip["height"],
            "tip":tip["hash"],"medianTimePast":tip["medianTimePast"],"txid":txid,
            "vout":row["vout"],"valueSats":row["value"],"confirmations":row["confirmations"],
            "reportedConfirmed":1,"reportedPending":0,"verifiedOutputs":1,"complete":False}

def observe_funded(reader,obs,p,lock,sha,txid,deadline_ms,request=None):
    request=reader["socket_request"] if request is None else request
    t,tip=request(obs,p,"tip");require(t==200,"tip-unavailable")
    w,window=request(obs,p,"funding-window");require(w==200,"funding-window-unavailable")
    require(request(obs,p,"preflight")[0]==400,"reader-write-route")
    return funded_readback(reader,p,lock,sha,txid,tip,window,reader["clock"](),deadline_ms)

def main():
    require(len(sys.argv)==5 and sys.argv[1]=="--owner-approved-one-funded-enrollment-observation"
            and os.geteuid()==0 and int(os.environ.get("SUDO_UID","0"))>0,"explicit-owner-sudo")
    owner=int(os.environ["SUDO_UID"]);reader=load_reader()
    os.umask(0o077);os.environ.clear();os.environ.update(reader["ENV"])
    for sig in (signal.SIGTERM,signal.SIGHUP):signal.signal(sig,reader["interrupted"])
    txid=sys.argv[4];require(ID.fullmatch(txid),"source-wallet-txid")
    raw=reader["read_handoff"](Path(sys.argv[2]),owner)
    now=reader["clock"]()
    p,lock,sha=historical_enrollment(reader,raw,sys.argv[3],now)
    deadline_ms=min(now+reader["MAX_AGE"],lock*1000)
    def observe(obs,p,lock,sha):
        return observe_funded(reader,obs,p,lock,sha,txid,deadline_ms)
    reader["supervise"](p,lock,sha,reader["load_upgrade"](),observe=observe,deadline_ms=deadline_ms,
                        pass_label="PRIVATE_LIVE_FUNDED_ENROLLMENT_OBSERVATION_PASS",
                        readback_label="OWNER_LIVE_FUNDING_READBACK")

if __name__=="__main__":
    try:main()
    except Stop as e:raise SystemExit("LIVE FUNDING RECEIPT STOPPED: "+str(e)+" — no retry or further funding")
    except (Exception,KeyboardInterrupt):raise SystemExit("LIVE FUNDING RECEIPT STOPPED — owner review required; no retry or further funding")
