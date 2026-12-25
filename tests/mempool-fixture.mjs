// Test-only Esplora-shaped ledger. Populate from independently recorded test
// transactions (not scantxoutset). No external requests. A distinct Core
// chainstate scan checks this enumerator's complete output in connected tests.
import assert from 'node:assert/strict';
const json=x=>new Response(JSON.stringify(x),{headers:{'content-type':'application/json'}});
const plain=x=>new Response(x,{headers:{'content-type':'text/plain'}});
const blank=()=>({funded_txo_count:0,spent_txo_count:0,funded_txo_sum:0,spent_txo_sum:0,tx_count:0});
export function createMempoolFixture(rpc,origin="https://mempool.space"){
  assert.ok(["https://mempool.space","https://blockstream.info"].includes(origin));
  const known=new Set();let omitted=null,unavailable=false,requests=0;
  return {
    capture(){for(const id of rpc('getrawmempool'))known.add(id);},
    add(id){known.add(id);},
    omit(id){omitted=id;},
    unavailable(value){unavailable=value;},
    count(){return requests;},
    async fetcher(url,opts){
      assert.ok(opts.signal&&!opts.signal.aborted);
      const u=new URL(url);assert.equal(u.origin,origin);
      assert.equal(u.search,'');assert.equal(u.hash,'');assert.equal(opts.method,'GET');
      assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');
      assert.equal(opts.referrerPolicy,'no-referrer');assert.deepEqual(Object.keys(opts.headers),['Accept']);
      assert.equal(opts.body,undefined);requests++;
      if(unavailable)return new Response('temporarily unavailable',{status:429});
      if(u.pathname==='/api/blocks/tip/hash')return plain(rpc('getbestblockhash'));
      const raw=/^\/api\/tx\/([0-9a-f]{64})\/hex$/.exec(u.pathname);
      if(raw){assert.ok(known.has(raw[1]));return plain(rpc('getrawtransaction',raw[1],0));}
      const route=/^\/api\/address\/([A-Za-z0-9]{14,90})(\/utxo)?$/.exec(u.pathname);
      assert.ok(route);const address=route[1],wantRows=Boolean(route[2]);
      const chain=blank(),mempool=blank(),chainTx=new Set(),mempoolTx=new Set(),funded=new Map();
      // Include newly broadcast synthetic mempool transactions before the
      // browser tests its unconfirmed receipt gate, even before the test
      // orchestrator captures/mines that transaction.
      for(const id of rpc('getrawmempool'))known.add(id);
      const txs=[...known].filter(id=>id!==omitted).map(id=>rpc('getrawtransaction',id,true));
      function bucket(t){return t.confirmations>0?[chain,chainTx]:[mempool,mempoolTx];}
      for(const t of txs){
        const [s,seen]=bucket(t),confirmed=t.confirmations>0;
        for(const v of t.vout){
          if(v.scriptPubKey?.address!==address)continue;
          const value=Math.round(v.value*1e8),key=t.txid+':'+v.n;
          s.funded_txo_count++;s.funded_txo_sum+=value;seen.add(t.txid);
          funded.set(key,{txid:t.txid,vout:v.n,value,status:confirmed?{confirmed,block_hash:t.blockhash,block_height:rpc('getblockheader',t.blockhash).height}:{confirmed:false}});
        }
      }
      for(const t of txs){
        const [s,seen]=bucket(t);
        for(const v of t.vin){
          const key=v.txid+':'+v.vout,row=funded.get(key);
          if(!row)continue;
          s.spent_txo_count++;s.spent_txo_sum+=row.value;seen.add(t.txid);funded.delete(key);
        }
      }
      chain.tx_count=chainTx.size;mempool.tx_count=mempoolTx.size;
      return wantRows?json([...funded.values()]):json({address,chain_stats:chain,mempool_stats:mempool});
    }
  };
}
