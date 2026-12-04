/* todo-e2e.js —— 「待办 + 提醒」实机验收
 *
 * 用法：node scripts/todo-e2e.js
 * S) 源码静态断言：无系统通知 / 气泡不挡点击 / 聊天只做前缀路由 / 冻结项未动
 * R) 真实 3D app（LKS_E2E=1）+ CDP：聊天添加、时间规则、面板 CRUD、气泡
 * D) 同一 profile 重启：todos.json 持久化不丢
 *
 * 时间规则用主进程只读验收通道注入时钟（setNow / restart / tick），不真等 10 分钟；
 * 纯逻辑的完整时间场景另见 scripts/todo-unit.js。
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn, execSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PORT = 9455;
const PROFILE = path.join(os.tmpdir(), 'lks-todo-e2e-' + Date.now());
const OUT_DIR = path.join(ROOT, 'docs', 'acceptance', 'todo');
const LOG_PATH = path.join(OUT_DIR, 'run.log');
const TODO_FILE = path.join(PROFILE, 'todos.json');

const MAIN_JS = path.join(ROOT, 'main.js');
const FEATURE_JS = path.join(ROOT, 'src', 'main', 'todo-feature.js');
const SERVICE_JS = path.join(ROOT, 'src', 'main', 'TodoReminderService.js');
const STORE_JS = path.join(ROOT, 'src', 'main', 'TodoStore.js');
const PARSE_JS = path.join(ROOT, 'src', 'main', 'parseReminderText.js');
const PET3D_JS = path.join(ROOT, 'src', 'renderer', 'pet3d', 'pet3d.js');
const PET3D_CSS = path.join(ROOT, 'src', 'renderer', 'pet3d', 'pet3d.css');
const PRELOAD_JS = path.join(ROOT, 'pet3d-preload.js');

const logs = [];
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const line = (s) => { logs.push(s); console.log(s); };
function check(name, ok, detail) {
  results.push({ name, ok: Boolean(ok), detail: detail || '' });
  line((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : ''));
}
function safe(name, fn) {
  try {
    const d = fn();
    check(name, d !== false, typeof d === 'string' ? d : '');
  } catch (error) {
    check(name, false, error && error.message);
  }
}
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await fn()) return true;
    await sleep(120);
  }
  line('  TIMEOUT waiting: ' + label);
  return false;
}
const httpGet = (url) => fetch(url).then((r) => r.json());

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.onopen = () => resolve();
      this.ws.onerror = (e) => reject(e);
    });
    this.ws.onmessage = (event) => {
      const m = JSON.parse(event.data);
      if (m.id && this.pending.has(m.id)) {
        const { resolve, reject } = this.pending.get(m.id);
        this.pending.delete(m.id);
        m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
      }
    };
  }
  send(method, params) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
  async eval(expression) {
    const out = await this.send('Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true,
    });
    if (out.exceptionDetails) throw new Error(out.exceptionDetails.text || 'eval failed');
    return out.result.value;
  }
  close() { try { this.ws.close(); } catch (_) { /* ignore */ } }
}

function pump(child) {
  const onData = (buf) => {
    for (const l of String(buf).split(/\r?\n/)) if (l.trim()) logs.push(l);
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
}

function readTodos() {
  try {
    const raw = JSON.parse(fs.readFileSync(TODO_FILE, 'utf8'));
    return Array.isArray(raw) ? raw : [];
  } catch (_) { return []; }
}

function kill(child) {
  if (!child || child.killed) return;
  try {
    execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' });
  } catch (_) { /* 进程可能已退出 */ }
}

function startApp() {
  const env = { ...process.env, LKS_E2E: '1', LKS_E2E_DISABLE_IDLE: '1', LKS_E2E_SNOOZE_MIN: '0.02' };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(
    ELECTRON,
    ['--no-sandbox', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '.'],
    { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  pump(child);
  line('[e2e] app pid=' + child.pid + ' port=' + PORT);
  return child;
}

async function connect3d(timeoutMs) {
  const ready = await waitFor(async () => {
    try {
      const t = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
      return t.some((x) => x.url.includes('pet3d.html'));
    } catch (_) { return false; }
  }, timeoutMs, 'pet3d.html target');
  if (!ready) return null;
  const targets = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
  const cdp = new CDP(targets.find((x) => x.url.includes('pet3d.html')).webSocketDebuggerUrl);
  await cdp.ready;
  await cdp.send('Runtime.enable');
  return cdp;
}

/** 主进程只读验收通道：发 {type:'todo',...}，从 stdout 取回 state JSON */
async function todoCmd(cdp, cmd) {
  const mark = logs.length;
  const payload = JSON.stringify(Object.assign({ type: 'todo' }, cmd));
  await cdp.eval(`window.pet3d.debug(${payload})`);
  await sleep(220);
  const raw = logs.slice(mark).filter((l) => l.includes('[e2e] todo state')).pop();
  if (!raw) return null;
  try { return JSON.parse(raw.slice(raw.indexOf('{'))); } catch (_) { return null; }
}

async function chatUiSubmit(cdp, text) {
  const expr = `(function () {
    var i = document.getElementById('mood-chat-input');
    if (!i || !window.__pet3dMood) return false;
    i.value = ${JSON.stringify(text)};
    window.__pet3dMood.ui.submit();
    return true;
  })()`;
  return cdp.eval(expr);
}

const bubbleText = (cdp) =>
  cdp.eval(
    'window.__pet3dMood ? (window.__pet3dMood.ui.getReminderText() || window.__pet3dMood.ui.getBubbleText()) : null',
  );

/* ==================== S) 静态断言 ==================== */

function staticChecks() {
  line('');
  line('=== S) 静态断言：无系统通知 / 气泡不挡点击 / 冻结项未动 ===');
  const main = fs.readFileSync(MAIN_JS, 'utf8');
  const feature = fs.readFileSync(FEATURE_JS, 'utf8');
  const service = fs.readFileSync(SERVICE_JS, 'utf8');
  const store = fs.readFileSync(STORE_JS, 'utf8');
  const parse = fs.readFileSync(PARSE_JS, 'utf8');
  const pet3d = fs.readFileSync(PET3D_JS, 'utf8');
  const css = fs.readFileSync(PET3D_CSS, 'utf8');
  const preload = fs.readFileSync(PRELOAD_JS, 'utf8');
  const all = [feature, service, store, parse].join('\n');

  safe('S1) 不接系统通知 / 不响铃 / 不后台常驻', () => {
    if (/new\s+Notification\s*\(|Notification\s*\.\s*requestPermission|showBalloon|shell\.beep|setLoginItemSettings/.test(all)) return false;
    if (!/showBubble|sendToRenderer|pet3d:command/.test(feature)) return false;
    return '气泡只走 3D mood UI / 2D toast，无任何系统通知调用';
  });

  safe('S2) 气泡不挡点击：mood 气泡 pointer-events:none，todo-bubble 只 setBubble', () => {
    const bubbleCss = css.slice(css.indexOf('.mood-bubble {'), css.indexOf('.mood-bubble::after'));
    if (!/pointer-events:\s*none/.test(bubbleCss)) return false;
    const seg = pet3d.slice(pet3d.indexOf("payload.type === 'todo-bubble'"),
      pet3d.indexOf('window.pet3d.ack'));
    if (!seg.includes('moodUI.setBubble(text)')) return false;
    if (/mood\.tap\(|setMoodBody|play2dInterlude|handoff3dTo2d/.test(seg)) return false;
    return '复用现有气泡（头顶锚点、pointer-events:none），不切层不改 body';
  });

  safe('S3) 聊天：主进程解析「提醒我」，前端只做前缀路由，非命令保持原行为', () => {
    if (!parse.includes('function parseReminderText(')) return false;
    if (!feature.includes("ipcMain.on('pet3d:chat-submit'")) return false;
    if (!feature.includes('parseReminderText(text, this.clock())')) return false;
    if (!preload.includes("chatSubmit(text)") || !preload.includes("'pet3d:chat-submit'")) return false;
    if (!pet3d.includes('isTodoCommand(value) && mood) mood.submitChat(value)')) return false;
    if (!pet3d.includes('window.pet3d.chatSubmit(value)')) return false;
    return '上行文本 → 主进程权威解析 → 添加待办 / 提示气泡';
  });

  safe('S4) 相对不提前、绝对提前 10 分钟；解析失败固定提示', () => {
    if (!parse.includes('ABSOLUTE_LEAD_MS = 10 * MINUTE')) return false;
    if (!parse.includes("hit.kind === 'absolute' ? hit.dueMs - ABSOLUTE_LEAD_MS : hit.dueMs")) return false;
    if (!parse.includes('没听懂时间，换种说法，比如：提醒我10分钟后喝水')) return false;
    if (!service.includes("'时间到啦，' + t.text + '！'")) return false;
    if (!service.includes("'10分钟后要' + t.text + '啦！'")) return false;
    if (!service.includes('Math.ceil((due - now) / 60000)')) return false;
    return 'relative remindAt=dueAt；absolute remindAt=dueAt-10min；补话按剩余分钟';
  });

  safe('S5) 数据落在 userData/todos.json，字段齐全，重启读盘', () => {
    if (!store.includes("'todos.json'")) return false;
    if (!store.includes('_load()') || !store.includes('_persist()')) return false;
    for (const f of ['id', 'text', 'done', 'createdAt', 'dueAt', 'remindAt', 'reminderKind', 'alerted']) {
      if (!store.includes(f)) return false;
    }
    if (!feature.includes("new TodoStore({ userDataPath: this.userDataPath })")) return false;
    return '8 字段 + tmp/rename 原子写 + 构造读盘';
  });

  safe('S6) 运行条件：只有角色可见才弹、隐藏不弹、不重复（alerted 落盘）', () => {
    if (!service.includes('if (!visible)')) return false;
    if (!service.includes('if (t.done || t.alerted) continue;')) return false;
    if (!feature.includes('isPetVisible: () => self.petVisible()')) return false;
    if (!feature.includes('target.isVisible()')) return false;
    return 'isPetVisible 由主进程窗口 getter 提供';
  });

  safe('S7) 2D 兜底用 Bubble 的 toast；不改模型/门/跳跃/拖拽常量', () => {
    if (!feature.includes("type: 'toast'")) return false;
    if (!main.includes('const JUMP_MS = 740;') || !main.includes('const IDLE3D_HYST_PX = 40;')) return false;
    if (!pet3d.includes("modelUrl: 'assets/pet/pet_mood.glb'") ||
      !pet3d.includes('const CROUCH_MS = 200;')) return false;
    return '冻结项常量原样';
  });

  safe('S8) main.js 只做 4 处最小接线，功能实现全在新文件', () => {
    const required = [
      "require('./src/main/todo-feature')",
      '...todoFeature.trayItems()',
      '...todoFeature.contextItems(g)',
      'todoFeature.init({',
    ];
    for (const r of required) if (!main.includes(r)) return false;
    if ((main.match(/todoFeature\./g) || []).length !== 3) return false;
    if (main.includes("ipcMain.on('pet3d:chat-submit'") || main.includes('todo:list')) return false;
    if (!feature.includes("ipcMain.handle('todo:list'")) return false;
    return '主进程只留 require / 两个菜单项 / init；IPC 与调度全在 todo-feature.js';
  });
}

/* ==================== R) 真实 app ==================== */

async function realApp() {
  line('');
  line('=== R) 真实 3D app：聊天添加 / 时间规则 / 面板 CRUD / 气泡 ===');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });

  let child = null;
  let cdp = null;
  let cdpTodo = null;
  const iso = (y, m, d, h, mi) => new Date(y, m - 1, d, h, mi || 0, 0, 0).toISOString();
  const local = (y, m, d, h, mi) =>
    y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0') +
    'T' + String(h).padStart(2, '0') + ':' + String(mi || 0).padStart(2, '0') + ':00';

  try {
    child = startApp();
    cdp = await connect3d(45000);
    if (!cdp) { check('R0) 真实 3D app 启动', false, 'CDP 未就绪'); return; }
    check('R0) 真实 3D app 启动 + LKS_E2E 只读通道可用', true);

    // 等角色入场完成、窗口可见（提醒依赖 petVisible）
    const visible = await waitFor(async () => {
      const st = await todoCmd(cdp, { action: 'state' });
      return Boolean(st && st.petVisible);
    }, 40000, '角色可见');
    check('R1) 角色入场完成后可见（提醒的运行条件）', visible);

    /* ---- 聊天：验收 1 ---- */
    await todoCmd(cdp, { action: 'realNow' });
    await todoCmd(cdp, { action: 'reset' });
    const tBefore = Date.now();
    const submitted = await chatUiSubmit(cdp, '提醒我10分钟后喝水');
    await sleep(360);
    const list1 = readTodos();
    const rel = list1.find((t) => t.text === '喝水');
    check('R2) 验收1：聊天「提醒我10分钟后喝水」→ 添加待办，dueAt=now+10min，remindAt=dueAt',
      Boolean(submitted) && list1.length === 1 && Boolean(rel) &&
        rel.reminderKind === 'relative' && rel.dueAt === rel.remindAt &&
        Math.abs(Date.parse(rel.dueAt) - (tBefore + 10 * 60000)) < 6000,
      rel ? 'dueAt=' + rel.dueAt + ' kind=' + rel.reminderKind : 'no todo');
    const confirmBubble = await bubbleText(cdp);
    check('R3) 提醒命令 → 气泡确认，不进入 AI 聊天',
      confirmBubble === '好，记下啦：喝水', 'bubble=' + confirmBubble);

    /* ---- 验收 2 / 8：relative 到点才说「时间到啦」，且不提前 ---- */
    await todoCmd(cdp, { action: 'setNow', now: new Date(Date.parse(rel.dueAt) - 5 * 60000).toISOString() });
    const early = await todoCmd(cdp, { action: 'tick' });
    // 确认气泡走 showBubble 直发，不进 service.bubbles；这里只关心「调度没弹提醒」
    check('R4) 验收8：relative 提前 5 分钟不提醒',
      Boolean(early) && early.service.lastBubble === '' &&
        early.service.todos.some((t) => t.text === '喝水' && t.done === false),
      'lastBubble=' + (early && early.service.lastBubble));
    await todoCmd(cdp, { action: 'setNow', now: rel.dueAt });
    const dueState = await todoCmd(cdp, { action: 'tick' });
    check('R5) 验收2：10 分钟后 → 气泡「时间到啦，喝水！」',
      Boolean(dueState) && dueState.service.lastBubble === '时间到啦，喝水！' &&
        dueState.service.todos.some((t) => t.text === '喝水' && t.done === true),
      'lastBubble=' + (dueState && dueState.service.lastBubble));

    /* ---- 正式提醒：大卡片不自动消失，必须点「知道了」 ---- */
    const reminderCard = await cdp.eval(`(() => {
      const ui = window.__pet3dMood && window.__pet3dMood.ui;
      if (!ui) return null;
      return { text: ui.getReminderText(), rects: ui.getRects() };
    })()`);
    check('R5b) 正式提醒是独立大卡片 + 知道了，不是普通 3.2s 气泡',
      Boolean(reminderCard && reminderCard.text === '时间到啦，喝水！' &&
        reminderCard.rects && reminderCard.rects.reminder),
      reminderCard ? JSON.stringify(reminderCard) : 'no reminder');
    await sleep(3800);
    const stillThere = await cdp.eval(
      'window.__pet3dMood && window.__pet3dMood.ui ? window.__pet3dMood.ui.getReminderText() : ""',
    );
    check('R5c) 超过旧 3.2s 仍未自动消失', stillThere === '时间到啦，喝水！', 'text=' + stillThere);
    await cdp.eval(`document.getElementById('mood-reminder-snooze').click()`);
    await sleep(200);
    const afterSnooze = await cdp.eval(
      'window.__pet3dMood && window.__pet3dMood.ui ? window.__pet3dMood.ui.isReminderVisible() : null',
    );
    check('R5e) 点「10分钟后再提醒」先收起卡片', afterSnooze === false, 'visible=' + afterSnooze);
    await sleep(1800);
    const snoozedBack = await cdp.eval(
      'window.__pet3dMood && window.__pet3dMood.ui ? window.__pet3dMood.ui.getReminderText() : ""',
    );
    check('R5f) 延后时间到后重新弹提醒', snoozedBack === '时间到啦，喝水！', 'text=' + snoozedBack);
    await cdp.eval(`document.getElementById('mood-reminder-ok').click()`);
    await sleep(200);
    const acked = await cdp.eval(
      'window.__pet3dMood && window.__pet3dMood.ui ? window.__pet3dMood.ui.isReminderVisible() : null',
    );
    check('R5d) 点「知道了」才消失', acked === false, 'visible=' + acked);

    /* ---- 验收 3：明天9点 → remindAt=08:50 ---- */
    await todoCmd(cdp, { action: 'realNow' });
    await todoCmd(cdp, { action: 'reset' });
    await chatUiSubmit(cdp, '提醒我明天9点开会');
    await sleep(360);
    const abs = readTodos().find((t) => t.text === '开会');
    const dueDate = abs ? new Date(abs.dueAt) : null;
    const remindDate = abs ? new Date(abs.remindAt) : null;
    check('R6) 验收3：聊天「提醒我明天9点开会」→ dueAt 09:00、remindAt 08:50、kind=absolute',
      Boolean(abs) && abs.reminderKind === 'absolute' &&
        dueDate.getHours() === 9 && dueDate.getMinutes() === 0 &&
        remindDate.getHours() === 8 && remindDate.getMinutes() === 50 &&
        Date.parse(abs.dueAt) - Date.parse(abs.remindAt) === 10 * 60000,
      abs ? abs.dueAt + ' / ' + abs.remindAt : 'no todo');

    /* ---- 验收 4：08:50 桌宠开着 → 「10分钟后要开会啦！」 ---- */
    const dueIso = iso(2026, 12, 3, 9, 0);
    const remindIso = iso(2026, 12, 3, 8, 50);
    const seedAbs = [{ text: '开会', dueAt: dueIso, remindAt: remindIso, reminderKind: 'absolute' }];
    await todoCmd(cdp, { action: 'reset' });
    await todoCmd(cdp, { action: 'seed', todos: seedAbs });
    await todoCmd(cdp, { action: 'setNow', now: local(2026, 12, 3, 8, 40) });
    await todoCmd(cdp, { action: 'restart' });
    const s40 = await todoCmd(cdp, { action: 'state' });
    check('R7) 08:40 打开：还没到提醒时刻，无气泡',
      Boolean(s40) && s40.service.lastBubble === '');
    await todoCmd(cdp, { action: 'setNow', now: local(2026, 12, 3, 8, 50) });
    const s50 = await todoCmd(cdp, { action: 'tick' });
    check('R8) 验收4：08:50 桌宠开着 → 「10分钟后要开会啦！」',
      Boolean(s50) && s50.service.lastBubble === '10分钟后要开会啦！',
      'lastBubble=' + (s50 && s50.service.lastBubble));

    /* ---- 验收 5：08:54 才打开 → 「6分钟后要开会啦！」 ---- */
    await todoCmd(cdp, { action: 'reset' });
    await todoCmd(cdp, { action: 'seed', todos: seedAbs });
    await todoCmd(cdp, { action: 'setNow', now: local(2026, 12, 3, 8, 54) });
    const s54 = await todoCmd(cdp, { action: 'restart' });
    check('R9) 验收5：08:54 才打开 → 第一句话「6分钟后要开会啦！」',
      Boolean(s54) && s54.service.lastBubble === '6分钟后要开会啦！' &&
        s54.service.todos.some((t) => t.text === '开会' && t.done === false && t.alerted === true),
      'lastBubble=' + (s54 && s54.service.lastBubble));

    /* ---- 验收 6：09:01 才打开 → 自动完成，不弹 ---- */
    await todoCmd(cdp, { action: 'reset' });
    await todoCmd(cdp, { action: 'seed', todos: seedAbs });
    await todoCmd(cdp, { action: 'setNow', now: local(2026, 12, 3, 9, 1) });
    const s61 = await todoCmd(cdp, { action: 'restart' });
    check('R10) 验收6：09:01 才打开 → 自动完成，不弹、不补',
      Boolean(s61) && s61.service.lastBubble === '' &&
        s61.service.todos.every((t) => t.done === true),
      'lastBubble=' + (s61 && s61.service.lastBubble));

    /* ---- 验收 7：退出桌宠到 09:01 再打开 → 不提醒 ---- */
    await todoCmd(cdp, { action: 'reset' });
    await todoCmd(cdp, { action: 'seed', todos: seedAbs });
    await todoCmd(cdp, { action: 'setNow', now: local(2026, 12, 3, 8, 40) });
    await todoCmd(cdp, { action: 'restart' });   // 第一次打开（还早）
    await todoCmd(cdp, { action: 'setNow', now: local(2026, 12, 3, 9, 1) });
    const sExit = await todoCmd(cdp, { action: 'restart' }); // 退出后重开
    check('R11) 验收7：退出桌宠到 09:01 再打开 → 不提醒',
      Boolean(sExit) && sExit.service.lastBubble === '' &&
        sExit.service.todos.every((t) => t.done === true));

    /* ---- 解析失败气泡 ---- */
    await cdp.eval('window.__pet3dMood && window.__pet3dMood.ui ? window.__pet3dMood.ui.hideReminder() : null');
    await todoCmd(cdp, { action: 'realNow' });
    await todoCmd(cdp, { action: 'reset' });
    await chatUiSubmit(cdp, '提醒我 随便什么时候 喝水');
    await sleep(320);
    const unclear = await bubbleText(cdp);
    check('R12) 解析失败 → 气泡「没听懂时间，换种说法，比如：提醒我10分钟后喝水」',
      unclear === '没听懂时间，换种说法，比如：提醒我10分钟后喝水' && readTodos().length === 0,
      'bubble=' + unclear);

    /* ---- 面板：添加 / 勾选 / 删除 ---- */
    await todoCmd(cdp, { action: 'open' });
    const panelReady = await waitFor(async () => {
      try {
        const t = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
        return t.some((x) => x.url.includes('todo.html'));
      } catch (_) { return false; }
    }, 15000, 'todo.html target');
    check('R13) 面板窗口可打开（380×520，独立进程内）', panelReady);
    if (panelReady) {
      const targets = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
      cdpTodo = new CDP(targets.find((x) => x.url.includes('todo.html')).webSocketDebuggerUrl);
      await cdpTodo.ready;
      await cdpTodo.send('Runtime.enable');
      await sleep(500);
      await cdpTodo.eval(`(function () {
        document.getElementById('todo-text').value = '买牛奶';
        document.getElementById('todo-due').value = '2026-12-05T10:00';
        document.getElementById('todo-form').dispatchEvent(
          new Event('submit', { cancelable: true, bubbles: true }));
        return true;
      })()`);
      await sleep(420);
      const added = readTodos().find((t) => t.text === '买牛奶');
      check('R14) 验收9：面板添加 → 落盘，absolute 提前 10 分钟',
        Boolean(added) && added.reminderKind === 'absolute' &&
          Date.parse(added.dueAt) - Date.parse(added.remindAt) === 10 * 60000,
        added ? added.dueAt + ' / ' + added.remindAt : 'no todo');

      const domAdded = await cdpTodo.eval(`(function () {
        var li = document.querySelector('.todo-item');
        return li ? li.textContent : '';
      })()`);
      check('R14b) 面板列表渲染：事项文本 + 时间 + 「提前10分钟」标签',
        typeof domAdded === 'string' && domAdded.includes('买牛奶') &&
          domAdded.includes('2026-12-05 10:00') && domAdded.includes('提前10分钟'),
        domAdded);

      await cdpTodo.eval(`(function () {
        var c = document.querySelector('.todo-check');
        if (c) c.click();
        return Boolean(c);
      })()`);
      await sleep(380);
      const toggled = readTodos().find((t) => t.text === '买牛奶');
      check('R15) 验收9：面板勾选完成 → done=true 持久化',
        Boolean(toggled) && toggled.done === true);

      await cdpTodo.eval(`(function () {
        var b = document.querySelector('.todo-del');
        if (b) b.click();
        return Boolean(b);
      })()`);
      await sleep(380);
      check('R16) 验收9：面板删除 → 从 todos.json 移除',
        !readTodos().some((t) => t.text === '买牛奶'));

      const emptyState = await cdpTodo.eval(`(function () {
        var e = document.getElementById('todo-empty');
        return { text: e ? e.textContent : '', hidden: e ? e.classList.contains('is-hidden') : null };
      })()`);
      check('R17) 删除后列表回到空态提示',
        Boolean(emptyState) && emptyState.hidden === false &&
          String(emptyState.text).includes('还没有待办'),
        JSON.stringify(emptyState));
    }

    /* ---- 关闭面板不影响提醒 ---- */
    if (cdpTodo) {
      await cdpTodo.eval('window.close()').catch(() => {});
      await sleep(250);
    }
    const afterPanelClose = await todoCmd(cdp, { action: 'state' });
    check('R18) 关闭面板不影响提醒：服务仍在、调度仍可 tick',
      Boolean(afterPanelClose) && afterPanelClose.service &&
        Array.isArray(afterPanelClose.service.todos) && afterPanelClose.petVisible === true);

    /* ---- 气泡不挡点击（实机：气泡可见时角色点击仍能命中） ---- */
    const hitOk = await cdp.eval(`(function () {
      var ui = window.__pet3dMood && window.__pet3dMood.ui;
      if (!ui) return null;
      var before = ui.getBubbleText();
      ui.setBubble('提醒测试气泡');
      var rects = ui.getRects();
      var dom = document.getElementById('mood-bubble');
      var pe = dom ? getComputedStyle(dom).pointerEvents : 'missing';
      return { before: before, pointerEvents: pe, hasRect: Boolean(rects && rects.bubble) };
    })()`);
    check('R19) 验收10：气泡不挡点击（pointer-events:none，头顶锚点仍生效）',
      Boolean(hitOk) && hitOk.pointerEvents === 'none' && hitOk.hasRect,
      hitOk ? JSON.stringify(hitOk) : 'no ui');
    await cdp.eval(`window.__pet3dMood && window.__pet3dMood.ui.setBubble('')`).catch(() => {});

    /* ---- 验收 11：不发系统通知（实机无 Notification 调用 + 静态已断言） ---- */
    check('R20) 验收11：不发 Windows 系统通知 / 不响铃',
      !logs.some((l) => /\[todo\].*(Notification|beep|balloon)/i.test(l)));

    /* ---- 准备重启持久化数据 ---- */
    await todoCmd(cdp, { action: 'realNow' });
    await todoCmd(cdp, { action: 'reset' });
    await todoCmd(cdp, { action: 'seed', todos: [
      { text: '重启后还在', dueAt: iso(2027, 1, 1, 9, 0),
        remindAt: iso(2027, 1, 1, 8, 50), reminderKind: 'absolute' },
    ] });
  } finally {
    if (cdpTodo) cdpTodo.close();
    if (cdp) cdp.close();
    kill(child);
    await sleep(900);
  }

  /* ==================== D) 重启持久化 ==================== */
  line('');
  line('=== D) 同一 profile 重启：todos.json 不丢 ===');
  // 等旧进程的 CDP 端口释放，避免重启后连到残留窗口
  await waitFor(async () => {
    try { await httpGet(`http://127.0.0.1:${PORT}/json/list`); return false; }
    catch (_) { return true; }
  }, 10000, 'CDP 端口释放');
  let child2 = null;
  let cdp2 = null;
  try {
    const before = readTodos();
    child2 = startApp();
    cdp2 = await connect3d(45000);
    const st = cdp2 ? await todoCmd(cdp2, { action: 'state' }) : null;
    const after = readTodos();
    check('R21) 验收9：重启后待办仍在（主进程 app ready 重新加载 todos.json）',
      before.some((t) => t.text === '重启后还在') &&
        after.some((t) => t.text === '重启后还在') &&
        Boolean(st) && st.service.todos.some((t) => t.text === '重启后还在'),
      'after=' + after.map((t) => t.text).join(','));
    check('R22) 重启后没有重复提醒（alerted / done 落盘）',
      Boolean(st) && st.service.lastBubble === '');
  } finally {
    if (cdp2) cdp2.close();
    kill(child2);
    await sleep(600);
  }
}

async function finish() {
  line('');
  const passed = results.filter((r) => r.ok).length;
  line('通过 ' + passed + ' / ' + results.length);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(LOG_PATH, logs.join('\n') + '\n', 'utf8');
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  process.exitCode = passed === results.length ? 0 : 1;
}

(async () => {
  staticChecks();
  await realApp();
  await finish();
})().catch((error) => {
  line('FATAL ' + (error && error.stack ? error.stack : error));
  process.exitCode = 1;
});
