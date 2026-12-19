// Read-only isolated mainnet node readiness. Never provisions or scans.
import {connectPrivateStaging} from './private-staging-rpc.mjs';
const [flag,datadir,port,...extra]=process.argv.slice(2);
if(flag!=='--check-private-staging'||!datadir||!port||extra.length)
  throw Error('Usage: node tools/staging-readiness.mjs --check-private-staging ABSOLUTE_STAGING_DATADIR NONSTANDARD_RPC_PORT');
try{
  const {readiness}=await connectPrivateStaging(datadir,port);
  console.log(JSON.stringify({ready:true,...readiness},null,2));
}catch{
  console.error('Dedicated staging readiness failed. No scan, wallet operation or broadcast attempted. Inspect the isolated staging configuration.');
  process.exitCode=1;
}
