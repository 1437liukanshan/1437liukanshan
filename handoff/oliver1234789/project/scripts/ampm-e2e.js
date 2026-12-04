/* ampm-e2e.js —— 中文数字时间 + AM/PM 推断 + 24 小时确认气泡验收
 *
 * 用法：node scripts/ampm-e2e.js（用 Node 24，依赖全局 WebSocket）
 * P) 纯逻辑：parseReminderText / confirmMessage（假时钟、零依赖、不启动 app）
 * S) 静态：只改「时间推断 + 确认文案」两个文件，冻结项 / 原 todo 用例未动
 * R) 实机：LKS_E2E=1 的真实 3D app，注入时钟后聊天提交，读取真实气泡 + todos.json
 *
 * 覆盖：中文数字（三点/十二点半/十点一刻/十点三刻/十二月三日/半小时后）、
 *       AM/PM 推断、显式标记优先、带日期不推断、24 小时确认气泡、
 *       阿拉伯数字原用例、启动 env 守卫（LKS_E2E_DISABLE_IDLE=1）。
 *       39 项断言；todo 25/25、32/32 与其它回归由外部套件单独运行。
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert');
const { spawn, execSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PARSE_JS = path.join(ROOT, 'src', 'main', 'parseReminderText.js');
const FEATURE_JS = path.join(ROOT, 'src', 'main', 'todo-feature.js');
const { parseReminderText, isReminderCommand, confirmMessage, UNCLEAR_MESSAGE } =
  require(PARSE_JS);

const PORT = 9457;
const PROFILE = path.join(os.tmpdir(), 'lks-ampm-e2e-' + Date.now());
const TODO_FILE = path.join(PROFILE, 'todos.json');
const OUT_DIR = path.join(ROOT, 'docs', 'acceptance', 'ampm');
const LOG_PATH = path.join(OUT_DIR, 'run.log');

const logs = [];
const results = [];
const line = (s) => { logs.push(s); console.log(s); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = (y, m, d, h, mi) => new Date(y, m - 1, d, h, mi || 0, 0, 0).getTime();
const MIN = 60 * 1000;

function checkRaw(name, ok, detail) {
  results.push({ name, ok: Boolean(ok) });
  line((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : ''));
}
function check(name, fn) {
  try {
    const d = fn();
    checkRaw(name, d !== false, typeof d === 'string' ? d : '');
  } catch (error) {
    checkRaw(name, false, error && error.message);
  }
}

const due = (r) => Date.parse(r.dueAt);
const remind = (r) => Date.parse(r.remindAt);
const N1430 = at(2026, 12, 2, 14, 30);
const N2000 = at(2026, 12, 2, 20, 0);
const N1000 = at(2026, 12, 2, 10, 0);
const N0800 = at(2026, 12, 2, 8, 0);

/* ==================== P) 纯逻辑 ==================== */

function pureChecks() {
  line('');
  line('=== P) 纯逻辑：AM/PM 推断 / 显式标记 / 带日期 / 中文数字 / 确认文案 ===');

  check('P1) 验收1：当前14:30「提醒我三点开会」→ 今天 15:00（PM 推断）', () => {
    const r = parseReminderText('提醒我三点开会', N1430);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.text, '开会');
    assert.strictEqual(r.reminderKind, 'absolute');
    assert.strictEqual(due(r), at(2026, 12, 2, 15, 0));
    assert.strictEqual(remind(r), at(2026, 12, 2, 14, 50));
    return 'due=15:00';
  });

  check('P2) 验收2：当前20:00「提醒我九点开会」→ 今天 21:00（PM 推断）', () => {
    const r = parseReminderText('提醒我九点开会', N2000);
    assert.strictEqual(due(r), at(2026, 12, 2, 21, 0));
    assert.strictEqual(remind(r), at(2026, 12, 2, 20, 50));
    return 'due=21:00';
  });

  check('P3) 验收3：当前10:00「提醒我三点开会」→ 明天 03:00（AM 且已过则顺延）', () => {
    const r = parseReminderText('提醒我三点开会', N1000);
    assert.strictEqual(due(r), at(2026, 12, 3, 3, 0));
    assert.strictEqual(remind(r), at(2026, 12, 3, 2, 50));
    return 'due=明天03:00';
  });

  check('P4) 验收4：当前10:00「提醒我下午三点开会」→ 今天 15:00（显式标记优先）', () => {
    const r = parseReminderText('提醒我下午三点开会', N1000);
    assert.strictEqual(due(r), at(2026, 12, 2, 15, 0));
    return 'due=15:00';
  });

  check('P5) 验收5：当前20:00「提醒我晚上九点开会」→ 今天 21:00（显式标记优先）', () => {
    const r = parseReminderText('提醒我晚上九点开会', N2000);
    assert.strictEqual(due(r), at(2026, 12, 2, 21, 0));
    return 'due=21:00';
  });

  check('P6) 验收6：「提醒我明天九点开会」→ 明天 09:00（带日期不推断）', () => {
    const r = parseReminderText('提醒我明天九点开会', N1430);
    assert.strictEqual(due(r), at(2026, 12, 3, 9, 0));
    assert.strictEqual(remind(r), at(2026, 12, 3, 8, 50));
    return 'due=明天09:00';
  });

  check('P7) 验收7：「提醒我明天下午三点开会」→ 明天 15:00（带日期 + 标记）', () => {
    const r = parseReminderText('提醒我明天下午三点开会', N1430);
    assert.strictEqual(due(r), at(2026, 12, 3, 15, 0));
    assert.strictEqual(remind(r), at(2026, 12, 3, 14, 50));
    return 'due=明天15:00';
  });

  check('P8) 验收8a：确认气泡带 24 小时时间「好，记下啦：15:00 开会」', () => {
    assert.strictEqual(confirmMessage(parseReminderText('提醒我三点开会', N1430)),
      '好，记下啦：15:00 开会');
    return '15:00';
  });

  check('P9) 验收8b：确认气泡带 24 小时时间「好，记下啦：21:00 开会」', () => {
    assert.strictEqual(confirmMessage(parseReminderText('提醒我九点开会', N2000)),
      '好，记下啦：21:00 开会');
    return '21:00';
  });

  check('P10) 中文数字：五点/十点 + 十二点半/十点一刻/十点三刻', () => {
    assert.strictEqual(due(parseReminderText('提醒我五点开会', N1430)), at(2026, 12, 2, 17, 0));
    assert.strictEqual(due(parseReminderText('提醒我十点开会', N1430)), at(2026, 12, 2, 22, 0));
    // 半=30分、一刻=15分、三刻=45分；@10:00 为 AM，不触发 PM 推断
    const half = parseReminderText('提醒我十二点半吃饭', N1000);
    assert.strictEqual(due(half), at(2026, 12, 2, 12, 30));
    assert.strictEqual(half.text, '吃饭');
    const q1 = parseReminderText('提醒我十点一刻出发', N1000);
    assert.strictEqual(due(q1), at(2026, 12, 2, 10, 15));
    assert.strictEqual(q1.text, '出发');
    const q3 = parseReminderText('提醒我十点三刻出发', N1000);
    assert.strictEqual(due(q3), at(2026, 12, 2, 10, 45));
    assert.strictEqual(q3.text, '出发');
    return '17:00 / 22:00 / 12:30 / 10:15 / 10:45';
  });

  check('P11) 中文数字 + 显式标记：中午十二点 = 12:00；上午三点 = 03:00', () => {
    assert.strictEqual(due(parseReminderText('提醒我中午十二点吃饭', N1000)), at(2026, 12, 2, 12, 0));
    assert.strictEqual(due(parseReminderText('提醒我上午三点开会', N1000)), at(2026, 12, 3, 3, 0));
    return '12:00 / 03:00';
  });

  check('P12) 中文数字 + 日期：12月3日九点 / 十二月三日九点 = 09:00（不推断）', () => {
    assert.strictEqual(due(parseReminderText('提醒我12月3日九点开会', N1430)), at(2026, 12, 3, 9, 0));
    const cn = parseReminderText('提醒我十二月三日九点交周报', N1430);
    assert.strictEqual(due(cn), at(2026, 12, 3, 9, 0));
    assert.strictEqual(cn.text, '交周报');
    return '12月3日 09:00（中文月日）';
  });

  check('P13) 中文数字 + 日期 + 标记：12月3日晚上九点 = 21:00', () => {
    assert.strictEqual(due(parseReminderText('提醒我12月3日晚上九点开会', N1430)), at(2026, 12, 3, 21, 0));
    return '12月3日 21:00';
  });

  check('P14) 中文数字 + 后天：后天九点 = 09:00（+2 天）', () => {
    assert.strictEqual(due(parseReminderText('提醒我后天九点开会', N1430)), at(2026, 12, 4, 9, 0));
    return '后天 09:00';
  });

  check('P15) 阿拉伯数字推断：3点 @14:30 → 15:00；9点 @20:00 → 21:00', () => {
    assert.strictEqual(due(parseReminderText('提醒我3点开会', N1430)), at(2026, 12, 2, 15, 0));
    assert.strictEqual(due(parseReminderText('提醒我9点开会', N2000)), at(2026, 12, 2, 21, 0));
    return '15:00 / 21:00';
  });

  check('P16) 阿拉伯数字 + 日期：明天9点 @14:30 → 明天 09:00（不推断）', () => {
    const r = parseReminderText('提醒我明天9点开会', N1430);
    assert.strictEqual(due(r), at(2026, 12, 3, 9, 0));
    assert.strictEqual(remind(r), at(2026, 12, 3, 8, 50));
    return '明天 09:00';
  });

  check('P17) 原示例：下午3点 @08:00 → 15:00，remindAt 14:50', () => {
    const r = parseReminderText('提醒我 下午3点 交材料', N0800);
    assert.strictEqual(r.text, '交材料');
    assert.strictEqual(due(r), at(2026, 12, 2, 15, 0));
    assert.strictEqual(remind(r), at(2026, 12, 2, 14, 50));
    return '15:00 / 14:50';
  });

  check('P18) 原示例：12月3日9:00 / 2026-12-03 09:00 → 09:00，提前 10 分钟', () => {
    for (const t of ['提醒我 12月3日9:00 交周报', '提醒我 2026-12-03 09:00 交周报']) {
      const r = parseReminderText(t, N0800);
      assert.strictEqual(r.text, '交周报');
      assert.strictEqual(due(r), at(2026, 12, 3, 9, 0));
      assert.strictEqual(remind(r), at(2026, 12, 3, 8, 50));
    }
    return '09:00 / 08:50';
  });

  check('P19) 原示例：明天9点 @08:00 → 09:00，remindAt 08:50', () => {
    const r = parseReminderText('提醒我 明天9点 开会', N0800);
    assert.strictEqual(due(r), at(2026, 12, 3, 9, 0));
    assert.strictEqual(remind(r), at(2026, 12, 3, 8, 50));
    return '09:00 / 08:50';
  });

  check('P20) 相对时间（阿拉伯 + 中文数字 + 半）：dueAt=now+X，remindAt=dueAt', () => {
    const rel = [
      ['提醒我 10分钟后 喝水', 10 * MIN],
      ['提醒我10分钟后喝水', 10 * MIN],
      ['提醒我 1小时后 开会', 60 * MIN],
      ['提醒我30秒后喝水', 30 * 1000],
      ['提醒我2天后开会', 2 * 24 * 60 * MIN],
      ['提醒我十分钟后喝水', 10 * MIN],
      ['提醒我半小时后开会', 30 * MIN],
      ['提醒我一小时后交周报', 60 * MIN],
      ['提醒我两小时后取快递', 120 * MIN],
      ['提醒我一小时后开会', 60 * MIN],
      ['提醒我1.5小时后开会', 90 * MIN],
    ];
    for (const [text, delta] of rel) {
      const r = parseReminderText(text, N1430);
      assert.strictEqual(r.ok, true, text);
      assert.strictEqual(r.reminderKind, 'relative', text);
      assert.strictEqual(due(r), N1430 + delta, text);
      assert.strictEqual(remind(r), due(r), text);
    }
    return '11 条相对用例';
  });

  check('P21) 相对确认气泡保持原文案「好，记下啦：喝水」', () => {
    assert.strictEqual(confirmMessage(parseReminderText('提醒我10分钟后喝水', N1430)),
      '好，记下啦：喝水');
    return '相对不抢文案';
  });

  check('P22) 推断结果 <= 当前时间 → 顺延明天：当前15:00 三点 → 明天 15:00', () => {
    assert.strictEqual(due(parseReminderText('提醒我三点开会', at(2026, 12, 2, 15, 0))),
      at(2026, 12, 3, 15, 0));
    return '明天 15:00';
  });

  check('P23) 冒号形式 9:30 也走推断：@14:30 → 21:30', () => {
    assert.strictEqual(due(parseReminderText('提醒我9:30开会', N1430)), at(2026, 12, 2, 21, 30));
    return '21:30';
  });

  check('P24) 带日期在晚上也不推断：@20:00 明天九点 → 明天 09:00（不是 21:00）', () => {
    assert.strictEqual(due(parseReminderText('提醒我明天九点开会', N2000)), at(2026, 12, 3, 9, 0));
    return '明天 09:00';
  });

  check('P25) 事情里的中文数字不被吞：「三点一起开会」→ text=一起开会', () => {
    const r = parseReminderText('提醒我三点一起开会', N1430);
    assert.strictEqual(r.text, '一起开会');
    assert.strictEqual(due(r), at(2026, 12, 2, 15, 0));
    return 'text=一起开会';
  });

  check('P26) 非命令 / 听不懂时间 / 只有「提醒我」保持原行为', () => {
    assert.strictEqual(parseReminderText('今天天气不错', N1430).isCommand, false);
    assert.strictEqual(isReminderCommand(' 提醒我10分钟后喝水'), true);
    const bad = parseReminderText('提醒我 随便什么时候 喝水', N1430);
    assert.strictEqual(bad.ok, false);
    assert.strictEqual(bad.isCommand, true);
    assert.strictEqual(UNCLEAR_MESSAGE, '没听懂时间，换种说法，比如：提醒我10分钟后喝水');
    assert.strictEqual(parseReminderText('提醒我', N1430).ok, false);
    return '路由不变';
  });
}

/* ==================== S) 静态 ==================== */

function gitDiffNames(spec) {
  return execSync('git diff --name-only HEAD -- ' + spec, { cwd: ROOT, encoding: 'utf8' })
    .trim().split(/\r?\n/).filter(Boolean).sort();
}

function staticChecks() {
  line('');
  line('=== S) 静态：只改时间推断 + 确认文案，冻结项未动 ===');

  check('S1) 产品改动仅落在 parseReminderText.js / todo-feature.js', () => {
    assert.deepStrictEqual(gitDiffNames('src scripts main.js'),
      [PARSE_JS.replace(ROOT + path.sep, '').replace(/\\/g, '/'),
        FEATURE_JS.replace(ROOT + path.sep, '').replace(/\\/g, '/')].sort());
    return '2 个文件';
  });

  check('S2) 原 todo 单测 / 实机验收文件未改（25/25、32/32 前提）', () => {
    assert.deepStrictEqual(gitDiffNames('scripts/todo-unit.js scripts/todo-e2e.js'), []);
    return '未改';
  });

  check('S3) 冻结项：main.js / TodoStore / Service / Window / pet3d 均未改', () => {
    assert.deepStrictEqual(gitDiffNames(
      'main.js src/main/TodoStore.js src/main/TodoReminderService.js ' +
      'src/main/TodoWindow.js src/renderer/pet3d/pet3d.js pet3d-preload.js'), []);
    return '未改';
  });

  check('S4) 原静态断言字符串仍保留（todo-e2e S3/S4 不变）', () => {
    const parse = fs.readFileSync(PARSE_JS, 'utf8');
    const feature = fs.readFileSync(FEATURE_JS, 'utf8');
    assert.ok(parse.includes('function parseReminderText('));
    assert.ok(parse.includes('ABSOLUTE_LEAD_MS = 10 * MINUTE'));
    assert.ok(parse.includes("hit.kind === 'absolute' ? hit.dueMs - ABSOLUTE_LEAD_MS : hit.dueMs"));
    assert.ok(parse.includes('没听懂时间，换种说法，比如：提醒我10分钟后喝水'));
    assert.ok(feature.includes('parseReminderText(text, this.clock())'));
    assert.ok(feature.includes("ipcMain.on('pet3d:chat-submit'"));
    assert.ok(feature.includes('this.showBubble(confirmMessage(parsed));'));
    return '字符串齐';
  });
}

/* ==================== R) 实机 ==================== */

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
  try { execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' }); }
  catch (_) { /* 进程可能已退出 */ }
}

function startApp() {
  const env = { ...process.env, LKS_E2E: '1', LKS_E2E_DISABLE_IDLE: '1' };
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

const httpGet = (url) => fetch(url).then((r) => r.json());
async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await fn()) return true;
    await sleep(120);
  }
  line('  TIMEOUT waiting: ' + label);
  return false;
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

async function todoCmd(cdp, cmd) {
  const mark = logs.length;
  const payload = JSON.stringify(Object.assign({ type: 'todo' }, cmd));
  await cdp.eval(`window.pet3d.debug(${payload})`);
  await sleep(220);
  const raw = logs.slice(mark).filter((l) => l.includes('[e2e] todo state')).pop();
  if (!raw) return null;
  try { return JSON.parse(raw.slice(raw.indexOf('{'))); } catch (_) { return null; }
}

const bubbleText = (cdp) =>
  cdp.eval('window.__pet3dMood ? window.__pet3dMood.ui.getBubbleText() : null');

const local = (y, m, d, h, mi) =>
  y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0') +
  'T' + String(h).padStart(2, '0') + ':' + String(mi || 0).padStart(2, '0') + ':00';

async function realApp() {
  line('');
  line('=== R) 实机：注入时钟 → 聊天添加 → 真实气泡 + todos.json ===');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });

  let child = null;
  let cdp = null;
  try {
    child = startApp();
    cdp = await connect3d(45000);
    if (!cdp) { checkRaw('R0) 真实 3D app 启动 + LKS_E2E 只读通道', false, 'CDP 未就绪'); return; }
    checkRaw('R0) 真实 3D app 启动 + LKS_E2E 只读通道', true);

    const visible = await waitFor(async () => {
      const st = await todoCmd(cdp, { action: 'state' });
      return Boolean(st && st.petVisible);
    }, 40000, '角色可见');
    checkRaw('R1) 角色入场完成后可见（气泡运行条件）', visible);

    const cases = [
      { name: '验收1', now: local(2026, 12, 2, 14, 30), text: '提醒我三点开会',
        bubble: '好，记下啦：15:00 开会', thing: '开会', hour: 15, day: 2, kind: 'absolute' },
      { name: '验收2', now: local(2026, 12, 2, 20, 0), text: '提醒我九点开会',
        bubble: '好，记下啦：21:00 开会', thing: '开会', hour: 21, day: 2, kind: 'absolute' },
      { name: '验收3', now: local(2026, 12, 2, 10, 0), text: '提醒我三点开会',
        bubble: '好，记下啦：03:00 开会', thing: '开会', hour: 3, day: 3, kind: 'absolute' },
      { name: '验收4', now: local(2026, 12, 2, 10, 0), text: '提醒我下午三点开会',
        bubble: '好，记下啦：15:00 开会', thing: '开会', hour: 15, day: 2, kind: 'absolute' },
      { name: '验收6', now: local(2026, 12, 2, 14, 30), text: '提醒我明天九点开会',
        bubble: '好，记下啦：09:00 开会', thing: '开会', hour: 9, day: 3, kind: 'absolute' },
      { name: '阿拉伯数字', now: local(2026, 12, 2, 14, 30), text: '提醒我3点开会',
        bubble: '好，记下啦：15:00 开会', thing: '开会', hour: 15, day: 2, kind: 'absolute' },
      { name: '相对待办', now: local(2026, 12, 2, 14, 30), text: '提醒我10分钟后喝水',
        bubble: '好，记下啦：喝水', thing: '喝水', kind: 'relative' },
    ];

    for (const c of cases) {
      await todoCmd(cdp, { action: 'setNow', now: c.now });
      await todoCmd(cdp, { action: 'reset' });
      await todoCmd(cdp, { action: 'chat', text: c.text });
      await sleep(260);
      const bubble = await bubbleText(cdp);
      const todo = readTodos().find((t) => t.text === c.thing);
      const d = todo ? new Date(todo.dueAt) : null;
      const dateOk = c.kind === 'relative'
        ? Boolean(todo) && todo.dueAt === todo.remindAt
        : Boolean(d) && d.getHours() === c.hour && d.getDate() === c.day &&
          Date.parse(todo.dueAt) - Date.parse(todo.remindAt) === 10 * MIN;
      checkRaw('R) ' + c.name + '：' + c.text + ' → 气泡 / 落盘时刻',
        bubble === c.bubble && Boolean(todo) && todo.reminderKind === c.kind && dateOk,
        'bubble=' + bubble + ' due=' + (todo && todo.dueAt));
      await cdp.eval(`window.__pet3dMood && window.__pet3dMood.ui.setBubble('')`).catch(() => {});
    }
  } finally {
    if (cdp) cdp.close();
    kill(child);
    await sleep(900);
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
  pureChecks();
  staticChecks();
  await realApp();
  await finish();
})().catch((error) => {
  line('FATAL ' + (error && error.stack ? error.stack : error));
  process.exitCode = 1;
});
