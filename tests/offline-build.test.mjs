import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash,webcrypto} from 'node:crypto';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
const builder=fileURLToPath(new URL('../tools/build-offline-recovery.mjs',import.meta.url));
test('standalone offline file is reproducible, contains pinned CSP and no external script or network access',()=>{
  const dir=mkdtempSync(join(tmpdir(),'fundraiser-offline-'));
  try{
    const a=join(dir,'a.html'),b=join(dir,'b.html');
    for(const path of [a,b])execFileSync(process.execPath,[builder,path]);
    const html=readFileSync(a,'utf8');
    assert.equal(html,readFileSync(b,'utf8'));
    assert.ok(html.includes("connect-src 'none'"));
    assert.ok(!/<script[^>]*\bsrc\s*=/i.test(html));
    const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
    const digest=createHash('sha256').update(script).digest('base64');
    assert.ok(html.includes("script-src 'sha256-"+digest+"'"));
    new vm.Script(script); // syntax-check the complete embedded file
    assert.throws(()=>execFileSync(process.execPath,[builder,a],{stdio:'ignore'})); // no overwrite
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('standalone bundle executes reconstruction and signed release in isolated JS context',()=>{
  const dir=mkdtempSync(join(tmpdir(),'fundraiser-offline-smoke-'));
  try{
    const p=join(dir,'smoke.html');
    execFileSync(process.execPath,[builder,p,'--smoke']);
    const html=readFileSync(p,'utf8'),script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
    const status={textContent:'PENDING'};
    const ctx=vm.createContext({crypto:webcrypto,TextEncoder,TextDecoder,
      document:{getElementById:()=>status}});
    ctx.window=ctx;vm.runInContext(script,ctx,{timeout:20000});
    assert.match(status.textContent,/^PASS: standalone offline recovery bundle/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
