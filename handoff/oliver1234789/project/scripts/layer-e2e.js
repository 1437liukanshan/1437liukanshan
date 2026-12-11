/* layer-e2e —— 门 / 角色「窗口层级」真实屏幕验收
 *
 * 启动一次真实 app（等价于 electron .，LKS_E2E=1 只打开只读验收通道），
 * 同时用独立的 screen-capture.js 进程做**整屏**录制（desktop 流，不是逐窗口
 * capturePage 合成）。再按固定时间轴触发「再入场」和「退场」，从真实整屏帧里
 * 挑 8 张图固化到 docs/acceptance/layer/。
 *
 * 另外从主进程 stdout 的 [flow] layer 日志断言层级切换次数与顺序。
 *
 * 用法：node scripts/layer-e2e.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PORT = 9402;
const PROFILE = path.join(os.tmpdir(), 'lks-layer-app-' + Date.now());
const CAP_DIR = path.join(os.tmpdir(), 'lks-layer-frames-' + Date.now());
const OUT_DIR = path.join(ROOT, 'docs', 'acceptance', 'layer');
const LOG_PATH = path.join(OUT_DIR, 'run.log');

const logs = [];
const results = [];
/** 每行 app stdout 的接收时刻（截图锚点：按流程日志时间定位画面，比硬编码偏移稳） */
const logTimeline = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function line(text) {
  logs.push(text);
  console.log(text);
}

function check(name, ok, detail) {
  results.push({ name, ok: Boolean(ok), detail: detail || '' });
  line((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : ''));
}

function hasLog(needle, since = 0) {
  return logs.slice(since).some((l) => l.includes(needle));
}

function layerLines(since = 0, until = logs.length) {
  return logs.slice(since, until).filter((l) => l.includes('[flow] layer '));
}

async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await fn()) return true;
    await sleep(200);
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

function pump(child, tag) {
  const onData = (buf) => {
    for (const l of String(buf).split(/\r?\n/)) {
      if (!l.trim()) continue;
      logTimeline.push({ text: l, at: Date.now() });
      logs.push('[' + tag + '] ' + l);
    }
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
}

/** 从 afterMs 之后第 nth 次出现的日志行取接收时刻；找不到返回 null */
function logTimeAt(afterMs, needle, nth = 1) {
  let n = 0;
  for (const item of logTimeline) {
    if (item.at >= afterMs && item.text.includes(needle)) {
      n += 1;
      if (n === nth) return item.at;
    }
  }
  return null;
}

/** 从录制帧里挑离目标时刻最近的一帧，复制成验收图 */
function pickFrame(frames, atMs, destName) {
  if (!frames.length) return null;
  let best = frames[0];
  let bestDelta = Math.abs(frames[0].ms - atMs);
  for (const f of frames) {
    const d = Math.abs(f.ms - atMs);
    if (d < bestDelta) { best = f; bestDelta = d; }
  }
  fs.copyFileSync(path.join(CAP_DIR, best.name), path.join(OUT_DIR, destName));
  return { frame: best.name, at: best.ms, delta: bestDelta };
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  line('=== 门 / 角色窗口层级：真实屏幕验收 ===');
  line('时间 ' + new Date().toISOString());
  line('app: electron . （默认 3D）；录制: scripts/screen-capture.js 整屏 desktop 流');
  line('');

  const env = { ...process.env, LKS_E2E: '1', LKS_E2E_DISABLE_IDLE: '1' };
  delete env.ELECTRON_RUN_AS_NODE;

  const app = spawn(
    ELECTRON,
    ['--no-sandbox', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '.'],
    { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  pump(app, 'app');
  line('app pid=' + app.pid + ' port=' + PORT);

  let targets = [];
  const ready = await waitFor(async () => {
    try {
      targets = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
      return targets.some((t) => t.type === 'page' && t.url.includes('pet3d.html'));
    } catch (_) { return false; }
  }, 30000, 'CDP / pet3d.html');
  check('0) 真实 app 启动并创建 3D 角色窗口', ready);
  if (!ready) { app.kill(); return finish(null, null); }

  const petTarget = targets.find((t) => t.type === 'page' && t.url.includes('pet3d.html'));
  const cdp = new CDP(petTarget.webSocketDebuggerUrl);
  await cdp.ready;
  await cdp.send('Runtime.enable');

  const entered = await waitFor(() => hasLog('[3d] 入场完成，右下角为 3D Idle'), 45000, '首轮 3D 入场');
  check('A) 首轮入场完成（3D Idle）', entered);
  if (!entered) { cdp.close(); app.kill(); return finish(null, null); }

  // ---- 启动整屏录制 ----
  const cap = spawn(
    ELECTRON,
    ['--no-sandbox', path.join(ROOT, 'scripts', 'screen-capture.js'),
      `--out=${CAP_DIR}`, '--ms=200', '--dur=28000'],
    { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let capT0 = 0;
  cap.stdout.on('data', (buf) => {
    const s = String(buf);
    if (!capT0 && s.includes('[cap] 开始录制')) capT0 = Date.now();
    for (const l of s.split(/\r?\n/)) if (l.trim()) logs.push('[cap] ' + l);
  });
  cap.stderr.on('data', (buf) => {
    for (const l of String(buf).split(/\r?\n/)) if (l.trim()) logs.push('[cap] ' + l);
  });
  const capReady = await waitFor(() => capT0 > 0, 20000, '整屏录制启动');
  check('B) 真实整屏录制已启动（desktop 流）', capReady);
  if (!capReady) { cdp.close(); cap.kill(); app.kill(); return finish(null, null); }

  // ---- 先退场一次，把角色收回门里，作为「再入场」的起点 ----
  await sleep(900);
  let mark = logs.length;
  await cdp.eval(`window.pet3d.debug({ type: 'exit' })`);
  const prepped = await waitFor(() => hasLog('[3d] 退场完成', mark), 25000, '准备态退场');
  check('C) 准备态退场完成', prepped);

  // ---- 再入场：抓 4 张 ----
  await sleep(700);
  mark = logs.length;
  const tArrival = Date.now();
  await cdp.eval(`window.pet3d.debug({ type: 'arrival' })`);
  const reentered = await waitFor(() => hasLog('[3d] 入场完成，右下角为 3D Idle', mark), 30000, '再入场');
  const enterLayers = layerLines(mark, logs.length);
  check('D) 再入场完成', reentered);
  check('E) 入场层级切两次：door-top（角色从门后出来）→ pet-top（走出 26px 翻层）',
    enterLayers.length === 2 &&
      enterLayers[0].includes('door-top') &&
      enterLayers[1].includes('pet-top'),
    enterLayers.map((l) => l.slice(l.indexOf('[flow] layer ') + 13)).join(' → ') || 'none');
  await sleep(1200);

  // ---- 退场：抓 4 张 ----
  mark = logs.length;
  const tExit = Date.now();
  await cdp.eval(`window.pet3d.debug({ type: 'exit' })`);
  const exited = await waitFor(() => hasLog('[3d] 退场完成', mark), 25000, '退场');
  const exitLayers = layerLines(mark, logs.length);
  const doorTopCount = exitLayers.filter((l) => l.includes('door-top')).length;
  check('F) 退场完成', exited);
  check('G) 退场层级：到门槛前只切一次 door-top（角色在门外时门不挡，进门门板挡）',
    doorTopCount === 1,
    exitLayers.map((l) => l.slice(l.indexOf('[flow] layer ') + 13)).join(' → ') || 'none');
  await sleep(1200);

  // ---- 等录制收尾，挑 8 张真实整屏图 ----
  const capDone = await waitFor(() => !fs.existsSync(CAP_DIR) || fs.readdirSync(CAP_DIR).some((f) => f.endsWith('.png')), 5000, '录制帧落盘');
  await sleep(1500);
  const frames = fs.existsSync(CAP_DIR)
    ? fs.readdirSync(CAP_DIR).filter((f) => /^cap-.*-(\d+)ms\.png$/.test(f)).map((f) => ({
        name: f, ms: Number(/-(\d+)ms\.png$/.exec(f)[1]),
      })).sort((a, b) => a.ms - b.ms)
    : [];
  check('H) 录到真实整屏帧', frames.length >= 20, frames.length + ' 帧');
  line('  录制帧目录（挑图用）: ' + CAP_DIR);

  // 截图时刻用流程日志的时间戳定位（debug 触发 → flow 实际启动有数百 ms 漂移，
  // 固定偏移会抓错阶段）：入场锚在 enter.atDoor / 入场完成，退场锚在两次 walk.done。
  // 锚点是 epoch 时刻，先换算成相对录制起点的 ms。
  const tAtDoor = (logTimeAt(tArrival, '[flow] enter.atDoor') || tArrival) - capT0;
  const tEnterDone = (logTimeAt(tArrival, '入场完成，右下角为 3D Idle') || tArrival) - capT0;
  const tExitWalk = (logTimeAt(tExit, '[flow] walk.start') || tExit) - capT0;
  const tExitAtDoor = (logTimeAt(tExit, '[flow] walk.done') || tExit) - capT0;
  const tExitInside = (logTimeAt(tExit, '[flow] walk.done', 2) || tExit) - capT0;
  // 翻层那一帧（入场走出 26px / 退场到门槛前）由 DoorStack.restack 同步 moveTop，
  // 透明窗口会有一帧 DWM 合成的中间态（角色偏淡），属 Win32 固有现象、不是逻辑跳层；
  // 验收图取翻层完成后的下一帧，避开它。
  const shots = [
    ['1-enter-behind-door.png',         tAtDoor + 150,    '入场：角色在门洞里（doorFrame 在角色上方）'],
    ['2-enter-just-past-threshold.png', tAtDoor + 900,    '入场：角色刚走出门槛'],
    ['3-enter-pet-on-top.png',          tAtDoor + 1600,   '入场：角色已翻到门框上（完整走出）'],
    ['4-enter-bottom-right.png',        tEnterDone - 300, '入场：走到右下角'],
    ['1-exit-walking-back.png',         tExitWalk + 500,  '退场：门外走回（pet 在 doorFrame 上，门不挡角色）'],
    ['2-exit-cross-threshold.png',      tExitAtDoor + 150, '退场：到门槛（已切 doorFrame 在角色上方）'],
    ['3-exit-door-half-closed.png',     tExitInside + 850, '退场：门关到一半，角色被遮住'],
    ['4-exit-door-closed.png',          tExitInside + 1130, '退场：门板关上（角色被门板挡住）'],
  ];
  line('');
  line('--- 8 张真实屏幕截图 ---');
  for (const [name, at, label] of shots) {
    const hit = pickFrame(frames, at, name);
    line('  ' + name + '  ' + label + (hit ? '  ← ' + hit.frame + ' @' + hit.at + 'ms (Δ' + hit.delta + 'ms)' : '  ← 无帧'));
  }

  line('');
  line('--- 层级日志摘录 ---');
  for (const l of logs.filter((x) => x.includes('[flow] layer '))) line('  ' + l);

  cdp.close();
  cap.kill();
  app.kill();
  return finish(frames, CAP_DIR);
}

function finish(frames, capDir) {
  const passed = results.filter((r) => r.ok).length;
  line('');
  line('---------------------------------------');
  line('层级验收：通过 ' + passed + ' / ' + results.length);
  line('真实整屏帧目录: ' + (capDir || CAP_DIR));
  line('验收图目录: ' + OUT_DIR);
  fs.writeFileSync(LOG_PATH, logs.join('\n') + '\n');
  process.exitCode = results.every((r) => r.ok) ? 0 : 1;
  setTimeout(() => process.exit(process.exitCode || 0), 600);
}

main().catch((error) => {
  line('FATAL ' + (error && error.stack ? error.stack : String(error)));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(LOG_PATH, logs.join('\n') + '\n');
  process.exitCode = 1;
  setTimeout(() => process.exit(1), 600);
});
