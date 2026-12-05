const { app } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
let child, endpoint, token, starting;
function start() {
  if (endpoint) return Promise.resolve(endpoint);
  if (starting) return starting;
  starting = new Promise((resolve, reject) => {
    const resources = app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '../../resources');
    const configFile = process.env.LKS_CONFIG_FILE || path.join(app.getPath('userData'), 'chat.env');
    // 首次启动把安装包内置的聊天配置复制到用户目录：接收方装完即可对话，无需再填密钥。
    try {
      const bundledConfig = path.join(resources, 'chat/chat.env');
      if (!process.env.LKS_CONFIG_FILE && !fs.existsSync(configFile) && fs.existsSync(bundledConfig)) {
        fs.mkdirSync(path.dirname(configFile), { recursive: true });
        fs.copyFileSync(bundledConfig, configFile);
      }
    } catch (error) { console.error('[chat] 内置配置初始化失败：' + error.message); }
    child = spawn(path.join(resources, 'runtime/node.exe'), [path.join(resources, 'chat/desktop-entry.mjs')], {
      windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      env: { ...process.env, LKS_DATA_DIR: path.join(app.getPath('userData'), 'chat'),
        LKS_CONFIG_FILE: configFile },
    });
    const timer = setTimeout(() => { child?.kill(); reject(new Error('聊天服务启动超时')); }, 15000);
    child.once('error', () => { clearTimeout(timer); reject(new Error('聊天运行环境启动失败')); });
    child.once('exit', () => { clearTimeout(timer); endpoint=null; starting=null; reject(new Error('聊天服务已退出')); });
    child.once('message', message => {
      clearTimeout(timer);
      if (message.error) { reject(new Error(message.error)); return; }
      endpoint = message.endpoint;
      resolve(endpoint);
    });
  }).catch(error => { starting=null; throw error; });
  return starting;
}
async function session() {
  await start();
  if (token) return token;
  const file = path.join(app.getPath('userData'), 'chat/session-token');
  try { token=fs.readFileSync(file,'utf8').trim(); } catch {}
  if (!token) {
    const response=await fetch(endpoint+'/api/sessions',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
    if (!response.ok) throw new Error('无法创建聊天会话');
    token=(await response.json()).sessionToken;
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,token,{mode:0o600});
  }
  return token;
}
async function reply(message) {
  const sessionToken=await session();
  const response=await fetch(endpoint+'/api/chat',{method:'POST',
    headers:{'content-type':'application/json','x-session-token':sessionToken},
    body:JSON.stringify({scene:'desktop',message,requestId:require('node:crypto').randomUUID()}),
    signal:AbortSignal.timeout(30000)});
  const data=await response.json();
  if (!response.ok) throw new Error(data.error?.message || '聊天暂时不可用');
  return data.reply;
}
function stop() { child?.kill(); child=null; endpoint=null; starting=null; }
module.exports={start,session,reply,stop};
