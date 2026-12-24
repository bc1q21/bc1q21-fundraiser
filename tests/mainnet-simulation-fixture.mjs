// Entirely in-memory simulation, never delegates to real Core, wallets,
// remote indexes or fetch. Mainnet encoding only; fabricated prevouts.
globalThis.window=globalThis;
await import('../src/contract-engine.mjs');
const b=globalThis.btcSigner;
const hex=b.hex;
const scriptOf=address=>hex.encode(b.OutScript.encode(b.Address(b.NETWORK).decode(address)));
const blank=()=>({funded_txo_count:0,spent_txo_count:0,funded_txo_sum:0,spent_txo_sum:0,tx_count:0});
export function createMainnetSimulationFixture({automaticDeposit=true,allowPendingFunding=false}={}){
  const parents=new Map(),spent=new Set(),matured=new Set(),calls=[],submitted=[];
  let mtp=Math.floor(Date.now()/1000)-60,height=101,tip='aa'.repeat(32),seq=1,enabled=true,uncertain=false,deny=false;
  const block='bb'.repeat(32),key=(id,i)=>id+':'+i;
  function parse(raw){const t=b.Transaction.fromRaw(hex.decode(raw));if(t.hex!==raw)throw Error('Noncanonical transaction');return t;}
  function fakeDeposit(address,value,confirmed=true){
    const t=new b.Transaction();const nonce=new Uint8Array(32);new DataView(nonce.buffer).setUint32(0,seq++);
    t.addInput({txid:nonce,index:0,sequence:0xfffffffd});t.addOutput({script:hex.decode(scriptOf(address)),amount:BigInt(value)});
    parents.set(t.id,{tx:t,confirmed});return t.id;
  }
  function find(address){
    const script=scriptOf(address),rows=[];
    for(const [txid,p] of parents)for(let vout=0;vout<p.tx.outputsLength;vout++){
      const out=p.tx.getOutput(vout);if(hex.encode(out.script)!==script)continue;
      rows.push({txid,vout,value:Number(out.amount),status:p.confirmed?{confirmed:true,block_height:100,block_hash:block}:{confirmed:false}});
    }
    return rows;
  }
  function available(address){return find(address).filter(r=>!spent.has(key(r.txid,r.vout)));}
  function total(t){
    let input=0n,output=0n;const used=new Set();
    for(let i=0;i<t.inputsLength;i++){
      const x=t.getInput(i),id=hex.encode(x.txid),k=key(id,x.index),p=parents.get(id);
      if(!p||(!p.confirmed&&!allowPendingFunding)||spent.has(k)||used.has(k)||x.index>=p.tx.outputsLength)throw Error('Synthetic prevout unavailable');
      used.add(k);input+=p.tx.getOutput(x.index).amount;
    }
    for(let i=0;i<t.outputsLength;i++)output+=t.getOutput(i).amount;
    const fee=Number(input-output);if(!Number.isSafeInteger(fee)||fee<=0)throw Error('Synthetic fee invalid');
    return {fee,used};
  }
  const rpc=async(method,...args)=>{
    calls.push(method);
    switch(method){
      case 'getblockchaininfo':return {chain:'main',initialblockdownload:false,headers:height,blocks:height,bestblockhash:tip,mediantime:mtp};
      case 'getchainstates':return {headers:height,chainstates:[{validated:true,blocks:height,bestblockhash:tip}]};
      case 'validateaddress':{
        const address=args[0],script=scriptOf(address);
        if(automaticDeposit&&script.startsWith('0014')&&find(address).length===0)fakeDeposit(address,30000);
        return {isvalid:true,address,scriptPubKey:script};
      }
      case 'getblockhash':return block;
      case 'getrawtransaction':{const p=parents.get(args[0]);if(!p)throw Error('Synthetic parent unavailable');return p.tx.hex;}
      case 'decoderawtransaction':{
        const t=parse(args[0]);let vsize;try{vsize=t.vsize;}catch{vsize=t.hex.length/2;}return {txid:t.id,vsize,vin:Array.from({length:t.inputsLength},(_,i)=>({txid:hex.encode(t.getInput(i).txid)})),
          vout:Array.from({length:t.outputsLength},(_,i)=>({n:i,value:Number(t.getOutput(i).amount)/1e8,scriptPubKey:{hex:hex.encode(t.getOutput(i).script)}}))};
      }
      case 'gettxout':{
        const [id,i]=args,p=parents.get(id);if(!p||spent.has(key(id,i))||i>=p.tx.outputsLength)return null;
        const o=p.tx.getOutput(i);return {bestblock:tip,confirmations:p.confirmed?height-99:0,coinbase:false,value:Number(o.amount)/1e8,scriptPubKey:{hex:hex.encode(o.script)}};
      }
      case 'testmempoolaccept':{
        const t=parse(args[0][0]);if(args[1]!==0.01)throw Error('Wrong max fee cap');
        if(deny)return [{txid:t.id,allowed:false}];
        try{const {fee}=total(t);if(t.lockTime>=mtp)throw Error('Premature');
          return [{txid:t.id,allowed:true,vsize:t.vsize,fees:{base:fee/1e8}}];}
        catch{return [{txid:t.id,allowed:false}];}
      }
      case 'sendrawtransaction':{
        if(args[1]!==0.01||args[2]!==0)throw Error('Wrong caps');
        const t=parse(args[0]),{used}=total(t);for(const id of used)spent.add(id);
        parents.set(t.id,{tx:t,confirmed:false});submitted.push(t.id);
        if(uncertain)throw Error('Synthetic transport failure after submission');
        return t.id;
      }
      default:throw Error('Unexpected simulated RPC');
    }
  };
  const fetcher=async(url,opts)=>{
    const u=new URL(url);if(!['mempool.space','blockstream.info'].includes(u.hostname)||opts.credentials!=='omit')throw Error('Unexpected index request');
    if(u.pathname==='/api/blocks/tip/hash')return new Response(tip);
    const route=/^\/api\/address\/([A-Za-z0-9]+)(\/utxo)?$/.exec(u.pathname);if(!route)throw Error('Unexpected synthetic index route');
    const address=route[1],all=find(address);
    if(route[2])return new Response(JSON.stringify(available(address)),{headers:{'content-type':'application/json'}});
    const chain_stats=blank(),mempool_stats=blank();
    for(const r of all){const s=r.status.confirmed?chain_stats:mempool_stats;s.tx_count++;s.funded_txo_count++;s.funded_txo_sum+=r.value;
      if(spent.has(key(r.txid,r.vout))){s.spent_txo_count++;s.spent_txo_sum+=r.value;}}
    return new Response(JSON.stringify({address,chain_stats,mempool_stats}),{headers:{'content-type':'application/json'}});
  };
  function advanceBlock(){height++;mtp+=60;tip=height.toString(16).padStart(64,'0');}
  function confirm(){for(const p of parents.values())p.confirmed=true;}
  function mature(address,date){mtp=Math.floor(Date.parse(date+'T00:00:00Z')/1000)+3600;height++;tip='cc'.repeat(32);confirm();fakeDeposit(address,20000);fakeDeposit(address,30000);}
  function simulateMaturity(address,date){
    const time=Date.parse(date+'T00:00:00Z');
    if(automaticDeposit||!enabled||matured.has(address)||!scriptOf(address).startsWith('a914')||
       !available(address).some(r=>r.status.confirmed)||!Number.isFinite(time)||new Date(time).toISOString().slice(0,10)!==date||time/1000<=mtp||date>'2038-01-18')throw Error('Invalid simulated maturity');
    matured.add(address);mature(address,date);
    return {rehearsal:true,accepted:true};
  }
  function simulatePayment(address,value){
    if(automaticDeposit||!enabled||!scriptOf(address).startsWith('0014')||find(address).length!==0||!Number.isSafeInteger(value)||value<11390||value>100000000)throw Error('Invalid synthetic payment');
    fakeDeposit(address,value);
    return {rehearsal:true,accepted:true};
  }
  // Only a submitted synthetic single-output release is observable here.
  // No actual node or generic RPC surface.
  function simulatedReleaseStatus(txid){
    const p=parents.get(txid);
    if(!enabled||!submitted.includes(txid)||!p||p.tx.outputsLength!==1)throw Error('Synthetic release unavailable');
    const out=p.tx.getOutput(0),scriptPubKey=hex.encode(out.script);
    if(!/^0014[0-9a-f]{40}$/.test(scriptPubKey))throw Error('Not a synthetic release output');
    return {rehearsal:true,txid,confirmed:p.confirmed,value:Number(out.amount),scriptPubKey};
  }
  return {rpc,fetcher,calls,submitted,fakeDeposit,confirm,mature,advanceBlock,simulatePayment,simulateMaturity,simulatedReleaseStatus,wallClock:()=>mtp*1000+60000,
    enabled:()=>enabled,stop:()=>{enabled=false;},uncertain:()=>{uncertain=true;},deny:()=>{deny=true;},
    output:(id,i)=>rpc('gettxout',id,i,true)};
}
