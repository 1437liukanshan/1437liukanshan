import { defineConfig } from 'vite'

// 教室页面和聊天服务不同端口，浏览器会拦跨站请求；
// 统一走同源 /api，由 dev/preview 代理转给本地聊天服务（默认 127.0.0.1:8787）。
const CHAT_API = process.env.CHAT_API || 'http://127.0.0.1:8787'

const apiProxy = {
  '/api': {
    target: CHAT_API,
    changeOrigin: true,
    // 聊天服务只接受同源请求：代理层去掉浏览器的 Origin，避免被判定为跨站
    configure(proxy: { on: (event: string, handler: (req: any) => void) => void }) {
      proxy.on('proxyReq', (proxyReq: { removeHeader: (name: string) => void }) => {
        proxyReq.removeHeader('origin')
      })
    },
  },
}

export default defineConfig({
  server: { proxy: apiProxy },
  preview: { proxy: apiProxy },
})
