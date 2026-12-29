// Separate live claim-card rendering using the approved preview dimensions.
// Only campaign identity and public contract metadata; never recovery words or secret state.
import {parseOwnerClaimLink} from '../src/owner-web-policy.mjs';
import {drawQR} from './materials.mjs';
import {DERIVATION_PATH} from '../src/contract-plan.mjs';
export function renderOwnerClaimCard(canvas,link,brand,{publicMode=false,campaign=null,photos=[]}={}){
  const claim=parseOwnerClaimLink(link);
  if(publicMode)return renderArchivalClaimCard(canvas,claim,brand,campaign,photos);
  if(brand.naturalWidth!==375||brand.naturalHeight!==211)throw Error('Brand unavailable');
  const W=1240,H=Math.round(W*11/8.5),P=90;canvas.width=W;canvas.height=H;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);ctx.textBaseline='top';ctx.fillStyle='#a13e13';ctx.font='700 27px system-ui';ctx.fillText('PRIVATE OWNER PILOT — OWNER ACCESS REQUIRED',P,76);
  ctx.fillStyle='#264b5c';ctx.font='800 56px system-ui';ctx.fillText('Your fundraiser claim card',P,150);
  ctx.font='600 34px system-ui';ctx.fillText('Release date: '+claim.date+' · 00:00 UTC',P,246);
  ctx.font='400 30px system-ui';ctx.fillText('Scan the QR code or open the link to claim Bitcoin.',P,310);
  ctx.fillText('You will need the 12 secret recovery words separately.',P,358);ctx.fillText('Never write those words on this card.',P,406);
  const size=420,x=(W-size)/2,y=470;drawQR(ctx,claim.url,x,y,size);
  ctx.font='600 28px system-ui';ctx.fillStyle='#264b5c';
  const rows=[];let row='';for(const c of claim.url){if(ctx.measureText(row+c).width>W-2*P){rows.push(row);row='';}row+=c;}if(row)rows.push(row);
  rows.forEach((r,i)=>ctx.fillText(r,P,920+i*40));const top=920+rows.length*40+34;
  ctx.font='400 29px system-ui';ctx.fillText('Fundraiser address (for manual recovery):',P,top);
  ctx.font='600 29px system-ui';ctx.fillText(claim.address,P,top+45);
  ctx.font='400 25px system-ui';ctx.fillText('Keep this card and the recovery words separate.',P,top+110);
  if(top+190>H-245)throw Error('Claim card overflow');
  ctx.drawImage(brand,P,H-240,375,211);
  return [{url:claim.url,x,y,w:size,h:size},{url:claim.url,x:P,y:920,w:W-2*P,h:rows.length*40}];
}

// A private paper backup, never a digital seed export. The same canvas is used
// for on-screen preview and PDF. Only sanitized photo pixels are accepted.
function renderArchivalClaimCard(canvas,claim,brand,campaign,photos){
  if(brand?.naturalWidth!==375||brand?.naturalHeight!==211)throw Error('Brand unavailable');
  if(!campaign||campaign.date!==claim.date||!['title','beneficiary'].every(k=>typeof campaign[k]==='string'&&campaign[k].trim()&&campaign[k].length<=80))throw Error('Campaign identity unavailable');
  if(!Array.isArray(photos)||photos.length>2||photos.some(p=>!p||!Number.isFinite(p.width)||!Number.isFinite(p.height)||p.width<1||p.height<1))throw Error('Invalid claim card photos');
  const W=1240,H=Math.round(W*11/8.5),P=62,A=W-2*P,ink='#264b5c',muted='#425963';
  canvas.width=W;canvas.height=H;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);ctx.textBaseline='top';
  const links=[];
  // Wrap at words, then individual characters for a long unbroken string.
  // URLs can be copied by joining the printed lines without spaces.
  function wrap(value,font,width){
    ctx.font=font;const rows=[];let line='';
    for(const word of value.trim().split(/\s+/u)){
      const next=line?line+' '+word:word;
      if(ctx.measureText(next).width<=width){line=next;continue;}
      if(line){rows.push(line);line='';}
      for(const ch of word){
        if(line&&ctx.measureText(line+ch).width>width){rows.push(line);line='';}
        line+=ch;
      }
    }
    if(line)rows.push(line);
    return rows;
  }
  function block(value,x,y,width,font,lineH,color=ink){
    const rows=wrap(value,font,width);ctx.fillStyle=color;
    rows.forEach((row,i)=>ctx.fillText(row,x,y+i*lineH));
    const h=rows.length*lineH;
    return y+h;
  }
  function identity(value,y,weight,maxPx,minPx){
    let px=maxPx,font=weight+' '+px+'px system-ui';
    while(px>minPx&&wrap(value,font,A).length>2){px--;font=weight+' '+px+'px system-ui';}
    return block(value,P,y,A,font,Math.ceil(px*1.18));
  }
  let y=42;
  y=block('PRIVATE BENEFICIARY CLAIM & RECOVERY CARD',P,y,A,'700 25px system-ui',32,muted)+10;
  y=identity(campaign.title,y,'800',54,32)+7;
  y=identity('Beneficiary: '+campaign.beneficiary,y,'600',32,24)+15;

  // Reserve adequate room for the fixed-size QR, complete recovery details,
  // and handwritten fields before fitting the original photos without crop.
  const seedTop=H-520,qrSize=300,detailX=P+qrSize+30,detailW=W-P-detailX;
  const lineH=31,urlFont='500 24px system-ui',splitAt=claim.url.indexOf('=')+1;
  const urlParts=[claim.url.slice(0,splitAt),claim.url.slice(splitAt)];
  const urlRows=urlParts.reduce((n,part)=>n+wrap(part,urlFont,detailW).length,0);
  const claimInstructions='Once eligible under Bitcoin consensus, open the link or scan the QR code and enter the original 12 recovery words.';
  const addressLabel='Fundraiser contract address (manual recovery):';
  const detailH=34+wrap(claimInstructions,'400 26px system-ui',detailW).length*34+8+urlRows*lineH+12+wrap(addressLabel,'600 25px system-ui',detailW).length*32+wrap(claim.address,'600 25px system-ui',detailW).length*32;
  const fallback='If the website is unavailable, use independent Fundraiser time-lock recovery: original words, exact UTC date and contract address. BIP39 (no passphrase) · P2SH-CLTV · key path '+DERIVATION_PATH+'.';
  const fallbackH=wrap(fallback,'400 25px system-ui',A).length*32;
  const infoH=47+Math.max(qrSize+32,detailH)+12+fallbackH+20;
  if(photos.length){
    const panelH=Math.min(315,seedTop-y-infoH-18);
    if(panelH<140)throw Error('Claim card photos do not fit');
    const gutter=14,pad=8,slotW=photos.length===2?Math.floor((A-gutter)/2):A;
    photos.forEach((image,i)=>{
      const scale=Math.min((slotW-2*pad)/image.width,(panelH-2*pad)/image.height);
      const w=Math.max(1,Math.round(image.width*scale)),h=Math.max(1,Math.round(image.height*scale));
      const frameW=photos.length===1?Math.min(slotW,w+2*pad):slotW;
      const x=photos.length===1?Math.round((W-frameW)/2):P+i*(slotW+gutter);
      ctx.fillStyle='#e9eef0';ctx.fillRect(x,y,frameW,panelH);
      ctx.drawImage(image,x+Math.floor((frameW-w)/2),y+Math.floor((panelH-h)/2),w,h);
    });
    y+=panelH+18;
  }
  y=block('Release: '+claim.date+' · 00:00 UTC  |  Bitcoin mainnet',P,y,A,'700 32px system-ui',40)+7;
  const qrTop=y;
  drawQR(ctx,claim.url,P,qrTop,qrSize);
  links.push({url:claim.url,x:P,y:qrTop,w:qrSize,h:qrSize+32});
  ctx.save();ctx.textAlign='center';ctx.font='700 25px system-ui';ctx.fillStyle=ink;
  ctx.fillText('Scan to claim Bitcoin',P+qrSize/2,qrTop+qrSize);ctx.restore();
  let d=block('How to claim',detailX,y,detailW,'800 28px system-ui',34);
  d=block(claimInstructions,detailX,d,detailW,'400 26px system-ui',34)+8;
  const urlTop=d;
  for(const part of urlParts)d=block(part,detailX,d,detailW,urlFont,lineH);
  links.push({url:claim.url,x:detailX,y:urlTop,w:detailW,h:d-urlTop});d+=12;
  d=block(addressLabel,detailX,d,detailW,'600 25px system-ui',32);
  d=block(claim.address,detailX,d,detailW,'600 25px system-ui',32);
  y=Math.max(qrTop+qrSize+32,d)+12;
  y=block(fallback,P,y,A,'400 25px system-ui',32,muted)+20;
  if(y>seedTop)throw Error('Claim card identity overflow');
  // The twelve blank writing spaces are intentionally not form fields and
  // never contain the generated mnemonic. Only the printed copy is filled in.
  const sy=photos.length?Math.max(y,seedTop-32):y+18,panelBottom=photos.length?H-148:Math.min(H-148,sy+460);
  ctx.fillStyle='#f0f5f6';ctx.fillRect(P,sy,A,panelBottom-sy);
  ctx.fillStyle='#375b6e';ctx.fillRect(P,sy,6,panelBottom-sy);
  const inset=P+18,inner=A-36;
  let z=block('12 secret recovery words — optional paper backup',inset,sy+14,inner,'800 31px system-ui',38);
  z=block('Print this card and write the original words in order by hand.',inset,z,inner,'400 25px system-ui',32)+9;
  const col=inner/3,rowH=photos.length?48:62;
  for(let i=0;i<12;i++){
    const x=inset+(i%3)*col,top=z+Math.floor(i/3)*rowH;
    ctx.font='600 26px system-ui';ctx.fillStyle=ink;ctx.fillText(String(i+1)+'.',x,top);
    ctx.fillStyle='#718591';ctx.fillRect(x+44,top+35,col-64,2);
  }
  z+=4*rowH+6;
  z=block('Anyone with the words and claim details can claim after release. Keep the completed card private; never photograph, upload or send it digitally.',inset,z,inner,'600 23px system-ui',29,ink);
  if(z>panelBottom-5)throw Error('Recovery writing area overflow');
  ctx.drawImage(brand,P,panelBottom+11,220,Math.round(220*211/375));
  block('Keep this original record safe.  Bitcoin is not paid automatically at maturity.',P+250,panelBottom+48,A-250,'400 25px system-ui',32,muted);
  return links;
}
