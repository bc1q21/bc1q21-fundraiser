import test from 'node:test';
import assert from 'node:assert/strict';
import {campaignData,publicMaterial,shareText,safeLink,rasterPDF,renderPoster,satsNumber,parsePreviewClaimLink,previewClaimLink,renderPreviewClaimCard} from '../web/materials.mjs';
globalThis.window=globalThis;
const {createContract,reviewInitialFunding,signReviewedInitialFunding,fundingAddress}=await import('../src/contract-engine.mjs');
const {checkPrivatePackage,verifySavedPackage,privateCard,verifyFundingReceipt,testFeeAddress,recoverPaper}=await import('../web/workflow.mjs');
const raw={title:'A synthetic campaign',story:'Test story',beneficiary:'Test beneficiary',date:'2030-01-01',target:'100000',beneficiaryLink:'https://example.com/beneficiary',reference1:'https://example.org/reference'};
const c=campaignData(raw);
const {contract,recovery}=createContract({date:c.date,network:'regtest',medianTimePast:1800000000,nowMs:1800000000000});
test('campaign fields and disclosure; amount-free QR, correct matching mainnet tracking format, clearly marked regtest tracking',()=>{
  const m=publicMaterial(c,contract);
  assert.equal(m.funding,'bitcoin:'+contract.address);assert.equal(m.tracking,'https://example.invalid/regtest/address/'+contract.address);
  const main=createContract({date:c.date,network:'mainnet',medianTimePast:1800000000,nowMs:1800000000000}).contract;
  assert.equal(publicMaterial(c,main).tracking,'https://mempool.space/address/'+main.address);
  assert.ok(shareText(m).includes('DO NOT DONATE REAL BITCOIN'));assert.ok(!shareText(m).includes(recovery.words));
  assert.ok(!JSON.stringify(m).includes('redeemScript'));assert.ok(!JSON.stringify(m).includes('words'));
  assert.throws(()=>campaignData({...raw,title:''}));assert.throws(()=>campaignData({...raw,story:'a'.repeat(601)}));assert.throws(()=>campaignData({...raw,target:'1.5'}));assert.throws(()=>publicMaterial(c,{...contract,date:'2031-01-01'}));
});
test('unsafe links and invisible direction override rejected; literal hostile markup stays text',()=>{
  for(const url of ['javascript:alert(1)','data:text/html,x','http://example.com','https://user:password@example.com','https://localhost','https://example.com/\u202e'])assert.throws(()=>safeLink(url));
  assert.equal(safeLink('@Example_1'),'https://x.com/Example_1');assert.throws(()=>safeLink('@bad/handle'));
  assert.equal(campaignData({...raw,story:'<script>alert(1)</script>'}).story,'<script>alert(1)</script>');
});
test('private package verified by exact corresponding contract; private card separate and mainnet prohibited',()=>{
  assert.equal(checkPrivatePackage(recovery).address,contract.address);
  assert.equal(verifySavedPackage(JSON.parse(JSON.stringify(recovery)),recovery).address,contract.address);
  assert.ok(privateCard(recovery).includes(recovery.words));assert.ok(privateCard(recovery).includes('Temporary funding address: '+fundingAddress(recovery)));assert.ok(privateCard(recovery).includes('not time-locked'));assert.throws(()=>verifySavedPackage({...recovery,date:'2031-01-01'},recovery));
  assert.throws(()=>checkPrivatePackage({...recovery,network:'mainnet'}));
});
test('initial public export gate checks exact transaction, contract output, service fee and confirmation',()=>{
  const b=globalThis.btcSigner,net={...b.TEST_NETWORK,bech32:'bcrt'};
  const funding=fundingAddress(recovery),feeAddress=testFeeAddress();
  const tx=new b.Transaction();tx.addInput({txid:new Uint8Array(32).fill(5),index:0});tx.addOutput({script:b.OutScript.encode(b.Address(net).decode(funding)),amount:30000n});
  const snapshot={network:'regtest',fresh:true,complete:true,tip:{hash:'11'.repeat(32),medianTimePast:contract.locktime-86400},utxos:[{txid:tx.id,vout:0,value:30000,confirmed:true,unspent:true,rawHex:tx.hex}]};
  const approvedReview=reviewInitialFunding({recovery,snapshot,feeAddress,contributionSats:10000,feeRate:2,maxTotalFeeSats:5000});
  const signed=signReviewedInitialFunding({recovery,snapshot,approvedReview,configuredFeeAddress:feeAddress});
  const receipt={...snapshot,utxos:[{txid:signed.txid,vout:0,value:10000,confirmed:true,confirmations:1,unspent:true,rawHex:signed.hex}]};
  const args={contract,signed,snapshot:receipt,contribution:10000,feeAddress};
  assert.equal(verifyFundingReceipt(args).setupFeeSats,1000);
  for(const row of [{...receipt.utxos[0],confirmations:0},{...receipt.utxos[0],value:9999},{...receipt.utxos[0],unspent:false},{...receipt.utxos[0],rawHex:tx.hex}])assert.throws(()=>verifyFundingReceipt({...args,snapshot:{...receipt,utxos:[row]}}));
  assert.throws(()=>verifyFundingReceipt({...args,feeAddress:funding}));
  assert.throws(()=>verifyFundingReceipt({...args,snapshot:{...receipt,network:'mainnet'}}));
});
test('PDF binary container and hex-encoded clickable URI annotation',async()=>{
  const jpeg=Uint8Array.of(255,216,255,217),url='https://example.com/a?x=(test)';
  const pdf=rasterPDF(jpeg,100,100,[{url,x:10,y:10,w:20,h:20}]);const s=await pdf.text();
  assert.ok(s.startsWith('%PDF-1.4'));assert.ok(s.includes('/Subtype /Link'));assert.ok(s.includes(Buffer.from(url).toString('hex')));assert.ok(!s.includes(url));
  const start=Number(s.match(/startxref\n(\d+)/)[1]);const bytes=new Uint8Array(await pdf.arrayBuffer());assert.equal(new TextDecoder().decode(bytes.slice(start,start+4)),'xref');
  assert.throws(()=>rasterPDF(jpeg,100,100,[{url:'javascript:alert(1)',x:10,y:10,w:20,h:20}]));
});

test('paper backup restores exact original address; wrong date or address fails closed',()=>{
  const restored=recoverPaper({words:' '+recovery.words.replaceAll(' ','  ')+' ',date:recovery.date,address:recovery.address});
  assert.deepEqual(restored,recovery);
  assert.throws(()=>recoverPaper({words:recovery.words,date:'2031-01-01',address:recovery.address}));
  assert.throws(()=>recoverPaper({words:recovery.words,date:recovery.date,address:'2WrongAddress'}));
});

// Assert alignment against the actual QR/link rectangles with a recording
// canvas; the real browser suite also independently decodes both exports.
test('Equal QR panels, aligned labels, Letter canvas, prominent marketing and clickable bounds',()=>{
  const calls=[],stack=[];
  const ctx={textAlign:'start',font:'',textBaseline:'alphabetic',
    measureText:text=>({width:text.length*14}),fillRect(x,y,w,h){calls.push({rect:true,x,y,w,h,fill:this.fillStyle});},drawImage(image,x,y,w,h){calls.push({image,x,y,w,h});},
    fillText(text,x,y){calls.push({text,x,y,align:this.textAlign,font:this.font});},
    save(){stack.push({textAlign:this.textAlign,font:this.font,textBaseline:this.textBaseline,fillStyle:this.fillStyle});},
    restore(){Object.assign(this,stack.pop());}
  };
  const canvas={getContext:()=>ctx};
  const oldDoc=globalThis.document,oldQR=globalThis.QRCode;
  globalThis.document={createElement:()=>({replaceChildren(){}})};
  globalThis.QRCode=class{
    static CorrectLevel={M:0};
    constructor(){this._oQRCode={getModuleCount:()=>21,isDark:()=>false};}
    clear(){}
  };
  try{
    const m=publicMaterial(c,contract),brand={naturalWidth:375,naturalHeight:211},links=renderPoster(canvas,m,null,brand);
    const footer=links.at(-1);
    assert.equal(footer.url,"https://bc1q21.com");
    const logo=calls.find(x=>x.image===brand);assert.ok(logo&&logo.w>200&&Math.abs(logo.w/logo.h-375/211)<.02);
    for(const label of ['Inspired to make a difference?','Start your own','Bitcoin fundraiser!']){
      const item=calls.find(x=>x.text===label);assert.equal(item.align,'right');assert.equal(item.x,canvas.width-logo.x);
    }
    assert.ok(!calls.find(x=>x.text==="bc1q21.com"));
    assert.ok(calls.find(x=>x.text===m.title).y<footer.y);
    const storyBox=calls.find(x=>x.rect&&x.fill==='#f0f5f6'),heading=calls.find(x=>x.text==='The story'),story=calls.find(x=>x.text===m.story);
    assert.ok(storyBox&&heading&&story&&heading.y<story.y);
    assert.equal(heading.x,story.x);assert.ok(story.x>storyBox.x&&story.y<storyBox.y+storyBox.h);
    assert.match(heading.font,/^800 /);assert.match(story.font,/^600 /);
    assert.ok(calls.find(x=>x.text?.startsWith('Release:')).y>storyBox.y+storyBox.h);
    assert.equal(canvas.height,Math.round(1240*11/8.5));
    assert.throws(()=>renderPoster(canvas,m,null,null),/branding image/);
    for(const [i,label] of ['Donate Bitcoin','Track Donations'].entries()){
      const r=links[i],t=calls.find(x=>x.text===label);
      assert.equal(t.align,'center');assert.equal(t.x,r.x+r.w/2);
      assert.ok(t.y>r.y+r.w);
    }
    const a=links[0],b=links[1];assert.equal(a.w,b.w);assert.equal(a.y,b.y);
    const qrs=calls.filter(x=>x.rect&&x.fill==='#fff'&&x.w===a.w&&x.h===a.w);
    assert.equal(qrs.length,2);
    assert.equal(calls.find(x=>x.text==='Donate Bitcoin').y,calls.find(x=>x.text==='Track Donations').y);
    assert.ok(!calls.some(x=>x.text?.startsWith('Tracking:')));
    assert.equal(calls.find(x=>x.text?.startsWith('Funding address:')).align,'start');
    assert.equal(a.x+b.x+a.w,1240);
    assert.equal(stack.length,0);
  }finally{
    if(oldDoc===undefined)delete globalThis.document;else globalThis.document=oldDoc;
    if(oldQR===undefined)delete globalThis.QRCode;else globalThis.QRCode=oldQR;
  }
});

test('satoshi grouping preserves exact integer value and rejects malformed input',()=>{
  for(const [input,expected] of [['100,000',100000],['100000',100000],['1,000,000',1000000],['0',0]])assert.equal(satsNumber(input),expected);
  for(const bad of ['1,00','1,0000','1e5','1.0','-100','+10','1 000','', '9007199254740992'])assert.throws(()=>satsNumber(bad));
  assert.equal(campaignData({...raw,target:'100,000'}).target,100000);
  assert.throws(()=>campaignData({...raw,target:'0'}));
});
test('dense photo poster preserves full links, text, photo and one printable page',async()=>{
  const calls=[],stack=[];
  const ctx={font:'',textAlign:'start',measureText(t){return {width:t.length*Number(this.font.match(/(\d+)px/)?.[1]||20)*.59};},
    fillRect(){},drawImage(image,x,y,w,h){calls.push({image,x,y,w,h});},fillText(t,x,y){calls.push({t,x,y,font:this.font});},
    save(){stack.push({font:this.font,textAlign:this.textAlign});},restore(){Object.assign(this,stack.pop());}};
  const canvas={getContext:()=>ctx},brand={naturalWidth:375,naturalHeight:211},photo={width:1000,height:1500};
  const oldDoc=globalThis.document,oldQR=globalThis.QRCode;
  globalThis.document={createElement:()=>({replaceChildren(){}})};
  globalThis.QRCode=class{static CorrectLevel={M:0};constructor(){this._oQRCode={getModuleCount:()=>29,isDark:()=>false};}clear(){}};
  try{
    const url='https://example.com/'+ 'a'.repeat(180);
    const dense=campaignData({...raw,title:'Fundraiser '.repeat(7).trim(),beneficiary:'Beneficiary '.repeat(6).trim(),story:('A lengthy synthetic story. ').repeat(25).slice(0,600),beneficiaryLink:url,reference1:url,reference2:url});
    const material=publicMaterial(dense,contract),links=renderPoster(canvas,material,photo,brand);
    assert.equal(canvas.height,Math.round(1240*11/8.5));
    const pic=calls.find(c=>c.image===photo);assert.ok(pic&&pic.w>100&&pic.h>100&&Math.abs(pic.w/pic.h-2/3)<.01);
    for(const l of links)assert.ok(l.x>=0&&l.y>=0&&l.x+l.w<=canvas.width&&l.y+l.h<=canvas.height);
    assert.equal(links.filter(l=>l.url===url).length,3);
    assert.ok(calls.filter(c=>c.t).every(c=>Number(c.font.match(/(\d+)px/)[1])>=20));
    const joined=calls.filter(c=>c.t).map(c=>c.t).join(' ');assert.ok(joined.includes('A lengthy synthetic story.'));
    // Test one landscape, two landscapes, two portraits, mixed, square and no photos.
    const landscape={width:1600,height:1200},portrait={width:1200,height:1600},square={width:1000,height:1000};
    for(const images of [[],[landscape],[portrait],[landscape,landscape],[portrait,portrait],[landscape,portrait],[square,portrait]]){
      calls.length=0;
      const result=renderPoster(canvas,material,images,brand);
      const drawings=calls.filter(c=>c.image&&c.image!==brand);
      assert.equal(drawings.length,images.length);
      assert.equal(canvas.height,Math.round(1240*11/8.5));
      for(const [i,d] of drawings.entries()){
        assert.ok(Math.abs(d.w/d.h-images[i].width/images[i].height)<.015);
        assert.ok(d.x>=62&&d.x+d.w<=canvas.width-62);
        if(i)assert.ok(drawings[i-1].x+drawings[i-1].w<d.x);
      }
      assert.equal(result.filter(l=>l.url===url).length,3);
    }
    assert.throws(()=>renderPoster(canvas,material,[landscape,portrait,square],brand));
    const pdf=rasterPDF(Uint8Array.of(255,216,255,217),canvas.width,canvas.height,links);
    assert.match(await pdf.text(),/\/Count 1 \/Kids/);assert.match(await pdf.text(),/\/MediaBox \[0 0 612 792\]/);
  }finally{globalThis.document=oldDoc;globalThis.QRCode=oldQR;}
});

test('Preview claim link includes only public date and address; validates origin, format and date',async()=>{
  const main=createContract({date:c.date,network:'mainnet',medianTimePast:1800000000,nowMs:1800000000000}).contract;
  const origin='http://127.0.0.1:18765',url=previewClaimLink(origin,main);
  assert.deepEqual(parsePreviewClaimLink(url,origin),{date:c.date,address:main.address,url});
  for(const bad of [url.replace('127.0.0.1','example.com'),url.replace('18765','18766'),url.replace('2030-01-01','2030-02-31'),url.replace('http:','https:'),url.replace('/web/index.html','/wrong'),url+'?secret=words',url.replace('#','?data=secret#'),url.replace('127.0.0.1','user@127.0.0.1')])assert.throws(()=>parsePreviewClaimLink(bad,origin));
  assert.throws(()=>previewClaimLink(origin,contract));
  const jpeg=Uint8Array.of(255,216,255,217),pdf=await rasterPDF(jpeg,100,100,[{url,x:10,y:10,w:20,h:20}]).text();
  assert.ok(pdf.includes(Buffer.from(url).toString('hex')));
  assert.throws(()=>rasterPDF(jpeg,100,100,[{url:'http://127.0.0.1:18765/other',x:10,y:10,w:20,h:20}]));
});

test('Draft poster uses the same layout and a photo without generating a payment QR or links',()=>{
  const calls=[],stack=[];
  const ctx={font:'',textAlign:'start',measureText(t){return {width:t.length*Number(this.font.match(/(\\d+)px/)?.[1]||20)*.59};},fillRect(){},
    drawImage(image,x,y,w,h){calls.push({image,x,y,w,h});},fillText(t,x,y){calls.push({t,x,y});},
    save(){stack.push({font:this.font,textAlign:this.textAlign});},restore(){Object.assign(this,stack.pop());}};
  const canvas={getContext:()=>ctx},brand={naturalWidth:375,naturalHeight:211},photo={width:1600,height:1200};
  const before=globalThis.QRCode;globalThis.QRCode=class{constructor(){throw Error('Draft must not make a donation QR');}};
  try{
    assert.deepEqual(renderPoster(canvas,c,[photo],brand,{preview:true}),[]);
    assert.equal(canvas.width,1240);assert.equal(canvas.height,Math.round(1240*11/8.5));
    assert.ok(calls.some(v=>v.image===photo));
    assert.ok(calls.some(v=>v.t===c.title));assert.ok(calls.some(v=>v.t===c.story));
    assert.equal(calls.filter(v=>v.t==='Preview only').length,2);
    assert.ok(calls.some(v=>v.t?.includes('Assigned when created')));
    assert.ok(!calls.some(v=>v.t?.includes(contract.address)));
    assert.equal(stack.length,0);
  }finally{globalThis.QRCode=before;}
});

test('Story font adapts to available space without shrinking photos, QR codes or disclosure',()=>{
  const calls=[],stack=[];
  const px=f=>Number(f.match(/(\d+)px/)[1]);
  const ctx={font:'',textAlign:'start',measureText(t){return {width:[...t].length*px(this.font)*.55};},
    fillRect(x,y,w,h){calls.push({rect:true,x,y,w,h,color:this.fillStyle});},
    drawImage(image,x,y,w,h){calls.push({image,x,y,w,h});},
    fillText(t,x,y){calls.push({t,x,y,font:this.font,color:this.fillStyle,w:this.measureText(t).width});},
    save(){stack.push({font:this.font,textAlign:this.textAlign,fillStyle:this.fillStyle,textBaseline:this.textBaseline});},
    restore(){Object.assign(this,stack.pop());}};
  const canvas={getContext:()=>ctx},brand={naturalWidth:375,naturalHeight:211};
  const photo={width:1600,height:1200},portrait={width:1200,height:1600};
  const oldDoc=globalThis.document,oldQR=globalThis.QRCode;
  globalThis.document={createElement:()=>({replaceChildren(){}})};
  globalThis.QRCode=class{static CorrectLevel={M:0};constructor(){this._oQRCode={getModuleCount:()=>29,isDark:()=>false};}clear(){}};
  const stories=['Help a family rebuild.', 'A family needs support to rebuild their home. '.repeat(4).trim(), 'Every gift helps a family recover and rebuild their home. '.repeat(11).slice(0,600), 'a'.repeat(600), 'Please help.\nWe need a home.'];
  const main=createContract({date:c.date,network:'mainnet',medianTimePast:1800000000,nowMs:1800000000000}).contract;
  try{
    for(const photos of [[],[photo],[photo,portrait]]){
      const sizes=[];
      for(const story of stories){
        const draft=campaignData({...raw,story}),material=publicMaterial(draft,main);
        let previousRows=null;
        for(const preview of [true,false]){
          calls.length=0;
          const links=renderPoster(canvas,preview?draft:material,photos,brand,{preview});
          const rows=calls.filter(v=>v.t!==undefined&&v.color==='#293e48');
          const box=calls.find(v=>v.rect&&v.color==='#f0f5f6');
          const release=calls.find(v=>v.t?.startsWith('Release:'));
          assert.ok(rows.length&&box&&release.y>box.y+box.h);
          assert.equal(rows.map(v=>v.t).join('').replace(/^The story: /,'').replace(/\s/gu,''),story.replace(/\s/gu,''));
          for(const row of rows){
            assert.ok(px(row.font)>=20&&px(row.font)<=56);
            assert.ok(row.x>=box.x&&row.x+row.w<=box.x+box.w);
            assert.ok(row.y>=box.y&&row.y+px(row.font)<=box.y+box.h);
          }
          if(preview){assert.deepEqual(links,[]);previousRows=rows; sizes.push(px(rows[0].font));}
          else{
            assert.deepEqual(rows,previousRows,'The preview and final poster must use identical story typography');
            assert.ok(links.every(l=>l.y>=0&&l.y+l.h<=canvas.height&&l.x>=0&&l.x+l.w<=canvas.width));
            assert.equal(links[0].w,links[1].w);
            assert.ok(links[0].w>=244&&links[0].y>box.y+box.h);
          }
        }
      }
      assert.ok(sizes[0]>sizes[1]&&sizes[1]>=sizes[2],`Shorter stories should be larger: ${sizes}`);
    }
  }finally{globalThis.document=oldDoc;globalThis.QRCode=oldQR;}
});
