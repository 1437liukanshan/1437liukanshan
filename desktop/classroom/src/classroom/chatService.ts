/* 接本地聊天服务（campus/chat-service）：会话、发送、健康检查。
 * 服务地址走同源 /api，由 vite 的 dev/preview 代理转到 127.0.0.1:8787；
 * 起来后是真实模型（MODEL_PROVIDER=deepseek）或模拟回复（mock），页面只认 /api。 */
import type { Message, ReplyProvider } from './classroomDialogue'

export type ChatScene = 'campus' | 'office'

const TOKEN_KEY = 'liukanshan-chat-token'

async function createSession(signal?: AbortSignal) {
  const response = await fetch('/api/sessions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
    signal,
  })
  if (!response.ok) throw new Error('聊天服务没有响应（' + response.status + '）')
  const data = await response.json()
  const token = String(data.sessionToken || '')
  if (!token) throw new Error('聊天服务没有返回会话令牌')
  localStorage.setItem(TOKEN_KEY, token)
  return token
}

/** 探一下 /api/health，返回是否可用以及服务端是 mock 还是真实模型 */
export async function checkChatService(signal?: AbortSignal) {
  try {
    const response = await fetch('/api/health', { signal })
    if (!response.ok) return { ok: false, provider: '' }
    const data = await response.json()
    return { ok: data.status === 'ok', provider: String(data.provider || '') }
  } catch {
    return { ok: false, provider: '' }
  }
}

export async function loadServiceHistory(scene: ChatScene, signal?: AbortSignal): Promise<Message[]> {
  const token = localStorage.getItem(TOKEN_KEY) || await createSession(signal)
  const response = await fetch('/api/history?scene='+scene, {
    headers: {'x-session-token':token}, signal,
  })
  if (!response.ok) throw new Error('历史记录暂时无法加载')
  const data = await response.json()
  return (data.turns || []).flatMap((turn: {user:string,assistant:string}) => [
    {role:'user',text:turn.user}, {role:'companion',text:turn.assistant},
  ])
}

/** 把教室/办公室的对话接到 /api/chat；出错时抛给调用方决定是否退回本地模拟 */
export function createServiceReply(scene: ChatScene): ReplyProvider {
  return async (history, signal) => {
    const message = [...history].reverse().find((item) => item.role === 'user')?.text.trim()
    if (!message) return ''

    let token = localStorage.getItem(TOKEN_KEY) || (await createSession(signal))
    const send = (sessionToken: string) =>
      fetch('/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-session-token': sessionToken },
        body: JSON.stringify({ scene, message, requestId: crypto.randomUUID() }),
        signal,
      })

    let response = await send(token)
    if (response.status === 401 || response.status === 403) {
      token = await createSession(signal)
      response = await send(token)
    }
    if (!response.ok) {
      let detail = '聊天服务返回 ' + response.status
      try {
        const body = await response.json()
        if (body?.error?.message) detail = body.error.message
      } catch {
        // 保留状态码提示
      }
      throw new Error(detail)
    }
    const data = await response.json()
    const reply = typeof data.reply === 'string' ? data.reply.trim() : ''
    if (!reply) throw new Error('聊天服务没有返回内容')
    return reply
  }
}
