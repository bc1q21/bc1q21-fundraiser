// Same-origin regtest transport. Never accepts a private package or campaign.
export function createNodeClient({fetcher=globalThis.fetch,signal=()=>undefined,productionCandidate=false,mainnetRehearsal=false}={}){
  if(mainnetRehearsal===true&&productionCandidate!==true)throw Error('Mainnet rehearsal requires candidate mode');
  const network=mainnetRehearsal===true?'mainnet':'regtest';
  async function call(op,body,maxBytes=128000000){
    const controller=new AbortController(),outer=signal();
    const abort=()=>controller.abort();if(outer?.aborted)abort();else outer?.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(abort,45000);
    try{
      const response=await fetcher('../api/'+op,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(body),cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
      if(!response.ok)throw Error('Node request unavailable');
      let n=0;const chunks=[],reader=response.body.getReader();
      try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>maxBytes){await reader.cancel();throw Error('Node response exceeds limit');}chunks.push(value);}}finally{reader.releaseLock();}
      const bytes=new Uint8Array(n);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.byteLength;}
      const data=JSON.parse(new TextDecoder().decode(bytes));
      if(mainnetRehearsal===true&&data?.rehearsal!==true)throw Error('Not an isolated rehearsal response');
      return data;
    }finally{clearTimeout(timer);outer?.removeEventListener('abort',abort);}
  }
  function txBody(tx){return {hex:tx.hex,txid:tx.txid,feeSats:tx.feeSats};}
  async function scoped(op,address){
    const data=await call(op,{address},18000000);
    if(data?.network!==network||data.fresh!==true||data.complete!==false||data.confirmedComplete!==undefined||
      data.coverage!=='verified-known-outputs'||data.completenessSource!=='external-index-unverified'||
      data.coreVerifiedReturnedOutputs!==true||data.publicIndexAgreement!==true||
      data.address!==address||!Array.isArray(data.utxos)||data.utxos.length>100)throw Error('Invalid scoped snapshot');
    return data;
  }
  return {
    async simulateMaturity(address,date){if(!mainnetRehearsal)throw Error('Simulation only');const data=await call('simulate-maturity',{address,date},4096);if(data.accepted!==true)throw Error('Synthetic maturity failed');return data;},
    async simulatePayment(address,valueSats){if(!mainnetRehearsal)throw Error('Simulation only');const data=await call('simulate-payment',{address,valueSats},4096);if(data.accepted!==true)throw Error('Synthetic payment failed');return data;},
    async simulatedReleaseStatus(txid){
      if(!mainnetRehearsal)throw Error('Simulation only');
      const data=await call('simulate-release-status',{txid},4096);
      if(data.txid!==txid||typeof data.confirmed!=='boolean'||!Number.isSafeInteger(data.value)||data.value<=0||!/^0014[0-9a-f]{40}$/.test(data.scriptPubKey))throw Error('Invalid simulated release status');
      return data;
    },
    async tip(){const data=await call('tip',{});if(data.network!==network||!Number.isSafeInteger(data.medianTimePast))throw Error('Incorrect network');return data;},
    async snapshot(address){if(mainnetRehearsal)throw Error('Full snapshot unavailable');const data=await call('snapshot',{address});if(data.network!==network||data.fresh!==true||data.complete!==true||data.coverage==='verified-known-outputs'||data.completenessSource==='external-index-unverified')throw Error('Invalid snapshot');return data;},
    // A separate test-only call. Never fall back to a full or a single-index
    // view, and never send a private package or arbitrary request object.
    async releaseWindow(address){return scoped('release-window',address);},
    async fundingWindow(address){if(!productionCandidate)throw Error('Candidate only');return scoped('funding-window',address);},
    async receipt(txid){if(!productionCandidate)throw Error('Candidate only');const data=await call('receipt',{txid},65536);
      if(data?.network!==network||data.coverage!=='exact-confirmed-outpoint'||data.txid!==txid||data.vout!==0)throw Error('Invalid exact receipt');
      return data;},
    async preflight(tx){const data=await call('preflight',txBody(tx));if(data.allowed!==true||data.txid!==tx.txid||data.feeSats!==tx.feeSats)throw Error('Preflight not accepted');return data;},
    async broadcast(tx){const data=await call('broadcast',{...txBody(tx),approved:true});if(data.accepted!==true||data.txid!==tx.txid)throw Error('Submission not confirmed');return data;}
  };
}
