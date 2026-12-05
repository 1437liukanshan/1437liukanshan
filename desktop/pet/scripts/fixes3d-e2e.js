/* fixes3d-e2e —— 本轮 5 个修复的验收（真实 app + CDP）
 *
 * 1) 拖到左边/右边后右键动作方向：起跳前记当前 facing，2D GIF 与回 3D 都用这一侧
 * 2) 💢 位置：头部右上侧，跟着角色走，贴边只 clamp 进窗口（不再钉窗口角）
 * 3) 松手 Q 弹：1.00 → 0.92 → 1.05 → 0.98 → 1.00，脚底/窗口不动，不触发走路/动作
 * 4) 气泡锚到头部：间距 8~12px；顶部出屏自动翻到头部下方；聊天框留在可见工作区
 * 5) 背对用 body_annoyed（>< 眼）+ 常驻道歉提示
 *
 * 用法：node scripts/fixes3d-e2e.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PORT = 9412;
const PROFILE = path.join(os.tmpdir(), 'lks-fixes3d-' + Date.now());
const OUT_DIR = path.join(ROOT, 'docs', 'acceptance', 'fixes3d');
const LOG_PATH = path.join(OUT_DIR, 'run.log');
const MAIN_JS = path.join(ROOT, 'main.js');
const PET3D_JS = path.join(ROOT, 'src', 'renderer', 'pet3d', 'pet3d.js');
const PET3D_CSS = path.join(ROOT, 'src', 'renderer', 'pet3d', 'pet3d.css');
const APP_JS = path.join(ROOT, 'src', 'renderer', 'pet', 'app.js');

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
function safe(name, fn) {
  try {
    const detail = fn();
    check(name, detail !== false, typeof detail === 'string' ? detail : '');
  } catch (error) {
    check(name, false, error.message);
  }
}
function hasLog(needle, since = 0) {
  return logs.slice(since).some((l) => l.includes(needle));
}
function findLog(re, since = 0) {
  return logs.slice(since).find((l) => re.test(l)) || '';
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

/* ---------------- S) 静态断言：五处改动都在代码里 ---------------- */

function staticChecks() {
  line('=== S) 源码静态断言 ===');
  const main = fs.readFileSync(MAIN_JS, 'utf8');
  const src = fs.readFileSync(PET3D_JS, 'utf8');
  const css = fs.readFileSync(PET3D_CSS, 'utf8');
  const app = fs.readFileSync(APP_JS, 'utf8');

  safe('S1) 动作朝向按当前侧：prepare2dIdleLayer/cut3dTo2d 都接收 facing，不再写死 left', () => {
    assert.ok(main.includes('async function prepare2dIdleLayer(facing)'), 'prepare 带 facing');
    assert.ok(main.includes('async function cut3dTo2d(facing)'), 'cut 带 facing');
    assert.ok(main.includes('const actionFacing = idle3dFacing;'), '起跳前记当前侧');
    assert.ok(main.includes('prepareIdleSide'), '2D 侧按参数预置');
    assert.ok(main.includes('await cut3dTo2d(actionFacing)'), '落地切 2D 用同一侧');
    assert.ok(main.includes('measure2dBodyBox(side)'), '2D 身体盒按同一侧量');
    assert.ok(!/setFacingLock\('left'\);\s*pushFacing\(0\);\s*logBodyAlign/.test(main),
      'cut3dTo2d 里不能再写死 left');
    assert.ok(app.includes('prepareIdleSide'), '2D 侧暴露 prepareIdleSide');
    return 'facing 贯穿 prepare / measure / cut / 回 3D';
  });

  safe('S2) 💢 不再钉窗口角：CSS 无 right/top 固定值，JS 按头部右上侧摆位', () => {
    const anger = css.slice(css.indexOf('.mood-anger {'), css.indexOf('@keyframes mood-anger-pop'));
    assert.ok(!/\bright\s*:/.test(anger), '.mood-anger 不能有 right');
    assert.ok(/\bposition:\s*absolute/.test(anger), '仍是窗口内绝对定位');
    assert.ok(src.includes('moodUI.placeAnger('), '按 headBox 摆 💢');
    const seg = src.slice(src.indexOf('if (angerOn)'), src.indexOf('if (angerOn)') + 260);
    assert.ok(seg.includes('hb.right'), '💢 锚在头部右侧');
    return 'anger 无 right，按 hb.right / hb.top 摆';
  });

  safe('S3) 气泡锚头部 + 可翻到下方：is-below 尖角朝上，布局用 headBox 与可见区', () => {
    assert.ok(css.includes('.mood-bubble.is-below::after'), '翻下方的尖角样式');
    assert.ok(src.includes('function layoutMoodUI('), '布局函数');
    assert.ok(src.includes('let top = hb.top - BUBBLE_GAP - s.h'), '默认头上方 10px');
    assert.ok(src.includes('if (top < band.top + 2)'), '顶部出屏才翻');
    assert.ok(src.includes('top = hb.bottom + BUBBLE_GAP'), '翻到头部下方');
    assert.ok(src.includes('function visibleBand('), '按屏幕可见区判断');
    assert.ok(src.includes('moodUI.placeChat('), '聊天框也按锚点摆');
    return 'headBox + visibleBand + is-below';
  });

  safe('S4) 松手 Q 弹：320ms 四段弹簧、X 反向补偿、脚底原点、不与跳跃争 transform', () => {
    assert.ok(src.includes('const SPRING_KEYS'), '关键帧');
    // 0.22 是压扁最大帧（320ms × 0.22 ≈ 70ms）：点击 Q 弹就在这一帧换 body
    assert.ok(src.includes('{ t: 0.22, s: 0.92 }') && src.includes('{ t: 0.42, s: 1.05 }') &&
      src.includes('{ t: 0.68, s: 0.98 }'), '0.92 / 1.05 / 0.98');
    assert.ok(src.includes('const SPRING_MS = 320'), '320ms');
    assert.ok(src.includes('SPRING_X_RATIO'), 'X 轴补偿');
    assert.ok(src.includes('if (mode !== \'idle\' || turn || springOn || !breathOn) return false'),
      '跳跃/动作/转圈时不启动');
    assert.ok(src.includes('startDragSpring();'), 'drag-end 启动');
    const springs = src.slice(src.indexOf('function stepDragSpring'), src.indexOf('/** 朝向立刻落位'));
    assert.ok(!/setBounds|walk\(|playAction\(|startJump\(/.test(springs), '弹簧里不走路不动作');
    return '320ms 四段弹簧 + 守卫 + 只动 yawGroup.scale/Head';
  });

  safe('S5) 背对 body_annoyed + 常驻道歉提示（不按 2s 收起）', () => {
    const mood = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'pet3d', 'Mood3D.js'), 'utf8');
    assert.ok(mood.includes("this.state === 'impatient' || this.state === 'back-turn'"),
      'back-turn 也用 body_annoyed');
    assert.ok(mood.includes('刘看山现在生气了，你要跟他道歉否则他不会理你'), '道歉提示文案');
    assert.ok(mood.includes('persist: true'), 'persist 标记常驻');
    assert.ok(src.includes('meta && meta.persist'), 'pet3d 不按 2s 收常驻提示');
    return 'body_annoyed + 常驻提示';
  });
}

/* ---------------- CDP ---------------- */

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

async function readState(cdp) {
  const mark = logs.length;
  await cdp.eval(`window.pet3d.debug({ type: 'state' })`);
  await sleep(220);
  const raw = logs.slice(mark).find((l) => l.includes('[e2e] state '));
  try { return JSON.parse(raw.slice(raw.indexOf('{'))); } catch (_) { return null; }
}

const readMood = (cdp) => cdp.eval('window.__pet3dMood ? window.__pet3dMood.info() : null');
const readInfo = (cdp) => cdp.eval('window.__pet3d.ready.then(function (a) { return a.getInfo(); })');

async function shot(cdp, name) {
  try {
    const out = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    fs.writeFileSync(path.join(OUT_DIR, name), Buffer.from(out.data, 'base64'));
    return true;
  } catch (_) {
    return false;
  }
}

/** 真实单击角色身体（210,300）：CDP → 逐像素命中 → tap → 主进程 → mood */
async function clickPet(cdp, x, y) {
  const cx = typeof x === 'number' ? x : 210;
  const cy = typeof y === 'number' ? y : 300;
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx, y: cy, button: 'none' });
  await sleep(60);
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: cx, y: cy, button: 'left', buttons: 1, clickCount: 1,
  });
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: cx, y: cy, button: 'left', buttons: 0, clickCount: 1,
  });
}

async function tapN(cdp, n) {
  for (let i = 0; i < n; i += 1) { await clickPet(cdp); await sleep(70); }
}

async function dragTo(cdp, x, y) {
  await cdp.eval(`window.pet3d.debug({ type: 'drag-to', x: ${x}, y: ${y} })`);
  await sleep(950);
  return { st: await readState(cdp), info: await readInfo(cdp) };
}

/** 真实拖拽（按下 / 移动 / 松开），走 beginDrag3d → endDrag3d 的真实路径 */
async function realDrag(cdp, pathPts) {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 210, y: 300, button: 'none' });
  await sleep(180);
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: 210, y: 300, button: 'left', buttons: 1, clickCount: 1,
  });
  for (const [px, py] of pathPts) {
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved', x: px, y: py, button: 'left', buttons: 1,
    });
    await sleep(80);
  }
  await sleep(120);
  const last = pathPts[pathPts.length - 1];
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: last[0], y: last[1], button: 'left', buttons: 0, clickCount: 1,
  });
}

/* ---------------- R) 真实 app ---------------- */

async function realApp() {
  line('');
  line('=== R) 真实 app：动作朝向 / 💢 / Q 弹 / 气泡锚点 / 背对 ===');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });

  const env = { ...process.env, LKS_E2E: '1', LKS_E2E_DISABLE_IDLE: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(
    ELECTRON,
    ['--no-sandbox', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '.'],
    { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  pump(child);
  line('[e2e] app pid=' + child.pid + ' port=' + PORT);

  let cdp3d = null;
  let cdp2d = null;
  try {
    const list = await waitFor(async () => {
      try {
        const t = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
        return t.some((x) => x.url.includes('pet3d.html')) && t.some((x) => x.url.includes('index.html'));
      } catch (_) { return false; }
    }, 40000, 'CDP targets');
    if (!list) { check('R0) 真实 app 启动', false, 'CDP 未就绪'); return; }
    const targets = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
    cdp3d = new CDP(targets.find((x) => x.url.includes('pet3d.html')).webSocketDebuggerUrl);
    cdp2d = new CDP(targets.find((x) => x.url.includes('index.html')).webSocketDebuggerUrl);
    await cdp3d.ready;
    await cdp3d.send('Runtime.enable');
    await cdp3d.send('Page.enable');
    await cdp2d.ready;
    await cdp2d.send('Runtime.enable');
    await cdp2d.send('Page.enable');
    await cdp3d.send('Emulation.setDefaultBackgroundColorOverride', {
      color: { r: 232, g: 236, b: 242, a: 1 },
    });

    const arrived = await waitFor(() => hasLog('桌面待机 = 3D Idle'), 45000, '3D Idle');
    await sleep(900);
    if (!arrived) { check('R0) 真实 app 启动', false, '没等到 3D Idle'); return; }
    const st0 = await readState(cdp3d);
    const wa = st0 && st0.workArea;
    check('R0) 真实 app 启动：3D 待机 + workArea 已知', Boolean(st0 && wa),
      wa ? 'workArea=' + wa.x + ',' + wa.y + ' ' + wa.width + 'x' + wa.height : '无 state');
    if (!wa) return;

    const SAMPLE_2D = `(function () {
      var a = window.LKS && window.LKS.app;
      return { facing: a && a.getStage ? a.getStage().getFacing() : null,
               state: a && a.getSnapshot ? a.getSnapshot().state : null };
    })()`;

    /* 1) 拖到左侧 → 右键动作 → 2D 动作朝右；动作结束回 3D 仍是右侧 */
    const left = await dragTo(cdp3d, wa.x - 99999, wa.y + Math.round(wa.height / 2) - 300);
    const leftFacing = left.st && left.st.idleFacing;
    let mark = logs.length;
    await cdp3d.eval(`window.pet3d.debug({ type: 'action', name: 'wander' })`);
    const cutOk = await waitFor(() => hasLog('[3d] cut 2d', mark), 12000, '1) 切 2D');
    const f1 = cutOk ? await cdp2d.eval(SAMPLE_2D) : null;
    await shot(cdp2d, '01-left-action-face-right.png');
    const actDone1 = await waitFor(() => hasLog('动作层结束', mark), 20000, '1) 动作结束');
    const after1 = await readState(cdp3d);
    const info1 = await readInfo(cdp3d);
    check('1) 拖到左侧（朝右）→ 右键动作：2D GIF 朝右，回 3D 仍朝右（不回到默认朝左）',
      leftFacing === 'right' && cutOk && f1 && f1.facing === 'right' &&
        hasLog('[3d] play2d action=wander', mark) &&
        actDone1 && after1 && after1.idleFacing === 'right' &&
        info1 && Math.abs(info1.yawDeg - 45) < 3,
      'idleFacing=' + leftFacing + ' → 2D facing=' + (f1 && f1.facing) +
        ' state=' + (f1 && f1.state) + ' → 回 3D facing=' + (after1 && after1.idleFacing) +
        ' yaw=' + (info1 && info1.yawDeg));

    /* 2) 拖到右侧 → 右键动作 → 2D 动作朝左；动作结束回 3D 仍是左侧 */
    const right = await dragTo(cdp3d, wa.x + wa.width + 99999, wa.y + Math.round(wa.height / 2) - 300);
    const rightFacing = right.st && right.st.idleFacing;
    mark = logs.length;
    await cdp3d.eval(`window.pet3d.debug({ type: 'action', name: 'wander' })`);
    const cutOk2 = await waitFor(() => hasLog('[3d] cut 2d', mark), 12000, '2) 切 2D');
    const f2 = cutOk2 ? await cdp2d.eval(SAMPLE_2D) : null;
    await shot(cdp2d, '02-right-action-face-left.png');
    const actDone2 = await waitFor(() => hasLog('动作层结束', mark), 20000, '2) 动作结束');
    const after2 = await readState(cdp3d);
    const info2 = await readInfo(cdp3d);
    check('2) 拖到右侧（朝左）→ 右键动作：2D GIF 朝左，回 3D 仍朝左',
      rightFacing === 'left' && cutOk2 && f2 && f2.facing === 'left' &&
        actDone2 && after2 && after2.idleFacing === 'left' &&
        info2 && Math.abs(info2.yawDeg + 45) < 3,
      'idleFacing=' + rightFacing + ' → 2D facing=' + (f2 && f2.facing) +
        ' → 回 3D facing=' + (after2 && after2.idleFacing) + ' yaw=' + (info2 && info2.yawDeg));

    /* 3) 💢 在头部右上侧（不是窗口右上角），窗口移动后跟着角色走 */
    await cdp3d.eval('window.__pet3dMood.reset()');
    await sleep(240);
    await tapN(cdp3d, 5);
    await sleep(700);
    const m3 = await readMood(cdp3d);
    const st3 = await readState(cdp3d);
    const anger = m3 && m3.rects && m3.rects.anger;
    const head = m3 && m3.headBox;
    const cornerFixed = Boolean(anger && anger.left > 330 && anger.top < 120);
    const nearHead = Boolean(anger && head &&
      anger.left > head.x - 4 && anger.left < head.right + 24 &&
      anger.top < head.top + 60 && anger.bottom > head.top - 10);
    const insideWin = Boolean(anger && anger.left >= 0 && anger.top >= 0 &&
      anger.right <= 420 && anger.bottom <= 420);
    check('3) 💢 在头部右上侧、不出窗口，且不是窗口右上角',
      Boolean(m3) && m3.state === 'back-turn' && nearHead && insideWin && !cornerFixed,
      anger ? 'anger=' + JSON.stringify(anger) + ' head=' + JSON.stringify(head) +
        ' 右上角旧位置=' + cornerFixed : '无 anger');
    await shot(cdp3d, '03-anger-at-head.png');

    const angerBefore = anger;
    const move = await dragTo(cdp3d, wa.x + 60, wa.y + Math.round(wa.height / 2) - 300);
    const m3b = await readMood(cdp3d);
    const angerAfter = m3b && m3b.rects && m3b.rects.anger;
    const headAfter = m3b && m3b.headBox;
    const winMoved = Boolean(move.st && st3 && move.st.bounds.x !== st3.bounds.x);
    // 「跟着角色走」= 与头部的相对偏移不变（窗口换了位置、朝向也可能翻，
    //  头部在窗口里动几 px，💢 必须跟着同量移动，而不是钉死在屏幕上某个点）
    const relBefore = angerBefore && head ? angerBefore.left - head.x : null;
    const relAfter = angerAfter && headAfter ? angerAfter.left - headAfter.x : null;
    const relKept = relBefore !== null && relAfter !== null &&
      Math.abs(relAfter - relBefore) <= 8;
    const stillAtHead = Boolean(angerAfter && headAfter &&
      angerAfter.left > headAfter.x - 4 && angerAfter.left < headAfter.right + 24 &&
      angerAfter.top < headAfter.top + 60);
    check('4) 拖到别处 💢 仍贴着同一个角色头部（与头部相对偏移不变，跟着窗口走）',
      winMoved && relKept && stillAtHead,
      '窗口 x ' + (st3 && st3.bounds.x) + ' → ' + (move.st && move.st.bounds.x) +
        ' / 头部 x ' + (head && head.x) + ' → ' + (headAfter && headAfter.x) +
        ' / 💢 x ' + (angerBefore && angerBefore.left) + ' → ' + (angerAfter && angerAfter.left) +
        '（相对偏移 ' + (relBefore && relBefore.toFixed(1)) + ' → ' +
        (relAfter && relAfter.toFixed(1)) + '）');

    /* 5) 背对：body_annoyed（>< 眼）+ 常驻道歉提示 + 8s 自动回 */
    const hint = m3b && m3b.bubbleText;
    check('5) 背对：body_annoyed（>< 眼）+ 💢 + 抱胸 + 道歉提示常驻',
      Boolean(m3b) && m3b.state === 'back-turn' && m3b.body === 'body_annoyed' &&
        m3b.visible.body_annoyed === true && m3b.visibleBodyCount === 1 &&
        m3b.armsCrossedApplied === true && m3b.angerVisible === true &&
        hint === '刘看山现在生气了，你要跟他道歉否则他不会理你',
      m3b ? 'state=' + m3b.state + ' body=' + m3b.body + ' 提示=' + hint : '无 mood');
    await sleep(3000);
    const m5b = await readMood(cdp3d);
    check('6) 道歉提示不会 2s 自动消失（背对 3s 后仍在）',
      Boolean(m5b) && m5b.state === 'back-turn' && m5b.bubbleText === hint,
      m5b ? 'state=' + m5b.state + ' 提示=' + m5b.bubbleText.slice(0, 12) + '…' : '无 mood');

    const backAt = Date.now();
    const returned = await waitFor(async () => {
      const m = await readMood(cdp3d);
      return m && m.state === 'idle';
    }, 9000, '6) 8s 自动回');
    const waited = Date.now() - backAt;
    const m6 = await readMood(cdp3d);
    check('7) 8 秒自动转回：body_normal + 💢 / 提示都收起',
      Boolean(returned && m6) && m6.state === 'idle' && m6.body === 'body_normal' &&
        m6.angerVisible === false && m6.bubbleText === '',
      '等待 ' + waited + 'ms → state=' + (m6 && m6.state) + ' body=' + (m6 && m6.body));

    /* 8) 气泡贴着头部：间距 8~12px，聊天框在气泡上方且可见 */
    await cdp3d.eval('window.__pet3dMood.reset()');
    await sleep(240);
    await clickPet(cdp3d);
    await sleep(320);
    const m8 = await readMood(cdp3d);
    const bub = m8 && m8.rects && m8.rects.bubble;
    const chat = m8 && m8.rects && m8.rects.chat;
    const head8 = m8 && m8.headBox;
    const gap = bub && head8 ? head8.top - bub.bottom : null;
    const centered = bub && head8 ? Math.abs((bub.left + bub.right) / 2 - head8.x) : null;
    check('8) 气泡锚在头部上方：间距 8~12px、水平居中对齐头部',
      Boolean(m8) && m8.state === 'curious' && gap !== null && gap >= 7 && gap <= 13 &&
        centered !== null && centered <= 3 && Boolean(chat) &&
        chat.bottom <= bub.top + 1,
      gap === null ? '无气泡' : 'gap=' + gap.toFixed(1) + 'px 水平偏差=' +
        centered.toFixed(1) + 'px 气泡=' + JSON.stringify(bub));
    await shot(cdp3d, '04-bubble-head.png');

    /* 9) 拖到屏幕顶部：气泡翻到头部下方，聊天框仍在可见工作区内 */
    const topPos = await dragTo(cdp3d, wa.x + Math.round(wa.width / 2) - 210, wa.y - 99999);
    await cdp3d.eval('window.__pet3dMood.reset()');
    await sleep(240);
    await clickPet(cdp3d);
    await sleep(320);
    const m9 = await readMood(cdp3d);
    const bub9 = m9 && m9.rects && m9.rects.bubble;
    const chat9 = m9 && m9.rects && m9.rects.chat;
    const head9 = m9 && m9.headBox;
    const band9 = m9 && m9.visibleBand;
    const flipped = Boolean(bub9 && head9 && bub9.top >= head9.top + 6);
    const bubbleInBand = Boolean(bub9 && band9 && bub9.top >= band9.top - 1);
    const chatInBand = Boolean(chat9 && band9 &&
      chat9.top >= band9.top - 1 && chat9.bottom <= band9.bottom + 1);
    const chatClickable = Boolean(chat9) && (await cdp3d.eval(
      `window.__pet3dMood.ui.hitChat(${Math.round((chat9 ? (chat9.left + chat9.right) / 2 : 0))},` +
      `${Math.round((chat9 ? (chat9.top + chat9.bottom) / 2 : 0))})`));
    check('9) 拖到屏幕顶部：气泡翻到头部下方，聊天框留在可见工作区且可点',
      Boolean(m9) && m9.state === 'curious' && flipped && bubbleInBand &&
        chatInBand && chatClickable,
      'bounds.y=' + (topPos.st && topPos.st.bounds.y) + ' 可见区 top=' +
        (band9 && band9.top) + ' 气泡 top=' + (bub9 && bub9.top) + '（头部 top=' +
        (head9 && head9.top) + '）聊天 top=' + (chat9 && chat9.top) +
        '/' + (chat9 && chat9.bottom) + ' 可点=' + chatClickable);
    await shot(cdp3d, '05-bubble-flip-below-top.png');

    /* 10) 贴屏幕右边缘：气泡不超出窗口/屏幕 */
    await dragTo(cdp3d, wa.x + wa.width + 99999, wa.y + Math.round(wa.height / 2) - 300);
    await cdp3d.eval('window.__pet3dMood.reset()');
    await sleep(240);
    await clickPet(cdp3d);
    await sleep(320);
    const m10 = await readMood(cdp3d);
    const bub10 = m10 && m10.rects && m10.rects.bubble;
    check('10) 角色贴右边缘：气泡仍在窗口内（不超出屏幕）',
      Boolean(bub10) && bub10.left >= 0 && bub10.right <= 420,
      bub10 ? 'bubble=' + JSON.stringify(bub10) : '无气泡');
    await shot(cdp3d, '06-bubble-right-edge.png');

    /* 11) 松手 Q 弹：0.92 压扁 → 1.05 过冲 → 1.00 稳定；脚底不动、窗口不动、不走路 */
    await cdp3d.eval('window.__pet3dMood.reset()');
    await sleep(240);
    const preBox = await cdp3d.eval('window.__pet3d.ready.then(function(a){return a.measureBody();})');
    const springMark = logs.length;
    await realDrag(cdp3d, [[250, 320], [320, 360], [400, 420], [470, 470]]);
    const spring = await cdp3d.eval(`(async function () {
      const api = await window.__pet3d.ready;
      const out = [];
      const t0 = performance.now();
      return new Promise(function (resolve) {
        var id = setInterval(function () {
          const i = api.getInfo();
          out.push({ t: Math.round(performance.now() - t0), squash: i.squash,
                     mode: i.mode, action: i.action, dragSpring: i.dragSpring });
          if (performance.now() - t0 > 620) { clearInterval(id); resolve(out); }
        }, 18);
      });
    })()`);
    await sleep(500);
    const postState = await readState(cdp3d);
    const postBox = await cdp3d.eval('window.__pet3d.ready.then(function(a){return a.measureBody();})');
    const squashes = (spring || []).map((s) => Number(s.squash));
    const sMin = squashes.length ? Math.min.apply(null, squashes) : 1;
    const sMax = squashes.length ? Math.max.apply(null, squashes) : 1;
    const sFinal = squashes.length ? squashes[squashes.length - 1] : 1;
    const modes = (spring || []).map((s) => s.mode + ':' + (s.action || '-'));
    const noWalk = !hasLog('[3d] walk', springMark) && !hasLog('[3d] 开始走', springMark);
    const feetDelta = preBox && postBox ? Math.abs(postBox.bottom - preBox.bottom) : 99;
    // 松手那一刻主进程记下的 bounds（endDrag3d 里 clamp 后的最终值）：
    // 弹簧只动 yawGroup.scale，窗口必须一直停在这个坐标上。
    const dragLine = findLog(/\[3d\] 拖拽结束 (\{[^}]*\})/, springMark);
    const dragBounds = dragLine ? JSON.parse(/\{[^}]*\}/.exec(dragLine)[0]) : null;
    const boundsStable = Boolean(dragBounds && postState && postState.bounds &&
      dragBounds.x === postState.bounds.x && dragBounds.y === postState.bounds.y);
    check('11) 松手 Q 弹：压到 ~0.92、过冲到 ~1.05、回 1.00；脚底与窗口都不动、不触发走路/动作',
      Boolean(spring) && spring.length > 8 &&
        sMin <= 0.935 && sMin >= 0.88 && sMax >= 1.03 && Math.abs(sFinal - 1) < 0.01 &&
        modes.every((m) => m === 'idle:-') && noWalk && feetDelta <= 2 && boundsStable,
      'squash min=' + sMin.toFixed(3) + ' max=' + sMax.toFixed(3) +
        ' final=' + sFinal.toFixed(3) + ' 采样=' + spring.length +
        ' 脚底Δ=' + feetDelta.toFixed(1) + 'px 模式=' + modes[0] +
        ' 松手 bounds=' + (dragBounds ? dragBounds.x + ',' + dragBounds.y : '?') +
        ' 之后=' + (postState && postState.bounds ? postState.bounds.x + ',' +
          postState.bounds.y : '?') + ' 走路=' + !noWalk);
    await shot(cdp3d, '07-drag-spring.png');

    /* 12) 全程仍然只有一个角色、2D 层不在前台 */
    const mEnd = await readMood(cdp3d);
    const sEnd = await readState(cdp3d);
    check('12) 修复过程中没有第二个角色：始终恰好一个 body 可见、2D 层在后台',
      Boolean(mEnd && sEnd) && mEnd.visibleBodyCount === 1 && sEnd.layerInFront === '3d',
      mEnd ? 'body=' + mEnd.body + ' visible=' + mEnd.visibleBodyCount +
        ' layer=' + sEnd.layerInFront : '无 mood');

    /* 13) 控制台没有 error / warn */
    const issues = logs.filter((l) => /console\.(error|warn)|Uncaught|失败：/.test(l));
    check('13) 3D 窗口控制台 0 error / 0 warn', issues.length === 0,
      issues.slice(0, 3).join(' | '));
  } finally {
    if (cdp3d) cdp3d.close();
    if (cdp2d) cdp2d.close();
    try { child.kill(); } catch (_) { /* ignore */ }
  }
}

/* ---------------- 收尾 ---------------- */

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  line('=== 五处修复验收：动作朝向 / 💢 / Q 弹 / 气泡锚点 / 背对 ===');
  line('时间 ' + new Date().toISOString());
  line('');
  staticChecks();
  await realApp();
  line('');
  const passed = results.filter((r) => r.ok).length;
  line('---------------------------------------');
  line('修复验收：通过 ' + passed + ' / ' + results.length);
  line(passed === results.length ? '全部通过' : '存在失败项');
  fs.writeFileSync(LOG_PATH, logs.join('\n') + '\n', 'utf8');
  console.log('验收日志: ' + LOG_PATH);
  console.log('截图目录: ' + OUT_DIR);
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((error) => {
  line('FATAL ' + (error && error.stack ? error.stack : String(error)));
  try {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(LOG_PATH, logs.join('\n') + '\n', 'utf8');
  } catch (_) { /* ignore */ }
  process.exit(1);
});
