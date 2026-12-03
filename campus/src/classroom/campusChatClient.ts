import type { Message } from './classroomDialogue.ts'

type Turn = { user: string; assistant: string; expiresAt: string; requestId: string }
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>
export type ChatAnswer = { reply: string; provider: string; expiresAt: string; requestId: string }
export type CampusChatClient = ReturnType<typeof createCampusChatClient>

export class ChatError extends Error {
  code: string
  constructor(message: string, code = 'NETWORK_ERROR') {
    super(message)
    this.code = code
  }
}

export function createCampusChatClient(options: {
  fetch?: typeof fetch; storage?: StorageLike | null; uuid?: () => string
} = {}) {
  const request = options.fetch ?? globalThis.fetch.bind(globalThis)
  const uuid = options.uuid ?? (() => crypto.randomUUID())
  let storage: StorageLike | null = null
  let token: string | null = null
  try {
    storage = options.storage === undefined ? globalThis.localStorage : options.storage
    token = storage?.getItem('liukanshan-campus-session') ?? null
  } catch { storage = null }
  let pending: { message: string; requestId: string } | null = null
  let active = false

  async function api<T>(path: string, method: string, signal?: AbortSignal, body?: unknown): Promise<T> {
    let response: Response
    try {
      response = await request('/api' + path, {
        method, signal,
        headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Session-Token': token } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    } catch (error) {
      if (signal?.aborted) throw error
      throw new ChatError('聊天服务连接中断，请检查服务后重试。')
    }
    let data
    try { data = await response.json() }
    catch { throw new ChatError('聊天服务未返回有效数据，请确认场景和聊天服务都已启动。') }
    if (!response.ok) throw new ChatError(data.error?.message || '聊天请求失败，请重试。', data.error?.code)
    return data as T
  }

  async function newSession(signal?: AbortSignal) {
    const data = await api<{ sessionToken: string }>('/sessions', 'POST', signal, {})
    token = data.sessionToken
    pending = null
    try { storage?.setItem('liukanshan-campus-session', token) }
    catch { storage = null }
  }

  function messages(turns: Turn[]): Message[] {
    return turns.filter(t => Date.parse(t.expiresAt) > Date.now()).flatMap(t => [
      { role: 'user' as const, text: t.user, expiresAt: t.expiresAt, requestId: t.requestId },
      { role: 'companion' as const, text: t.assistant, expiresAt: t.expiresAt, requestId: t.requestId },
    ])
  }

  return {
    get persistent() { return storage !== null },
    async load(signal?: AbortSignal) {
      const health = await api<{ provider: string }>('/health', 'GET', signal)
      if (!token) await newSession(signal)
      let data: { turns: Turn[]; provider: string }
      try { data = await api('/history?scene=campus', 'GET', signal) }
      catch (error) {
        if (!(error instanceof ChatError) || !['SESSION_INVALID', 'SESSION_EXPIRED'].includes(error.code)) throw error
        await newSession(signal)
        data = await api('/history?scene=campus', 'GET', signal)
      }
      return { messages: messages(data.turns), provider: data.provider || health.provider }
    },
    async send(message: string, signal?: AbortSignal): Promise<ChatAnswer> {
      if (active) throw new ChatError('上一句还在回复，请稍等。', 'SESSION_BUSY')
      if (!token) throw new ChatError('请先连接聊天服务。', 'SESSION_INVALID')
      const text = message.trim()
      if (!text || text.length > 1000) throw new ChatError('消息需为 1—1000 个字符。', 'INVALID_MESSAGE')
      // Keep the same ID after uncertain delivery, including closing/reopening the panel.
      if (pending?.message !== text) pending = { message: text, requestId: uuid() }
      active = true
      try {
        const answer = await api<ChatAnswer>('/chat', 'POST', signal, { scene: 'campus', ...pending })
        pending = null
        return answer
      } finally { active = false }
    },
  }
}
