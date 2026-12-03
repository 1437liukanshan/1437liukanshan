import { ApiError } from './store.mjs';
import { scenes } from './prompts.mjs';

export function createProvider(env = process.env, fetchImpl = fetch) {
  const mode = env.MODEL_PROVIDER || 'mock';
  if (!['mock', 'deepseek'].includes(mode)) throw new Error('MODEL_PROVIDER 必须为 mock 或 deepseek。');
  if (mode === 'mock') {
    return {
      mode,
      async complete({ scene, messages }) {
        const prior = messages.filter(m => m.role === 'user').slice(0, -1);
        if (/记得|刚才|之前/.test(messages.at(-1).content) && prior.length) {
          return `[模拟回复] 本场景上一条消息是：${prior.at(-1).content.slice(0, 80)}`;
        }
        return `[模拟回复] ${scenes[scene].mock}`;
      },
    };
  }
  const key = env.DEEPSEEK_API_KEY?.trim();
  if (!key) throw new Error('真实模式需要配置 DEEPSEEK_API_KEY。');
  const base = new URL(env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com');
  // Prevent a typo or modified config from forwarding a credential to another host.
  if (base.origin !== 'https://api.deepseek.com' || base.username || base.password
    || base.search || base.hash || !['/', '/v1', '/v1/'].includes(base.pathname)) {
    throw new Error('DEEPSEEK_BASE_URL 只允许官方 HTTPS 地址，可带 /v1。');
  }
  const endpoint = `${base.href.replace(/\/$/, '')}/chat/completions`;
  return {
    mode,
    async complete({ messages }) {
      let response;
      try {
        response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: env.DEEPSEEK_MODEL || 'deepseek-flash',
            thinking: { type: 'disabled' },
            messages,
            max_tokens: 384,
            stream: false,
          }),
          signal: AbortSignal.timeout(25000),
        });
      } catch (error) {
        if (error.name === 'TimeoutError' || error.name === 'AbortError') {
          throw new ApiError(504, 'MODEL_TIMEOUT', '模型响应超时，请稍后重试。');
        }
        throw new ApiError(502, 'MODEL_UNREACHABLE', '暂时无法连接模型服务。');
      }
      const errors = {
        401: [502, 'MODEL_AUTH_FAILED', '模型密钥认证失败，请检查本地配置。'],
        402: [502, 'MODEL_BALANCE_LOW', '模型账户余额不足。'],
        429: [503, 'MODEL_RATE_LIMIT', '模型服务繁忙或已限流，请稍后重试。'],
      };
      if (!response.ok) {
        const detail = errors[response.status] || [502, 'MODEL_ERROR', '模型服务返回错误，请稍后重试。'];
        throw new ApiError(...detail);
      }
      let data;
      try { data = await response.json(); } catch {
        throw new ApiError(502, 'MODEL_INVALID_RESPONSE', '模型返回格式异常。');
      }
      const text = data?.choices?.[0]?.message?.content;
      if (typeof text !== 'string' || !text.trim()) {
        throw new ApiError(502, 'MODEL_EMPTY_RESPONSE', '模型没有返回有效文字。');
      }
      return text.trim();
    },
  };
}
