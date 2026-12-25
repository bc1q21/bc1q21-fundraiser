// Private mainnet staging guard, never part of a public HTTP server.
// Read-only checks. Marker and logpath help avoid accidental use of an
// existing node; they are not proof of hardware/process isolation. Owner
// must provision and authorize a dedicated environment independently.
import {resolve,relative,isAbsolute,sep} from 'node:path';
const fail=()=>{throw Error('Dedicated mainnet staging readiness check failed');};
export async function checkStagingReadiness({rpc,datadir,port,marker,now=()=>Date.now()}={}){
  if(typeof rpc!=='function'||typeof datadir!=='string'||!isAbsolute(datadir)||resolve(datadir)!==datadir||
    !Number.isInteger(port)||port<1024||port>65535||[8332,18332,18443,38332,48332].includes(port)||
    marker?.purpose!=='bc1q21-fundraiser-isolated-staging'||marker.network!=='mainnet'||marker.rpcPort!==port||
    Object.keys(marker).length!==3)fail();
  const info=await rpc('getrpcinfo');
  const log=info?.logpath,rel=typeof log==='string'?relative(datadir,log):'';
  if(!isAbsolute(log||'')||!rel||rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel))fail();
  const b=await rpc('getblockchaininfo');
  const nowSeconds=now()/1000;
  if(!Number.isFinite(nowSeconds)||b?.chain!=='main'||b.initialblockdownload!==false||
    !Number.isSafeInteger(b.blocks)||b.blocks<1||b.headers!==b.blocks||!Number.isSafeInteger(b.mediantime)||
    !/^[0-9a-f]{64}$/.test(b.bestblockhash||'')||b.mediantime<nowSeconds-21600||b.mediantime>nowSeconds+7200||
    b.pruned!==true||!Number.isSafeInteger(b.size_on_disk)||b.size_on_disk<1||
    !Number.isSafeInteger(b.pruneheight)||b.pruneheight<1||b.pruneheight>b.blocks)fail();
  // An AssumeUTXO snapshot may report IBD false before background
  // validation finishes. Require one fully independently validated chain.
  const states=await rpc('getchainstates');
  const active=states?.chainstates?.[0];
  if(states?.headers!==b.headers||!Array.isArray(states.chainstates)||states.chainstates.length!==1||
    active?.validated!==true||active.blocks!==b.blocks||active.bestblockhash!==b.bestblockhash)fail();
  const wallets=await rpc('listwallets');if(!Array.isArray(wallets)||wallets.length)fail();
  // Status ONLY: never starts or aborts a scan. No concurrent scans.
  if(await rpc('scantxoutset','status')!==null)fail();
  return {chain:'main',blocks:b.blocks,headers:b.headers,pruned:true,pruneheight:b.pruneheight,
    sizeOnDiskBytes:b.size_on_disk,tipAgeSeconds:Math.round(nowSeconds-b.mediantime),
    fullyValidated:true,loadedWalletCount:0,scanIdle:true};
}
