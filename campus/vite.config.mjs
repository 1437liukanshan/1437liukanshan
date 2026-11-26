import { defineConfig } from 'vite'

const backendPort = Number(process.env.PORT || 8787)
if (!Number.isInteger(backendPort) || backendPort < 1024 || backendPort > 65535) {
  throw new Error('PORT 必须在 1024—65535 之间。')
}
const target = `http://127.0.0.1:${backendPort}`

// Validate the original site before rewriting Origin for the existing local API.
export function guardLocalApi(req, res, next) {
  if (!req.url?.startsWith('/api/')) return next()
  const host = req.headers.host || ''
  const allowed = /^127\.0\.0\.1:\d+$/.test(host) || /^localhost:\d+$/.test(host)
  if (!allowed || (req.headers.origin && req.headers.origin !== `http://${host}`)) {
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({error:{code:'ORIGIN_DENIED',message:'只允许从当前校园页面访问聊天。'}}))
    return
  }
  next()
}
const proxy = {
  '/api/': {
    target, changeOrigin: true,
    configure(proxy) {
      proxy.on('proxyReq', outgoing => outgoing.setHeader('Origin', target))
      proxy.on('error', (_error, _req, res) => {
        if (res.writeHead && !res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' })
          res.end(JSON.stringify({error:{code:'CHAT_OFFLINE',message:'聊天服务未启动，请使用 npm start 同时启动场景和聊天。'}}))
        }
      })
    },
  },
}
export default defineConfig({
  plugins: [{
    name:'local-chat-boundary',
    configureServer(server) { server.middlewares.use(guardLocalApi) },
    configurePreviewServer(server) { server.middlewares.use(guardLocalApi) },
  }],
  server: { host:'127.0.0.1', port:5194, strictPort:true, cors:false, proxy },
  preview: { host:'127.0.0.1', port:5194, strictPort:true, cors:false, proxy },
})
