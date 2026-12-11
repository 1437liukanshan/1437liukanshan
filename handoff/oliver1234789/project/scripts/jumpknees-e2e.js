/* jumpknees-e2e —— 跳跃弯膝缓冲 + 不耐烦台词扩池 验收
 *
 * 只验本轮两项改动，冻结项（模型 / 门 / 入场退场 / 跳跃转场 / 拖拽边界 / 点击 Q 弹）
 * 由 fix 系列与 clickspring 回归脚本各自守住。
 *
 * 三层，一条命令跑完：
 *   U) 纯 Node 假时钟：真实执行 Mood3D.js，验台词池 / 不连续重复 / 3 下状态 / 两轮不重句
 *   S) 静态断言：六根腿骨、深蹲公式、常量区间、跳跃时序未改、落地缓冲、
 *      2D 接管期不重摆 3D 骨骼、不与点击 Q 弹抢 transform、长句气泡 CSS、读数接线
 *   R) 真实 app（LKS_E2E=1）+ CDP：静态帧同步驱动 + 真实主流程完整动作跳跃，
 *      读产品内部按帧单调累积的 jumpLegPeaks（不受 CDP / rAF 节流影响）
 *
 * 用法：node scripts/jumpknees-e2e.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PORT = 9431;
const PROFILE = path.join(os.tmpdir(), 'lks-jumpknees-' + Date.now());
const OUT_DIR = path.join(ROOT, 'docs', 'acceptance', 'jumpknees');
const LOG_PATH = path.join(OUT_DIR, 'run.log');
const PET3D_JS = path.join(ROOT, 'src', 'renderer', 'pet3d', 'pet3d.js');
const PET3D_CSS = path.join(ROOT, 'src', 'renderer', 'pet3d', 'pet3d.css');
const MOOD_JS = path.join(ROOT, 'src', 'renderer', 'pet3d', 'Mood3D.js');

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

/* ---------------- U) 纯 Node：假时钟 + Mood3D ---------------- */

function loadMood() {
  const g = {};
  global.window = g;
  delete require.cache[require.resolve(MOOD_JS)];
  require(MOOD_JS);
  return g.LKS;
}
const LKS = loadMood();
const LINES = LKS.Mood3D.LINES.impatient;

function makeClock() {
  let now = 0;
  let id = 0;
  const timers = new Map();
  return {
    now: () => now,
    setTimer(fn, ms) { const t = ++id; timers.set(t, { at: now + ms, fn }); return t; },
    clearTimer(t) { timers.delete(t); },
    advance(ms) {
      const target = now + ms;
      for (let guard = 0; guard < 10000; guard += 1) {
        let nextId = null;
        let nextAt = Infinity;
        for (const [t, timer] of timers) {
          if (timer.at <= target && timer.at < nextAt) { nextAt = timer.at; nextId = t; }
        }
        if (nextId === null) break;
        const timer = timers.get(nextId);
        timers.delete(nextId);
        now = timer.at;
        timer.fn();
      }
      now = target;
    },
  };
}

function freshMood(options) {
  const opts = options || {};
  const clock = makeClock();
  const seen = { bubbles: [], states: [], bodies: [], chatOpen: false };
  const mood = new LKS.Mood3D({
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    random: opts.random || Math.random,
    hooks: {
      onState(prev, next, snap) { seen.states.push(next); seen.bodies.push(snap.body); },
      onBubble(text) { seen.bubbles.push(text); },
      onReset() { seen.bodies.push('body_normal'); },
      onChatOpen() { seen.chatOpen = true; },
      onChatClose() { seen.chatOpen = false; },
      onCount() {}, onTapAccepted() {}, onAnger() {}, onForgive() {}, onRejected() {},
    },
  });
  return { mood, clock, seen };
}

const REQUIRED_LINES = [
  '别戳啦！', '再戳咬你哦！', '住手住手！', '烦不烦啊你！',
  '不许戳我！', '我生气咯！', '有点边界感！', '再戳就真生气了！',
  '你手欠是不是！', '够了啊！', '别戳了，痒！', '再戳不理你了！',
];

function unitChecks() {
  line('=== U) Mood3D 台词池逻辑（假时钟） ===');

  safe('U1) 不耐烦台词池 ≥10 条、12 句全在、不重复', () => {
    assert.ok(Array.isArray(LINES), '台词池是数组');
    assert.ok(LINES.length >= 10, '条数 ' + LINES.length);
    REQUIRED_LINES.forEach((l) => assert.ok(LINES.indexOf(l) >= 0, '缺 ' + l));
    assert.strictEqual(new Set(LINES).size, LINES.length, '池内不重复');
    return LINES.length + ' 条：' + LINES.slice(0, 3).join(' / ') + ' …';
  });

  safe('U2) 连续 500 次抽取不重复上一句，且都出自池内', () => {
    const h = freshMood();
    let prev = null;
    for (let i = 0; i < 500; i += 1) {
      const picked = h.mood._pickNoRepeat(LINES);
      assert.ok(LINES.indexOf(picked) >= 0, '越池 ' + picked);
      assert.notStrictEqual(picked, prev, '第 ' + i + ' 次重复上一句');
      prev = picked;
    }
    return '500 次，0 次连续重复（排除上一句后仍等概率随机）';
  });

  safe('U3) 3 下不耐烦：随机气泡出自池、body_annoyed、摇头照常、不触发退场/走路', () => {
    const h = freshMood();
    h.mood.tap(); h.clock.advance(90);
    h.mood.tap(); h.clock.advance(90);
    h.mood.tap(); h.clock.advance(300);
    const snap = h.mood.getSnapshot();
    const pose = h.mood.poseAt();
    const bubble = h.seen.bubbles[h.seen.bubbles.length - 1];
    assert.strictEqual(snap.state, 'impatient');
    assert.strictEqual(snap.body, 'body_annoyed');
    assert.ok(LINES.indexOf(bubble) >= 0, '气泡 = ' + bubble);
    assert.ok(Math.abs(pose.shakeDeg) > 1, '摇头 ' + pose.shakeDeg + '°');
    assert.strictEqual(pose.backTurn, false, '没进背对');
    assert.strictEqual(pose.armsCrossed, false, '没抱胸');
    assert.ok(h.seen.states.indexOf('back-turn') < 0, '没触发背对');
    return 'state=' + snap.state + ' body=' + snap.body + ' 气泡=' + bubble +
      ' 摇头=' + pose.shakeDeg.toFixed(2) + '°';
  });

  safe('U4) 连续两轮 3 下不重句；聊天已开时仍能进 impatient 并出气泡', () => {
    const h = freshMood();
    h.mood.tap(); h.clock.advance(90);
    h.mood.tap(); h.clock.advance(90);
    h.mood.tap();
    assert.strictEqual(h.seen.chatOpen, true, '第 1 下已开聊天');
    const b1 = h.seen.bubbles[h.seen.bubbles.length - 1];
    h.clock.advance(2600); // impatient 2.5s 到点自动回 idle、计数清零，聊天保持开
    assert.strictEqual(h.mood.getSnapshot().state, 'idle');
    assert.strictEqual(h.seen.chatOpen, true);
    h.mood.tap(); h.clock.advance(90);
    h.mood.tap(); h.clock.advance(90);
    h.mood.tap();
    const b2 = h.seen.bubbles[h.seen.bubbles.length - 1];
    assert.strictEqual(h.mood.getSnapshot().state, 'impatient', '聊天开着仍可计数');
    assert.ok(LINES.indexOf(b2) >= 0, '第二轮气泡 ' + b2);
    assert.notStrictEqual(b1, b2, '连续两轮重句');
    return '第 1 轮=' + b1 + ' → 第 2 轮=' + b2 + '（不重句，chatOpen=true）';
  });
}

/* ---------------- S) 静态断言 ---------------- */

function staticChecks() {
  line('');
  line('=== S) 源码静态断言 ===');
  const src = fs.readFileSync(PET3D_JS, 'utf8');
  const css = fs.readFileSync(PET3D_CSS, 'utf8');
  const mood = fs.readFileSync(MOOD_JS, 'utf8');

  safe('S1) 只借现有 6 根腿骨叠角度：不新增骨骼、不重绑、不碰 transform / 材质', () => {
    const box = src.slice(src.indexOf('const jumpLegBones = {'), src.indexOf('let lastLegPose'));
    ['LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot',
      'LeftToeBase', 'RightToeBase'].forEach((n) =>
      assert.ok(box.includes("getObjectByName('" + n + "')"), '缺 ' + n));
    assert.ok(box.includes('spine: idleBones.spine'), 'spine 复用现有骨骼');
    const seg = src.slice(src.indexOf('function applyJumpKnees'), src.indexOf('/** 空中膝角曲线'));
    assert.ok(/rotateX\(/.test(seg), '用局部 X 轴摆腿');
    assert.ok(!/yawGroup|\.scale|\.position|\.visible|material|opacity/.test(seg),
      'applyJumpKnees 只写骨骼旋转');
    return '6 腿骨 + 2 脚趾 + spine，全部 getObjectByName 复用';
  });

  safe('S2) 深蹲几何：大腿 -k/2 / 膝盖 +k / 脚掌 -k/2，阶段常量落在要求区间', () => {
    const seg = src.slice(src.indexOf('function applyJumpKnees'), src.indexOf('/** 空中膝角曲线'));
    assert.ok(seg.includes('const up = -k / 2;') && seg.includes('const leg = k;') &&
      seg.includes('const foot = -k / 2;'), '三段角度比例');
    const num = (name) => {
      const m = src.match(new RegExp('const ' + name + ' = ([0-9.]+)'));
      assert.ok(m, '缺常量 ' + name);
      return Number(m[1]);
    };
    const crouch = num('CROUCH_KNEE_DEG');
    const air = num('AIR_KNEE_DEG');
    const land = num('LAND_KNEE_DEG');
    const lean = num('JUMP_LEAN_DEG');
    assert.ok(crouch >= 25 && crouch <= 35, '下蹲 25~35°：' + crouch);
    assert.ok(land >= 25 && land <= 30, '落地 25~30°：' + land);
    assert.ok(air > 0 && air < crouch, '空中微收：' + air);
    assert.ok(lean > 0 && lean <= 6, '身体略前倾：' + lean);
    assert.ok(src.includes('AIR_STRAIGHT_END') && src.includes('AIR_TUCK_IN') &&
      src.includes('AIR_REACH_START'), '空中三段曲线');
    return 'k: 下蹲 ' + crouch + '° / 空中 ' + air + '° / 落地 ' + land +
      '° / 前倾 ' + lean + '°';
  });

  safe('S3) 跳跃时序一点没改：200+40+500=740ms、25px 高、缓冲 160ms', () => {
    assert.ok(src.includes('const CROUCH_MS = 200;'));
    assert.ok(src.includes('const CROUCH_HOLD_MS = 40;'));
    assert.ok(src.includes('const AIR_MS = 500;'));
    assert.ok(src.includes('const JUMP_MS = CROUCH_MS + CROUCH_HOLD_MS + AIR_MS;'));
    assert.ok(src.includes('const JUMP_HEIGHT_PX = 25;'));
    assert.ok(src.includes('const LAND_RECOVER_MS = 160;'), '缓冲 120~180ms');
    assert.ok(src.includes('const RETURN_JUMP_MS = AIR_MS;'));
    const jump = src.slice(src.indexOf('function poseJump(p)'), src.indexOf('function landJump()'));
    assert.ok(jump.includes('yawGroup.position.y = jumpPxToWorld(JUMP_HEIGHT_PX * h)') &&
      jump.includes('yawGroup.rotation.y = yaw + Math.PI * 2 * a'), '360° 转圈照旧');
    return '200 / 40 / 500 = 740ms，25px，160ms 缓冲，360° 不变';
  });

  safe('S4) 去程/回程落地都弯膝；160ms 缓冲回正；2D 接管期不硬加 3D 膝盖', () => {
    assert.ok(src.includes('applyJumpKnees(LAND_KNEE_DEG, 0.4);'), '接触瞬间 27°');
    assert.ok(src.includes("sampleJumpLegs('land')"), '落地帧读数');
    assert.ok(src.includes("applyJumpKnees(LAND_KNEE_DEG * (1 - smooth01(k)), 0.4 * (1 - smooth01(k)))"),
      '缓冲期 27°→0');
    assert.ok(src.includes("sampleJumpLegs('recover')"), '缓冲读数');
    assert.ok(src.includes('const CROUCH_SQUASH = 0.95') && src.includes('const LAND_SQUASH = 0.95'));
    const staticSeg = src.slice(src.indexOf("if (mode === 'crouch-hold')"),
      src.indexOf("if (mode === 'landing-recover')"));
    assert.ok(!/applyJumpKnees|poseJump\(|restoreSnapshot\(/.test(staticSeg),
      'crouch-hold / landing 静态帧只 render，不重摆骨骼');
    assert.ok(src.includes("if (mode !== 'idle' || turn || !breathOn)") &&
      src.includes('function startClickSpring'), '跳跃期间点击 Q 弹让出 transform');
    return 'land 27° → recover 27°→0（160ms）→ Idle；静态帧不重摆';
  });

  safe('S5) 台词池 + 长句气泡：随机不重句、pre-wrap 换行、pointer-events:none 不挡点击', () => {
    assert.ok(mood.includes('_pickNoRepeat(LINES.impatient)'), '3 下走不重句抽取');
    assert.ok(mood.includes('list.filter((line) => line !== this.lastImpatient)'), '排除上一句');
    const bubbleCss = css.slice(css.indexOf('.mood-bubble {'), css.indexOf('.mood-bubble::after'));
    assert.ok(bubbleCss.includes('max-width: 260px'), '宽度上限');
    assert.ok(bubbleCss.includes('white-space: pre-wrap') &&
      bubbleCss.includes('word-break: break-word'), '长句自动换行');
    assert.ok(bubbleCss.includes('pointer-events: none'), '不挡角色点击');
    assert.ok(src.includes('const s = sizeOf(moodUI.bubble, 130, 34)'), '按实测高度摆位');
    assert.ok(src.includes('top = Math.max(band.top + 2, Math.min(band.bottom - s.h - 2, top))'),
      '长句增高后仍 clamp 在可见区');
    return '池 ≥10 + 不重句 + 260px/pre-wrap/break-word + 实测高度 clamp';
  });

  safe('S6) 验收读数接线：getInfo 暴露 jumpLegs / jumpLegPeaks，各姿态函数末尾按帧采样', () => {
    assert.ok(src.includes('jumpLegs: jumpLegsReadout()'));
    assert.ok(src.includes('jumpLegPeaks: jumpLegPeaksReadout()'));
    assert.ok(src.includes('function resetJumpLegPeaks()') &&
      src.includes('function sampleJumpLegs(stage)'), '按帧单调累积');
    ['sampleJumpLegs(jumpStage)', "sampleJumpLegs('land')",
      "sampleJumpLegs('crouch-hold')", "sampleJumpLegs('recover')"].forEach((s) =>
      assert.ok(src.includes(s), '缺采样点 ' + s));
    assert.ok(src.includes('toeMinWorldY') && src.includes('toeMaxDriftPx') &&
      src.includes('airTuckMax') && src.includes('airStraightMin'), '贴地/漂移/子阶段读数');
    return 'jumpLegs + jumpLegPeaks；采样点覆盖 crouch/hold/air/land/recover';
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

const apiCall = (cdp, body) =>
  cdp.eval('window.__pet3d.ready.then(function (a) { ' + body + ' })');

async function shot(cdp, name) {
  try {
    const out = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    fs.writeFileSync(path.join(OUT_DIR, name), Buffer.from(out.data, 'base64'));
    return true;
  } catch (_) {
    return false;
  }
}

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

const NEAR = (v, target, tol) => typeof v === 'number' && Math.abs(v - target) <= tol;

/* ---------------- R) 真实 app ---------------- */

async function realApp() {
  line('');
  line('=== R) 真实 app：静态帧 + 完整动作主流程 ===');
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
    await cdp3d.ready;
    await cdp3d.send('Runtime.enable');
    await cdp3d.send('Page.enable');
    await cdp3d.send('Emulation.setDefaultBackgroundColorOverride', {
      color: { r: 232, g: 236, b: 242, a: 1 },
    });

    const arrived = await waitFor(() => hasLog('桌面待机 = 3D Idle'), 45000, '3D Idle');
    await sleep(900);
    if (!arrived) { check('R0) 真实 app 启动', false, '没等到 3D Idle'); return; }
    const st0 = await readState(cdp3d);
    const info0 = await readInfo(cdp3d);
    check('R0) 真实 app 启动：3D Idle + body_normal + 读数已接线',
      Boolean(st0 && st0.workArea) && info0 && info0.mode === 'idle' &&
        info0.mood.body === 'body_normal' && Boolean(info0.jumpLegs) &&
        info0.jumpLegs.bones === 6,
      'mode=' + (info0 && info0.mode) + ' body=' + (info0 && info0.mood && info0.mood.body) +
        ' bones=' + (info0 && info0.jumpLegs && info0.jumpLegs.bones));

    /* R1) 下蹲底部静态帧：同步驱动，不依赖 rAF 逐帧采样 */
    const crouch = await apiCall(cdp3d, 'a.prepareCrouch(); return a.getInfo();');
    await shot(cdp3d, '01-crouch-knees.png');
    const cLegs = crouch.jumpLegs;
    check('R1) 下蹲：膝盖明显弯 32°、脚掌贴地不穿地、脚底/窗口不动、身体略前倾',
      crouch.jumpStage === 'crouch-hold' && NEAR(cLegs.k, 32, 0.6) &&
        NEAR(cLegs.up, -16, 0.6) && NEAR(cLegs.leg, 32, 0.6) &&
        NEAR(cLegs.foot, -16, 0.6) && NEAR(cLegs.lean, 4, 0.3) &&
        cLegs.toeL && cLegs.toeR && cLegs.toeL.worldY > 0 && cLegs.toeR.worldY > 0 &&
        crouch.jumpYPx === 0 && Math.abs(crouch.squash - 0.95) < 0.001,
      'k=' + cLegs.k + '° up/leg/foot=' + cLegs.up + '/' + cLegs.leg + '/' + cLegs.foot +
        ' lean=' + cLegs.lean + '° toeY=' + (cLegs.toeL && cLegs.toeL.worldY) +
        '/' + (cLegs.toeR && cLegs.toeR.worldY) + ' squash=' + crouch.squash);

    /* R2) 落地接触静态帧 */
    const landing = await apiCall(cdp3d, 'a.prepareLanding(); return a.getInfo();');
    await shot(cdp3d, '02-landing-knees.png');
    const lLegs = landing.jumpLegs;
    check('R2) 落地：接触瞬间膝盖弯 27° + 身体下沉 0.95，脚掌贴地、360° 已满',
      landing.jumpStage === 'land' && NEAR(lLegs.k, 27, 0.6) &&
        NEAR(lLegs.lean, 1.6, 0.3) && lLegs.toeL && lLegs.toeL.worldY > 0 &&
        Math.abs(landing.squash - 0.95) < 0.001 && landing.spinPeakDeg === 360 &&
        landing.jumpYPx === 0,
      'k=' + lLegs.k + '° lean=' + lLegs.lean + '° toeY=' +
        (lLegs.toeL && lLegs.toeL.worldY) + ' squash=' + landing.squash +
        ' spinPeak=' + landing.spinPeakDeg);

    /* R3) 缓冲 160ms → 回 Idle（等 rAF 推进，用 waitFor 兜住节流） */
    await apiCall(cdp3d, 'a.recoverLanding(160); return true;');
    const recovered = await waitFor(async () => {
      const i = await readInfo(cdp3d);
      return i && i.mode === 'idle';
    }, 8000, 'landing-recover 回 Idle');
    const rec = await readInfo(cdp3d);
    await shot(cdp3d, '03-idle-after-recover.png');
    check('R3) 落地缓冲：160ms 内膝盖 27°→0 回正，回 Idle、scale 归 1',
      recovered && rec.jumpLegs.k === 0 && rec.jumpLegPeaks &&
        NEAR(rec.jumpLegPeaks.landMax, 27, 0.6) &&
        NEAR(rec.jumpLegPeaks.recoverMin, 0, 0.6) &&
        (rec.jumpLegPeaks.stages.indexOf('recover') >= 0) &&
        Math.abs(rec.squash - 1) < 0.02,
      'landMax=' + (rec.jumpLegPeaks && rec.jumpLegPeaks.landMax) +
        ' recoverMin=' + (rec.jumpLegPeaks && rec.jumpLegPeaks.recoverMin) +
        ' stages=' + (rec.jumpLegPeaks && rec.jumpLegPeaks.stages) +
        ' mode=' + rec.mode);

    /* R4/R5/R6) 真实主流程完整动作：去程跳跃 + 回程跳跃 */
    const mark = logs.length;
    const before = await readState(cdp3d);
    const boundsBefore = before && before.bounds;
    await cdp3d.eval(`window.pet3d.debug({ type: 'action', name: 'wander' })`);
    const cut2d = await waitFor(() => hasLog('[3d] cut 2d', mark), 14000, '去程落地切 2D');
    const go = cut2d ? await readInfo(cdp3d) : null;
    const gp = go && go.jumpLegPeaks;
    check('R4) 去程完整跳跃：下蹲 32° → 起跳伸直 → 空中微收 12° → 落地 27°，脚不穿地不滑',
      Boolean(gp) && NEAR(gp.crouchMax, 32, 1) &&
        gp.airStraightMin != null && gp.airStraightMin <= 1.5 &&
        NEAR(gp.airTuckMax, 12, 1.5) && NEAR(gp.landMax, 27, 0.8) &&
        NEAR(gp.leanMax, 4, 0.5) && gp.toeMinWorldY > 0 && gp.toeMaxDriftPx < 12 &&
        gp.stages.indexOf('crouch') >= 0 && gp.stages.indexOf('air') >= 0 &&
        gp.stages.indexOf('land') >= 0 && go.spinPeakDeg === 360,
      gp ? 'crouchMax=' + gp.crouchMax + ' airStraightMin=' + gp.airStraightMin +
        ' airTuckMax=' + gp.airTuckMax + ' airReachMin=' + gp.airReachMin +
        ' landMax=' + gp.landMax + ' leanMax=' + gp.leanMax +
        ' toeMinY=' + gp.toeMinWorldY + ' driftPx=' + gp.toeMaxDriftPx +
        ' stages=' + gp.stages + ' samples=' + gp.samples : '无读数');

    const done = await waitFor(() => hasLog('动作层结束', mark), 30000, '动作层结束');
    await sleep(300);
    const fin = await readInfo(cdp3d);
    const fp = fin && fin.jumpLegPeaks;
    check('R5) 回程 3D 落地看得见缓冲：crouch-hold 32° → air 微收 → land 27° → recover 0°',
      done && Boolean(fp) && fp.stages.indexOf('crouch-hold') >= 0 &&
        fp.stages.indexOf('air') >= 0 && fp.stages.indexOf('land') >= 0 &&
        fp.stages.indexOf('recover') >= 0 && NEAR(fp.crouchMax, 32, 1) &&
        NEAR(fp.airTuckMax, 12, 1.5) && NEAR(fp.landMax, 27, 0.8) &&
        NEAR(fp.recoverMin, 0, 0.6) && fp.toeMinWorldY > 0,
      fp ? 'stages=' + fp.stages + ' crouchMax=' + fp.crouchMax +
        ' airTuckMax=' + fp.airTuckMax + ' landMax=' + fp.landMax +
        ' recoverMin=' + fp.recoverMin + ' toeMinY=' + fp.toeMinWorldY +
        ' samples=' + fp.samples : '无读数');

    const after = await readState(cdp3d);
    const boundsAfter = after && after.bounds;
    check('R6) 360° 完整、缓冲后回 Idle：脚底锚点 / 窗口位置 / 缩放都不动',
      fin.spinPeakDeg === 360 && fin.mode === 'idle' && fin.jumpYPx === 0 &&
        Math.abs(fin.squash - 1) < 0.02 && fin.jumpLegs.k === 0 &&
        boundsBefore && boundsAfter && boundsBefore.x === boundsAfter.x &&
        boundsBefore.y === boundsAfter.y,
      'spinPeak=' + fin.spinPeakDeg + ' mode=' + fin.mode +
        ' jumpYPx=' + fin.jumpYPx + ' squash=' + fin.squash +
        ' bounds=' + JSON.stringify(boundsBefore) + ' → ' + JSON.stringify(boundsAfter));

    /* R7) 3 下台词池 + 长句气泡不溢出、不挡点击 */
    await apiCall(cdp3d, 'window.__pet3dMood.reset(); return true;');
    await sleep(360);
    await tapN(cdp3d, 3);
    await sleep(140);
    const m3 = await readMood(cdp3d);
    const bubbleDom = await cdp3d.eval(`(function () {
      var b = document.getElementById('mood-bubble');
      var r = b.getBoundingClientRect();
      var cs = getComputedStyle(b);
      return { text: b.textContent, w: r.width, h: r.height, left: r.left, top: r.top,
        right: r.right, bottom: r.bottom, pe: cs.pointerEvents, ws: cs.whiteSpace,
        wb: cs.wordBreak, maxW: cs.maxWidth };
    })()`);
    await shot(cdp3d, '04-impatient-line.png');
    check('R7) 3 下不耐烦：气泡出自 ≥10 条台词池、聊天已开仍能显示、气泡不挡点击',
      m3 && m3.state === 'impatient' && m3.body === 'body_annoyed' &&
        LINES.indexOf(m3.bubbleText) >= 0 && m3.chatVisible === true &&
        bubbleDom.pe === 'none' && bubbleDom.ws === 'pre-wrap' &&
        bubbleDom.w <= 300 && bubbleDom.top >= 0 && bubbleDom.bottom <= 420,
      '气泡=' + (m3 && m3.bubbleText) + ' chatVisible=' + (m3 && m3.chatVisible) +
        ' rect=' + Math.round(bubbleDom.w) + 'x' + Math.round(bubbleDom.h) +
        '@' + Math.round(bubbleDom.top) + ' pe=' + bubbleDom.pe);

    /* 长句：直接灌一句最长的文案，验证 CSS 换行后布局仍 clamp 在可见区 */
    const LONG = '刘看山现在生气了，你要跟他道歉否则他不会理你';
    await apiCall(cdp3d, 'window.__pet3dMood.ui.setBubble(' + JSON.stringify(LONG) + '); return true;');
    await sleep(220);
    const longDom = await cdp3d.eval(`(function () {
      var b = document.getElementById('mood-bubble');
      var r = b.getBoundingClientRect();
      return { w: r.width, h: r.height, top: r.top, bottom: r.bottom,
        left: r.left, right: r.right, text: b.textContent };
    })()`);
    await shot(cdp3d, '05-long-line-bubble.png');
    check('R8) 长句气泡自动换行、不溢出窗口、不覆盖角色脚下可见区',
      longDom.text === LONG && longDom.w <= 300 && longDom.h > 34 &&
        longDom.left >= 0 && longDom.right <= 420 && longDom.top >= 0 &&
        longDom.bottom <= 420,
      LONG + ' → ' + Math.round(longDom.w) + 'x' + Math.round(longDom.h) +
        ' @(' + Math.round(longDom.left) + ',' + Math.round(longDom.top) + ')');
    await apiCall(cdp3d, 'window.__pet3dMood.ui.setBubble(""); window.__pet3dMood.reset(); return true;');
    await sleep(200);

    /* R9) 连续两轮 3 下不重句（真点击）+ 点击 Q 弹仍正常 */
    await tapN(cdp3d, 3);
    await sleep(120);
    const r1 = await readMood(cdp3d);
    await sleep(2700); // impatient 2.5s 自动回 idle、计数清零
    await tapN(cdp3d, 3);
    await sleep(120);
    const r2 = await readMood(cdp3d);
    const noRepeat = r1 && r2 && r1.state === 'impatient' && r2.state === 'impatient' &&
      LINES.indexOf(r1.bubbleText) >= 0 && LINES.indexOf(r2.bubbleText) >= 0 &&
      r1.bubbleText !== r2.bubbleText;
    await apiCall(cdp3d, 'window.__pet3dMood.reset(); return true;');
    await sleep(360);
    await clickPet(cdp3d);
    await sleep(420);
    const q = await readMood(cdp3d);
    const springOk = q && q.spring && q.spring.min <= 0.95 && q.spring.max >= 1.01 &&
      q.state === 'curious' && q.body === 'body_happy';
    check('R9) 两轮 3 下不重句；点击 Q 弹仍正常（压扁 0.92 / 过冲 1.05、换 body_happy）',
      noRepeat && springOk,
      '轮1=' + (r1 && r1.bubbleText) + ' 轮2=' + (r2 && r2.bubbleText) +
        '；spring min/max=' + (q && q.spring && q.spring.min) + '/' +
        (q && q.spring && q.spring.max) + ' state=' + (q && q.state) +
        ' body=' + (q && q.body));

    /* R10) 控制台 0 error / 0 warn */
    const issues = logs.filter((l) => /console\.(error|warn)|Uncaught|失败：/.test(l));
    check('R10) 3D 窗口控制台 0 error / 0 warn', issues.length === 0,
      issues.slice(0, 3).join(' | '));
  } finally {
    if (cdp3d) cdp3d.close();
    try { child.kill(); } catch (_) { /* ignore */ }
  }
}

/* ---------------- 收尾 ---------------- */

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  line('=== 跳跃弯膝缓冲 + 不耐烦台词扩池 验收 ===');
  line('时间 ' + new Date().toISOString());
  line('');
  unitChecks();
  staticChecks();
  await realApp();
  line('');
  const passed = results.filter((r) => r.ok).length;
  line('---------------------------------------');
  line('跳跃弯膝 + 台词池验收：通过 ' + passed + ' / ' + results.length);
  line(passed === results.length ? '全部通过' : '存在失败项');
  fs.writeFileSync(LOG_PATH, logs.join('\n') + '\n', 'utf8');
  process.exitCode = passed === results.length ? 0 : 1;
  setTimeout(() => process.exit(process.exitCode || 0), 600);
}

main().catch((error) => {
  line('验收脚本异常：' + (error && error.stack ? error.stack : String(error)));
  try { fs.writeFileSync(LOG_PATH, logs.join('\n') + '\n', 'utf8'); } catch (_) { /* ignore */ }
  process.exit(1);
});
