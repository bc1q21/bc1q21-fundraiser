import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {renderOwnerClaimCard} from '../web/owner-web-materials.mjs';
import {ownerClaimLink} from '../src/owner-web-policy.mjs';
import {rasterPDF} from '../web/materials.mjs';

const brand={naturalWidth:375,naturalHeight:211};
const date='2044-12-30',address='3'+'1'.repeat(33);
const link=ownerClaimLink({network:'mainnet',date,address});
function recordingCanvas(){
  const calls=[],stack=[];
  const ctx={font:'400 24px system-ui',fillStyle:'',textAlign:'start',textBaseline:'top',
    measureText(t){return {width:[...t].length*Number(this.font.match(/(\d+)px/)[1])*.57};},
    fillText(t,x,y){const w=this.measureText(t).width,h=Number(this.font.match(/(\d+)px/)[1]);calls.push({text:t,x:this.textAlign==='center'?x-w/2:x,y,w,h});},
    fillRect(x,y,w,h){calls.push({rect:true,x,y,w,h,fill:this.fillStyle});},
    drawImage(image,x,y,w,h){calls.push({image,x,y,w,h});},
    save(){stack.push({font:this.font,textAlign:this.textAlign,textBaseline:this.textBaseline,fillStyle:this.fillStyle});},
    restore(){Object.assign(this,stack.pop());}
  };
  return {canvas:{getContext:()=>ctx},calls};
}
function withQR(fn){
  const saved=[globalThis.document,globalThis.QRCode];
  globalThis.document={createElement:()=>({replaceChildren(){}})};
  globalThis.QRCode=class{
    static CorrectLevel={M:0};
    constructor(_holder,{text}){assert.equal(text,link);this._oQRCode={getModuleCount:()=>45,isDark:(r,c)=>(r+c)%2===0};}
    clear(){}
  };
  try{return fn();}finally{[globalThis.document,globalThis.QRCode]=saved;}
}
test('public claim card includes campaign identity, fitted photos, private blank fields, exact claim data and Letter PDF links',async()=>{
  const landscape={width:1600,height:1200},portrait={width:1200,height:1600},square={width:1000,height:1000};
  const cases=[[],[landscape],[portrait],[landscape,landscape],[portrait,portrait],[landscape,portrait],[square,portrait]];
  for(const photos of cases)for(const [title,beneficiary] of [['Synthetic campaign','Synthetic beneficiary'],['W'.repeat(80),'W'.repeat(80)],['A long synthetic title with details '.repeat(3).slice(0,80),'Long synthetic beneficiary with several names '.repeat(2).slice(0,80)]]){
    const {canvas,calls}=recordingCanvas();
    // Sentinel text is never a renderer input; extra campaign properties do
    // not leak into card, PDF annotations or any other printed information.
    const links=withQR(()=>renderOwnerClaimCard(canvas,link,brand,{publicMode:true,campaign:{title,beneficiary,date,words:'DO_NOT_RENDER_PRIVATE_DATA'},photos}));
    assert.equal(canvas.width,1240);assert.equal(canvas.height,1605);
    const text=calls.filter(c=>c.text!==undefined),all=text.map(c=>c.text).join(' ');
    assert.ok(all.replace(/\s/gu,'').includes(title.replace(/\s/gu,'')));
    assert.ok(all.replace(/\s/gu,'').includes(beneficiary.replace(/\s/gu,'')));
    assert.ok(all.includes(date+' · 00:00 UTC'));assert.ok(all.includes(address));
    assert.ok(all.replace(/\s/gu,'').includes(link));assert.ok(!all.includes('DO_NOT_RENDER_PRIVATE_DATA'));
    assert.ok(all.includes('write the original words in order by hand'));
    assert.ok(all.includes('never photograph, upload or send it digitally'));
    assert.ok(all.includes("m/84'/0'/0'/1/0"));assert.ok(all.includes('Bitcoin mainnet'));
    assert.deepEqual(text.filter(c=>/^\d+\.$/.test(c.text)).map(c=>c.text),Array.from({length:12},(_,i)=>String(i+1)+'.'));
    assert.equal(calls.filter(c=>c.rect&&c.fill==='#718591').length,12);
    const imgs=calls.filter(c=>c.image&&c.image!==brand);
    assert.equal(imgs.length,photos.length);
    imgs.forEach((p,i)=>assert.ok(Math.abs(p.w/p.h-photos[i].width/photos[i].height)<.02));
    for(const call of calls)assert.ok(call.x>=0&&call.y>=0&&call.x+call.w<=canvas.width+1&&call.y+call.h<=canvas.height+1,JSON.stringify(call));
    assert.equal(links.length,2);assert.ok(links.every(l=>l.url===link));
    const pdf=await rasterPDF(Uint8Array.of(255,216,255,217),canvas.width,canvas.height,links).text();
    assert.ok(pdf.includes('/MediaBox [0 0 612 792]'));assert.equal((pdf.match(/\/Subtype \/Link/g)||[]).length,2);
    assert.equal(pdf.split(Buffer.from(link).toString('hex')).length-1,2);
  }
});
test('claim card fails closed for missing or mismatched identity, >2 photos and malformed claim URL; private pilot behavior unchanged',()=>{
  const {canvas,calls}=recordingCanvas(),campaign={title:'Synthetic campaign',beneficiary:'Synthetic beneficiary',date};
  for(const opts of [{publicMode:true},{publicMode:true,campaign:{...campaign,date:'2044-12-31'}},{publicMode:true,campaign,photos:[{width:1,height:1},{width:1,height:1},{width:1,height:1}]}])
    assert.throws(()=>withQR(()=>renderOwnerClaimCard(canvas,link,brand,opts)));
  assert.throws(()=>renderOwnerClaimCard(canvas,'https://example.invalid/',brand,{publicMode:true,campaign}));
  withQR(()=>renderOwnerClaimCard(canvas,link,brand));
  assert.ok(calls.some(c=>c.text==='PRIVATE OWNER PILOT — OWNER ACCESS REQUIRED'));
  assert.ok(calls.some(c=>c.text==='Never write those words on this card.'));
});
test('public handoff tells organizer to use handwriting only, preserves separate secure delivery and does not change funding or secret flow',()=>{
  const html=readFileSync(new URL('../web/public-fundraiser.html',import.meta.url),'utf8');
  const ui=readFileSync(new URL('../web/owner-web-payment-ui.mjs',import.meta.url),'utf8');
  assert.match(html,/The downloaded card never contains the words/);
  assert.match(html,/provide the 12 secret recovery words securely and separately/);
  assert.match(html,/on the printed private claim card/);
  assert.match(ui,/renderOwnerClaimCard\(\$\('claimCard'\),link,brand,\{publicMode,campaign:c,photos\}\)/);
  assert.doesNotMatch(ui,/renderOwnerClaimCard\([^;\n]*created\.recovery/);
});

test('public and private owner entry scripts retain exact SRI pins and claim card code has no secret persistence or network access',()=>{
  const sha=route=>createHash('sha384').update(readFileSync(new URL('../'+route,import.meta.url))).digest('base64');
  for(const file of ['public-fundraiser.html','owner-web-payment.html']){
    const html=readFileSync(new URL('../web/'+file,import.meta.url),'utf8');
    for(const [route,path] of [['./owner-web-payment-ui.mjs','web/owner-web-payment-ui.mjs'],['./fundraiser.css','web/fundraiser.css'],['../vendor/qrcode.min.js','vendor/qrcode.min.js']])
      assert.ok(html.includes('"'+route+'" integrity="sha384-'+sha(path)+'" crossorigin="anonymous"'));
  }
  const source=readFileSync(new URL('../web/owner-web-materials.mjs',import.meta.url),'utf8');
  assert.doesNotMatch(source,/\b(?:fetch|XMLHttpRequest|localStorage|sessionStorage|indexedDB|sendBeacon|clipboard)\b/);
});
