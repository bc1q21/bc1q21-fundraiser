// Local Unix socket only: root/locked service account access, no web origin,
// no public HTTP listener, proxy, static files, arbitrary RPC or request logs.
import {createServer} from 'node:http';
import {lstatSync} from 'node:fs';
import {join} from 'node:path';
import {validatePublicRequest} from './public-request.mjs';
const CONTROL='/run/bc1q21-fundraiser-private-control';
export const SOCKET_DIRECTORY='/run/bc1q21-fundraiser-private';
export const SOCKET=SOCKET_DIRECTORY+'/owner.sock';
const READ=new Set(['tip','funding-window','release-window','receipt']);
const WRITE=new Set(['preflight','broadcast']);
const MAX=201000;
const fail=()=>{throw Error('Private service unavailable');};
function rootDir(stat){return stat.isDirectory()&&stat.uid===0&&stat.gid===0&&(stat.mode&0o7777)===0o755;}
function rootPermit(stat){return stat.isFile()&&stat.uid===0&&stat.gid===0&&stat.nlink===1&&stat.size===0&&(stat.mode&0o7777)===0o444;}
export function privateControl(directory=CONTROL,inspect=lstatSync){
  // Production uses the fixed default path and actual metadata. Missing,
  // linked, wrong owner/mode, or unexpected filesystem errors stop work.
  function permit(name){try{return rootDir(inspect(directory))&&rootPermit(inspect(join(directory,name)));}catch{return false;}}
  // Once an armed permission is observed revoked, latch it closed for
  // this process. Restoring a file cannot revive an old preflight ticket.
  // Owner must stop/restart, even if a removal was too brief to observe.
  function latch(name){
    let armed=false,revoked=false;
    return ()=>{if(revoked)return false;const ok=permit(name);if(armed&&!ok)revoked=true;if(ok)armed=true;return ok&&!revoked;};
  }
  const enabled=latch('permit-read'),write=latch('permit-write'),writesEnabled=()=>enabled()&&write();
  return Object.freeze({enabled,writesEnabled});
}
export function privateSocketDirectorySafe(directory=SOCKET_DIRECTORY){
  try{
    const st=lstatSync(directory),uid=process.getuid?.();
    return !!uid&&st.isDirectory()&&st.uid===uid&&st.gid===process.getgid()&&(st.mode&0o7777)===0o700;
  }catch{return false;}
}
function send(res,status,body){
  if(res.destroyed||res.writableEnded)return;
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff','Connection':'close'});
  res.end(JSON.stringify(body));
}
const rejected={error:'Private request rejected'};
const unavailable={error:'Private service unavailable'};
export function createOwnerSocketServer({candidate,control,pilot=false}={}){
  if(typeof candidate?.execute!=='function'||typeof control?.enabled!=='function'||
     typeof control?.writesEnabled!=='function'||typeof pilot!=='boolean')fail();
  let busy=false;
  const server=createServer({maxHeaderSize:4096,headersTimeout:5000,requestTimeout:5000,keepAliveTimeout:1000},async(req,res)=>{
    let acquired=false;
    try{
      const op=(req.url||'').slice(1),write=WRITE.has(op);
      if(req.method!=='POST'||req.url!=='/'+op||(!READ.has(op)&&!(pilot&&write))||
        req.headers.host!=='localhost'||req.headers['content-type']!=='application/json'||
        req.headers.origin!==undefined||req.headers['transfer-encoding']!==undefined||
        !/^[1-9][0-9]{0,5}$/.test(req.headers['content-length']||'')||
        Number(req.headers['content-length'])>MAX)return send(res,400,rejected);
      if(!control.enabled()||(write&&!control.writesEnabled()))return send(res,503,unavailable);
      if(busy)return send(res,429,unavailable);
      busy=true;acquired=true;
      const chunks=[];let bytes=0;
      const timer=setTimeout(()=>req.destroy(),5000);
      try{
        for await(const c of req){bytes+=c.length;if(bytes>MAX)fail();chunks.push(c);}
      }finally{clearTimeout(timer);}
      if(bytes!==Number(req.headers['content-length']))fail();
      let body;
      try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));validatePublicRequest(op,body);}
      catch{return send(res,400,rejected);}
      if(!control.enabled()||(write&&!control.writesEnabled()))return send(res,503,unavailable);
      const result=await candidate.execute(op,body);
      if(!result||!Number.isInteger(result.status)||result.status<200||result.status>599)fail();
      return send(res,result.status,result.body);
    }catch{return send(res,503,unavailable);}
    finally{if(acquired)busy=false;}
  });
  server.maxConnections=4;server.maxRequestsPerSocket=1;
  server.on('clientError',(_e,socket)=>socket.destroy());
  // No 100 Continue, CONNECT, upgrade or protocol tunnel.
  server.on('checkContinue',(req,res)=>send(res,400,rejected));
  server.on('checkExpectation',(req,res)=>send(res,400,rejected));
  server.on('connect',(_req,socket)=>socket.destroy());
  server.on('upgrade',(_req,socket)=>socket.destroy());
  return server;
}
