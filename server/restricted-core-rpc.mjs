// Dedicated credential transport for deployment rehearsal. Mainnet is
// reader and separately gated one-shot pilot writer, no public entry point.
import {open,constants} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import {RegtestRpcRejected} from './regtest-rpc.mjs';
import {PRIVATE_READER_CREDENTIAL,validPrivateReaderCredential,PRIVATE_SUBMITTER_CREDENTIAL,validPrivateSubmitterCredential} from './systemd-reader-credential.mjs';

export const CORE_READ_METHODS=Object.freeze(['getblockchaininfo','getchainstates','validateaddress','getblockhash','getrawtransaction','decoderawtransaction','gettxout']);
export const CORE_REGTEST_METHODS=Object.freeze([...CORE_READ_METHODS,'testmempoolaccept','sendrawtransaction']);
// Dedicated writer needs no UTXO enumeration or parent lookups. Both
// credentials have enough read access to verify the same chain tip.
export const CORE_SUBMISSION_METHODS=Object.freeze(['getblockchaininfo','getchainstates','decoderawtransaction','testmempoolaccept','sendrawtransaction']);
const ID=/^[0-9a-f]{64}$/,ADDRESS=/^[0-9A-Za-z]{14,90}$/,HEX=/^(?:[0-9a-f]{2})+$/;
const fail=()=>{throw Error('Restricted Core transport unavailable');};
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
function methodParams(method,p,strictSubmission=false){
  const raw=x=>typeof x==='string'&&x.length<=2000000&&HEX.test(x);
  switch(method){
    case 'getblockchaininfo':case 'getchainstates':return p.length===0;
    case 'validateaddress':return p.length===1&&typeof p[0]==='string'&&ADDRESS.test(p[0]);
    case 'getblockhash':return p.length===1&&int(p[0],0,0xffffffff);
    case 'getrawtransaction':return p.length===3&&typeof p[0]==='string'&&ID.test(p[0])&&p[1]===0&&typeof p[2]==='string'&&ID.test(p[2]);
    case 'decoderawtransaction':return p.length===1&&raw(p[0]);
    case 'gettxout':return p.length===3&&typeof p[0]==='string'&&ID.test(p[0])&&int(p[1],0,0xfffffffe)&&p[2]===true;
    case 'testmempoolaccept':return (strictSubmission?p.length===2&&p[1]===0.01:p.length===1)&&Array.isArray(p[0])&&p[0].length===1&&raw(p[0][0])&&p[0][0].length<=200000;
    case 'sendrawtransaction':return p.length===3&&raw(p[0])&&p[0].length<=200000&&p[1]===0.01&&p[2]===0;
    default:return false;
  }
}
async function credential(path,user,privateReader=false,privateSubmitter=false){
  if(typeof path!=='string'||!isAbsolute(path))fail();
  const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
  try{
    const st=await f.stat();
    if(!st.isFile()||st.size>128||st.size<65)fail();
    if(privateReader){if(!await validPrivateReaderCredential(f,path,st))fail();}
    else if(privateSubmitter){if(!await validPrivateSubmitterCredential(f,path,st))fail();}
    else if((st.mode&0o077)!==0||(typeof process.getuid==='function'&&st.uid!==0&&st.uid!==process.getuid()))fail();
    const s=(await f.readFile('utf8')).trim();
    if(!new RegExp('^'+user+':[0-9a-f]{64}$').test(s))fail();
    return Buffer.from(s).toString('base64');
  }finally{await f.close();}
}
// Both a synced tip and a fully validated active chainstate are required.
// Comparing both to the same tip rejects a chain that changes during readiness.
export async function verifyRestrictedCoreReadiness(rpc,network,{now=()=>Date.now()}={}){
  if(!['mainnet','regtest'].includes(network)||typeof rpc!=='function')fail();
  const tip=await rpc('getblockchaininfo'),states=await rpc('getchainstates'),after=await rpc('getblockchaininfo');
  const expected=network==='mainnet'?'main':'regtest';
  const valid=b=>b?.chain===expected&&b.initialblockdownload===false&&
    int(b.blocks,0,0xffffffff)&&b.headers===b.blocks&&ID.test(b.bestblockhash||'')&&int(b.mediantime,500000000,0xffffffff);
  if(!valid(tip)||!valid(after)||after.blocks!==tip.blocks||after.bestblockhash!==tip.bestblockhash||
    after.mediantime!==tip.mediantime||states?.headers!==tip.headers||!Array.isArray(states.chainstates)||states.chainstates.length!==1)fail();
  const s=states.chainstates[0];
  if(s?.validated!==true||s.blocks!==tip.blocks||s.bestblockhash!==tip.bestblockhash)fail();
  if(network==='mainnet'&&(!Number.isFinite(now())||now()/1000-tip.mediantime>21600||tip.mediantime>now()/1000+7200))fail();
  return Object.freeze({network,height:tip.blocks,hash:tip.bestblockhash,medianTimePast:tip.mediantime,validated:true});
}
export async function createRestrictedCoreRpc({network,operatorApproved=false,mainnetReadOnly=false,port,credentialFile,
  timeoutMs=5000,maxBytes=4000000,privateReader=false}={}){
  if(typeof privateReader!=='boolean'||(privateReader&&(network!=='mainnet'||port!==8332||credentialFile!==PRIVATE_READER_CREDENTIAL))||operatorApproved!==true||!['mainnet','regtest'].includes(network)||
    (network==='mainnet'&&mainnetReadOnly!==true)||(network==='regtest'&&(mainnetReadOnly||port===8332))||
    !int(port,1024,65535)||!int(timeoutMs,1000,10000)||!int(maxBytes,1024,8000000))fail();
  const user=network==='mainnet'?'bc1q21fundraiser':'bc1q21fundraiser-test';
  return createTransport({network,user,port,credentialFile,timeoutMs,maxBytes,privateReader,methods:new Set(network==='mainnet'?CORE_READ_METHODS:CORE_REGTEST_METHODS),
    extraDeny:privateReader?['testmempoolaccept',['00'],0.01]:undefined});
}

// Phase 7D: actual authenticated HTTP on disposable regtest only.
// This regtest entry point never selects a live writer.
export async function createDedicatedRegtestRpc({network,role,operatorApproved=false,port,credentialFile,timeoutMs=5000,maxBytes=4000000}={}){
  if(network!=='regtest'||operatorApproved!==true||!['reader','submitter'].includes(role)||port===8332||
     !int(port,1024,65535)||!int(timeoutMs,1000,10000)||!int(maxBytes,1024,8000000))fail();
  const write=role==='submitter';
  return createTransport({network,user:'bc1q21fundraiser-'+role+'-test',port,credentialFile,timeoutMs,maxBytes,
    methods:new Set(write?CORE_SUBMISSION_METHODS:CORE_READ_METHODS),strictSubmission:write,
    extraDeny:write?['gettxout','00'.repeat(32),0,true]:['testmempoolaccept',['00'],0.01]});
}
// Mainnet submitter is fixed to the private unit, loopback and a root-issued,
// time-limited exact-transaction approval. No caller-selected credential,
// port, fetcher or approval file. The composition never exposes raw RPC.
export async function createDedicatedMainnetSubmitRpc({network,operatorApproved=false,enabled,writesEnabled}={}){
  if(network!=='mainnet'||operatorApproved!==true||typeof enabled!=='function'||typeof writesEnabled!=='function'||
     enabled()!==true||writesEnabled()!==true)fail();
  const {loadPrivatePilotApproval}=await import('./mainnet-pilot-approval.mjs');
  const approval=await loadPrivatePilotApproval();
  const rpc=await createTransport({network,user:'bc1q21fundraiser-submit',port:8332,
    credentialFile:PRIVATE_SUBMITTER_CREDENTIAL,timeoutMs:5000,maxBytes:4000000,privateSubmitter:true,
    methods:new Set(CORE_SUBMISSION_METHODS),strictSubmission:true,extraDeny:['gettxout','00'.repeat(32),0,true]});
  return createAnchoredPilotWriter({approval,rpc,enabled,writesEnabled});
}

// The actual private writer and synthetic tests share this exact guard.
// The raw sender is never exposed as a generic RPC. The coordinator must
// supply its own synchronous post-marker deadline/permission check.
export function createAnchoredPilotWriter({approval,rpc,enabled,writesEnabled,wallClock=()=>Date.now()}={}){
  if(typeof approval?.allows!=='function'||typeof approval?.permitsHex!=='function'||typeof approval?.permitsAnchor!=='function'||
    typeof rpc!=='function'||typeof enabled!=='function'||typeof writesEnabled!=='function'||typeof wallClock!=='function')fail();
  let attempted=false,submitting=false,stopped=false;
  const live=()=>enabled()===true&&writesEnabled()===true;
  const allows=body=>live()&&!attempted&&!stopped&&approval.allows(body);
  const allowsAnchor=anchor=>live()&&!attempted&&!stopped&&approval.permitsAnchor(anchor);
  const guarded=async(method,...params)=>{
    if(!live()||attempted||stopped||method==='sendrawtransaction'||!CORE_SUBMISSION_METHODS.includes(method)||
      !methodParams(method,params,true))fail();
    const hex=method==='testmempoolaccept'?params[0]?.[0]:params[0];
    if(['decoderawtransaction','testmempoolaccept'].includes(method)&&!approval.permitsHex(hex))fail();
    return rpc(method,...params);
  };
  return Object.freeze({allows,allowsAnchor,
    rpc:async(method,...params)=>{if(submitting)fail();return guarded(method,...params);},
    submit:async(body,beforeDispatch)=>{
      if(submitting||!allows(body)||typeof beforeDispatch!=='function'||body?.approved!==true||!methodParams('sendrawtransaction',[body.hex,0.01,0],true))fail();
      // Copy only validated primitives before any await; never allow caller
      // mutation to change the bytes authorized by the callback.
      const exact=Object.freeze({hex:body.hex,txid:body.txid,feeSats:body.feeSats,approved:true});
      submitting=true;
      try{
        const check=()=>{if(!allows(exact)||beforeDispatch()!==true||!allows(exact))fail();};
        const anchor=await verifyRestrictedCoreReadiness(async(method,...params)=>{
          check();const result=await guarded(method,...params);check();return result;
        },'mainnet',{now:wallClock});
        if(!allowsAnchor(anchor))fail();
        check(); // no await between this check and raw send dispatch
        attempted=true;
        return await rpc('sendrawtransaction',exact.hex,0.01,0);
      }catch(e){stopped=true;throw e;}finally{submitting=false;}
    }});
}
async function createTransport({network,user,port,credentialFile,timeoutMs,maxBytes,methods,strictSubmission=false,extraDeny,privateReader=false,privateSubmitter=false}){
  const auth=await credential(credentialFile,user,privateReader,privateSubmitter),url='http://127.0.0.1:'+port+'/';
  let sequence=0,active=false;
  async function post(method,params,denyProbe=false){
    if(active)fail();active=true;
    try{
      const id=++sequence;
      const response=await fetch(url,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(timeoutMs),
        headers:{'content-type':'application/json','authorization':'Basic '+auth},
        body:JSON.stringify({jsonrpc:'2.0',id,method,params})});
      // Fixed, harmless, disallowed method is a private startup assertion,
      // never available to HTTP or callers. A 401 or successful reply fails.
      if(denyProbe){const denied=response.status===403;await response.body?.cancel();if(!denied)fail();return;}
      let bytes=0;const chunks=[];
      for await(const chunk of response.body){bytes+=chunk.length;if(bytes>maxBytes)fail();chunks.push(chunk);}
      let parsed;try{parsed=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{fail();}
      if(parsed?.id!==id)fail();
      if(parsed.error&&Number.isSafeInteger(parsed.error.code))throw new RegtestRpcRejected(parsed.error.code);
      if(!response.ok||parsed.error||!Object.hasOwn(parsed,'result'))fail();
      return parsed.result;
    }finally{active=false;}
  }
  const rpc=async(method,...params)=>{
    if(!methods.has(method)||!methodParams(method,params,strictSubmission))fail();
    return post(method,params);
  };
  await verifyRestrictedCoreReadiness(rpc,network);
  // Check Core itself enforces a whitelist, not merely our app-side list.
  await post('getnetworkinfo',[],true);
  // Harmless negative probes demonstrate actual role separation at Core.
  // Deliberately invalid raw hex cannot submit a transaction.
  if(extraDeny)await post(extraDeny[0],extraDeny.slice(1),true);
  return rpc;
}
