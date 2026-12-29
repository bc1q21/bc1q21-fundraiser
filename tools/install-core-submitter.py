#!/usr/bin/env python3
"""7M review candidate: append exactly one Core submitter role; no app start.
Only an explicit future owner-approved invocation may change the live node.
Local secrets and root-only backups never go to stdout, Git, or ChatGPT.
"""
import base64
import hashlib
import hmac
import http.client
import json
import os
import pwd
import re
import secrets
import sys
from pathlib import Path

READER_SHA = "a25e32009398a032316a0d5e8e3810e46b634266a4e24d846a2014188156604d"
ROOT = Path("/etc/bc1q21-fundraiser")
READER_FILES = {"bitcoin.conf.before-reader", "reader-install-state.json", "core-reader"}
BACKUP = ROOT / "bitcoin.conf.before-submitter"
CREDENTIAL = ROOT / "core-submitter"
STATE = ROOT / "submitter-install-state.json"
USER = "bc1q21fundraiser-submit"
METHODS = ("getblockchaininfo", "getchainstates", "decoderawtransaction",
           "testmempoolaccept", "sendrawtransaction")
UNIT = "bc1q21-fundraiser-private.service"
ENV = {"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "LANG": "C", "LC_ALL": "C"}
MAX = 131072

class Guard(RuntimeError):
    pass

def require(ok, label):
    if not ok:
        raise Guard(label)

def digest(data):
    return hashlib.sha256(data).hexdigest()

def load_reader():
    # Reuse already reviewed 7I file/restart/rollback primitives without
    # executing its installer main or altering its immutable release.
    p = Path(__file__).with_name("install-core-reader.py")
    data = p.read_bytes()
    require(digest(data) == READER_SHA, "reader-helper-hash")
    module = {"__name__": "pinned_reader", "__file__": str(p)}
    exec(compile(data, str(p), "exec"), module)
    return module, module["prep_module"]()

def build_candidate(old, salt, password):
    require(re.fullmatch("[0-9a-f]{32}", salt) and re.fullmatch("[0-9a-f]{64}", password), "credential-format")
    auth = hmac.new(salt.encode("ascii"), password.encode("ascii"), hashlib.sha256).hexdigest()
    appended = f"\nrpcauth={USER}:{salt}${auth}\nrpcwhitelist={USER}:{','.join(METHODS)}\n".encode("ascii")
    require(len(old)+len(appended) <= MAX, "candidate-size")
    return old + appended, (USER + ":" + password + "\n").encode("ascii")

def verify_reader_baseline(reader, prep, account, current):
    # Exact current post-7I config. A changed legacy config is an explicit
    # review event, not a reason to overwrite someone's later changes.
    old, _ = reader["read_file"](ROOT/"bitcoin.conf.before-reader", 0, 0)
    raw, _ = reader["read_file"](ROOT/"reader-install-state.json", 0, 0)
    state = json.loads(raw)
    credential, _ = reader["read_file"](ROOT/"core-reader", 0, 0)
    require(set(state) == {"uid","gid","mode","original_sha256","candidate_sha256","credential_sha256"}
            and state["uid"] == account.pw_uid and state["gid"] == account.pw_gid and state["mode"] == 0o600
            and digest(old) == state["original_sha256"] and digest(current) == state["candidate_sha256"]
            and digest(credential) == state["credential_sha256"] and prep["config_ready"](old.decode("utf-8")),
            "post-reader-identity")
    require(re.fullmatch(rb"bc1q21fundraiser:[0-9a-f]{64}\n", credential), "reader-secret-format")
    cfg = prep["flat_config"](current.decode("utf-8"))
    auth = cfg.get("rpcauth", [])
    require(len(auth)==1 and re.fullmatch(r"bc1q21fundraiser:[0-9a-f]{32}\$[0-9a-f]{64}",auth[0]),"reader-auth-format")
    salt = auth[0].split(":")[1].split("$")[0]
    expected, expected_credential = reader["build_candidate"](old, salt, credential.decode("ascii").strip().split(":")[1])
    require(current == expected and credential == expected_credential, "exact-reader-config")
    return credential

def deny(credential, role):
    # Deliberately harmless forbidden methods, fixed parameters. Never
    # submit a raw transaction or query wallet data during installation.
    method, params = ("testmempoolaccept", [["00"], 0.01]) if role=="reader" else ("gettxout", ["00"*32,0,True])
    body = json.dumps({"jsonrpc":"2.0","id":1,"method":method,"params":params})
    conn = http.client.HTTPConnection("127.0.0.1",8332,timeout=5)
    try:
        conn.request("POST","/",body,{"Content-Type":"application/json",
                     "Authorization":"Basic "+base64.b64encode(credential.strip()).decode("ascii")})
        require(conn.getresponse().status==403,"role-denial")
    finally:
        conn.close()

def no_private_activation(reader,prep):
    for unit in (UNIT,"bc1q21-fundraiser-stage.service"):
        require(prep["run"]("systemctl","show","--property=LoadState","--value",unit)=="not-found","private-unit-present")
    require(not any(os.path.lexists(p) for p in (
        ROOT/"pilot-approval", ROOT/"stage-approval", Path("/run/bc1q21-fundraiser-private"),
        Path("/run/bc1q21-fundraiser-private-control"), Path("/run/bc1q21-fundraiser-stage-control"),
        Path("/var/lib/bc1q21-fundraiser-private"))),"private-activation-or-safety-state")
    require(reader["no_core_job"](),"core-job-in-progress")

def paths(reader,prep,account):
    reader["safe_root"]()
    reader["check_live_group"](account.pw_uid, account.pw_gid)
    require(prep["config_path_review"](account.pw_uid)["compatible"]
            and prep["data_path_review"](account.pw_uid)["compatible"]
            and prep["settings_summary"](account.pw_uid)["compatible"],"core-paths-settings")
    no_private_activation(reader,prep)

def postcheck(reader,prep,reader_credential,writer_credential=None):
    reader["wait_healthy"](prep,reader_credential)
    deny(reader_credential,"reader")
    if writer_credential is not None:
        # Existing positive probes use exactly the read methods permitted
        # to both roles and assert getnetworkinfo returns HTTP 403.
        reader["reader_checks"](writer_credential)
        deny(writer_credential,"writer")

def restore(reader,prep,restart_needed=True):
    account = pwd.getpwnam("bitcoin")
    paths(reader,prep,account)
    require({p.name for p in ROOT.iterdir()} in (
        READER_FILES|{BACKUP.name,STATE.name,CREDENTIAL.name},READER_FILES|{BACKUP.name,STATE.name}),
        "rollback-file-set")
    old,_=reader["read_file"](BACKUP,0,0)
    old_reader=verify_reader_baseline(reader,prep,account,old)
    raw,_=reader["read_file"](STATE,0,0)
    state=json.loads(raw)
    require(set(state)=={"uid","gid","original_sha256","candidate_sha256","credential_sha256"}
            and state["uid"]==account.pw_uid and state["gid"]==account.pw_gid and digest(old)==state["original_sha256"],"rollback-backup")
    current,st=reader["read_file"](reader["CONF"],account.pw_uid,account.pw_gid)
    require(digest(current) in (state["original_sha256"],state["candidate_sha256"]),"rollback-concurrent-config-change")
    if os.path.lexists(CREDENTIAL):
        cred,_=reader["read_file"](CREDENTIAL,0,0)
        require(digest(cred)==state["credential_sha256"],"rollback-credential-identity")
    else:
        require(current==old,"rollback-missing-credential")
    if current==old and not os.path.lexists(CREDENTIAL):
        postcheck(reader,prep,old_reader)
        print("POST_READER_CONFIG_ALREADY_RESTORED_NO_RESTART",flush=True)
        return
    if current!=old:
        reader["atomic_replace"](reader["CONF"],current,st,old)
    if restart_needed:
        reader["restart"]()
    postcheck(reader,prep,old_reader)
    require(reader["read_file"](reader["CONF"],account.pw_uid,account.pw_gid)[0]==old,"rollback-verification")
    if os.path.lexists(CREDENTIAL):
        # Do not remove an unrelated file substituted during restart.
        require(digest(reader["read_file"](CREDENTIAL,0,0)[0])==state["credential_sha256"],"rollback-credential-changed")
        CREDENTIAL.unlink()
        reader["sync_dir"](ROOT)
    print("POST_READER_CONFIG_AND_EXISTING_PRODUCTS_RESTORED_BACKUP_RETAINED",flush=True)

def baseline(reader,prep):
    account=pwd.getpwnam("bitcoin")
    paths(reader,prep,account)
    require({p.name for p in ROOT.iterdir()}==READER_FILES,"submitter-files-or-review-present")
    old,st=reader["read_file"](reader["CONF"],account.pw_uid,account.pw_gid)
    credential=verify_reader_baseline(reader,prep,account,old)
    require(prep["daemon_unit"](account.pw_uid)=={"unit":"bitcoind.service","stop_timeout":"10min","start_timeout":"1min 30s"},"core-service-baseline")
    reader["product_checks"](prep,credential)
    deny(credential,"reader")
    return account,old,st,credential

def install(reader,prep):
    account,old,st,reader_credential=baseline(reader,prep)
    candidate,credential=build_candidate(old,secrets.token_hex(16),secrets.token_hex(32))
    ready=False;attempted=False
    try:
        reader["exclusive_write"](BACKUP,old)
        reader["exclusive_write"](CREDENTIAL,credential)
        state={"uid":account.pw_uid,"gid":account.pw_gid,"original_sha256":digest(old),
               "candidate_sha256":digest(candidate),"credential_sha256":digest(credential)}
        reader["exclusive_write"](STATE,json.dumps(state).encode("ascii")+b"\n")
        reader["sync_dir"](ROOT)
        ready=True
        no_private_activation(reader,prep)
        reader["atomic_replace"](reader["CONF"],old,st,candidate)
        print("SUBMITTER_CONFIG_INSTALLED_ROOT_ONLY_BACKUP_READY",flush=True)
        attempted=True
        reader["restart"]()
        postcheck(reader,prep,reader_credential,credential)
        require(reader["read_file"](reader["CONF"],account.pw_uid,account.pw_gid)[0]==candidate
                and reader["read_file"](CREDENTIAL,0,0)[0]==credential,"final-config")
        print("SUBMITTER_ROLE_AND_READER_DENIAL_LEGACY_CORE_RETAIL_PROFESSIONAL_PASS",flush=True)
        print("NO_PRIVATE_SERVICE_APPROVAL_PUBLIC_ROUTE_OR_TRANSACTION_SUBMISSION",flush=True)
    except (Exception,KeyboardInterrupt):
        if ready:
            print("SUBMITTER_INSTALL_FAILED_APPROVED_ROLLBACK_IF_SAFE",flush=True)
            try:restore(reader,prep,attempted)
            except (Exception,KeyboardInterrupt):print("ROLLBACK_REQUIRES_OWNER_REVIEW_BACKUP_RETAINED",flush=True)
        else:print("BACKUP_PREPARATION_INCOMPLETE_CORE_CONFIG_UNCHANGED",flush=True)
        raise Guard("installation-not-completed")

def main():
    actions=("--read-only-submitter-preflight","--owner-approved-submitter-install-restart","--owner-approved-submitter-rollback")
    require(len(sys.argv)==2 and sys.argv[1] in actions,"explicit-action-required")
    require(os.geteuid()==0 and int(os.environ.get("SUDO_UID","0"))>0,"owner-sudo")
    os.umask(0o077);os.environ.clear();os.environ.update(ENV)
    reader,prep=load_reader()
    if sys.argv[1]==actions[0]:
        baseline(reader,prep)
        print("SUBMITTER_READONLY_PREFLIGHT_PASS_NO_CHANGES",flush=True)
    elif sys.argv[1]==actions[1]:install(reader,prep)
    else:restore(reader,prep)

if __name__=="__main__":
    try:main()
    except Guard as e:raise SystemExit("SUBMITTER STOPPED: "+str(e))
    except (Exception,KeyboardInterrupt):raise SystemExit("SUBMITTER STOPPED — owner review required; no raw diagnostics")
