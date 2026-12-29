// All public material is created locally; no network or persistence APIs.
import {dateToLocktime} from '../src/contract-plan.mjs';
const fail=message=>{throw Error(message);};
export const DISCLOSURE='The organizer receives the recovery words and is responsible for securely delivering them to the beneficiary. Copies may exist; bc1q21 does not verify entitlement or endorsements. Donors should independently verify the cause and custody arrangements. Maturity enables a claim, not an automatic payment. Later deposits remain possible; Bitcoin mining fees apply, with no additional bc1q21 release fee.';
const clean=(s,max,required=false)=>{
  if(typeof s!=='string')fail('Invalid text');
  const out=s.trim().replace(/\r\n?/g,'\n');
  if((required&&!out)||out.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(out))fail('Invalid or oversized text');
  return out;
};
export function safeLink(s){
  const text=clean(s,200);if(!text)return '';
  const link=/^@[A-Za-z0-9_]{1,15}$/.test(text)?'https://x.com/'+text.slice(1):/^(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,63}(?:[/?#][^\s]*)?$/.test(text)?'https://'+text:text;
  let u;try{u=new URL(link);}catch{fail('Enter a full HTTPS link.');}
  if(u.protocol!=='https:'||u.username||u.password||u.href.length>240||!u.hostname.includes('.'))fail('Only clean HTTPS links are supported.');
  return u.href;
}
// Display grouping is not part of transaction serialization. Reject ambiguous,
 // fractional, non-decimal and unsafe integers before passing amounts onward.
export function satsNumber(raw){
  if(typeof raw==='number'){if(!Number.isSafeInteger(raw)||raw<0)fail('Invalid satoshi amount');return raw;}
  if(typeof raw!=='string'||!(/^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$/.test(raw)))fail('Enter a whole number of sats.');
  const n=Number(raw.replaceAll(',',''));if(!Number.isSafeInteger(n)||n<0)fail('Invalid satoshi amount');return n;
}
export function campaignData(raw){
  const target=raw.target===''||raw.target==null?null:satsNumber(raw.target);
  if(target!==null&&(!Number.isSafeInteger(target)||target<=0||target>2100000000000000))fail('Invalid target');
  if(typeof raw.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(raw.date))fail('Choose a release date');
  return Object.freeze({title:clean(raw.title,80,true),beneficiary:clean(raw.beneficiary,80,true),
    story:clean(raw.story,600,true),date:raw.date,target,beneficiaryLink:safeLink(raw.beneficiaryLink||''),
    references:Object.freeze([safeLink(raw.reference1||''),safeLink(raw.reference2||'')].filter(Boolean))});
}
export function publicMaterial(campaign,contract,{rehearsal=false}={}){
  if(campaign.date!==contract.date||!['regtest','mainnet'].includes(contract.network)||typeof contract.address!=='string'||! /^[1-9A-HJ-NP-Za-km-z]{26,35}$/.test(contract.address))fail('Contract mismatch');
  // Regtest addresses are not visible on public explorers. Never link a test
  // address to mainnet or print a test poster that resembles a live campaign.
  const test=contract.network==='regtest'||rehearsal===true;
  if(rehearsal&&contract.network!=='mainnet')fail('Rehearsal network mismatch');
  const tracking=rehearsal?'https://example.invalid/rehearsal/tracking':(test?'https://example.invalid/regtest/address/':'https://mempool.space/address/')+contract.address;
  return Object.freeze({title:campaign.title,beneficiary:campaign.beneficiary,story:campaign.story,date:campaign.date,
    target:campaign.target,beneficiaryLink:campaign.beneficiaryLink,references:[...campaign.references],
    address:rehearsal?'SIMULATED — NO DONATIONS':contract.address,funding:rehearsal?'https://example.invalid/rehearsal/no-donations':'bitcoin:'+contract.address,tracking,test,...(rehearsal?{rehearsal:true}:{})});
}
export function shareText(m){
  return [...(m.test?[m.rehearsal?'MAINNET-SHAPED SIMULATION — DO NOT DONATE REAL BITCOIN':'REGTEST DEMONSTRATION — DO NOT DONATE REAL BITCOIN']:[]),
    m.title,'Beneficiary: '+m.beneficiary,m.story,'Release date: '+m.date+' (00:00 UTC; subject to Bitcoin consensus)',
    ...(m.target?[('Target: '+m.target.toLocaleString('en-US')+' sats')]:[]),
    'Funding address: '+m.address,'Track deposits: '+m.tracking+(m.test?' (demonstration only)':''),
    ...(m.beneficiaryLink?['Beneficiary link: '+m.beneficiaryLink]:[]),
    ...m.references.map((r,i)=>'Organizer-supplied reference '+(i+1)+': '+r),
    DISCLOSURE,'Create your own fundraiser: https://bc1q21.com'].join('\n\n');
}
export async function sanitizePhoto(file){
  if(!file)return null;
  if(file.size<8||file.size>8*1024*1024||!['image/jpeg','image/png'].includes(file.type))fail('Choose a JPEG or PNG up to 8 MB.');
  const header=new Uint8Array(await file.slice(0,8).arrayBuffer());
  const jpeg=header[0]===255&&header[1]===216&&header[2]===255;
  const png=[137,80,78,71,13,10,26,10].every((v,i)=>header[i]===v);
  if(!(file.type==='image/jpeg'&&jpeg||file.type==='image/png'&&png))fail('Invalid image signature.');
  const bm=await createImageBitmap(file);
  try{
    if(!bm.width||!bm.height||bm.width*bm.height>40000000)fail('Photograph dimensions too large.');
    const scale=Math.min(1,1600/Math.max(bm.width,bm.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bm.width*scale));canvas.height=Math.max(1,Math.round(bm.height*scale));
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(bm,0,0,canvas.width,canvas.height);
    return canvas; // Pixels only. No original file or metadata is retained.
  }finally{bm.close();}
}

// Preview-only handoff links contain public date and address, never recovery
// words. A fragment keeps those data out of HTTP request paths and logs.
export function parsePreviewClaimLink(raw,expectedOrigin){
  if(typeof raw!=='string'||raw.length>180)fail('Invalid claim link');
  let u;try{u=new URL(raw);}catch{fail('Invalid claim link');}
  if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||!u.port||u.username||u.password||u.search||u.pathname!=='/web/index.html'||(expectedOrigin&&u.origin!==expectedOrigin))fail('Invalid preview claim link');
  const match=/^#claim-v1=(\d{4}-\d{2}-\d{2})\.([3][1-9A-HJ-NP-Za-km-z]{25,34})$/.exec(u.hash);
  if(!match)fail('Invalid claim link');
  const date=match[1];dateToLocktime(date);
  return Object.freeze({date,address:match[2],url:u.href});
}
export function previewClaimLink(origin,contract){
  if(contract?.network!=='mainnet')fail('Preview contract required');
  return parsePreviewClaimLink(origin+'/web/index.html#claim-v1='+contract.date+'.'+contract.address,origin).url;
}
export function renderPreviewClaimCard(canvas,link,brand){
  const claim=parsePreviewClaimLink(link);
  if(brand?.naturalWidth!==375||brand?.naturalHeight!==211)fail('Brand image unavailable');
  const W=1240,H=Math.round(W*11/8.5),P=90;canvas.width=W;canvas.height=H;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);ctx.textBaseline='top';ctx.fillStyle='#a13e13';ctx.font='700 27px system-ui';ctx.fillText('PRIVATE PREVIEW ONLY — NO REAL BITCOIN',P,76);
  ctx.fillStyle='#264b5c';ctx.font='800 56px system-ui';ctx.fillText('Your fundraiser claim card',P,150);
  ctx.font='600 34px system-ui';ctx.fillText('Release date: '+claim.date+' · 00:00 UTC',P,246);
  ctx.font='400 30px system-ui';
  ctx.fillText('Scan the QR code or open the link to claim Bitcoin.',P,310);
  ctx.fillText('You will need the 12 secret recovery words separately.',P,358);
  ctx.fillText('Never write those words on this card.',P,406);
  const size=420,x=(W-size)/2,y=470;drawQR(ctx,claim.url,x,y,size);
  ctx.font='600 28px system-ui';ctx.fillStyle='#264b5c';
  const linkRows=lines(ctx,claim.url,W-2*P);linkRows.forEach((row,i)=>ctx.fillText(row,P,920+i*40));
  const top=920+linkRows.length*40+34;
  ctx.font='400 29px system-ui';
  ctx.fillText('Fundraiser address (for manual recovery):',P,top);
  ctx.font='600 29px system-ui';ctx.fillText(claim.address,P,top+45);
  ctx.font='400 25px system-ui';ctx.fillText('Simulation only. This link works on the preview laptop',P,top+110);
  ctx.fillText('while the private preview is running, not on a public website.',P,top+146);
  if(top+190>H-245)fail('Claim card overflow');
  ctx.drawImage(brand,P,H-240,375,211);
  return [{url:claim.url,x,y,w:size,h:size},{url:claim.url,x:P,y:920,w:W-2*P,h:linkRows.length*40}];
}

function qrMatrix(value){
  if(typeof globalThis.QRCode!=='function')fail('Local QR library unavailable');
  const holder=document.createElement('div');
  const qr=new globalThis.QRCode(holder,{text:value,width:256,height:256,correctLevel:globalThis.QRCode.CorrectLevel.M});
  const model=qr._oQRCode,n=model.getModuleCount();
  if(!Number.isInteger(n)||n<21||n>177)fail('Invalid QR matrix');
  const result=Array.from({length:n},(_,r)=>Array.from({length:n},(_,c)=>model.isDark(r,c)));
  qr.clear();holder.replaceChildren();
  return result;
}
export function drawQR(ctx,value,x,y,size){
  const matrix=qrMatrix(value),n=matrix.length,scale=Math.floor(size/(n+8)),width=(n+8)*scale;
  if(scale<3)fail('QR resolution too small');
  const left=x+Math.floor((size-width)/2),top=y+Math.floor((size-width)/2);
  ctx.fillStyle='#fff';ctx.fillRect(x,y,size,size);ctx.fillStyle='#000';
  for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(matrix[r][c])ctx.fillRect(left+(c+4)*scale,top+(r+4)*scale,scale,scale);
}
function lines(ctx,text,width){
  const result=[];
  for(const paragraph of text.split('\n')){
    let row='';
    for(const word of paragraph.split(/\s+/)){
      if(!word)continue;
      const next=row?row+' '+word:word;
      if(ctx.measureText(next).width<=width){row=next;continue;}
      if(row){result.push(row);row='';}
      for(const ch of word){if(row&&ctx.measureText(row+ch).width>width){result.push(row);row='';}row+=ch;}
    }
    result.push(row);
  }
  return result;
}
// Single canvas is the exact preview and PNG source; PDF embeds the same
// raster with clickable link rectangles. Layout measures before rendering.
export function renderPoster(canvas,m,photo,brand,{preview=false}={}){
  const photos=Array.isArray(photo)?photo:photo?[photo]:[];
  if(photos.length>2||photos.some(p=>!p||!Number.isFinite(p.width)||!Number.isFinite(p.height)||p.width<1||p.height<1))fail('Choose up to two valid photos.');
  if(brand?.naturalWidth!==375||brand?.naturalHeight!==211)fail('Official branding image unavailable');
  const W=1240,H=Math.round(W*11/8.5),P=62,available=W-2*P;canvas.width=W;
  // Prefer the spacious approved design. Dense/photo posters use a measured
  // compact layout instead of shrinking the whole poster indiscriminately.
  // Never crop the story, photograph, URLs, QR quiet zones or disclosure.
  function measure(density,storyPx=null){
  const operations=[],links=[];let y=Math.round(48*density);
  const space=n=>Math.round(n*density);
  const fontFor=f=>f.replace(/(\d+)px/,(_m,n)=>Math.max(20,Math.round(Number(n)*density))+'px');
  const text=(value,font,color='#264b5c',spacing=1.3,maxWidth=available,x=P,link='',exactFont=false)=>{
    const c=canvas.getContext('2d');font=exactFont?font:fontFor(font);c.font=font;
    const rows=lines(c,density<1?value.replace(/\s+/gu,' ').trim():value,maxWidth),size=Number(font.match(/\d+px/)[0].slice(0,-2)),lineH=Math.ceil(size*(density<.66?Math.min(spacing,1.15):spacing)),top=y;
    operations.push(ctx=>{ctx.font=font;ctx.fillStyle=color;ctx.textBaseline='top';rows.forEach((row,i)=>ctx.fillText(row,x,top+i*lineH));});
    y+=rows.length*lineH;
    if(link)links.push({url:link,x,y:top,w:maxWidth,h:y-top});
  };
  const gap=n=>{y+=space(n);};
  if(m.test){text(m.rehearsal?'MAINNET-SHAPED SIMULATION — DO NOT DONATE REAL BITCOIN':'REGTEST DEMONSTRATION — DO NOT DONATE REAL BITCOIN','700 26px system-ui','#a13e13');gap(20);}
  text(m.title,'800 66px system-ui','#264b5c',1.12);gap(12);
  text('Beneficiary: '+m.beneficiary,'600 32px system-ui');gap(22);
  if(photos.length){
    // Keep every pixel of the supplied photo visible, use a fitted neutral
    // frame for one photo or two balanced slots with a small gutter.
    const panelH=Math.max(185,space(420)),top=y,gutter=space(18),pad=space(12);
    const slotW=photos.length===2?Math.floor((available-gutter)/2):available;
    const items=photos.map((image,i)=>{
      const scale=Math.min((slotW-2*pad)/image.width,(panelH-2*pad)/image.height);
      const w=Math.max(1,Math.round(image.width*scale)),h=Math.max(1,Math.round(image.height*scale));
      const frameW=photos.length===1?Math.min(slotW,w+2*pad):slotW;
      const x=photos.length===1?Math.round((W-frameW)/2):P+i*(slotW+gutter);
      return {image,w,h,x,frameW};
    });
    operations.push(ctx=>{
      ctx.fillStyle='#e9eef0';
      for(const {image,w,h,x,frameW} of items){
        ctx.fillRect(x,top,frameW,panelH);
        ctx.drawImage(image,x+Math.floor((frameW-w)/2),top+Math.floor((panelH-h)/2),w,h);
      }
    });
    y+=panelH+space(24);
  }
  // Give the cause a distinct reading area without competing with the title.
  // Reserve the background operation before laying out text so both formats
  // use the exact same story box, line wrapping and typography.
  const storyTop=y,storyPad=Math.max(5,space(18)),storyInset=storyPad+Math.max(5,space(9));
  let storyBottom;
  operations.push(ctx=>{
    ctx.fillStyle='#f0f5f6';ctx.fillRect(P,storyTop,available,storyBottom-storyTop);
    ctx.fillStyle='#375b6e';ctx.fillRect(P,storyTop,Math.max(5,space(7)),storyBottom-storyTop);
  });
  y+=storyPad;
  const storyFont=storyPx===null?'600 31px system-ui':`600 ${storyPx}px system-ui`;
  if(density>.58){
    text('The story','800 32px system-ui','#264b5c',1.15,available-storyInset-storyPad,P+storyInset);gap(8);
    text(m.story,storyFont,'#293e48',1.4,available-storyInset-storyPad,P+storyInset,'',storyPx!==null);
  }else{
    text('The story: '+m.story,storyFont,'#293e48',1.25,available-storyInset-storyPad,P+storyInset,'',storyPx!==null);
  }
  y+=storyPad;storyBottom=y;gap(28);
  text('Release: '+m.date+' · 00:00 UTC','700 32px system-ui');gap(8);
  text('Claim eligibility depends on Bitcoin consensus.','400 23px system-ui');gap(10);
  if(m.target){text('Target: '+m.target.toLocaleString('en-US')+' sats','600 30px system-ui');}
  // Equal-sized QR areas and matching labels; no printed tracking URL.
  const qrTop=y+space(4),qrSize=Math.max(244,space(328)),column=available/2,
    leftCenter=P+column/2,rightCenter=leftCenter+column,
    left=leftCenter-qrSize/2,right=rightCenter-qrSize/2,captionTop=qrTop+qrSize+Math.max(1,space(2)),captionHeight=Math.ceil(Number(fontFor('800 31px system-ui').match(/\d+/g).at(-1))*1.25);
  operations.push(ctx=>{
    if(preview){
      // Reserve the exact QR footprint without generating a payable QR, fake
      // address or explorer link. The real codes are added only to the final poster.
      for(const x of [left,right]){
        ctx.fillStyle='#e9eef0';ctx.fillRect(x,qrTop,qrSize,qrSize);
        ctx.fillStyle='#fff';ctx.fillRect(x+3,qrTop+3,qrSize-6,qrSize-6);
        ctx.save();ctx.fillStyle='#526974';ctx.font='600 25px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
        ctx.fillText('QR code',x+qrSize/2,qrTop+qrSize/2-17);
        ctx.font='400 22px system-ui';ctx.fillText('Preview only',x+qrSize/2,qrTop+qrSize/2+17);ctx.restore();
      }
    }else{drawQR(ctx,m.funding,left,qrTop,qrSize);drawQR(ctx,m.tracking,right,qrTop,qrSize);}
    ctx.save();ctx.fillStyle='#264b5c';ctx.textBaseline='top';ctx.textAlign='center';
    ctx.font=fontFor('800 31px system-ui');
    ctx.fillText('Donate Bitcoin',leftCenter,captionTop);
    ctx.fillText('Track Donations',rightCenter,captionTop);
    ctx.restore();
  });
  if(!preview)links.push({url:m.funding,x:left,y:qrTop,w:qrSize,h:captionTop-qrTop+captionHeight},{url:m.tracking,x:right,y:qrTop,w:qrSize,h:captionTop-qrTop+captionHeight});
  y=captionTop+captionHeight+space(28);
  text('Funding address: '+(preview?'Assigned when created — preview only':m.address),'500 25px system-ui','#264b5c',1.35,available,P,preview?'':m.funding);gap(10);
  if(m.beneficiaryLink){text('Beneficiary: '+m.beneficiaryLink,'500 23px system-ui','#264b5c',1.35,available,P,m.beneficiaryLink);gap(8);}
  for(let i=0;i<m.references.length;i++){text('Organizer-supplied reference '+(i+1)+': '+m.references[i],'500 23px system-ui','#264b5c',1.35,available,P,m.references[i]);gap(8);}
  gap(20);text(DISCLOSURE,'400 22px system-ui','#425963',1.35);gap(26);
  // Cause first; preserve the exact official logo as a discreet attribution
  // footer. Its small website QR is distinct from the two donation controls.
  const logoW=375,logoH=211,requiredTop=y+space(15),logoTop=Math.max(requiredTop,H-logoH-space(32));
  operations.push(ctx=>{
    ctx.fillStyle='#e5e7eb';ctx.fillRect(P,logoTop-space(15),available,3);
    ctx.drawImage(brand,P,logoTop,logoW,logoH);
    ctx.save();ctx.fillStyle='#375b6e';ctx.textAlign='right';ctx.textBaseline='middle';
    const right=W-P,marketingWidth=available-logoW-20;
    ctx.font=fontFor('700 32px system-ui');ctx.fillText('Inspired to make a difference?',right,logoTop+logoH*.30,marketingWidth);
    ctx.font=fontFor('800 39px system-ui');ctx.fillText('Start your own',right,logoTop+logoH*.55,marketingWidth);
    ctx.fillText('Bitcoin fundraiser!',right,logoTop+logoH*.79,marketingWidth);
    ctx.restore();
  });
  links.push({url:'https://bc1q21.com',x:P,y:logoTop,w:available,h:logoH});
  y=logoTop+logoH+space(32);
  return {height:Math.ceil(y),operations,links};
  }
  let density=1,layout=measure(density);
  for(const candidate of [.90,.82,.74,.66,.58,.52,.46]){
    if(layout.height<=H)break;
    density=candidate;layout=measure(density);
  }
  // One fixed Letter-proportioned canvas. Never silently clip content. If the
  // combined text/photo exceeds the layout budget, shorten before funding.
  if(layout.height>H)fail('Poster does not fit one page. Shorten your story or links.');
  // Use only spare vertical space at the approved layout density. Fit the
  // largest readable story font, not a larger QR/photo or a smaller disclosure.
  // Keep the original compact layout as the lower bound; never crop text.
  const baseStoryPx=Math.max(20,Math.round(31*density));
  const maxStoryPx=Math.max(baseStoryPx,Math.min(56,Math.round(66*density)));
  for(let px=maxStoryPx;px>baseStoryPx;px--){
    const enlarged=measure(density,px);
    if(enlarged.height<=H){layout=enlarged;break;}
  }
  canvas.height=H;const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);
  layout.operations.forEach(draw=>draw(ctx));
  return preview?[]:layout.links;
}
const enc=new TextEncoder();
const asBytes=s=>enc.encode(s);
const uriHex=s=>Array.from(asBytes(s),x=>x.toString(16).padStart(2,'0')).join('');
// A small, deterministic PDF container (single raster page, URI links).
// No external library, JavaScript actions, image metadata or user-provided
// PDF operators. All user links are encoded as byte-string hex literals.
export function rasterPDF(jpeg,width,height,links){
  if(!(jpeg instanceof Uint8Array)||jpeg[0]!==255||jpeg[1]!==216||!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1)fail('Invalid PDF image');
  const pageW=612,pageH=792,scale=Math.min((pageW-32)/width,(pageH-32)/height),x=(pageW-width*scale)/2,y=(pageH-height*scale)/2;
  const n=v=>Number(v.toFixed(3));
  const parts=[],offsets=[0];let length=0;
  const write=v=>{const b=typeof v==='string'?asBytes(v):v;parts.push(b);length+=b.length;};
  const obj=(id,body,stream)=>{offsets[id]=length;write(id+' 0 obj\n'+body);if(stream){write('\nstream\n');write(stream);write('\nendstream');}write('\nendobj\n');};
  const annotations=links.map((l,i)=>{
    let permitted=/^(https:\/\/|bitcoin:)/.test(l.url);if(!permitted){try{parsePreviewClaimLink(l.url);permitted=true;}catch{}}
    if(!permitted||![l.x,l.y,l.w,l.h].every(Number.isFinite)||l.x<0||l.y<0||l.x+l.w>width||l.y+l.h>height)fail('Invalid PDF link');
    const rect=[x+l.x*scale,y+(height-l.y-l.h)*scale,x+(l.x+l.w)*scale,y+(height-l.y)*scale].map(n).join(' ');
    return {id:6+i,body:'<< /Type /Annot /Subtype /Link /Rect ['+rect+'] /Border [0 0 0] /A << /S /URI /URI <'+uriHex(l.url)+'> >> >>'};
  });
  write('%PDF-1.4\n');
  obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
  obj(2,'<< /Type /Pages /Count 1 /Kids [3 0 R] >>');
  obj(3,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+pageW+' '+pageH+'] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R /Annots ['+annotations.map(a=>a.id+' 0 R').join(' ')+'] >>');
  obj(4,'<< /Type /XObject /Subtype /Image /Width '+width+' /Height '+height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.length+' >>',jpeg);
  const stream=asBytes('q '+n(width*scale)+' 0 0 '+n(height*scale)+' '+n(x)+' '+n(y)+' cm /Im0 Do Q');
  obj(5,'<< /Length '+stream.length+' >>',stream);
  for(const a of annotations)obj(a.id,a.body);
  const start=length;write('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
  for(const v of offsets.slice(1))write(String(v).padStart(10,'0')+' 00000 n \n');
  write('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
  return new Blob(parts,{type:'application/pdf'});
}
