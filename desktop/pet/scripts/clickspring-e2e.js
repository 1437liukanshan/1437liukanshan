/* clickspring-e2e —— 「每次点击 Q 弹 + 压扁最大帧换 body」验收
 *
 * 在上一轮 5 个修复之上新增的行为：
 *   · 拖拽松手 / 每次有效点击共用同一条 320ms 四段弹簧（1.00→0.92→1.05→0.98→1.00）
 *   · 点击的 Q 弹在「压扁最大帧」（t=0.22 ≈ 70ms、squash=0.92）才真正切 visible：
 *     第 1 下 body_happy、第 3 / 5 下 body_annoyed；不是点完就换，也不是弹完才换
 *   · 换完脸才开始歪头 / 摇头 / 180° 背对；切完继续过冲回弹
 *   · 同帧三赋值切 visible，不用 opacity 淡入淡出 → 无双身体、无透明度闪烁
 *   · 脚底锚点 / 窗口位置不动、不走路；跳跃/动作/转身期间不弹；背对点击不弹
 *
 * 两层：
 *   S) 源码静态断言（共用弹簧 / 峰值帧切 body / 冲突守卫 / gate）
 *   R) 真实 app（LKS_E2E=1）+ CDP：真点击端到端 + 页面内高频采样（10ms）逐帧证据
 *
 * 用法：node scripts/clickspring-e2e.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PORT = 9415;
const PROFILE = path.join(os.tmpdir(), 'lks-clickspring-' + Date.now());
const OUT_DIR = path.join(ROOT, 'docs', 'acceptance', 'clickspring');
const LOG_PATH = path.join(OUT_DIR, 'run.log');
const PET3D_JS = path.join(ROOT, 'src', 'renderer', 'pet3d', 'pet3d.js');
const MOOD_JS = path.join(ROOT, 'src', 'renderer', 'pet3d', 'Mood3D.js');
// 台词池已扩到 ≥10 条：随机可能命中任意一条，判据从真实 LINES 读，不写死两句
const IMPATIENT_LINES = require(MOOD_JS).LINES.impatient;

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

/* ---------------- S) 源码静态断言 ---------------- */

function staticChecks() {
  line('=== S) 源码静态断言 ===');
  const src = fs.readFileSync(PET3D_JS, 'utf8');
  const mood = fs.readFileSync(MOOD_JS, 'utf8');

  safe('S1) 拖拽 / 点击共用同一条弹簧：只有一组 springOn，两边都走 beginSpring', () => {
    assert.strictEqual((src.match(/let springOn = false;/g) || []).length, 1, '只能有一组弹簧状态');
    assert.ok(src.includes('function beginSpring(kind, pending)'), '共用启动函数');
    assert.ok(src.includes("return beginSpring('drag', null);"), '拖拽走 beginSpring');
    assert.ok(/beginSpring\('click', pendingMoodBody/.test(src), '点击走 beginSpring');
    assert.ok(src.includes('const SPRING_MS = 320') && src.includes('const SPRING_X_RATIO = 0.6'),
      '320ms + X 反向补偿 0.6');
    assert.ok(src.includes('{ t: 0.22, s: 0.92 }') && src.includes('{ t: 0.42, s: 1.05 }') &&
      src.includes('{ t: 0.68, s: 0.98 }'), '四段曲线');
    const step = src.slice(src.indexOf('function stepDragSpring'), src.indexOf('/** 朝向立刻落位'));
    assert.ok(!/setBounds|walk\(|playAction\(|startJump\(/.test(step), '弹簧里不走路不动作');
    return '一组 springOn + drag/click 两条入口 + 320ms 四段';
  });

  safe('S2) 峰值帧才换 body：onState 只记 pending，stepDragSpring 在 p>=PEAK 切 visible', () => {
    const onState = src.slice(src.indexOf('onState(prev, next, snap)'), src.indexOf('onReset()'));
    assert.ok(onState.includes('pendingMoodBody = snap.body;'), 'onState 只记目标 body');
    assert.ok(!onState.includes('setMoodBody('), 'onState 里不能立刻切 mesh');
    assert.ok(src.includes('const SPRING_PEAK_T = 0.22') && src.includes('const SPRING_PEAK_S = 0.92'),
      '峰值帧常量');
    const step = src.slice(src.indexOf('function stepDragSpring'), src.indexOf('/** 朝向立刻落位'));
    assert.ok(step.includes('p >= SPRING_PEAK_T') && step.includes('applySpringBodySwitch()'),
      '峰值帧触发切换');
    assert.ok(src.includes('function applySpringBodySwitch()'), '切换函数');
    const bodyFn = src.slice(src.indexOf('function setMoodBody(name)'), src.indexOf('let moodYaw = 0'));
    assert.ok(!/opacity|transparent|\.material/.test(bodyFn), '切 body 不碰透明度/材质');
    assert.strictEqual((bodyFn.match(/\.visible\s*=/g) || []).length, 3, '同帧三赋值');
    return '0.22≈70ms 且 squash=0.92 那一帧切；setMoodBody 同帧三赋值无淡入淡出';
  });

  safe('S3) 新点击重开不叠加 + 跳跃/动作/转身不弹 + 让出 transform', () => {
    const clickFn = src.slice(src.indexOf('function startClickSpring()'),
      src.indexOf('/** 中断复位'));
    assert.ok(!clickFn.includes('springOn'), '点击入口不受 springOn 阻挡（直接重开）');
    assert.ok(clickFn.includes("if (mode !== 'idle' || turn || !breathOn)"), '跳跃/动作/转身不弹');
    assert.ok(src.includes("if (mode !== 'idle' || turn || springOn || !breathOn) return false"),
      '拖拽仍不叠加');
    assert.ok(src.includes('function cancelClickSpring()') && src.includes('cancelClickSpring();'),
      'interrupt 时让出点击弹簧，别挡住随后拖拽 Q 弹');
    const step = src.slice(src.indexOf('function stepDragSpring'), src.indexOf('/** 朝向立刻落位'));
    assert.ok(step.includes("if (mode !== 'idle' || turn)") && step.includes('yawGroup.scale.set(1, 1, 1)'),
      '中途被接管立刻让出 transform');
    return '点击重开 / 拖拽不叠加 / 冲突让出';
  });

  safe('S4) 背对拒绝路径不触发 Q 弹；换完脸才允许状态动作', () => {
    const tap = mood.slice(mood.indexOf('    tap() {'), mood.indexOf('    _enter(name'));
    const rejected = tap.indexOf("return { handled: false");
    const accepted = tap.indexOf('this.hooks.onTapAccepted');
    assert.ok(rejected > 0 && accepted > rejected, '背对提前 return，走不到 onTapAccepted');
    assert.ok(src.includes('onTapAccepted() {') && src.includes('startClickSpring();'),
      '有效点击才启动 Q 弹');
    assert.ok(src.includes('if (moodActive && moodVisualReady)'), 'tick 里状态动作被 gate');
    assert.ok(src.includes('moodVisualReady = true;') && src.includes('moodVisualReady = false'),
      '峰值帧解锁');
    return '背对 tap 拒绝 → 无 Q 弹；moodVisualReady 保证「换完脸再表演」';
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
const readFoot = (cdp) => cdp.eval('window.__pet3d.ready.then(function (a) { return a.measureBody(); })');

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

/** 页面内高频采样：n 次点击（同一 Mood3D hook 路径）与 10ms 采样并行，
 *  每一帧都带 spring 读数，用来定位「压扁最大帧换 body」的那一帧。 */
function tapTrace(cdp, taps, gapMs) {
  const expr = `(async function () {
    const api = await window.__pet3d.ready;
    const n = ${taps}, gap = ${gapMs};
    const out = [];
    const tapAt = [];
    const t0 = performance.now();
    const sampler = setInterval(function () {
      const i = api.getInfo();
      out.push({
        t: Math.round(performance.now() - t0),
        squash: i.squash,
        mode: i.mode,
        jumpYPx: i.jumpYPx,
        spinDeg: i.spinDeg,
        spring: i.spring,
      });
    }, 10);
    for (let k = 0; k < n; k += 1) {
      tapAt.push(Math.round(performance.now() - t0));
      window.__pet3dMood.tap();
      if (gap > 0) await new Promise(function (r) { setTimeout(r, gap); });
    }
    await new Promise(function (r) { setTimeout(r, 430); });
    clearInterval(sampler);
    return { tapAt: tapAt, t0Abs: t0, out: out };
  })()`;
  return cdp.eval(expr);
}

/** 单纯采样弹簧（拖拽用） */
function sampleSpring(cdp, ms) {
  return cdp.eval(`(async function () {
    const api = await window.__pet3d.ready;
    const out = [];
    const t0 = performance.now();
    return new Promise(function (resolve) {
      const id = setInterval(function () {
        const i = api.getInfo();
        out.push({ t: Math.round(performance.now() - t0), squash: i.squash,
                   mode: i.mode, action: i.action, spring: i.spring });
        if (performance.now() - t0 > ${ms}) { clearInterval(id); resolve(out); }
      }, 12);
    });
  })()`);
}

/* ---- trace 分析 ---- */

/** 第 k 次点击的弹簧区间（点击后 400ms 足够覆盖 320ms） */
function segOf(trace, k, span = 400) {
  const a = trace.tapAt[k];
  return trace.out.filter((f) => f.t >= a - 3 && f.t <= a + span);
}
/** 第 k 次点击对应的那条「峰值帧换 body」记录：
 *  每条记录带绝对 at，和 tapAt[k] 对齐，不会串到上一次点击（bodyAt 会沿用旧值）。 */
function switchForTap(trace, k) {
  const last = trace.out[trace.out.length - 1];
  if (!last || !last.spring || !last.spring.switches) return null;
  const a = trace.t0Abs + trace.tapAt[k];
  return last.spring.switches.find((s) => s.kind === 'spring' &&
    s.at >= a - 6 && s.at <= a + 170) || null;
}
/** 弹簧每帧自己累积的 min/max（stepDragSpring 写入），比逐帧采样更可靠 */
function lastSpring(trace) {
  const f = trace.out[trace.out.length - 1];
  return f ? f.spring : null;
}
/** 脚本侧完整测量一次弹簧：不用页面内长 Promise（会节流 rAF），
 *  每次 tap 由独立 CDP eval 发出，rAF 正常推进，320ms 曲线能完整跑完。 */
async function measureSpring(cdp, taps, gapMs) {
  await cdp.eval('window.__pet3dMood.reset()');
  await sleep(240);
  for (let k = 0; k < taps; k += 1) {
    await cdp.eval('window.__pet3dMood.tap()');
    if (gapMs > 0) await sleep(gapMs);
  }
  await sleep(430);
  const info = await readInfo(cdp);
  return { spring: info.spring, squash: info.squash };
}
const minOf = (arr) => (arr.length ? Math.min.apply(null, arr) : 1);
const maxOf = (arr) => (arr.length ? Math.max.apply(null, arr) : 1);

/* ---------------- R) 真实 app ---------------- */

async function realApp() {
  line('');
  line('=== R) 真实 app：点击 Q 弹 + 压扁最大帧换 body ===');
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

  let cdp = null;
  try {
    const ready = await waitFor(async () => {
      try {
        const t = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
        return t.some((x) => x.type === 'page' && x.url.includes('pet3d.html'));
      } catch (_) { return false; }
    }, 30000, 'CDP / pet3d.html');
    if (!ready) { check('R0) 真实 app 启动并创建 3D 窗口', false, 'CDP 未就绪'); return; }

    const targets = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
    const target = targets.find((x) => x.type === 'page' && x.url.includes('pet3d.html'));
    cdp = new CDP(target.webSocketDebuggerUrl);
    await cdp.ready;
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDefaultBackgroundColorOverride', {
      color: { r: 232, g: 236, b: 242, a: 1 },
    });

    const arrived = await waitFor(() => hasLog('[3d] 桌面待机 = 3D Idle'), 45000, '3D Idle');
    await sleep(800);
    const i0 = await readInfo(cdp);
    check('R0) 真实 app 启动：3D 待机、body_normal、弹簧未启动',
      arrived && Boolean(i0) && i0.mood.state === 'idle' &&
        i0.spring.visibleBody === 'body_normal' && i0.spring.on === false &&
        i0.spring.materialsOpaque === true,
      i0 ? 'state=' + i0.mood.state + ' body=' + i0.spring.visibleBody +
        ' springOn=' + i0.spring.on + ' opaque=' + i0.spring.materialsOpaque : '无 info');

    /* ---- 1) 点 1 下：Q 弹 + 压扁帧切 body_happy + 再歪头 ---- */
    await cdp.eval('window.__pet3dMood.reset()');
    await sleep(260);
    const preFoot = await readFoot(cdp);
    const preState = await readState(cdp);
    const trace1 = await tapTrace(cdp, 1, 0);
    const postFoot = await readFoot(cdp);
    const postState = await readState(cdp);
    const m1 = await readMood(cdp);
    const sw1 = switchForTap(trace1, 0);
    const seg1 = segOf(trace1, 0);
    const sMin1 = minOf(seg1.map((f) => f.squash));
    // 真点击端到端（同一条 hook 路径，另跑一次，读弹簧留下的实测极值）
    await cdp.eval('window.__pet3dMood.reset()');
    await sleep(260);
    const mark = logs.length;
    await clickPet(cdp);
    await sleep(430);
    const iEnd = await readInfo(cdp);
    const mEnd = await readMood(cdp);
    await shot(cdp, '01-click1-curious.png');
    // gate 时序：脚本侧同步轮询，不依赖页面内长 Promise 采样（会被 timer 节流）
    await cdp.eval('window.__pet3dMood.reset()');
    await sleep(250);
    await cdp.eval('window.__pet3dMood.tap()');
    const vrAtTap = await cdp.eval(
      'window.__pet3d.ready.then(function (a) { return a.getInfo().spring.visualReady; })');
    await sleep(150);
    const vrAfterPeak = await cdp.eval(
      'window.__pet3d.ready.then(function (a) { return a.getInfo().spring.visualReady; })');
    const gateOk = vrAtTap === false && vrAfterPeak === true;
    check('1) 点 1 下：有 Q 弹、压扁帧切 ^ ^（body_happy）、换完才歪头',
      Boolean(sw1) && sw1.to === 'body_happy' && sw1.from === 'body_normal' &&
        sw1.squash <= 0.935 && sw1.springT >= 55 && sw1.springT <= 115 &&
        sw1.springT < i0.spring.ms &&
        hasLog('[3d] tap', mark) && Boolean(iEnd) &&
        iEnd.spring.bodyTo === 'body_happy' && iEnd.spring.bodySquash <= 0.935 &&
        iEnd.spring.min <= 0.935 && iEnd.spring.max >= 1.04 &&
        Math.abs(iEnd.squash - 1) < 0.02 && gateOk &&
        Boolean(mEnd) && mEnd.state === 'curious' && mEnd.bubbleText === '干啥呀？' &&
        mEnd.chatVisible === true && mEnd.pose.tiltDeg >= 8 && mEnd.pose.tiltDeg <= 10,
      '峰值帧 t=' + (sw1 ? sw1.springT : '?') + 'ms squash=' + (sw1 ? sw1.squash : '?') +
        ' → ' + (sw1 ? sw1.to : '?') + '；曲线 min=' + sMin1.toFixed(3) +
        ' 完整 min/max=' + (iEnd && iEnd.spring.min) + '/' + (iEnd && iEnd.spring.max) +
        '（真点击路径；过冲 1.05 在 t=0.42 > 峰值 0.22 → 切完继续回弹）' +
        '；gate(false→true)=' + gateOk +
        '；真点击 [3d] tap=' + hasLog('[3d] tap', mark) +
        ' iEnd.bodyTo=' + (iEnd && iEnd.spring.bodyTo) +
        ' iEnd.bodySquash=' + (iEnd && iEnd.spring.bodySquash) +
        ' iEnd.min/max=' + (iEnd && iEnd.spring.min) + '/' + (iEnd && iEnd.spring.max) +
        ' tilt=' + (mEnd && mEnd.pose.tiltDeg) + '°');

    /* ---- 2) 点 3 下：Q 弹 + 压扁帧切 > <（body_annoyed）+ 再摇头 ---- */
    await cdp.eval('window.__pet3dMood.reset()');
    await sleep(240);
    const trace3 = await tapTrace(cdp, 3, 190);
    const sw3 = switchForTap(trace3, 2);
    const seg3 = segOf(trace3, 2);
    const sMin3 = minOf(seg3.map((f) => f.squash));
    const ls3 = lastSpring(trace3);
    const shakePeak = await cdp.eval(`(function () {
      var api = window.__pet3dMood; var out = []; var t0 = Date.now();
      return new Promise(function (resolve) {
        var id = setInterval(function () {
          out.push(Math.abs(api.pose().shakeDeg));
          if (Date.now() - t0 > 420) { clearInterval(id); resolve(Math.max.apply(null, out)); }
        }, 20);
      });
    })()`);
    const m3 = await readMood(cdp);
    await shot(cdp, '02-click3-impatient.png');
    const sp3 = await measureSpring(cdp, 3, 190); // 脚本侧完整曲线（rAF 不被节流）
    check('2) 点 3 下：有 Q 弹、压扁帧切 > <（body_annoyed）、换完才摇头',
      // trace 里 3 次点击各有一条峰值帧切换记录
      Boolean(switchForTap(trace3, 0)) && Boolean(switchForTap(trace3, 1)) && Boolean(sw3) &&
        // 脚本侧独立路径（rAF 不节流）读到的第 3 下峰值帧
        Boolean(sp3) && sp3.spring.bodyTo === 'body_annoyed' &&
        sp3.spring.bodyFrom === 'body_happy' && sp3.spring.bodySquash <= 0.935 &&
        sp3.spring.bodyAt >= 55 && sp3.spring.bodyAt <= 115 && sp3.spring.bodyAt < i0.spring.ms &&
        sMin3 <= 0.935 && sp3.spring.min <= 0.935 && sp3.spring.max >= 1.04 &&
        Math.abs(sp3.squash - 1) < 0.02 &&
        Boolean(m3) && m3.state === 'impatient' && m3.count === 3 &&
        m3.visible.body_annoyed === true && m3.visibleBodyCount === 1 &&
        shakePeak >= 9 && IMPATIENT_LINES.indexOf(m3.bubbleText) >= 0,
      '第 3 下峰值帧 t=' + (sp3 && sp3.spring.bodyAt) + 'ms squash=' +
        (sp3 && sp3.spring.bodySquash) + ' ' + (sp3 && sp3.spring.bodyFrom) +
        ' → ' + (sp3 && sp3.spring.bodyTo) + '；trace 三次点击各一次切换=' +
        [0, 1, 2].map((k) => Boolean(switchForTap(trace3, k))).join('/') +
        '；曲线 min=' + sMin3.toFixed(3) + ' 完整 min/max=' +
        (sp3 && sp3.spring.min) + '/' + (sp3 && sp3.spring.max) +
        ' end=' + (sp3 && sp3.squash) + '；摇头峰值=' + (shakePeak || 0).toFixed(1) +
        '° 气泡=' + (m3 && m3.bubbleText));

    /* ---- 3) 点 5 下：Q 弹 + 压扁帧切 > <（body_annoyed）+ 再背对 ---- */
    await cdp.eval('window.__pet3dMood.reset()');
    await sleep(240);
    const trace5 = await tapTrace(cdp, 5, 190);
    await sleep(700); // 等 moodYawGroup 缓动到 180°
    const m5 = await readMood(cdp);
    const sw5 = switchForTap(trace5, 4);
    const seg5 = segOf(trace5, 4);
    const sMin5 = minOf(seg5.map((f) => f.squash));
    await shot(cdp, '03-click5-back-turn.png');
    const sp5 = await measureSpring(cdp, 5, 190); // 脚本侧完整曲线（rAF 不被节流）
    check('3) 点 5 下：有 Q 弹、压扁帧切 > <（body_annoyed）、换完才 180° 背对',
      // trace 里 5 次点击各有一条峰值帧切换记录
      [0, 1, 2, 3, 4].every((k) => Boolean(switchForTap(trace5, k))) && Boolean(sw5) &&
        Boolean(sp5) && sp5.spring.bodyTo === 'body_annoyed' &&
        sp5.spring.bodySquash <= 0.935 &&
        sp5.spring.bodyAt >= 55 && sp5.spring.bodyAt <= 115 && sp5.spring.bodyAt < i0.spring.ms &&
        sMin5 <= 0.935 && sp5.spring.min <= 0.935 && sp5.spring.max >= 1.04 &&
        Math.abs(sp5.squash - 1) < 0.02 &&
        Boolean(m5) && m5.state === 'back-turn' && m5.visible.body_annoyed === true &&
        m5.visibleBodyCount === 1 && Math.abs(m5.moodYawDeg) > 175 &&
        m5.armsCrossedApplied === true && m5.angerVisible === true &&
        m5.bubbleText === '刘看山现在生气了，你要跟他道歉否则他不会理你',
      '第 5 下峰值帧 t=' + (sp5 && sp5.spring.bodyAt) + 'ms squash=' +
        (sp5 && sp5.spring.bodySquash) + ' → ' + (sp5 && sp5.spring.bodyTo) +
        '；trace 五次点击各一次切换=' +
        [0, 1, 2, 3, 4].map((k) => Boolean(switchForTap(trace5, k))).join('/') +
        '；曲线 min=' + sMin5.toFixed(3) + ' 完整 min/max=' +
        (sp5 && sp5.spring.min) + '/' + (sp5 && sp5.spring.max) +
        ' end=' + (sp5 && sp5.squash) + '；yaw=' + (m5 && m5.moodYawDeg) + '° 抱胸=' +
        (m5 && m5.armsCrossedApplied) +
        ' 💢=' + (m5 && m5.angerVisible));

    /* ---- 4) 脚底锚点不动 ---- */
    const feetDelta = preFoot && postFoot ? Math.abs(postFoot.bottom - preFoot.bottom) : 99;
    check('4) 点击 Q 弹脚底锚点不动（只动 yawGroup.scale）',
      feetDelta <= 2 && seg1.every((f) => f.jumpYPx === 0 && f.spinDeg === 0 && f.mode === 'idle'),
      '脚底Δ=' + feetDelta.toFixed(1) + 'px；采样 ' + seg1.length +
        ' 帧 jumpYPx=0 / spinDeg=0 / mode=idle');

    /* ---- 5) 窗口位置不动 ---- */
    const boundsStable = Boolean(preState && postState && preState.bounds && postState.bounds &&
      preState.bounds.x === postState.bounds.x && preState.bounds.y === postState.bounds.y);
    check('5) 点击 Q 弹窗口位置不动',
      boundsStable,
      '前=' + (preState && preState.bounds ? preState.bounds.x + ',' + preState.bounds.y : '?') +
        ' 后=' + (postState && postState.bounds ? postState.bounds.x + ',' + postState.bounds.y : '?'));

    /* ---- 6) 全程没有两个身体 ---- */
    const allFrames = [].concat(
      trace1.out, trace3.out, trace5.out,
    );
    const countOk = allFrames.every((f) => f.spring.visibleBodyCount === 1);
    const noNullBody = allFrames.every((f) => ['body_normal', 'body_happy', 'body_annoyed']
      .indexOf(f.spring.visibleBody) >= 0);
    const singleJump = Boolean(sw1) && sw1.from === 'body_normal' && sw1.to === 'body_happy';
    check('6) 没有两个身体：任一采样帧恰好一个 body 可见，切换是单帧三赋值',
      countOk && noNullBody && singleJump && Boolean(mEnd) && mEnd.visibleBodyCount === 1,
      '采样 ' + allFrames.length + ' 帧，visibleBodyCount 全为 1；' +
        '切换 ' + (sw1 ? sw1.from + ' → ' + sw1.to : '?'));

    /* ---- 7) 没有透明度闪烁 ---- */
    const opaqueOk = allFrames.every((f) => f.spring.canvasOpacity === '1' &&
      f.spring.materialsOpaque === true);
    const noFade = srcHasNoOpacityFade();
    check('7) 没有透明度闪烁：canvasOpacity=1、三材质 opacity=1/transparent=false、无淡入淡出',
      opaqueOk && noFade,
      '采样 ' + allFrames.length + ' 帧全不透明；setMoodBody 不含 opacity/material 操作=' + noFade);

    /* ---- 8) 拖拽 Q 弹仍正常（共用同一条弹簧，不换 body） ---- */
    await cdp.eval('window.__pet3dMood.reset()');
    await sleep(240);
    const switchesBeforeDrag = (await readInfo(cdp)).spring.switches.length;
    await realDrag(cdp, [[250, 320], [320, 360], [400, 420], [470, 470]]);
    const drag = await sampleSpring(cdp, 620);
    const dSquash = (drag || []).map((f) => f.squash);
    const dMin = minOf(dSquash), dMax = maxOf(dSquash);
    const dEnd = dSquash.length ? dSquash[dSquash.length - 1] : 1;
    const dModes = (drag || []).map((f) => f.mode + ':' + (f.action || '-'));
    const dKinds = (drag || []).map((f) => f.spring.kind);
    const switchesAfterDrag = (await readInfo(cdp)).spring.switches.length;
    await shot(cdp, '04-drag-spring.png');
    check('8) 拖拽 Q 弹仍正常：同一条 320ms 弹簧、不叠加、不换 body',
      Boolean(drag) && drag.length > 8 && dMin <= 0.935 && dMax >= 1.03 &&
        Math.abs(dEnd - 1) < 0.02 && dModes.every((m) => m === 'idle:-') &&
        dKinds.indexOf('drag') >= 0 && switchesAfterDrag === switchesBeforeDrag,
      'min=' + dMin.toFixed(3) + ' max=' + dMax.toFixed(3) + ' end=' + dEnd.toFixed(3) +
        ' 采样=' + (drag ? drag.length : 0) + ' kind含drag=' + (dKinds.indexOf('drag') >= 0) +
        ' body切换数 ' + switchesBeforeDrag + '→' + switchesAfterDrag);

    /* ---- 9) 背对时点击不触发 Q 弹 ---- */
    await cdp.eval('window.__pet3dMood.reset()');
    await sleep(240);
    await tapTrace(cdp, 5, 190); // 进 back-turn
    await sleep(900);            // 弹簧结束 + yaw 到位
    const before9 = await readInfo(cdp);
    const mark9 = logs.length;
    for (let k = 0; k < 3; k += 1) { await clickPet(cdp); await sleep(90); }
    const during9 = await sampleSpring(cdp, 420);
    const m9 = await readMood(cdp);
    const noSpring = (during9 || []).every((f) => f.spring.on === false &&
      Math.abs(f.squash - 1) < 0.02 && f.spring.bodyAt === before9.spring.bodyAt);
    await shot(cdp, '05-backturn-no-spring.png');
    check('9) 背对时点击无 Q 弹：无 tap 上报、弹簧不启动、💢/状态不动',
      !hasLog('[3d] tap', mark9) && noSpring &&
        Boolean(m9) && m9.state === 'back-turn' && m9.count === 0 &&
        m9.angerVisible === true && m9.visibleBodyCount === 1,
      '真点 3 下 [3d] tap=' + hasLog('[3d] tap', mark9) +
        '；采样 ' + (during9 ? during9.length : 0) + ' 帧 springOn 全 false / squash≈1' +
        '；state=' + (m9 && m9.state) + ' 💢=' + (m9 && m9.angerVisible));

    /* ---- 收尾：控制台干净 ---- */
    const issues = logs.filter((l) => /console\.(error|warn)|Uncaught|失败：/.test(l));
    check('R10) 3D 窗口控制台 0 error / 0 warn', issues.length === 0, issues.slice(0, 3).join(' | '));
  } finally {
    if (cdp) cdp.close();
    try { child.kill(); } catch (_) { /* ignore */ }
  }
}

let _srcCache = null;
function srcHasNoOpacityFade() {
  if (!_srcCache) _srcCache = fs.readFileSync(PET3D_JS, 'utf8');
  const bodyFn = _srcCache.slice(_srcCache.indexOf('function setMoodBody(name)'),
    _srcCache.indexOf('let moodYaw = 0'));
  return !/opacity|transparent|\.material|fade|transition/.test(bodyFn);
}

/* ---------------- 收尾 ---------------- */

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  line('=== 点击 Q 弹 + 压扁最大帧换 body 验收 ===');
  line('时间 ' + new Date().toISOString());
  line('');
  staticChecks();
  await realApp();
  line('');
  const passed = results.filter((r) => r.ok).length;
  line('---------------------------------------');
  line('点击 Q 弹验收：通过 ' + passed + ' / ' + results.length);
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
