#!/usr/bin/env python3
"""Temporary IP-restricted Fundraiser payment pilot. No browser password or automatic spend."""
import base64
import grp
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import pwd
import re
import secrets
import stat
import subprocess
import sys
import tempfile
import time

HOST="fundraiser.bc1q21.com"
ORIGIN="https://"+HOST
BASE=Path("/opt/bc1q21-fundraiser-web")
MANIFEST_SHA="f3b2d36f65a3ff34e2761697652bdf34e410e67490cad33ae1fd4daa5e8ffdd4"
NODE_SHA="33a44002e9325102d5c6b62ded489d780fa5de598991538bc3c83187718ce48f"
USER="bc1q21-fundraiser-web"
UNIT=USER+"-reader.service"
WRITER=USER+"-writer.service"
UNITFILE=Path("/etc/systemd/system")/UNIT
WRITERFILE=Path("/etc/systemd/system")/WRITER
WRITEUSER=USER+"-write"
WRITE_CONTROL=Path("/run")/(USER+"-write-control")
WRITE_PERMIT=WRITE_CONTROL/"permit-write"
WRITE_STATE=Path("/var/lib")/(USER+"-write")
PROOF_STATE=Path("/var/lib")/(USER+"-reconciled")
WRITER_SOCKET=Path("/run")/WRITER.replace(".service","")/"writer.sock"
CONF=Path("/etc")/USER
CONTROL=Path("/run")/(USER+"-control")
PERMIT=CONTROL/"permit-read"
VHOST=Path("/etc/nginx/sites-available")/USER
LINK=Path("/etc/nginx/sites-enabled")/USER
WEBROOT=Path("/var/www/certbot")
CERT=Path("/etc/letsencrypt/live")/HOST
RENEWAL=Path("/etc/letsencrypt/renewal")/(HOST+".conf")
ENV={"PATH":"/usr/sbin:/usr/bin:/sbin:/bin","LANG":"C","LC_ALL":"C"}
HEX=re.compile(r"[0-9a-f]{64}")
class Stop(Exception):pass
def require(ok,label):
    if not ok:raise Stop(label)
def absent(p):return not os.path.lexists(p)
def run(*args,timeout=20,input=None,allow=False):
    r=subprocess.run(args,input=input,stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=ENV,timeout=timeout)
    if not allow:require(r.returncode==0,"command-"+Path(args[0]).name)
    return r
def fsyncdir(p):
    fd=os.open(p,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:os.fsync(fd)
    finally:os.close(fd)
def curl_run(label,*args,input=None,attempts=1):
    """Only report the fixed probe name and numeric exit code, never headers or credentials."""
    for i in range(attempts):
        r=run(*args,input=input,allow=True,timeout=20)
        if r.returncode==0:return r
        if i+1<attempts and r.returncode in (7,28,35,52,56,60):
            time.sleep(1);continue
        raise Stop(f"curl-{label}-exit-{r.returncode}")
def rootdir(p,mode=None):
    s=p.lstat()
    require(stat.S_ISDIR(s.st_mode) and s.st_uid==0 and not s.st_mode&0o022 and (mode is None or stat.S_IMODE(s.st_mode)==mode),"directory-identity")
def checked_file(p,uid,mode,maxsize,sha=None):
    fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    with os.fdopen(fd,"rb") as f:
        s=os.fstat(f.fileno())
        require(stat.S_ISREG(s.st_mode) and s.st_uid==uid and s.st_nlink==1 and stat.S_IMODE(s.st_mode)==mode and 0<s.st_size<=maxsize,"file-identity")
        data=f.read(maxsize+1);after=os.fstat(f.fileno())
        require(len(data)==s.st_size and (s.st_ino,s.st_dev,s.st_size,s.st_mtime_ns,s.st_ctime_ns)==(after.st_ino,after.st_dev,after.st_size,after.st_mtime_ns,after.st_ctime_ns),"file-changed")
    if sha is not None:require(hashlib.sha256(data).hexdigest()==sha,"file-checksum")
    return data
def manifest_verify(path,uid):
    raw=checked_file(path,uid,0o600,32768,MANIFEST_SHA);x=json.loads(raw)
    require(x.get("schema")==1 and x.get("purpose")=="private-owner-web-stage-only","manifest")
    files=x["files"];require(type(files) is dict and 1<=len(files)<=100,"manifest")
    rootdir(BASE,0o755);rootdir(BASE/"release",0o755);rootdir(BASE/"runtime",0o755);rootdir(BASE/"runtime/bin",0o755)
    actual=set()
    for d,dirs,leafs in os.walk(BASE/"release",followlinks=False):
        rootdir(Path(d),0o755)
        for q in dirs:rootdir(Path(d)/q,0o755)
        for q in leafs:actual.add(str((Path(d)/q).relative_to(BASE/"release")))
    require(actual==set(files),"stage-file-set")
    for name,h in files.items():
        require(re.fullmatch(r"[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*",name) and all(v not in (".","..") for v in name.split("/")) and HEX.fullmatch(h),"manifest-entry")
        checked_file(BASE/"release"/name,0,0o444,2**20,h)
    require(set(BASE.iterdir())=={BASE/"release",BASE/"runtime"} and set((BASE/"runtime").iterdir())=={BASE/"runtime/bin"} and set((BASE/"runtime/bin").iterdir())=={BASE/"runtime/bin/node"},"runtime-tree")
    checked_file(BASE/"runtime/bin/node",0,0o555,200*2**20,NODE_SHA)
    u=BASE/"release/infrastructure/production-candidate"
    return tuple((u/name).read_bytes() for name in (UNIT+".review",UNIT+".automatic.review",WRITER+".automatic.review"))
def write_new(path,content,mode):
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,mode)
    with os.fdopen(fd,"wb") as f:
        os.fchmod(f.fileno(),mode);f.write(content);f.flush();os.fsync(f.fileno())
    fsyncdir(path.parent)
def replace_owned(path,old,new):
    require(path.read_bytes()==old and path.is_file() and not path.is_symlink() and path.stat().st_uid==0,"vhost-identity")
    fd,tmp=tempfile.mkstemp(prefix="."+USER+"-",dir=path.parent)
    try:
        with os.fdopen(fd,"wb") as f:
            os.fchmod(f.fileno(),0o644);f.write(new);f.flush();os.fsync(f.fileno())
        os.replace(tmp,path);fsyncdir(path.parent)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)
def http_block(redirect=False):
    return f"""# Private Fundraiser only. Never add an application route on cleartext HTTP.
server {{
    listen 80;
    server_name {HOST};
    access_log off;
    error_log /dev/null crit;
    if ($host != {HOST}) {{ return 421; }}
    location ^~ /.well-known/acme-challenge/ {{
        root {WEBROOT};
        try_files $uri =404;
    }}
    location / {{ {'return 308 '+ORIGIN+'$request_uri;' if redirect else 'return 404;'} }}
}}
""".encode()
def tls_block(peer):
    require(str(ipaddress.IPv4Address(peer))==peer,"peer-address")
    return http_block(True)+f"""
server {{
    listen 443 ssl;
    server_name {HOST};
    ssl_certificate {CERT}/fullchain.pem;
    ssl_certificate_key {CERT}/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    access_log off;
    error_log /dev/null crit;
    add_header Strict-Transport-Security "max-age=31536000" always;
    client_max_body_size 24k;
    client_body_buffer_size 32k;
    client_body_in_file_only off;
    client_body_timeout 10s;
    if ($http_host != {HOST}) {{ return 421; }}
    if ($ssl_server_name != {HOST}) {{ return 421; }}
    if ($realip_remote_addr != {peer}) {{ return 403; }}
    location / {{
        proxy_pass http://127.0.0.1:18767;
        proxy_http_version 1.1;
        proxy_set_header Host {HOST};
        include {CONF}/nginx-proxy-auth.conf;
        proxy_set_header Connection close;
        proxy_set_header X-Forwarded-For "";
        proxy_set_header X-Forwarded-Host "";
        proxy_set_header X-Forwarded-Proto "";
        proxy_connect_timeout 5s;
        proxy_send_timeout 45s;
        proxy_read_timeout 60s;
        proxy_request_buffering off;
        proxy_buffering off;
        proxy_max_temp_file_size 0;
        proxy_cache off;
        proxy_store off;
        proxy_intercept_errors off;
        proxy_redirect off;
    }}
}}
""".encode()
def health():
    for u in ("nginx","bitcoind","bc1q21.service","certbot.timer"):
        require(run("/usr/bin/systemctl","is-active",u).stdout.strip()==b"active","existing-service-health")
    for url in ("https://www.bc1q21.com/app/","https://professional.bc1q21.com/index.html"):
        require(curl_run("existing-product","/usr/bin/curl","-qfsS","--max-time","15","-o","/dev/null","-w","%{http_code}",url,attempts=3).stdout==b"200","existing-product-health")
    require(int(re.search(rb"^MemAvailable:\s+(\d+)",Path("/proc/meminfo").read_bytes(),re.M).group(1))>=1024*1024,"memory")
def dns(ip):
    for i in range(12):
        r=run("/usr/bin/getent","ahostsv4",HOST,timeout=8,allow=True)
        found={line.split()[0].decode() for line in r.stdout.splitlines() if line.split()}
        if found:
            require(found=={ip},"dns-address-mismatch");return
        if i<11:time.sleep(5)
    raise Stop("dns-not-yet-resolving")
def reload_nginx():
    run("/usr/sbin/nginx","-t")
    run("/usr/bin/systemctl","reload","nginx")
def socket_clear():
    return not run("/usr/bin/ss","-H","-ltn","sport = :18767").stdout.strip()
def load_state(unit):
    return run("/usr/bin/systemctl","show","--property=LoadState","--value",unit).stdout.strip()
def account_absent():
    try:pwd.getpwnam(USER)
    except KeyError:pass
    else:raise Stop("user-collision")
    try:grp.getgrnam(USER)
    except KeyError:pass
    else:raise Stop("group-collision")
def curl_request(path,*,post=False,origin=ORIGIN,tls=True,ip="127.0.0.1",spoof=None):
    url=(ORIGIN if tls else "http://"+HOST)+path
    args=["/usr/bin/curl","-q","-sS","--noproxy","*","--max-time","15","--proto","=https" if tls else "=http",
          "--resolve",f"{HOST}:{443 if tls else 80}:{ip}","-D","-","-w","\n%{http_code}",url]
    cfg=""
    if post:
        cfg+='request = "POST"\nheader = "Origin: '+origin+'"\nheader = "Sec-Fetch-Site: same-origin"\nheader = "Content-Type: application/json"\ndata = "{}"\n'
    if spoof:
        cfg+='header = "X-Forwarded-For: '+spoof+'"\nheader = "X-Real-IP: '+spoof+'"\n'
    label=("https" if tls else "http")+"-"+("page" if path=="/web/index.html" else "capabilities" if path=="/api/capabilities" else "signer" if path=="/vendor/btc-signer.js" else "invalid-submit" if path=="/api/submit-intent" else "acme")
    r=curl_run(label,*args,"--config","-",input=cfg.encode(),attempts=5 if not post else 1)
    data,status=r.stdout.rsplit(b"\n",1)
    headers,body=data.split(b"\r\n\r\n",1)
    return int(status),headers.lower(),body
def listen_reader():
    listen=b""
    for _ in range(30):
        listen=run("/usr/bin/ss","-H","-ltnp","sport = :18767").stdout.strip()
        if listen:break
        time.sleep(1)
    pid=run("/usr/bin/systemctl","show","--property=MainPID","--value",UNIT).stdout.strip()
    require(re.fullmatch(rb"[1-9]\d*",pid) and len(listen.splitlines())==1 and b"127.0.0.1:18767" in listen and b"pid="+pid+b"," in listen,"reader-loopback")
    require(run("/usr/bin/systemctl","is-active",UNIT).stdout.strip()==b"active","reader-active")
    r=curl_run("direct-reader","/usr/bin/curl","-q","-sS","--noproxy","*","--max-time","10","-H","Host: "+HOST,"-o","/dev/null","-w","%{http_code}","http://127.0.0.1:18767/web/index.html",attempts=5)
    require(r.stdout==b"401","private-gateway-no-direct-access")
def wait_page(predicate,*,spoof=None):
    # Reload sends a signal; workers serving the new vhost may not be ready yet.
    # Never weaken certificate validation or retry a payment request.
    for i in range(10):
        result=curl_request("/web/index.html",spoof=spoof)
        if predicate(result):return result
        if i<9:time.sleep(1)
    raise Stop("https-page-unexpected-status-"+str(result[0]))
def probe_tls(payments,automatic=False):
    status,h,body=wait_page(lambda x:x[0]==200 and b"content-security-policy:" in x[1])
    require(status==200 and b"content-security-policy:" in h and b"cache-control: no-store" in h and b"strict-transport-security:" in h and b"<!doctype html>" in body.lower(),"https-private-page")
    status,h,body=curl_request("/api/capabilities",post=True)
    mode="owner-mainnet-payment-v1" if payments else "owner-mainnet-v1"
    expected={"network":"mainnet","paymentsEnabled":payments}
    if automatic:expected["automaticPayments"]=True
    require(status==200 and json.loads(body)=={"mode":mode,"data":expected},"https-capability")
    require(curl_request("/api/capabilities",post=True,origin="https://example.invalid")[0]==403,"https-origin-denial")
    require(curl_request("/vendor/btc-signer.js")[0]==(200 if payments else 404),"https-signing-asset")
    require(curl_request("/api/submit-intent",post=True)[0]==(400 if payments else 404),"https-invalid-submit-denial")
    require(curl_request("/web/index.html",tls=False)[0]==308,"http-redirect")
def create_user(name):
    run("/usr/sbin/useradd","--system","--gid",USER,"--no-create-home","--home-dir","/nonexistent","--shell","/usr/sbin/nologin","--password","!","--no-log-init",name)
def check_user(name):
    p=pwd.getpwnam(name);g=grp.getgrnam(USER)
    require(p.pw_uid>0 and p.pw_gid==g.gr_gid and p.pw_shell=="/usr/sbin/nologin" and p.pw_dir=="/nonexistent" and not g.gr_mem,"service-identity")
    return p
def write_control():
    WRITE_CONTROL.mkdir(mode=0o755);WRITE_CONTROL.chmod(0o755)
    write_new(WRITE_PERMIT,b"",0o444)
def check_writer(uid,gid):
    for _ in range(30):
        if not absent(WRITER_SOCKET):
            s=WRITER_SOCKET.lstat()
            if stat.S_ISSOCK(s.st_mode) and s.st_uid==uid and s.st_gid==gid and stat.S_IMODE(s.st_mode)==0o660:break
        time.sleep(1)
    else:raise Stop("writer-socket")
    require(run("/usr/bin/systemctl","is-active",WRITER).stdout.strip()==b"active","writer-active")
    require(absent(WRITE_CONTROL/"approval.json") and not any(WRITE_STATE.iterdir()) and not any(PROOF_STATE.iterdir()),"writer-state-not-empty")
def retained_http_site(http):
    # Only the exact HTTP-only site left by the preceding failed activation is reusable.
    require(checked_file(VHOST,0,0o644,32768)==http,"retained-http-site")
    require(LINK.is_symlink() and LINK.lstat().st_uid==0 and os.readlink(LINK)==str(VHOST),"retained-http-link")
    for p in (CERT,Path("/etc/letsencrypt/archive")/HOST):rootdir(p)
    for name in ("fullchain.pem","privkey.pem"):
        p=CERT/name
        require(p.is_symlink() and p.lstat().st_uid==0 and p.resolve().parent==Path("/etc/letsencrypt/archive")/HOST and p.is_file(),"retained-certificate")
    s=RENEWAL.lstat()
    require(stat.S_ISREG(s.st_mode) and s.st_uid==0 and not s.st_mode&0o022,"retained-renewal")
def main():
    require(os.geteuid()==0 and re.fullmatch(r"[1-9][0-9]*",os.environ.get("SUDO_UID","")) and len(sys.argv)==5 and sys.argv[1] in ("--owner-approved-private-pilot","--owner-approved-resume-pilot"),"explicit-owner-sudo")
    resume=sys.argv[1]=="--owner-approved-resume-pilot"
    ip=str(ipaddress.IPv4Address(sys.argv[3]));peer=str(ipaddress.IPv4Address(sys.argv[4]))
    require(ipaddress.ip_address(ip).is_global and ipaddress.ip_address(peer).is_global,"public-ip")
    os.umask(0o077);reader_template,payment_template,writer_template=manifest_verify(Path(sys.argv[2]),int(os.environ["SUDO_UID"]))
    print("PASS: exact immutable staged bytes",flush=True)
    health();dns(ip)
    require(socket_clear() and load_state(UNIT)==load_state(WRITER)==b"not-found","private-listener-or-unit-collision")
    account_absent()
    try:pwd.getpwnam(WRITEUSER)
    except KeyError:pass
    else:raise Stop("writer-account-collision")
    for p in (CONF,CONTROL,UNITFILE,WRITERFILE,WRITE_CONTROL,WRITE_STATE,PROOF_STATE,WRITER_SOCKET.parent):
        require(absent(p),"private-namespace-collision")
    for p in (VHOST.parent,LINK.parent,WEBROOT,WEBROOT/".well-known",WEBROOT/".well-known/acme-challenge",UNITFILE.parent):rootdir(p)
    http=http_block()
    if resume:retained_http_site(http)
    else:
        for p in (VHOST,LINK,CERT,RENEWAL,Path("/etc/letsencrypt/archive")/HOST):require(absent(p),"private-namespace-collision")
    config=run("/usr/sbin/nginx","-T").stdout
    require(b"include /etc/nginx/sites-enabled/*;" in config and config.count(HOST.encode())==(http.count(HOST.encode()) if resume else 0) and b"18767" not in config,"nginx-namespace")
    nginx_version=run("/usr/sbin/nginx","-V")
    require(b"--with-http_realip_module" in nginx_version.stdout+nginx_version.stderr,"original-peer-module")
    print("PASS: DNS, existing products and isolated namespace",flush=True)
    tls_local=tls_block("127.0.0.1");tls_owner=tls_block(peer)
    vhost=resume;linked=resume;group=False;reader_user=False;writer_user=False;reader_unit=False;writer_unit=False;control=False;conf=False;cert=resume;current=http
    canary=None
    try:
        if resume:
            print("PASS: existing Fundraiser certificate and HTTP-only site retained",flush=True)
        else:
            write_new(VHOST,http,0o644);vhost=True;LINK.symlink_to(VHOST);linked=True;fsyncdir(LINK.parent)
            reload_nginx()
            marker=secrets.token_hex(24);canary=WEBROOT/".well-known/acme-challenge"/("fundraiser-probe-"+marker)
            write_new(canary,marker.encode(),0o644)
            status,_,body=curl_request("/.well-known/acme-challenge/"+canary.name,tls=False,ip=ip)
            require(status==200 and body==marker.encode(),"acme-webroot-probe")
            canary.unlink();canary=None
            run("/usr/bin/certbot","certonly","--non-interactive","--webroot","-w",str(WEBROOT),"--cert-name",HOST,"-d",HOST,"--keep-until-expiring",timeout=180)
            require((CERT/"fullchain.pem").is_file() and (CERT/"privkey.pem").is_file() and RENEWAL.is_file(),"certificate")
            cert=True
            print("PASS: dedicated Fundraiser certificate",flush=True)
        run("/usr/sbin/groupadd","--system",USER);group=True
        create_user(USER);reader_user=True;r=check_user(USER)
        CONF.mkdir(mode=0o700);conf=True
        token=secrets.token_hex(32)
        write_new(CONF/"owner-web-token-digest",(hashlib.sha256(token.encode()).hexdigest()+"\n").encode(),0o600)
        internal=base64.b64encode(("owner:"+token).encode()).decode()
        write_new(CONF/"nginx-proxy-auth.conf",('proxy_set_header Authorization "Basic '+internal+'";\n').encode(),0o600)
        CONTROL.mkdir(mode=0o755);CONTROL.chmod(0o755);control=True
        write_new(PERMIT,b"",0o444)
        write_new(UNITFILE,reader_template,0o644);reader_unit=True
        run("/usr/bin/systemd-analyze","verify",str(UNITFILE),timeout=30)
        run("/usr/bin/systemctl","daemon-reload")
        run("/usr/bin/systemctl","start",UNIT,timeout=80);listen_reader()
        print("PASS: private reader listening",flush=True)
        replace_owned(VHOST,http,tls_local);current=tls_local;reload_nginx()
        print("PASS: HTTPS configuration loaded; checking certificate and private route",flush=True)
        probe_tls(False);health()
        print("PASS: read-only HTTPS gateway and direct-access denial",flush=True)
        # Qualify the very same TLS edge locally before opening to the owner IP.
        create_user(WRITEUSER);writer_user=True;w=check_user(WRITEUSER)
        require(w.pw_uid!=r.pw_uid and w.pw_gid==r.pw_gid,"separate-writer")
        PROOF_STATE.mkdir(mode=0o700);WRITE_STATE.mkdir(mode=0o700);os.chown(WRITE_STATE,w.pw_uid,w.pw_gid)
        write_control()
        write_new(WRITERFILE,writer_template,0o644);writer_unit=True
        run("/usr/bin/systemd-analyze","verify",str(WRITERFILE),timeout=30)
        run("/usr/bin/systemctl","stop",UNIT);require(socket_clear(),"reader-stop")
        replace_owned(UNITFILE,reader_template,payment_template)
        run("/usr/bin/systemd-analyze","verify",str(UNITFILE),timeout=30)
        run("/usr/bin/systemctl","daemon-reload")
        run("/usr/bin/systemctl","start",WRITER,timeout=80);check_writer(w.pw_uid,w.pw_gid)
        run("/usr/bin/systemctl","start",UNIT,timeout=80);listen_reader()
        probe_tls(True,automatic=True);health()
        print("PASS: live Core role checks, local payment workflow, no approval or broadcast",flush=True)
        replace_owned(VHOST,tls_local,tls_owner);current=tls_owner;reload_nginx()
        wait_page(lambda x:x[0]==403,spoof=peer)
        health();check_writer(w.pw_uid,w.pw_gid)
        print("PRIVATE_OWNER_PAYMENT_PILOT_PASS — no browser password, owner network only, no Bitcoin sent",flush=True)
        print("Open https://"+HOST+"/web/index.html",flush=True)
    except BaseException:
        if canary is not None and canary.exists():canary.unlink()
        if not absent(WRITE_PERMIT):WRITE_PERMIT.unlink()
        if control and PERMIT.exists():PERMIT.unlink()
        for flag,u,file in ((reader_unit,UNIT,UNITFILE),(writer_unit,WRITER,WRITERFILE)):
            if flag:
                run("/usr/bin/systemctl","stop",u,allow=True);file.unlink()
        if reader_unit or writer_unit:run("/usr/bin/systemctl","daemon-reload",allow=True)
        if vhost and linked:
            if cert or CERT.exists() or RENEWAL.exists():
                if current!=http:replace_owned(VHOST,current,http)
            else:
                LINK.unlink();VHOST.unlink()
            reload_nginx()
        elif vhost:VHOST.unlink()
        if control:CONTROL.rmdir()
        if conf:
            for name in ("owner-web-token-digest","nginx-proxy-auth.conf"):
                x=CONF/name
                if x.exists():x.unlink()
            CONF.rmdir()
        # Never remove a writer state or root confirmation record, even after
        # failure. Empty and owned state can be reviewed before a retry.
        if reader_user:run("/usr/sbin/userdel",USER,allow=True)
        if writer_user and absent(WRITE_STATE) and absent(PROOF_STATE):run("/usr/sbin/userdel",WRITEUSER,allow=True)
        if group and absent(WRITE_STATE) and absent(PROOF_STATE):run("/usr/sbin/groupdel",USER,allow=True)
        print("PRIVATE_PILOT_ROLLBACK — any issued certificate and state retained; do not retry any spend",flush=True)
        raise
if __name__=="__main__":
    try:main()
    except Stop as e:raise SystemExit("PRIVATE_OWNER_PAYMENT_PILOT_STOP: "+str(e))
    except (Exception,KeyboardInterrupt):raise SystemExit("PRIVATE_OWNER_PAYMENT_PILOT_STOP — no automatic spend; preserve records")
