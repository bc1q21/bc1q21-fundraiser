// Inactive development-only operator adapter. Explicit injected fixture;
// no Unix socket, filesystem, RPC, credential, generic proxy or write path.
import {validateOwnerReadRequest,makeOwnerReadResponse} from '../src/owner-pilot-handoff.mjs';
export async function performOwnerReadRehearsal(request,{fixtureOnly=false,operatorApproved=false,reader,now=()=>Date.now()}={}){
  if(fixtureOnly!==true||operatorApproved!==true||typeof reader?.execute!=='function')throw Error('Rehearsal unavailable');
  validateOwnerReadRequest(request,now());
  const result=await reader.execute(request.operation,{...request.body});
  if(result?.status!==200)throw Error('Rehearsal read unavailable');
  return makeOwnerReadResponse(request,result.body,now());
}
