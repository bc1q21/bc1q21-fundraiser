#!/usr/bin/env python3
"""Owner-operated production cutover of the existing Fundraiser website only.
No transaction signing, approval, broadcast, DNS, certificate issuance,
Retail/Professional changes, credentials or public recovery material."""
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
import time

OLD_HASH="467172f402d79d3e413f16ec15aceb64fa2f621573f7fd7b914c9395c615b4e3"
NEW_HASH="cd89f700b7509463d3269c101862bb729d26affdb531c663f6c75901cd28535d"
HELPER_HASH="07f4a640232d1c0a7325adc9b43b32a70e7e3c1db946aad124bc9bf0df0843bc"
class Stop(Exception):pass
def require(ok,label):
    if not ok:raise Stop(label)

def public_edge(old):
    """Modify only the exact installed Fundraiser TLS gateway shape."""
    require(old.count(b"server_name fundraiser.bc1q21.com;")==2 and
            old.count(b"proxy_pass http://127.0.0.1:18767;")==1 and
            old.count(b"client_max_body_size 24k;")==1 and
            old.count(b"client_body_buffer_size 32k;")==1 and
            old.count(b"include /etc/bc1q21-fundraiser-web/nginx-proxy-auth.conf;")==1 and
            old.count(b"ssl_certificate ")==1 and
            old.count(b"access_log off;")==2 and
            b"limit_req_zone" not in old and b"auth_basic" not in old,"edge-shape")
    pattern=rb"    if \(\$realip_remote_addr != (?:[0-9]{1,3}\.){3}[0-9]{1,3}\) \{ return 403; \}\n"
    new,n=re.subn(pattern,b"",old);require(n==1,"edge-owner-gate")
    new=new.replace(b"client_max_body_size 24k;",b"client_max_body_size 48k;").replace(b"client_body_buffer_size 32k;",b"client_body_buffer_size 48k;")
    match=re.search(rb"    location / \{\n        proxy_pass http://127\.0\.0\.1:18767;\n.*?\n    \}\n",new,re.S)
    require(match is not None,"edge-proxy")
    api=match[0].replace(b"    location / {\n",b"    location ^~ /api/ {\n        limit_req zone=bc1q21_fundraiser_api burst=10 nodelay;\n        limit_req_status 429;\n",1)
    return b"limit_req_zone $realip_remote_addr zone=bc1q21_fundraiser_api:2m rate=30r/m;\n"+new[:match.start()]+api+new[match.start():]

def load_helpers(path,uid):
    # Execute only the exact verified source bytes. No unverified imports from
    # the owner-writable download directory and no second read after hashing.
    with os.fdopen(os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),"rb") as f:
        s=os.fstat(f.fileno());require(stat.S_ISREG(s.st_mode) and s.st_uid==uid and s.st_nlink==1 and stat.S_IMODE(s.st_mode)==0o600 and 0<s.st_size<65536,"helper-identity")
        raw=f.read(65536)
    require(hashlib.sha256(raw).hexdigest()==HELPER_HASH,"helper-digest")
    scope={"__name__":"fundraiser_verified_helpers","__file__":str(path)}
    exec(compile(raw,str(path),"exec"),scope)
    return scope

def main():
    require(os.geteuid()==0 and re.fullmatch(r"[1-9][0-9]*",os.environ.get("SUDO_UID","")) and len(sys.argv)==3 and sys.argv[1]=="--owner-approved-public-launch","owner-sudo")
    uid=int(os.environ["SUDO_UID"]);src=Path(sys.argv[2]);require(src.is_absolute() and src.is_dir(),"source")
    os.umask(0o077)
    h=load_helpers(src/"tools/upgrade-owner-web-automatic.py",uid)
    g=lambda name:h[name]
    read,manifest,verify,stage,replace,put,absent,system,run,health,quiet,fsyncdir=(g(k) for k in ("read","manifest","verify","stage","replace","put","absent","system","run","health","quiet","fsyncdir"))
    base,units,vhost,edge=(g(k) for k in ("BASE","UNITS","VHOST","EDGE"))
    reader,writer=g("READER"),g("WRITER")
    backup=base.with_name(base.name+"-before-public")
    candidate=base.with_name(base.name+"-public-candidate")
    control=Path("/etc/bc1q21-fundraiser-public-control")
    journal=Path("/var/lib/bc1q21-fundraiser-web-public-write")
    require(all(absent(p) for p in (backup,candidate,control,journal)),"public-path-already-exists")
    old=manifest(src/"old-manifest.json",uid,OLD_HASH)
    new=manifest(src/"tools/private-owner-web-stage-manifest.json",uid,NEW_HASH)
    verify(base,old)
    oldunits={u:g("unit_template")(base,u,True) for u in (reader,writer)}
    for u,b in oldunits.items():
        require(read(units/u,0,0o644)==b,"installed-unit")
        props=system("show","--property=FragmentPath","--property=DropInPaths",u).splitlines()
        require(("FragmentPath="+str(units/u)).encode() in props and b"DropInPaths=" in props,"unit-overrides")
    require(edge.is_symlink() and edge.lstat().st_uid==0 and os.readlink(edge)==str(vhost),"edge-link")
    oldedge=read(vhost,0,0o644,32768);newedge=public_edge(oldedge)
    cfg=run("/usr/sbin/nginx","-T")
    require(b"bc1q21_fundraiser_api" not in cfg,"edge-rate-namespace")
    require(absent(g("JOURNAL")/"unresolved.json") and absent(g("WRITECTRL")/"approval.json"),"unresolved-private-attempt")
    health()
    stage(src,uid,new,base,candidate)
    newunits={u:read(candidate/"release/infrastructure/production-candidate"/(u+".public.review"),0,0o444) for u in (reader,writer)}
    print("PASS: public candidate staged; existing deployed pilot and other products unchanged",flush=True)
    switched=False;edge_changed=False
    def reload_nginx():
        run("/usr/sbin/nginx","-t");system("reload","nginx")
    def https(path,post=None,origin="https://fundraiser.bc1q21.com"):
        cmd=["/usr/bin/curl","-qfsS","--max-time","12","--resolve","fundraiser.bc1q21.com:443:127.0.0.1","--noproxy","*"]
        if post is not None:cmd+=["-H","Origin: "+origin,"-H","Sec-Fetch-Site: same-origin","-H","Content-Type: application/json","--data",post]
        return run(*cmd,"https://fundraiser.bc1q21.com"+path)
    def direct_capability():
        import http.client
        raw=read(g("CONF")/"nginx-proxy-auth.conf",0,0o600,4096)
        m=re.fullmatch(rb'proxy_set_header Authorization "(Basic [A-Za-z0-9+/]{94}==)";\n',raw);require(m is not None,"internal-proxy-token")
        expected={"mode":"public-mainnet-payment-v1","data":{"network":"mainnet","paymentsEnabled":True,"automaticPayments":True,"publicPayments":True}}
        for _ in range(30):
            try:
                c=http.client.HTTPConnection("127.0.0.1",18767,timeout=3)
                try:
                    c.request("POST","/api/capabilities",b"{}",{"Host":"fundraiser.bc1q21.com","Authorization":m[1].decode(),"Origin":"https://fundraiser.bc1q21.com","Sec-Fetch-Site":"same-origin","Content-Type":"application/json"})
                    r=c.getresponse();data=r.read(4096)
                    if r.status==200 and json.loads(data)==expected:return expected
                finally:c.close()
            except (OSError,ValueError,http.client.HTTPException):pass
            time.sleep(1)
        raise Stop("public-service-capability")
    try:
        system("stop",reader);g("revoke")();system("stop",writer);quiet()
        require(absent(g("JOURNAL")/"unresolved.json") and absent(g("WRITECTRL")/"approval.json"),"private-attempt-changed")
        base.rename(backup)
        try:candidate.rename(base)
        except BaseException:backup.rename(base);raise
        switched=True;fsyncdir(base.parent)
        for u in (reader,writer):replace(units/u,oldunits[u],newunits[u])
        control.mkdir(mode=0o755);control.chmod(0o755);fsyncdir(control.parent)
        for name in ("permit-read","permit-write"):put(control/name,b"",0o444)
        run("/usr/bin/systemd-analyze","verify",str(units/reader),str(units/writer))
        system("daemon-reload");system("start",writer);system("start",reader)
        expected=direct_capability()
        print("PASS: persistent public reader and writer ready; no transaction submitted",flush=True)
        # Remove only the owner-IP gate after the new application is healthy.
        replace(vhost,oldedge,newedge);edge_changed=True;reload_nginx()
        page=https("/web/index.html")
        require(b"data-public-fundraiser" in page and b"PRIVATE OWNER PILOT" not in page,"public-page")
        require(json.loads(https("/api/capabilities","{}"))==expected,"public-https-capability")
        # Direct local access still requires internal authentication. An invalid
        # request is never a payment. No live transaction probe is performed.
        for path,args,expect in [
            ("https://fundraiser.bc1q21.com/api/submit-intent",["-H","Origin: https://fundraiser.bc1q21.com","-H","Sec-Fetch-Site: same-origin","-H","Content-Type: application/json","--data","{}"],b"400"),
            ("https://fundraiser.bc1q21.com/api/capabilities",["-H","Origin: https://example.invalid","-H","Sec-Fetch-Site: cross-site","-H","Content-Type: application/json","--data","{}"],b"403"),
            ("http://127.0.0.1:18767/web/index.html",["-H","Host: fundraiser.bc1q21.com"],b"401")]:
            response=run("/usr/bin/curl","-qsS","--max-time","12","--resolve","fundraiser.bc1q21.com:443:127.0.0.1","--noproxy","*","-o","/dev/null","-w","%{http_code}",*args,path)
            require(response==expect,"public-negative-probe")
        health();system("enable",writer,reader)
        print("PUBLIC_FUNDRAISER_LAUNCH_PASS — public HTTPS; automatic mempool workflow; no Bitcoin sent by installer",flush=True)
    except BaseException:
        # Close exposure before stopping the new writer. Preserve all journals
        # and both release trees. Never replay an uncertain attempt.
        if edge_changed:
            try:replace(vhost,newedge,oldedge);reload_nginx()
            except Exception:print("STOP: edge rollback needs review",flush=True)
        for name in ("permit-read","permit-write"):
            try:(control/name).unlink(missing_ok=True)
            except Exception:pass
        for u in (reader,writer):
            try:system("stop",u);system("disable",u)
            except Exception:pass
        if switched:
            try:
                quiet();base.rename(candidate);backup.rename(base);fsyncdir(base.parent)
                for u in (reader,writer):
                    if read(units/u,0,0o644)==newunits[u]:replace(units/u,newunits[u],oldunits[u])
                system("daemon-reload")
            except Exception:print("STOP: release rollback needs review",flush=True)
        print("PUBLIC_FUNDRAISER_ROLLBACK — public services stopped; records retained; do not retry a spend",flush=True)
        raise

if __name__=="__main__":
    try:main()
    except Stop as e:print("PUBLIC_FUNDRAISER_LAUNCH_STOP: "+str(e),flush=True);sys.exit(1)
    except BaseException:print("PUBLIC_FUNDRAISER_LAUNCH_STOP: guard-failed",flush=True);sys.exit(1)
