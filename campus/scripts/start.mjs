import { mkdirSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import { createApp } from '../chat-service/src/server.mjs'
import { createStore } from '../chat-service/src/store.mjs'
import { createProvider } from '../chat-service/src/provider.mjs'
import { createServer, preview } from 'vite'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dev = process.argv.includes('--dev')
if (!dev && !existsSync(resolve(root,'dist/index.html'))) {
  console.error('请先执行 npm run build，再执行 npm start。')
  process.exit(1)
}
const port = Number(process.env.PORT || 8787)
if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 5194) {
  throw new Error('聊天 PORT 必须在 1024—65535 之间，且不能与场景端口 5194 相同。')
}
const dataDir = resolve(process.env.DATA_DIR || resolve(root,'.data'))
mkdirSync(dataDir,{recursive:true})
const provider = createProvider()
const chat = createApp({store:createStore(resolve(dataDir,'chat.sqlite')),provider})
let site
async function stop() {
  if (site) {
    if (dev) await site.close()
    else await new Promise(resolveClose=>site.httpServer.close(resolveClose))
  }
  chat.close()
  chat.closeIdleConnections()
}
try {
  chat.listen(port,'127.0.0.1')
  await once(chat,'listening')
  const config = {root,configFile:resolve(root,'vite.config.mjs')}
  site = dev ? await createServer(config) : await preview(config)
  if(dev)await site.listen()
  console.log(`校园场景：http://127.0.0.1:5194/  聊天模式：${provider.mode}`)
  console.log('点击“我的座位”，坐稳后点前桌肩膀或红围巾，即可聊天。')
  console.log('请保持此终端运行；按 Ctrl+C 停止场景和聊天服务。')
} catch (error) {
  await stop()
  console.error(`启动失败：${error.code || error.message}。请检查端口或本地配置。`)
  process.exitCode=1
}
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{void stop()})
