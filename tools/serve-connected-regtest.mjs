// Explicit, local-only, isolated regtest development mode.
import {createRegtestRpc} from '../server/regtest-rpc.mjs';
import {createRegtestRelay} from '../server/relay.mjs';
const port=Number(process.env.PORT||8766);
if(!Number.isInteger(port)||port<1024||port>65535||!process.env.REGTEST_RPC_PORT||!process.env.REGTEST_COOKIE_FILE)throw Error('Specify isolated REGTEST_RPC_PORT and REGTEST_COOKIE_FILE');
const rpc=await createRegtestRpc({port:Number(process.env.REGTEST_RPC_PORT),cookieFile:process.env.REGTEST_COOKIE_FILE});
const server=createRegtestRelay({rpc});
server.listen(port,'127.0.0.1',()=>console.log('Connected regtest only: http://127.0.0.1:'+port+'/web/index.html'));
