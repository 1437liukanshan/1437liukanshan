/* 情景模式世界窗
 *
 * 宠物进门动画结束后调用 open()：
 *   黑屏 + 底部加载条 → 本地静态服务把 classroom/dist 交给 iframe → 加载完成淡出黑屏
 * 托盘「退出情景模式」或窗口里的「回到桌面」调用 close()，之后走原有的门口退场动画。
 *
 * 教室构建目录解析顺序：
 *   1. 环境变量 LKS_CLASSROOM_DIST
 *   2. 安装目录 resources/classroom/dist 或开发目录 desktop/classroom/dist
 *   3. desktop/pet/classroom/dist（打包前同步的副本）
 */
const { BrowserWindow, ipcMain, app } = require('electron');
const chatRuntime = require('./ChatRuntime');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const WORLD_DIR = path.resolve(__dirname, '../../world');
const PRELOAD = path.resolve(__dirname, '../../world-preload.js');
// 世界壳要直接用桌宠自己的资源：GIF 情绪图和绑了骨的 GLB（three.js 也在这里）
const PROJECT_ROOT = path.resolve(__dirname, '../..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
};

let win = null;
let server = null;
let port = 0;
let exitHandler = null;
let closingByCode = false;

function resolveDist() {
  const candidates = [
    process.env.LKS_CLASSROOM_DIST,
    app.isPackaged ? path.join(process.resourcesPath,'classroom/dist') : null,
    !app.isPackaged ? path.resolve(PROJECT_ROOT, '../classroom/dist') : null,
    path.join(PROJECT_ROOT, 'classroom/dist'),
  ].filter(Boolean);
  for (const dir of candidates) {
    try {
      if (fs.statSync(path.join(dir, 'index.html')).isFile()) return dir;
    } catch (error) {
      // 继续下一个候选
    }
  }
  return null;
}

function serveStatic(root, pathname, res) {
  let file = path.join(root, pathname === '/' ? 'index.html' : pathname);
  if (!path.resolve(file).startsWith(path.resolve(root) + path.sep)) {
    res.writeHead(403).end();
    return;
  }
  try {
    if (!fs.statSync(file).isFile()) throw new Error('not a file');
  } catch (error) {
    // SPA 回退；回退目标也不存在时返回 404，不能把异常抛到主进程
    file = path.join(root, 'index.html');
    try {
      if (!fs.statSync(file).isFile()) throw new Error('not a file');
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found');
      return;
    }
  }
  res.writeHead(200, {
    'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'cache-control': 'no-store',
  });
  const stream = fs.createReadStream(file);
  stream.on('error', () => {
    if (!res.headersSent) res.writeHead(500);
    try { res.end(); } catch { /* 已结束 */ }
  });
  stream.pipe(res);
}

function serveFile(root, req, res) {
  if (req.headers.host !== '127.0.0.1:'+port) { res.writeHead(403).end(); return; }
  let pathname;
  try {
    pathname = decodeURIComponent((req.url || '/').split('?')[0]);
  } catch (error) {
    res.writeHead(400).end();
    return;
  }
  // 世界窗的壳页面和教室同源：/__world/* 走 pet 的 world 目录，其余走 classroom/dist
  if (pathname === '/__world' || pathname.startsWith('/__world/')) {
    serveStatic(WORLD_DIR, pathname.replace(/^\/__world/, '') || '/', res);
  } else if (pathname.startsWith('/__pet/')) {
    serveStatic(PROJECT_ROOT, pathname.slice('/__pet'.length), res);
  } else if (pathname === '/api' || pathname.startsWith('/api/')) {
    // 教室的聊天走 /api/chat：这里同源转发给本地聊天服务（campus/chat-service）
    proxyChatApi(req, res);
  } else {
    serveStatic(root, pathname, res);
  }
}

/** 把 /api/** 转发到本地聊天服务；服务没起时返回可读的 JSON 错误 */
async function proxyChatApi(req, res) {
  const origin=req.headers.origin;
  if(origin && origin !== 'http://'+req.headers.host) { res.writeHead(403).end(); return; }
  let target;
  try {
    target=await chatRuntime.start();
    if(req.method==='POST' && req.url==='/api/sessions') {
      req.resume();
      const sessionToken=await chatRuntime.session();
      res.writeHead(201,{'content-type':'application/json'});
      res.end(JSON.stringify({sessionToken,retentionHours:24})); return;
    }
  } catch { res.writeHead(503,{'content-type':'application/json'});res.end(JSON.stringify({error:{message:'聊天服务启动失败'}}));return; }
  let upstreamUrl;
  try {
    upstreamUrl = new URL(req.url, target);
  } catch (error) {
    res.writeHead(400).end();
    return;
  }
  const headers = { host: upstreamUrl.host, accept: 'application/json' };
  if (req.headers['content-type']) headers['content-type'] = req.headers['content-type'];
  if (req.headers['x-session-token']) headers['x-session-token'] = req.headers['x-session-token'];
  const upstream = http.request(
    {
      hostname: upstreamUrl.hostname,
      port: upstreamUrl.port || 80,
      path: upstreamUrl.pathname + upstreamUrl.search,
      method: req.method,
      headers,
    },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode || 502, withCors(upstreamRes.headers, req));
      upstreamRes.pipe(res);
    },
  );
  upstream.on('error', () => {
    res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: { code: 'CHAT_DOWN', message: '聊天服务暂时不可用' } }));
  });
  req.pipe(upstream);
}

function withCors(headers, req) {
  const origin = req.headers.origin;
  if (!origin) return headers;
  return { ...headers, 'access-control-allow-origin': origin };
}

function startServer(root) {
  return new Promise((resolve, reject) => {
    server = http.createServer((req, res) => serveFile(root, req, res));
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      port = server.address().port;
      resolve(port);
    });
  });
}

function stopServer() {
  if (!server) return;
  try {
    server.close();
  } catch (error) {
    // 关闭失败不影响主流程
  }
  server = null;
  port = 0;
}

async function open(options) {
  const opts = options || {};
  if (win && !win.isDestroyed()) {
    win.show();
    win.focus();
    return true;
  }

  const dist = resolveDist();
  let sceneUrl = '';
  let error = '';
  if (!dist) {
    error = '没有找到教室构建：请在 classroom/ 执行 npm run build，或设置 LKS_CLASSROOM_DIST。';
  } else {
    try {
      const p = await startServer(dist);
      // 教室和办公室是平行入口：由 worldId 决定直接加载哪个场景
      const scenePath = opts.worldId === 'office' ? '/?scene=office' : '/';
      sceneUrl = 'http://127.0.0.1:' + p + '/__world/world.html?scene=' + encodeURIComponent(scenePath);
      console.log('[world] 场景=' + (opts.worldId || 'classroom') + ' 来自 ' + dist + '（127.0.0.1:' + p + '）');
    } catch (error_) {
      error = '教室资源服务启动失败：' + (error_ && error_.message ? error_.message : error_);
      stopServer();
    }
  }

  win = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    frame: false,
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.setMenuBarVisibility(false);

  win.on('closed', () => {
    const byCode = closingByCode;
    closingByCode = false;
    win = null;
    stopServer();
    // 用户直接关窗（Alt+F4）时也要把宠物接回来，否则它会一直藏门后
    if (!byCode && exitHandler) exitHandler();
  });

  if (sceneUrl) {
    try {
      await win.loadURL(sceneUrl);
    } catch (error) {
      // 用户/流程在加载途中关闭场景窗属于正常取消，不当作失败
      if (!closingByCode) throw error;
    }
  } else {
    await win.loadFile(path.join(WORLD_DIR, 'world.html'), {
      query: { scene: '', world: String(opts.worldId || 'classroom'), error },
    });
  }

  // 加载途中被关闭时 win 已被置空，不能再操作
  if (win && !win.isDestroyed()) {
    win.maximize();
    win.show();
    win.focus();
  }
  return true;
}

function close() {
  if (win && !win.isDestroyed()) {
    closingByCode = true;
    win.close();
  }
  win = null;
  stopServer();
}

function isOpen() {
  return Boolean(win && !win.isDestroyed());
}

function setExitHandler(handler) {
  exitHandler = typeof handler === 'function' ? handler : null;
}

// 本地服务每次启动的端口都可能不同。把跨场景记忆放进同一个桌宠资料目录。
const memoryFile = () => path.join(app.getPath('userData'), 'scene-memory.json');
function isWorldFrame(event) {
  return win && event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame;
}
ipcMain.on('world:read-memory', event => {
  let memory = null;
  try { if (isWorldFrame(event)) memory = JSON.parse(fs.readFileSync(memoryFile(), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') console.warn('[world] 无法读取场景记忆'); }
  event.returnValue = memory;
});
ipcMain.on('world:save-memory', (event, value) => {
  if (!isWorldFrame(event) || !value || !['office', 'classroom', null].includes(value.lastVisit)) {
    event.returnValue = false;
    return;
  }
  const memory = { lastVisit: value.lastVisit };
  for (const key of ['notesReceived', 'noteBacks', 'rpsPlays', 'rpsWins']) {
    if (!Number.isSafeInteger(value[key]) || value[key] < 0) { event.returnValue = false; return; }
    memory[key] = value[key];
  }
  try {
    const file = memoryFile();
    fs.writeFileSync(file + '.tmp', JSON.stringify(memory));
    fs.renameSync(file + '.tmp', file);
    event.returnValue = true;
  } catch { console.warn('[world] 无法保存场景记忆'); event.returnValue = false; }
});

ipcMain.on('world:exit', () => {
  if (exitHandler) exitHandler();
  else close();
});

ipcMain.on('world:ready', () => {
  console.log('[world] 教室场景已加载');
});

ipcMain.on('world:error', (_event, message) => {
  console.error('[world] 场景加载出错：', String(message || ''));
});

module.exports = {
  open,
  close,
  isOpen,
  setExitHandler,
  resolveDist,
};
