/* threshold-e2e —— 门槛穿模修复的验收（真实屏幕图 + 逐帧几何）
 *
 * 两件事：
 *   1) 真实整屏录制（独立 screen-capture 进程，desktop 流），裁到「门下半部 +
 *      脚底」，3 倍放大后挑 4 张图 —— 门槛只有 ~7px 高，不放大看不出来。
 *   2) 同时每 100ms 读一次角色窗口的 screenX / screenY，换算脚底屏幕 Y，
 *      断言：站门口时脚底 == 门槛顶面、离开门口后 == 门框底面(30px 基线)、
 *      相邻采样没有跳变。
 *
 * 用法：node scripts/threshold-e2e.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PORT = 9404;
const PROFILE = path.join(os.tmpdir(), 'lks-threshold-e2e-' + Date.now());
const CAP_DIR = path.join(os.tmpdir(), 'lks-threshold-frames-' + Date.now());
const OUT_DIR = path.join(ROOT, 'docs', 'acceptance', 'threshold');
const LOG_PATH = path.join(OUT_DIR, 'run.log');

// 只截门下半部（脚底 + 门槛）再放大 3 倍：DIP 坐标 x,y,w,h
const CROP = '480,440,320,180';
const SCALE = 3;

const logs = [];
const results = [];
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

async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await fn()) return true;
    await sleep(150);
  }
  line('  TIMEOUT waiting: ' + label);
  return false;
}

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

async function readOnce(target, expression) {
  const cdp = new CDP(target.webSocketDebuggerUrl);
  await cdp.ready;
  try {
    await cdp.send('Runtime.enable');
    return await cdp.eval(expression);
  } finally {
    cdp.close();
  }
}

/** 每 100ms 采一次角色窗口屏幕坐标，直到 done() 为真或超时 */
async function sampleUntil(cdp, done, timeoutMs) {
  const track = [];
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const v = await cdp.eval('({ x: window.screenX, y: window.screenY })');
      if (v && Number.isFinite(v.x) && Number.isFinite(v.y)) {
        track.push({ t: Date.now() - t0, x: v.x, y: v.y });
      }
    } catch (_) { /* 单次读失败不影响整段 */ }
    if (done()) break;
    await sleep(100);
  }
  return track;
}

function pump(child, tag) {
  const onData = (buf) => {
    for (const l of String(buf).split(/\r?\n/)) {
      if (l.trim()) logs.push('[' + tag + '] ' + l);
    }
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
}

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
  line('=== 门槛穿模修复验收（真实屏幕 + 逐帧几何）===');
  line('时间 ' + new Date().toISOString());
  line('');

  const env = { ...process.env, LKS_E2E: '1', LKS_E2E_DISABLE_IDLE: '1' };
  delete env.ELECTRON_RUN_AS_NODE;

  const app = spawn(
    ELECTRON,
    ['--no-sandbox', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '.'],
    { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  pump(app, 'app');

  let targets = [];
  const ready = await waitFor(async () => {
    try {
      targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      return (
        targets.some((t) => t.url.includes('door.html')) &&
        targets.some((t) => t.url.includes('pet3d.html'))
      );
    } catch (_) { return false; }
  }, 30000, 'CDP / door + pet3d');
  check('0) 真实 app 启动（门 + 3D 角色窗口）', ready);
  if (!ready) { app.kill(); return finish([]); }

  const entered = await waitFor(() => hasLog('[3d] 入场完成，右下角为 3D Idle'), 45000, '首轮入场');
  check('A) 首轮入场完成', entered);
  if (!entered) { app.kill(); return finish([]); }

  const doorTarget = targets.find((t) => t.url.includes('door.html'));
  const petTarget = targets.find((t) => t.url.includes('pet3d.html'));

  const door = await readOnce(doorTarget, `(async () => {
    const api = await window.__door3d.ready;
    return { screenX: window.screenX, screenY: window.screenY, threshold: api.getThreshold() };
  })()`);
  const pet = await readOnce(petTarget, `(async () => {
    const api = await window.__pet3d.ready;
    const info = api.getInfo();
    return { screenX: window.screenX, screenY: window.screenY, size: info.size, footInset: info.footInset };
  })()`);

  const th = door.threshold;
  if (!th) {
    line('!! 没有 Threshold 节点，无法验收');
    app.kill();
    return finish([]);
  }

  const feetY = (screenY) => screenY + pet.size - pet.footInset; // 窗口内脚底固定 30px
  const thresholdTopY = door.screenY + th.topY;
  const frameBottomY = door.screenY + pet.size - th.bottomGapPx;

  line('门窗口 screenY=' + door.screenY + '  screenX=' + door.screenX);
  line('门槛：窗口内 topY=' + th.topY + ' bottomY=' + th.bottomY + '（厚 ' + th.liftPx + 'px）');
  line('门槛顶面 屏幕 Y = ' + thresholdTopY.toFixed(2));
  line('门框底面 屏幕 Y = ' + frameBottomY.toFixed(2) + '（30px 基线 / 原脚底锚点）');
  line('补偿量 = ' + (frameBottomY - thresholdTopY).toFixed(2) + 'px');
  line('');

  const cdp = new CDP(petTarget.webSocketDebuggerUrl);
  await cdp.ready;
  await cdp.send('Runtime.enable');

  // ---- 整屏录制（裁门下半部 + 3 倍放大）----
  const cap = spawn(
    ELECTRON,
    ['--no-sandbox', path.join(ROOT, 'scripts', 'screen-capture.js'),
      `--out=${CAP_DIR}`, '--ms=150', '--dur=30000',
      `--crop=${CROP}`, `--scale=${SCALE}`],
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
  check('B) 真实整屏录制启动（裁门下半部 + 3x）', capReady);

  // ---- 先退场一次，作为再入场起点 ----
  await sleep(800);
  let mark = logs.length;
  await cdp.eval(`window.pet3d.debug({ type: 'exit' })`);
  const prepped = await waitFor(() => hasLog('[3d] 退场完成', mark), 25000, '准备态退场');
  check('C) 准备态退场完成', prepped);

  // ---- 再入场：采样 + 截图 ----
  await sleep(700);
  mark = logs.length;
  const tArrival = Date.now();
  let arrivalDone = false;
  const enterSampleStart = Date.now();
  const arrivalPromise = sampleUntil(cdp, () => arrivalDone, 14000);
  await cdp.eval(`window.pet3d.debug({ type: 'arrival' })`);
  const reentered = await waitFor(() => hasLog('[3d] 入场完成，右下角为 3D Idle', mark), 30000, '再入场');
  arrivalDone = true;
  const enterTrack = await arrivalPromise;
  check('D) 再入场完成', reentered);
  await sleep(1000);

  // ---- 退场：采样 + 截图 ----
  mark = logs.length;
  const tExit = Date.now();
  let exitDone = false;
  const exitSampleStart = Date.now();
  const exitPromise = sampleUntil(cdp, () => exitDone, 14000);
  await cdp.eval(`window.pet3d.debug({ type: 'exit' })`);
  const exited = await waitFor(() => hasLog('[3d] 退场完成', mark), 25000, '退场');
  exitDone = true;
  const exitTrack = await exitPromise;
  check('E) 退场完成', exited);
  await sleep(1500);

  // ---- 几何断言 ----
  const doorX = door.screenX;
  // 入场终点（右下角）的窗口 y：门垂直居中 → workArea 高 = door.screenY*2 + 420
  const workAreaHeight = door.screenY * 2 + pet.size;
  const arrivalY = workAreaHeight - pet.size - 24; // EDGE_MARGIN = 24

  const analyse = (track, label) => {
    // 最贴近门中线的那些采样里，取脚底最低的一帧 = 「站在门槛上」那一刻
    // （走进门洞后窗口 y 会更小，那是门内地板，不是门槛顶面）
    const nearDoor = track.filter((s) => Math.abs(s.x - doorX) <= 2);
    const stand = nearDoor.reduce((a, b) => (!a || b.y > a.y ? b : a), null);
    const standFeet = stand ? feetY(stand.y) : null;

    let maxJump = 0;
    for (let i = 1; i < track.length; i += 1) {
      maxJump = Math.max(maxJump, Math.abs(track[i].y - track[i - 1].y));
    }

    line('  [' + label + '] 采样 ' + track.length + ' 点，对齐门中线 ' + nearDoor.length + ' 点');
    if (stand) {
      line('    站门槛：窗口 y=' + stand.y + ' → 脚底 Y=' + standFeet.toFixed(1) +
        '（门槛顶面 ' + thresholdTopY.toFixed(1) + ' / 门框底面 ' + frameBottomY.toFixed(1) + '）');
    }
    line('    相邻采样窗口 y 最大变化 ' + maxJump.toFixed(1) + 'px（走位 180px/s ≈ 18px/100ms）');
    return { standFeet, maxJump, nearDoor: nearDoor.length };
  };

  const enterStat = analyse(enterTrack, '入场');
  const exitStat = analyse(exitTrack, '退场');

  const enterEndY = enterTrack.length ? enterTrack[enterTrack.length - 1].y : null;
  const exitStartY = exitTrack.length ? exitTrack[0].y : null;

  check('F) 入场：站门槛时脚底落在门槛顶面（±2px）',
    enterStat.standFeet != null && Math.abs(enterStat.standFeet - thresholdTopY) <= 2,
    enterStat.standFeet != null ? 'feetY=' + enterStat.standFeet.toFixed(1) : 'no sample');
  check('G) 入场：到右下角后抬升归零（窗口 y 回到 ' + arrivalY + '）',
    enterEndY != null && Math.abs(enterEndY - arrivalY) <= 1,
    'endY=' + enterEndY);
  check('H) 退场：站门槛时脚底落在门槛顶面（±2px）',
    exitStat.standFeet != null && Math.abs(exitStat.standFeet - thresholdTopY) <= 2,
    exitStat.standFeet != null ? 'feetY=' + exitStat.standFeet.toFixed(1) : 'no sample');
  check('I) 退场：从右下角起步时抬升为 0（窗口 y = ' + arrivalY + '）',
    exitStartY != null && Math.abs(exitStartY - arrivalY) <= 1,
    'startY=' + exitStartY);
  check('J) 没有一帧跳起（相邻 100ms 窗口 y 变化 < 30px）',
    enterStat.maxJump < 30 && exitStat.maxJump < 30,
    'enter=' + enterStat.maxJump.toFixed(1) + ' exit=' + exitStat.maxJump.toFixed(1));

  // ---- 4 张真实屏幕图（裁剪放大）----
  const frames = fs.existsSync(CAP_DIR)
    ? fs.readdirSync(CAP_DIR).filter((f) => /^cap-.*-(\d+)ms\.png$/.test(f)).map((f) => ({
        name: f, ms: Number(/-(\d+)ms\.png$/.exec(f)[1]),
      })).sort((a, b) => a.ms - b.ms)
    : [];
  check('K) 录到真实屏幕帧', frames.length >= 20, frames.length + ' 帧');

  const baseA = tArrival - capT0;
  const baseE = tExit - capT0;

  // 站门槛时的窗口 y：脚底落在门槛顶面 → y = 门槛顶面Y - (窗口高 - 脚底内缩)
  const standY = thresholdTopY - pet.size + pet.footInset;
  const isStanding = (s) => Math.abs(s.x - doorX) <= 2 && Math.abs(s.y - standY) <= 1.5;

  const enterStand = enterTrack.find(isStanding) || null;
  const exitStands = exitTrack.filter(isStanding);
  const exitStand = exitStands.length ? exitStands[exitStands.length - 1] : null;

  // 采样时间 → 录制帧时间轴（采样起点各自不同，分别换算）
  const enterStandFrame = enterStand ? (enterSampleStart - capT0) + enterStand.t : baseA + 1600;
  const exitStandFrame = exitStand ? (exitSampleStart - capT0) + exitStand.t : baseE + 2400;
  line('');
  line('站门槛定位（窗口 y=' + standY.toFixed(1) + '）：入场 ' +
    (enterStand ? 'sample t=' + enterStand.t + 'ms' : 'fallback') + ' → 帧 ' + Math.round(enterStandFrame) + 'ms');
  line('                      退场 ' +
    (exitStand ? 'sample t=' + exitStand.t + 'ms' : 'fallback') + ' → 帧 ' + Math.round(exitStandFrame) + 'ms');

  const shots = [
    ['1-enter-on-threshold.png', enterStandFrame + 30, '入场：角色站在门槛上（脚底在门槛顶面）'],
    ['2-enter-leaving-threshold.png', enterStandFrame + 480, '入场：刚跨出门槛，抬升已回落'],
    ['3-exit-at-threshold.png', exitStandFrame + 480, '退场：背对站定在门槛上（脚底在门槛顶面）'],
    ['4-exit-crossing-threshold.png', exitStandFrame + 760, '退场：跨门槛往门洞里迈'],
  ];
  line('');
  line('--- 4 张真实屏幕图（门下半部 3x 放大）---');
  for (const [name, at, label] of shots) {
    const hit = pickFrame(frames, at, name);
    line('  ' + name + '  ' + label + (hit ? '  ← ' + hit.frame + ' @' + hit.at + 'ms (Δ' + hit.delta + 'ms)' : '  ← 无帧'));
  }
  line('  帧目录: ' + CAP_DIR);

  cdp.close();
  cap.kill();
  app.kill();
  return finish(frames);
}

function finish(frames) {
  const passed = results.filter((r) => r.ok).length;
  line('');
  line('---------------------------------------');
  line('门槛验收：通过 ' + passed + ' / ' + results.length);
  fs.writeFileSync(LOG_PATH, logs.join('\n') + '\n');
  process.exitCode = results.every((r) => r.ok) ? 0 : 1;
  setTimeout(() => process.exit(process.exitCode || 0), 500);
}

main().catch((error) => {
  line('FATAL ' + (error && error.stack ? error.stack : String(error)));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(LOG_PATH, logs.join('\n') + '\n');
  process.exitCode = 1;
  setTimeout(() => process.exit(1), 500);
});
