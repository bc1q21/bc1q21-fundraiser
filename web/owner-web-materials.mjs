// Separate live claim-card rendering using the approved preview dimensions.
// Only public metadata; no recovery words, auth token or secret state.
import {parseOwnerClaimLink} from '../src/owner-web-policy.mjs';
import {drawQR} from './materials.mjs';
export function renderOwnerClaimCard(canvas,link,brand,{publicMode=false}={}){
  const claim=parseOwnerClaimLink(link);
  if(brand.naturalWidth!==375||brand.naturalHeight!==211)throw Error('Brand unavailable');
  const W=1240,H=Math.round(W*11/8.5),P=90;canvas.width=W;canvas.height=H;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);ctx.textBaseline='top';ctx.fillStyle='#a13e13';ctx.font='700 27px system-ui';if(!publicMode)ctx.fillText('PRIVATE OWNER PILOT — OWNER ACCESS REQUIRED',P,76);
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
