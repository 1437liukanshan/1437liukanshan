import http from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ApiError, createStore, DAY } from './store.mjs';
import { createProvider } from './provider.mjs';
import { scenes, modelMessages } from './prompts.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const index = readFileSync(resolve(root, 'public/index.html'));
const script = readFileSync(resolve(root, 'public/app.js'));
const style = readFileSync(resolve(root, 'public/style.css'));

function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  if (!req.headers['content-type']?.toLowerCase().startsWith('application/json')) {
    throw new ApiError(415, 'JSON_REQUIRED', '请使用 application/json。');
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16384) throw new ApiError(413, 'BODY_TOO_LARGE', '请求内容过大。');
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch {
    throw new ApiError(400, 'INVALID_JSON', 'JSON 格式不正确。');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'INVALID_BODY', '请求必须是 JSON 对象。');
  }
  return body;
}

function validateScene(scene) {
  if (typeof scene !== 'string' || !Object.hasOwn(scenes, scene)) {
    throw new ApiError(400, 'INVALID_SCENE', '场景必须是 desktop、campus、office 或 park。');
  }
  return scene;
}

export function createApp({ store = createStore(), provider = createProvider() } = {}) {
  const busy = new Set();
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'");
    try {
      const port = server.address().port;
      const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
      if (!hosts.includes(req.headers.host)) throw new ApiError(403, 'HOST_DENIED', '只允许本机访问。');
      const origin = req.headers.origin;
      if (origin && origin !== `http://${req.headers.host}`) {
        throw new ApiError(403, 'ORIGIN_DENIED', '暂未允许跨站访问，请使用同源代理对接。');
      }
      const url = new URL(req.url, `http://${req.headers.host}`);
      const route = `${req.method} ${url.pathname}`;
      const staticFiles = {
        'GET /': ['text/html; charset=utf-8', index],
        'GET /app.js': ['text/javascript; charset=utf-8', script],
        'GET /style.css': ['text/css; charset=utf-8', style],
      };
      if (Object.hasOwn(staticFiles, route)) {
        const [type, content] = staticFiles[route];
        res.writeHead(200, { 'Content-Type': type });
        res.end(content);
        return;
      }
      if (route === 'GET /api/health') {
        send(res, 200, {
          status: 'ok', provider: provider.mode, retentionHours: 24,
          proactive: { enabled: false, reason: '触发方式与运行条件待确认' },
        });
        return;
      }
      if (route === 'POST /api/sessions') {
        await readBody(req);
        send(res, 201, { sessionToken: store.createSession(), retentionHours: 24 });
        return;
      }
      if (!['GET /api/history', 'POST /api/chat', 'DELETE /api/history'].includes(route)) {
        throw new ApiError(404, 'NOT_FOUND', '接口不存在。');
      }
      const token = req.headers['x-session-token'];
      const id = store.authenticate(token);
      store.purge();
      if (route === 'GET /api/history') {
        const scene = validateScene(url.searchParams.get('scene'));
        const turns = store.history(id, scene, provider.mode).map(t => ({
          requestId: t.request_id, user: t.user_text, assistant: t.assistant_text,
          createdAt: new Date(t.created_at).toISOString(),
          expiresAt: new Date(t.created_at + DAY).toISOString(),
        }));
        send(res, 200, { scene, provider: provider.mode, turns, limit: 100 });
        return;
      }
      if (busy.has(id)) throw new ApiError(409, 'SESSION_BUSY', '当前会话正在回复，请稍后再试。');
      if (route === 'DELETE /api/history') {
        store.reset(id, validateScene(url.searchParams.get('scene')), provider.mode);
        send(res, 200, { cleared: true });
        return;
      }
      const body = await readBody(req);
      const scene = validateScene(body.scene);
      const message = typeof body.message === 'string' ? body.message.trim() : '';
      if (!message || message.length > 1000) {
        throw new ApiError(400, 'INVALID_MESSAGE', '消息需为 1—1000 个字符。');
      }
      if (typeof body.requestId !== 'string' || !/^[a-zA-Z0-9_-]{8,80}$/.test(body.requestId)) {
        throw new ApiError(400, 'INVALID_REQUEST_ID', '请提供 8—80 位字母、数字、下划线或连字符组成的 requestId。');
      }
      // Reading the body yields; recheck so simultaneous requests cannot pass the same lock.
      if (busy.has(id)) throw new ApiError(409, 'SESSION_BUSY', '当前会话正在回复，请稍后再试。');
      const previous = store.existing(id, scene, provider.mode, body.requestId);
      if (previous && previous.user_text !== message) {
        throw new ApiError(409, 'REQUEST_ID_CONFLICT', '同一 requestId 不能用于不同消息。');
      }
      let reply = previous?.assistant_text;
      let time = previous?.created_at;
      if (!previous) {
        if (busy.size >= 6) throw new ApiError(503, 'SERVER_BUSY', '当前请求较多，请稍后再试。');
        busy.add(id);
        try {
          reply = await provider.complete({
            scene, messages: modelMessages(scene, store.history(id, scene, provider.mode, 8), message),
          });
          time = store.append(token, scene, provider.mode, body.requestId, message, reply);
        } finally { busy.delete(id); }
      }
      send(res, 200, {
        requestId: body.requestId, scene, reply, provider: provider.mode, cached: Boolean(previous),
        createdAt: new Date(time).toISOString(), expiresAt: new Date(time + DAY).toISOString(),
      });
    } catch (error) {
      if (res.destroyed) return;
      const known = error instanceof ApiError;
      send(res, known ? error.status : 500, {
        error: { code: known ? error.code : 'INTERNAL_ERROR', message: known ? error.message : '服务发生内部错误。' },
      });
    }
  });
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  const cleanup = setInterval(() => {
    try { store.purge(); } catch { console.error('聊天记录清理失败，请检查数据目录权限。'); }
  }, 60000).unref();
  server.on('close', () => { clearInterval(cleanup); store.close(); });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT || 8787);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('PORT 必须在 1024—65535 之间。');
  const dataDir = resolve(process.env.DATA_DIR || resolve(root, '.data'));
  mkdirSync(dataDir, { recursive: true });
  const provider = createProvider();
  const server = createApp({ store: createStore(resolve(dataDir, 'chat.sqlite')), provider });
  server.on('error', () => { console.error('启动失败，请检查端口是否被占用。'); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => {
    console.log(`刘看山聊天模块：http://127.0.0.1:${port}  模式：${provider.mode}`);
    console.log('记录按每轮完成时间保存24小时；主动互动尚未启用。');
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => { server.close(); server.closeIdleConnections(); });
  }
}
