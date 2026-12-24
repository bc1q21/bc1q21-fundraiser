// Local IPC only. The read gateway never imports a live Core writer.
import {createServer,request} from 'node:http';
import {lstatSync} from 'node:fs';
import {PUBLIC_LIMITS} from '../src/owner-web-policy.mjs';
const fail=()=>{throw Error('Private writer IPC unavailable');};
export const WEB_WRITER_DIR='/run/bc1q21-fundraiser-web-writer';
export const WEB_WRITER_SOCKET=WEB_WRITER_DIR+'/writer.sock';
const maxRequest=publicMode=>publicMode?PUBLIC_LIMITS.requestBytesMax:22000;
export function createOwnerWriterSocket(service,{automatic=false,publicMode=false}={}){
  if(typeof service?.execute!=='function'||typeof service?.ready!=='function')fail();
  let busy=false;
  const MAX=maxRequest(publicMode);
  const server=createServer({headersTimeout:5000,requestTimeout:5000,maxHeaderSize:4096},async(req,res)=>{
    const send=(status,body)=>{if(!res.destroyed&&!res.writableEnded){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','Connection':'close'});res.end(JSON.stringify(body));}};
    const op=req.url?.slice(1);
    if(req.headers.host!=='localhost'||req.headers.origin!==undefined||req.headers['transfer-encoding']!==undefined||
      req.method!=='POST'||!['ready','review-intent','submit-intent'].includes(op)||req.headers['content-type']!=='application/json'||
      !/^\d{1,5}$/.test(req.headers['content-length']||'')||+req.headers['content-length']>MAX)return send(400,{error:'Rejected'});
    if(busy)return send(429,{error:'Busy'});busy=true;
    try{
      const chunks=[];let n=0;const timer=setTimeout(()=>req.destroy(),5000);
      try{for await(const c of req){n+=c.length;if(n>MAX){req.destroy();return;}chunks.push(c);}}finally{clearTimeout(timer);}
      if(n!==+req.headers['content-length'])fail();
      const body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,n)));
      if(op==='ready'){
        if(Object.getPrototypeOf(body)!==Object.prototype||Object.keys(body).length)fail();
        return send(200,{network:'mainnet',ready:service.ready(),...(automatic?{automaticPayments:true}:{}),...(publicMode?{publicPayments:true}:{})});
      }
      const r=await service.execute(op,body);send(r.status,r.body);
    }catch{send(503,{error:'Unavailable'});}finally{busy=false;}
  });
  server.maxConnections=2;server.maxRequestsPerSocket=1;
  server.on('clientError',(_e,s)=>s.destroy());server.on('connect',(_r,s)=>s.destroy());server.on('upgrade',(_r,s)=>s.destroy());
  server.on('checkContinue',(_r,res)=>{res.writeHead(400);res.end();});
  return server;
}
export function ownerWriterClient({automatic=false,publicMode=false}={}){
  const MAX=maxRequest(publicMode);
  async function call(op,body){
    const d=lstatSync(WEB_WRITER_DIR),s=lstatSync(WEB_WRITER_SOCKET);
    if(!d.isDirectory()||(d.mode&0o7777)!==0o750||d.uid===0||!s.isSocket()||(s.mode&0o7777)!==0o660||s.uid!==d.uid||s.gid!==d.gid||s.gid!==process.getgid())fail();
    const json=JSON.stringify(body);
    if(Buffer.byteLength(json)>MAX)fail();
    return new Promise((resolve,reject)=>{
      const r=request({socketPath:WEB_WRITER_SOCKET,path:'/'+op,method:'POST',headers:{Host:'localhost','Content-Type':'application/json','Content-Length':Buffer.byteLength(json)}},res=>{
        const parts=[];let n=0;
        res.on('data',c=>{n+=c.length;if(n>8192)r.destroy(Error('IPC response too large'));else parts.push(c);});
        res.on('error',reject);res.on('end',()=>{try{resolve({status:res.statusCode,body:JSON.parse(Buffer.concat(parts,n).toString('utf8'))});}catch{reject(Error('IPC unavailable'));}});
      });
      const timer=setTimeout(()=>r.destroy(Error('IPC timeout')),45000);r.on('close',()=>clearTimeout(timer));r.on('error',reject);r.end(json);
    });
  }
  return Object.freeze({async ready(){try{const r=await call('ready',{});return r.status===200&&r.body?.network==='mainnet'&&r.body.ready===true&&(r.body.automaticPayments===true)===automatic&&(r.body.publicPayments===true)===publicMode;}catch{return false;}},
    execute(op,body){if(!['review-intent','submit-intent'].includes(op))fail();return call(op,body);}});
}
