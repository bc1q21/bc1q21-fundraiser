import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import http from 'node:http';
import {privateControl,createOwnerSocketServer} from '../server/private-pilot-transport.mjs';
test('positive owner permits only, strict root identity and safe metadata',()=>{
  const set=new Map(),dir='/synthetic';
  set.set(dir,{isDirectory:()=>true,uid:0,gid:0,mode:0o40755});
  const marker={isFile:()=>true,uid:0,gid:0,nlink:1,size:0,mode:0o100444};
  const gate=privateControl(dir,p=>{if(!set.has(p))throw Error('missing');return set.get(p);});
  assert.equal(gate.enabled(),false);
  set.set(dir+'/permit-read',marker);assert.equal(gate.enabled(),true);assert.equal(gate.writesEnabled(),false);
  set.set(dir+'/permit-write',marker);assert.equal(gate.writesEnabled(),true);
  for(const change of [{uid:42},{gid:42},{nlink:2},{size:1},{mode:0o100664},{isFile:()=>false}]){
    set.set(dir+'/permit-write',{...marker,...change});assert.equal(gate.writesEnabled(),false);
  }
  set.set(dir+'/permit-write',marker);assert.equal(gate.writesEnabled(),false);
  set.delete(dir+'/permit-read');assert.equal(gate.writesEnabled(),false);
  set.set(dir+'/permit-read',marker);set.set(dir,{isDirectory:()=>true,uid:0,gid:0,mode:0o40775});
  assert.equal(gate.enabled(),false);
});
async function fixture(t,pilot){
  const dir=await mkdtemp(join(tmpdir(),'owner-socket-')),path=join(dir,'owner.sock');
  let enabled=true,write=true,hold,entered,release;
  const calls=[];
  const server=createOwnerSocketServer({pilot,control:{enabled:()=>enabled,writesEnabled:()=>write},
    candidate:{async execute(op,body){calls.push([op,body]);if(hold){entered();await hold;}return {status:200,body:{ok:true}};}}});
  // This workspace can deny Unix socket creation; exercise HTTP parsing
  // over disposable loopback in that case. CI separately tests the real
  // systemd launcher and Unix permissions with no network access.
  let connect={socketPath:path};
  try{await new Promise((r,reject)=>{server.once('error',reject);server.listen(path,()=>{server.removeListener('error',reject);r();});});}
  catch(e){
    if(e.code!=='EPERM'&&e.code!=='EACCES')throw e;
    await new Promise((r,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>{server.removeListener('error',reject);r();});});
    connect={hostname:'127.0.0.1',port:server.address().port};
  }
  t.after(async()=>{await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});});
  const request=(op,data={},options={})=>new Promise((resolve,reject)=>{
    const raw=JSON.stringify(data);
    const req=http.request({...connect,path:op,method:'POST',headers:{Host:'localhost','Content-Type':'application/json',
      'Content-Length':Buffer.byteLength(raw),...options.headers},...options.extra},res=>{
      let body='';res.on('error',reject);res.on('data',c=>body+=c);res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(body)}));
    });req.setTimeout(5000,()=>req.destroy(Error('test request timeout')));req.on('error',reject);req.end(raw);
  });
  return {request,calls,server,disable:()=>enabled=false,writeStop:()=>write=false,hold:()=>{
    hold=new Promise(r=>release=r);const waiting=new Promise(r=>entered=r);return {waiting,release};}};
}
const tx={hex:'abcd',txid:'aa'.repeat(32),feeSats:200};
test('read-only owner socket rejects writes, public paths, malformed schemas, browser origin and oversized requests',async t=>{
  const f=await fixture(t,false),r=f.request;
  assert.ok(typeof f.server.address()==='string'||f.server.address().address==='127.0.0.1');
  assert.equal((await r('/tip')).status,200);
  for(const [op,body,options] of [['/preflight',tx],['/sendrawtransaction',tx],['/tip?x=1',{}],['/tip',{words:'secret'}],
    ['/tip',{}, {headers:{Origin:'https://example.com'}}],['/tip',{}, {headers:{Host:'evil.example'}}],['/tip',{x:'a'.repeat(201000)}]]){
    assert.equal((await r(op,body,options)).status,400);
  }
  assert.equal(f.calls.length,1);
  f.disable();assert.equal((await r('/tip')).status,503);
});
test('pilot socket shares one active slot, exact requests, missing write permit stops only writes',async t=>{
  const f=await fixture(t,true),r=f.request;
  assert.equal((await r('/preflight',tx)).status,200);
  assert.equal((await r('/broadcast',{...tx,approved:true})).status,200);
  const h=f.hold(),pending=r('/tip');await h.waiting;
  assert.equal((await r('/preflight',tx)).status,429);
  h.release();assert.equal((await pending).status,200);
  f.writeStop();assert.equal((await r('/broadcast',{...tx,approved:true})).status,503);
  assert.equal((await r('/tip')).status,200);
  assert.equal(f.calls.length,4);
});
