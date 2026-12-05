import fs from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { createApp } from './src/server.mjs';
import { createStore, ApiError } from './src/store.mjs';
import { createProvider } from './src/provider.mjs';
let env={};
try { env=parseEnv(fs.readFileSync(process.env.LKS_CONFIG_FILE,'utf8')); } catch(e) { if(e.code!=='ENOENT') throw e; }
const provider=env.DEEPSEEK_API_KEY ? createProvider({...env,MODEL_PROVIDER:'deepseek'}) :
  {mode:'unconfigured',complete:async()=>{throw new ApiError(503,'NOT_CONFIGURED','尚未配置聊天服务。请按安装说明添加本机私有配置。');}};
fs.mkdirSync(process.env.LKS_DATA_DIR,{recursive:true});
const server=createApp({store:createStore(path.join(process.env.LKS_DATA_DIR,'chat.sqlite')),provider});
server.listen(0,'127.0.0.1',()=>process.send?.({endpoint:'http://127.0.0.1:'+server.address().port}));
process.on('disconnect',()=>{server.close();server.closeAllConnections();});
process.on('SIGTERM',()=>{server.close();server.closeAllConnections();});
