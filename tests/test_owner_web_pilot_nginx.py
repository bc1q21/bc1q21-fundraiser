"""Actual disposable TLS proxy: original peer gate, no browser password.
Runs only on loopback high ports, synthetic certificate and upstream.
"""
import http.server
import importlib.util
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import threading
import time
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("pilot",ROOT/"tools/activate-owner-web-pilot.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def free_port():
    with socket.socket() as s:s.bind(("127.0.0.1",0));return s.getsockname()[1]
seen=[]
class Upstream(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        seen.append(self.headers.get("Authorization"))
        self.send_response(200 if seen[-1]=="Basic synthetic-internal-test" else 401)
        self.end_headers();self.wfile.write(b"synthetic only")
    def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(("127.0.0.1",0),Upstream)
threading.Thread(target=server.serve_forever,daemon=True).start()
with tempfile.TemporaryDirectory() as tmp:
    d=Path(tmp);m.CONF=d/"auth";m.CONF.mkdir();m.CERT=d/"cert";m.CERT.mkdir();m.WEBROOT=d/"web";m.WEBROOT.mkdir()
    (m.CONF/"nginx-proxy-auth.conf").write_text('proxy_set_header Authorization "Basic synthetic-internal-test";\n')
    subprocess.run(["openssl","req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj","/CN="+m.HOST,
       "-addext","subjectAltName=DNS:"+m.HOST,"-keyout",str(m.CERT/"privkey.pem"),"-out",str(m.CERT/"fullchain.pem")],
       check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    hport,tport=free_port(),free_port()
    while hport==tport:tport=free_port()
    cfg=d/"nginx.conf";nginx=shutil.which("nginx");assert nginx
    def conf(peer):
        v=m.tls_block(peer).decode().replace("listen 80;","listen 127.0.0.1:"+str(hport)+";").replace("listen 443 ssl;","listen 127.0.0.1:"+str(tport)+" ssl;").replace("127.0.0.1:18767","127.0.0.1:"+str(server.server_port))
        # Force synthetic forwarded-header rewriting to prove original peer is used.
        prefix=f"""pid {d}/nginx.pid;
error_log {d}/nginx-error.log info;
events {{ worker_connections 64; }}
http {{
client_body_temp_path {d}/client-body;
proxy_temp_path {d}/proxy;
fastcgi_temp_path {d}/fastcgi;
uwsgi_temp_path {d}/uwsgi;
scgi_temp_path {d}/scgi;
set_real_ip_from 127.0.0.1;
real_ip_header X-Forwarded-For;
"""
        cfg.write_text(prefix+v+"\n}\n")
    def request(spoof=None):
        args=["curl","-q","-sS","--noproxy","*","--max-time","5","--cacert",str(m.CERT/"fullchain.pem"),"--resolve",f"{m.HOST}:{tport}:127.0.0.1",
              "-H","Host: "+m.HOST,"-H","Authorization: Basic untrusted-browser-input","-o","/dev/null","-w","%{http_code}"]
        if spoof:args.extend(["-H","X-Forwarded-For: "+spoof])
        args.append(f"https://{m.HOST}:{tport}/web/index.html")
        return subprocess.check_output(args,stderr=subprocess.DEVNULL).decode()
    args=[nginx,"-p",str(d)+"/","-c",str(cfg)]
    for peer,expected in [("127.0.0.1","200"),("127.0.0.2","403")]:
        conf(peer)
        subprocess.run(args+["-t"],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        proc=subprocess.Popen(args+["-g","daemon off;"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        try:
            for _ in range(50):
                if proc.poll() is not None:raise RuntimeError("disposable nginx stopped")
                try:
                    with socket.create_connection(("127.0.0.1",tport),timeout=.2):break
                except OSError:time.sleep(.1)
            else:raise RuntimeError("disposable nginx did not start")
            before=len(seen)
            assert request("127.0.0.2")==expected
            if expected=="200":assert seen[before:]==["Basic synthetic-internal-test"]
            else:assert len(seen)==before
        finally:
            proc.terminate();proc.wait(timeout=10)
server.shutdown();server.server_close()
print("PASS: actual disposable nginx TLS, original TCP peer gate and hidden upstream credential")
