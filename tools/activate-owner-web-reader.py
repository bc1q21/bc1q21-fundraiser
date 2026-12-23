#!/usr/bin/env python3
"""Private Fundraiser HTTPS reader activation. No writer, payable QR or Core changes."""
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
MANIFEST_SHA="d6a331852d477a87733f041fb6931448583ebf8072ffe517a98a9c6f73b4f42b"
NODE_SHA="33a44002e9325102d5c6b62ded489d780fa5de598991538bc3c83187718ce48f"
USER="bc1q21-fundraiser-web"
UNIT=USER+"-reader.service"
WRITER=USER+"-writer.service"
UNITFILE=Path("/etc/systemd/system")/UNIT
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
    return (BASE/"release/infrastructure/production-candidate"/(UNIT+".review")).read_bytes()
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
def tls_block():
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
    location / {{
        proxy_pass http://127.0.0.1:18767;
        proxy_http_version 1.1;
        proxy_set_header Host {HOST};
        proxy_set_header Authorization $http_authorization;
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
        require(run("/usr/bin/curl","-qfsS","--max-time","15","-o","/dev/null","-w","%{http_code}",url,timeout=20).stdout==b"200","existing-product-health")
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
def curl_request(path,*,token=None,post=False,origin=ORIGIN,host=None,tls=True,ip="127.0.0.1"):
    # Secrets passed via curl's stdin, never arguments, environment or output.
    url=(ORIGIN if tls else "http://"+HOST)+path
    args=["/usr/bin/curl","-q","-sS","--max-time","15","--proto","=https" if tls else "=http",
          "--resolve",f"{HOST}:{443 if tls else 80}:{ip}","-D","-","-w","\n%{http_code}",url]
    cfg=""
    if token:
        encoded=base64.b64encode(("owner:"+token).encode()).decode()
        cfg+='header = "Authorization: Basic '+encoded+'"\n'
    if post:
        cfg+='request = "POST"\nheader = "Origin: '+origin+'"\nheader = "Sec-Fetch-Site: same-origin"\nheader = "Content-Type: application/json"\ndata = "{}"\n'
    if host:cfg+='header = "Host: '+host+'"\n'
    r=run(*args,"--config","-",input=cfg.encode())
    data,status=r.stdout.rsplit(b"\n",1)
    headers,body=data.split(b"\r\n\r\n",1)
    return int(status),headers.lower(),body
def probe_tls(token):
    for path in ("/web/index.html","/web/fundraiser-logo.png","/api/capabilities"):
        status,h,_=curl_request(path,post=path.startswith("/api"))
        require(status==401 and b"www-authenticate: basic" in h and b"cache-control: no-store" in h,"https-auth-denial")
    status,h,_=curl_request("/web/index.html",token="0"*64)
    require(status==401,"https-wrong-password")
    status,h,body=curl_request("/web/index.html",token=token)
    require(status==200 and b"content-security-policy:" in h and b"cache-control: no-store" in h and b"strict-transport-security:" in h and b"<!doctype html>" in body.lower(),"https-authenticated-page")
    status,h,body=curl_request("/api/capabilities",token=token,post=True)
    require(status==200 and json.loads(body)=={"mode":"owner-mainnet-v1","data":{"network":"mainnet","paymentsEnabled":False}},"https-read-only-capability")
    require(curl_request("/api/capabilities",token=token,post=True,origin="https://example.invalid")[0]==403,"https-origin-denial")
    require(curl_request("/vendor/btc-signer.js",token=token)[0]==404,"https-private-asset-denial")
    require(curl_request("/api/submit-intent",token=token,post=True)[0]==404,"https-writer-denial")
    require(curl_request("/web/index.html",tls=False)[0]==308,"http-redirect")
def main():
    require(os.geteuid()==0 and re.fullmatch(r"[1-9][0-9]*",os.environ.get("SUDO_UID","")) and len(sys.argv)==4 and sys.argv[1]=="--owner-approved-private-reader","explicit-owner-sudo")
    ip=str(ipaddress.IPv4Address(sys.argv[3]));require(ipaddress.ip_address(ip).is_global,"public-ip")
    os.umask(0o077);template=manifest_verify(Path(sys.argv[2]),int(os.environ["SUDO_UID"]))
    print("PASS: exact immutable staged bytes",flush=True)
    health();dns(ip)
    require(socket_clear() and load_state(UNIT)==load_state(WRITER)==b"not-found","private-listener-or-unit-collision")
    account_absent()
    for p in (CONF,CONTROL,UNITFILE,VHOST,LINK,CERT,RENEWAL,Path("/etc/letsencrypt/archive")/HOST,Path("/run")/(USER+"-write-control"),Path("/var/lib")/(USER+"-write"),Path("/var/lib")/(USER+"-reconciled")):
        require(absent(p),"private-namespace-collision")
    for p in (VHOST.parent,LINK.parent,WEBROOT,WEBROOT/".well-known",WEBROOT/".well-known/acme-challenge",UNITFILE.parent):rootdir(p)
    config=run("/usr/sbin/nginx","-T").stdout
    require(b"include /etc/nginx/sites-enabled/*;" in config and HOST.encode() not in config and b"18767" not in config,"nginx-namespace")
    print("PASS: DNS, existing products and isolated namespace",flush=True)
    http=http_block();tls=tls_block();vhost=False;linked=False;group=False;user=False;unit=False;control=False;conf=False;cert=False;current=http
    canary=None
    try:
        write_new(VHOST,http,0o644);vhost=True;LINK.symlink_to(VHOST);linked=True;fsyncdir(LINK.parent)
        reload_nginx()
        marker=secrets.token_hex(24);canary=WEBROOT/".well-known/acme-challenge"/("fundraiser-probe-"+marker)
        write_new(canary,marker.encode(),0o644)
        status,_,body=curl_request("/.well-known/acme-challenge/"+canary.name,tls=False,ip=ip)
        require(status==200 and body==marker.encode(),"acme-webroot-probe")
        canary.unlink();canary=None
        # Existing Certbot account and scheduler only; no nginx plugin or certificate expansion.
        run("/usr/bin/certbot","certonly","--non-interactive","--webroot","-w",str(WEBROOT),"--cert-name",HOST,"-d",HOST,"--keep-until-expiring",timeout=180)
        require((CERT/"fullchain.pem").is_file() and (CERT/"privkey.pem").is_file() and RENEWAL.is_file(),"certificate")
        cert=True
        print("PASS: dedicated Fundraiser certificate",flush=True)
        run("/usr/sbin/groupadd","--system",USER);group=True
        run("/usr/sbin/useradd","--system","--gid",USER,"--no-create-home","--home-dir","/nonexistent","--shell","/usr/sbin/nologin","--password","!","--no-log-init",USER);user=True
        p=pwd.getpwnam(USER);g=grp.getgrnam(USER)
        require(p.pw_uid>0 and p.pw_gid==g.gr_gid and p.pw_shell=="/usr/sbin/nologin" and p.pw_dir=="/nonexistent" and not g.gr_mem,"reader-identity")
        CONF.mkdir(mode=0o700);conf=True
        token=secrets.token_hex(32)
        write_new(CONF/"owner-web-token-digest",(hashlib.sha256(token.encode()).hexdigest()+"\n").encode(),0o600)
        CONTROL.mkdir(mode=0o755);CONTROL.chmod(0o755);control=True
        write_new(PERMIT,b"",0o444)
        write_new(UNITFILE,template,0o644);unit=True
        run("/usr/bin/systemd-analyze","verify",str(UNITFILE),timeout=30)
        run("/usr/bin/systemctl","daemon-reload")
        run("/usr/bin/systemctl","start",UNIT,timeout=80)
        for _ in range(30):
            listen=run("/usr/bin/ss","-H","-ltnp","sport = :18767").stdout.strip()
            if listen:break
            time.sleep(1)
        pid=run("/usr/bin/systemctl","show","--property=MainPID","--value",UNIT).stdout.strip()
        require(re.fullmatch(rb"[1-9]\d*",pid) and len(listen.splitlines())==1 and b"127.0.0.1:18767" in listen and b"pid="+pid+b"," in listen,"reader-loopback")
        require(run("/usr/bin/systemctl","is-active",UNIT).stdout.strip()==b"active" and load_state(WRITER)==b"not-found","reader-only")
        replace_owned(VHOST,http,tls);current=tls;reload_nginx()
        probe_tls(token);health()
        print("PRIVATE_OWNER_HTTPS_READER_PASS — HTTPS, owner auth, read-only, Retail and Professional healthy; no writer or spend",flush=True)
        # Display once only. The password never becomes a server-side plaintext file.
        print("\nKEEP THIS PRIVATE — DO NOT COPY THE NEXT LINE INTO CHAT.",flush=True)
        print("Temporary owner password: "+token,flush=True)
        print("Username: owner. Open https://"+HOST+"/web/index.html",flush=True)
    except BaseException:
        # Retire only the reader and its new route; retain a successfully issued
        # certificate and challenge-only HTTP vhost so renewal is not disturbed.
        if canary is not None and canary.exists():canary.unlink()
        if control and PERMIT.exists():PERMIT.unlink()
        if unit:
            run("/usr/bin/systemctl","stop",UNIT,allow=True)
            UNITFILE.unlink();run("/usr/bin/systemctl","daemon-reload",allow=True)
        if vhost and linked:
            if cert or CERT.exists() or RENEWAL.exists():
                if current!=http:replace_owned(VHOST,current,http)
            else:
                LINK.unlink();VHOST.unlink();linked=False;vhost=False
            reload_nginx()
        elif vhost:VHOST.unlink()
        if control:CONTROL.rmdir()
        if conf:
            x=CONF/"owner-web-token-digest"
            if x.exists():x.unlink()
            CONF.rmdir()
        if user:run("/usr/sbin/userdel",USER,allow=True)
        if group:run("/usr/sbin/groupdel",USER,allow=True)
        print("PRIVATE_READER_ROLLBACK — any issued certificate retained; no writer or spend",flush=True)
        raise
if __name__=="__main__":
    try:main()
    except Stop as e:raise SystemExit("PRIVATE_OWNER_HTTPS_READER_STOP: "+str(e))
    except (Exception,KeyboardInterrupt):raise SystemExit("PRIVATE_OWNER_HTTPS_READER_STOP — no writer or spend")
