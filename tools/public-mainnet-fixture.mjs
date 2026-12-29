// Read-only QA, not discovery for signing. The fixed P2SH script hash of
// all zeroes is a publicly documented example; no keys or funds involved.
// Never add arbitrary address inputs or use this as a public relay.
const fail=s=>{throw Error(s);};
const ID=/^[0-9a-f]{64}$/;
const MAX=2100000000000000;
const int=(n,min=0,max=MAX)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export const FIXTURE_ADDRESS='31h1vYVSYuKP6AhS86fbRdMw9XHieotbST';
export const FIXTURE_SCRIPT='a914'+'00'.repeat(20)+'87';
const fields=['funded_txo_count','spent_txo_count','funded_txo_sum','spent_txo_sum','tx_count'];
const sum=(values)=>{const n=values.reduce((a,b)=>a+b,0);if(!int(n))fail('Fixture total exceeds range');return n;};
export async function probePublicMainnetFixture({primary,secondary,bitcoin,maxRows=16,deadlineMs=60000,pause=()=>Promise.resolve()}={}){
  if(![primary,secondary].every(p=>p&&['tip','utxos','stats','raw'].every(k=>typeof p[k]==='function'))||
    !bitcoin||typeof bitcoin.Transaction?.fromRaw!=='function'||!int(maxRows,1,16)||
    !int(deadlineMs,100,60000)||typeof pause!=='function')fail('Bounded fixed-fixture probe configuration required');
  const controller=new AbortController(),signal=AbortSignal.any([controller.signal,AbortSignal.timeout(deadlineMs)]);
  const end=performance.now()+deadlineMs;let requests=0;
  const check=()=>{if(signal.aborted||performance.now()>=end)fail('Fixture deadline exceeded');};
  const call=async(provider,method,...args)=>{
    check();if(++requests>12+2*maxRows)fail('Fixture request budget exceeded');
    const answer=await provider[method](...args,signal);check();return answer;
  };
  const both=async(method,...args)=>Promise.all([call(primary,method,...args),call(secondary,method,...args)]);
  const tip=async()=>{
    const [a,b]=await both('tip');
    if(typeof a!=='string'||!ID.test(a)||a!==b)fail('Fixture explorer tip disagreement');
    return a;
  };
  function normalize(raw,stats){
    if(!Array.isArray(raw)||raw.length<1||raw.length>maxRows||stats?.address!==FIXTURE_ADDRESS)fail('Nonempty bounded fixture unavailable');
    const counts=o=>{if(!o||!fields.every(k=>int(o[k])))fail('Invalid fixture statistics');return fields.map(k=>o[k]);};
    const chain=counts(stats.chain_stats),pending=counts(stats.mempool_stats);
    if(pending.some(Boolean))fail('Fixture has pending activity; defer');
    if(chain[1]>chain[0]||chain[3]>chain[2]||chain[0]-chain[1]!==raw.length)fail('Fixture count mismatch');
    const seen=new Set();
    const rows=raw.map(r=>{
      if(typeof r?.txid!=='string'||!ID.test(r.txid)||!int(r.vout,0,0xfffffffe)||!int(r.value,1)||
        r.status?.confirmed!==true||!int(r.status.block_height,1,0xffffffff)||
        typeof r.status.block_hash!=='string'||!ID.test(r.status.block_hash))fail('Malformed confirmed fixture row');
      const key=r.txid+':'+r.vout;if(seen.has(key))fail('Duplicate fixture output');seen.add(key);
      return {txid:r.txid,vout:r.vout,value:r.value,blockHeight:r.status.block_height,blockHash:r.status.block_hash};
    }).sort((a,b)=>a.txid.localeCompare(b.txid)||a.vout-b.vout);
    if(sum(rows.map(r=>r.value))!==chain[2]-chain[3])fail('Fixture value mismatch');
    return {rows,chain};
  }
  const view=async()=>{
    const [a,b]=await both('utxos',FIXTURE_ADDRESS);
    const [as,bs]=await both('stats',FIXTURE_ADDRESS);
    const first=normalize(a,as),second=normalize(b,bs);
    if(!same(first,second))fail('Fixture explorers disagree');
    return first;
  };
  try{
    const start=await tip(),before=await view(),parents=new Map();let parentBytes=0;
    for(const row of before.rows){
      if(!parents.has(row.txid)){
        await pause();check();
        const pair=await both('raw',row.txid);
        if(!pair.every(raw=>typeof raw==='string'&&raw.length<=2000000&&/^(?:[0-9a-f]{2})+$/.test(raw))||
          pair[0]!==pair[1])fail('Fixture raw parent disagreement');
        parentBytes+=pair[0].length/2;if(parentBytes>8000000)fail('Fixture parent budget exceeded');
        const tx=bitcoin.Transaction.fromRaw(bitcoin.hex.decode(pair[0]),{allowUnknownInputs:true,allowUnknownOutputs:true});
        if(tx.id!==row.txid||tx.hex!==pair[0])fail('Fixture parent ID/serialization mismatch');
        parents.set(row.txid,tx);
      }
      const tx=parents.get(row.txid);
      if(row.vout>=tx.outputsLength)fail('Fixture raw output missing');
      const output=tx.getOutput(row.vout);
      if(output.amount!==BigInt(row.value)||bitcoin.hex.encode(output.script)!==FIXTURE_SCRIPT)fail('Fixture raw output mismatch');
    }
    const after=await view(),finish=await tip();
    if(!same(before,after)||start!==finish)fail('Fixture data changed during probe; defer');
    check();
    return {scope:'public-fixture-only',address:FIXTURE_ADDRESS,script:FIXTURE_SCRIPT,tip:start,
      rows:before.rows,totalSats:sum(before.rows.map(r=>r.value)),requests,parents:parents.size,
      publicIndexesAgree:true,rawOutputsVerified:true,coreVerified:false,complete:false};
  }finally{controller.abort();}
}
