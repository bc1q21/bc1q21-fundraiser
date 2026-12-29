// Temporary, hash-pinned stage-only Node preload. Does not read credential
// contents, alter requests/responses, initiate requests or change the runner.
import {lstatSync,writeSync} from 'node:fs';

const dir='/run/credentials/bc1q21-fundraiser-stage.service';
const control='/etc/bc1q21-fundraiser';
const uid=process.getuid();
const safeError=e=>{
  const code=e?.cause?.code??e?.code??e?.name;
  return ['ENOENT','EACCES','EPERM','ECONNREFUSED','ETIMEDOUT','ENETUNREACH','ENOTFOUND',
    'EAI_AGAIN','CERT_HAS_EXPIRED','UNABLE_TO_VERIFY_LEAF_SIGNATURE','SELF_SIGNED_CERT_IN_CHAIN',
    'UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET','AbortError','TimeoutError'].includes(code)?code:'other';
};
const metadata=path=>{
  try{
    const s=lstatSync(path);
    return {present:true,regular:s.isFile(),directory:s.isDirectory(),
      privateMode:(s.mode&0o077)===0,rootOwned:s.uid===0,
      serviceOwned:s.uid===uid,notGroupWorldWritable:(s.mode&0o022)===0,
      size:s.isFile()?s.size:null};
  }catch(e){return {present:false,error:safeError(e)};}
};
const evidence={context:{node24:process.versions.node.split('.')[0]==='24',
  nonRoot:uid!==0,credentialDirMatches:process.env.CREDENTIALS_DIRECTORY===dir,
  expectedArgument:process.argv.length===3&&process.argv[2]==='--owner-approved-fixed-readonly-stage'},
  approval:metadata(dir+'/stage-approval'),reader:metadata(dir+'/core-reader'),
  control:metadata(control),stopMarker:metadata(control+'/stage-stop'),
  requestCount:0,lastRequest:null};
const methods=new Set(['getblockchaininfo','getchainstates','validateaddress','getblockhash',
  'getrawtransaction','decoderawtransaction','gettxout','getnetworkinfo']);
const originalFetch=globalThis.fetch;
globalThis.fetch=async function(input,options){
  let kind='other',method=null;
  try{
    const u=new URL(input);
    if(u.origin==='http://127.0.0.1:8332'){
      kind='core';const name=JSON.parse(options?.body)?.method;
      method=methods.has(name)?name:'other';
    }else if(u.protocol==='https:'&&['mempool.space','blockstream.info'].includes(u.hostname)){
      kind=u.hostname;
    }
  }catch{}
  const item={kind,method,httpStatus:null,error:null};
  evidence.requestCount++;evidence.lastRequest=item;
  try{
    const response=await originalFetch.call(this,input,options);
    item.httpStatus=response.status;
    return response;
  }catch(e){item.error=safeError(e);throw e;}
};
process.once('exit',code=>{
  try{writeSync(2,'FIXED_READONLY_STAGE_DIAGNOSTIC '+JSON.stringify({...evidence,exitCode:code})+'\n');}
  catch{}
});
