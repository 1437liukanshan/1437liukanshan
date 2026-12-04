/* forgive3d-e2e —— 道歉回正「原谅你啦~」用 body_happy（^ ^）验收
 *
 * 本轮唯一改动：道歉（含「对不起」）转回正面后不再是立刻 body_normal ——
 *   先进 Mood3D.forgiven 态：body_happy（^ ^ 是 mesh 自带烘焙笑眼，不用贴图眼睛、
 *   不碰 eyeRig）+ 气泡「原谅你啦~」+ Head 轻微点头，保持 RULES.forgivenMs=1800ms
 *   后回 body_normal；8s 自动转回路径原样（直接 idle / body_normal，不弹气泡、不用 ^ ^）。
 * 冻结项（模型 / 门 / 入场退场 / 跳跃 / 拖拽边界 / 聊天入口 / 2D 正常路径）由回归套件守住。
 *
 * 三层，一条命令跑完：
 *   U) 纯 Node 假时钟 + DOM stub：道歉→forgiven/body_happy/气泡/💢收起/清计数、
 *      1.5~2s 保持后回 normal、8s 自动回不用 ^ ^、tap/interrupt 打断 forgiven
 *   S) 源码静态断言：forgivenMs ∈ [1500,2000]、body 映射、onForgive 立即切 body_happy
 *      且不用贴图眼睛、Head 点头接线、不切 2D、冻结常量未动
 *   R) 真实 3D app（LKS_E2E=1）+ CDP：背对道歉→转正 body_happy ^ ^ 实机取证 + 截图、
 *      保持时长实测、回 normal、8s 自动回、单角色、无 2D
 *
 * 用法：node scripts/forgive3d-e2e.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PORT = 9442;
const PROFILE = path.join(os.tmpdir(), 'lks-forgive3d-' + Date.now());
const OUT_DIR = path.join(ROOT, 'docs', 'acceptance', 'forgive3d');
const LOG_PATH = path.join(OUT_DIR, 'run.log');
const MOOD_JS = path.join(ROOT, 'src', 'renderer', 'pet3d', 'Mood3D.js');
const UI_JS = path.join(ROOT, 'src', 'renderer', 'pet3d', 'mood3d-ui.js');
const PET3D_JS = path.join(ROOT, 'src', 'renderer', 'pet3d', 'pet3d.js');
const MAIN_JS = path.join(ROOT, 'main.js');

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

/* ---------------- U) 纯 Node：假时钟 + DOM stub ---------------- */

function makeEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type) || [];
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
    fire(type, event) {
      (listeners.get(type) || []).slice().forEach((fn) => fn(event || {}));
    },
  };
}

function makeDom() {
  const mk = (id) => Object.assign(makeEventTarget(), {
    id, hidden: true, textContent: '', value: '',
    rect: { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 },
    getBoundingClientRect() { return this.rect; },
    focus() { this.fire('focus'); },
    blur() { this.fire('blur'); },
  });
  const els = {
    'mood-layer': mk('mood-layer'),
    'mood-bubble': mk('mood-bubble'),
    'mood-chat': mk('mood-chat'),
    'mood-chat-input': mk('mood-chat-input'),
    'mood-chat-send': mk('mood-chat-send'),
    'mood-anger': mk('mood-anger'),
  };
  return { doc: { getElementById: (id) => els[id] || null }, els };
}

function makeClock() {
  let now = 0;
  let seq = 0;
  const timers = new Map();
  return {
    now: () => now,
    setTimer(fn, ms) {
      const id = ++seq;
      timers.set(id, { at: now + Math.max(0, ms || 0), fn });
      return id;
    },
    clearTimer(id) { timers.delete(id); },
    advance(ms) {
      const target = now + ms;
      for (let guard = 0; guard < 10000; guard += 1) {
        let nextId = null;
        let nextAt = Infinity;
        for (const [id, t] of timers) {
          if (t.at <= target && t.at < nextAt) { nextAt = t.at; nextId = id; }
        }
        if (nextId === null) break;
        const t = timers.get(nextId);
        timers.delete(nextId);
        now = t.at;
        t.fn();
      }
      now = target;
    },
  };
}

function loadModules() {
  const g = {};
  global.window = g;
  delete require.cache[require.resolve(MOOD_JS)];
  delete require.cache[require.resolve(UI_JS)];
  require(MOOD_JS);
  require(UI_JS);
  return g.LKS;
}
const LKS = loadModules();

/** 模拟 pet3d.js 的接线：onState/onReset/onForgive 各自负责 body 与气泡 */
function fresh() {
  const clock = makeClock();
  const { doc, els } = makeDom();
  const seen = { states: [], resets: [], forgives: [], bodies: [] };
  let mood;
  const ui = LKS.createMoodUI(doc, {
    onSubmit: (text) => mood.submitChat(text),
    onTyping: (on) => mood.setTyping(on),
  });
  const visible = { body_normal: true, body_happy: false, body_annoyed: false };
  const setBody = (name) => {
    const want = name || 'body_normal';
    visible.body_normal = want === 'body_normal';
    visible.body_happy = want === 'body_happy';
    visible.body_annoyed = want === 'body_annoyed';
    seen.bodies.push(want);
  };
  mood = new LKS.Mood3D({
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    random: () => 0.5,
    hooks: {
      onState(prev, next, snap) { seen.states.push(next); setBody(snap.body); },
      onReset(reason) { seen.resets.push(reason); setBody('body_normal'); ui.setBubble(''); ui.setAnger(false); },
      onBubble(text) { ui.setBubble(text); },
      onChatOpen() { ui.openChat(); },
      onChatClose() { ui.hideChat(); },
      onAnger(on) { ui.setAnger(on); },
      onForgive(text) {
        // 与 pet3d.js onForgive 同步：道歉没有 Q 弹峰值帧，body 必须在这里立刻落 happy
        setBody('body_happy');
        ui.setAnger(false);
        ui.setBubble(text);
        seen.forgives.push(text);
      },
      onRejected() {},
    },
  });
  const visibleCount = () => Object.values(visible).filter(Boolean).length;
  return { mood, ui, clock, els, seen, visible, visibleCount };
}

function unitChecks() {
  line('=== U) 道歉回正 forgiven 态（假时钟 + DOM stub） ===');

  safe('U1) 背对 + 输入含「对不起」→ 转回正面：forgiven / body_happy（^ ^）/ 气泡 / 💢收起 / 清计数', () => {
    const h = fresh();
    for (let i = 0; i < 5; i += 1) { h.mood.tap(); h.clock.advance(70); }
    assert.strictEqual(h.mood.getSnapshot().state, 'back-turn');
    assert.strictEqual(h.ui.isAngerVisible(), true, '背对时 💢 在');
    const yes = h.mood.submitChat('对不起啦，我错了');
    assert.strictEqual(yes.forgiven, true);
    const snap = h.mood.getSnapshot();
    assert.strictEqual(snap.state, 'forgiven', '不是立刻 body_normal');
    assert.strictEqual(snap.body, 'body_happy', '^ ^ 来自 body_happy');
    assert.strictEqual(h.visible.body_happy, true);
    assert.strictEqual(h.visible.body_annoyed, false, 'body_annoyed 隐藏');
    assert.strictEqual(h.visible.body_normal, false, '不是立刻 normal');
    assert.strictEqual(h.visibleCount(), 1, '恰好一个 body 可见');
    assert.strictEqual(snap.backTurn, false, '已转回正面');
    assert.strictEqual(snap.count, 0, '计数清零');
    assert.strictEqual(snap.chatOpen, false, '聊天收起');
    assert.strictEqual(h.ui.isAngerVisible(), false, '💢 收起');
    assert.strictEqual(h.ui.getBubbleText(), '原谅你啦~', '原谅气泡');
    assert.deepStrictEqual(h.seen.forgives, ['原谅你啦~']);
    const pose = h.mood.poseAt(h.mood.stateAt + 300);
    assert.ok(pose.nodDeg > 0 && pose.nodDeg <= 6, 'Head 轻微点头 ' + pose.nodDeg + '°');
    assert.strictEqual(pose.backTurn, false, 'moodYaw 将归零（回正）');
    assert.strictEqual(pose.armsCrossed, false, '抱胸松开');
    return 'state=forgiven body=body_happy nodDeg>0 backTurn=false count=0 💢 off「原谅你啦~」';
  });

  safe('U2) 保持 1.5~2 秒（RULES.forgivenMs=1800）后才回 body_normal，气泡一并清掉', () => {
    const h = fresh();
    for (let i = 0; i < 5; i += 1) { h.mood.tap(); h.clock.advance(70); }
    h.mood.submitChat('对不起');
    h.clock.advance(1500);
    assert.strictEqual(h.mood.getSnapshot().state, 'forgiven', '1500ms 仍在 forgiven');
    assert.strictEqual(h.mood.getSnapshot().body, 'body_happy', '1500ms 仍是 ^ ^');
    assert.strictEqual(h.ui.getBubbleText(), '原谅你啦~', '气泡仍在');
    h.clock.advance(299);
    assert.strictEqual(h.mood.getSnapshot().state, 'forgiven', '1799ms 仍在 forgiven');
    h.clock.advance(1);
    assert.strictEqual(h.mood.getSnapshot().state, 'idle', '1800ms 后回 normal');
    assert.strictEqual(h.mood.getSnapshot().body, 'body_normal');
    assert.strictEqual(h.visible.body_normal, true);
    assert.strictEqual(h.ui.getBubbleText(), '', '气泡已清');
    assert.deepStrictEqual(h.seen.resets, ['forgiven-timeout'], '走 reset 收尾');
    return '1500/1799ms 仍 forgiven；1800ms → idle/body_normal + 气泡清';
  });

  safe('U3) 8 秒自动转回：直接 idle / body_normal，不弹「原谅你啦~」、不用 ^ ^、💢收起、清计数', () => {
    const h = fresh();
    for (let i = 0; i < 5; i += 1) h.mood.tap(); // 同拍 5 连击（第 1 下开聊天）
    h.mood.closeChat(); // 聊天没开的 8s 自动回
    h.clock.advance(7999);
    assert.strictEqual(h.mood.getSnapshot().state, 'back-turn', '7.999s 仍背对');
    h.clock.advance(1);
    const snap = h.mood.getSnapshot();
    assert.strictEqual(snap.state, 'idle', '8s 自动转回');
    assert.strictEqual(snap.body, 'body_normal', '不用 ^ ^');
    assert.strictEqual(h.visible.body_normal, true);
    assert.strictEqual(snap.count, 0, '计数清零');
    assert.strictEqual(h.ui.isAngerVisible(), false, '💢 收起');
    assert.strictEqual(h.ui.getBubbleText(), '', '没有原谅气泡');
    assert.deepStrictEqual(h.seen.forgives, [], 'onForgive 一次都没调');
    assert.deepStrictEqual(h.seen.resets, ['timeout'], '走 timeout 收尾');
    return '8s → idle/body_normal，forgives=[] resets=[timeout]';
  });

  safe('U4) forgiven 可被打断：tap → curious（仍是 body_happy）、interrupt → idle/body_normal', () => {
    const a = fresh();
    for (let i = 0; i < 5; i += 1) { a.mood.tap(); a.clock.advance(70); }
    a.mood.submitChat('对不起');
    assert.strictEqual(a.mood.getSnapshot().state, 'forgiven');
    const tap = a.mood.tap();
    assert.strictEqual(tap.handled, true, 'forgiven 可点');
    assert.strictEqual(a.mood.getSnapshot().state, 'curious', 'tap 顶掉 forgiven');
    assert.strictEqual(a.mood.getSnapshot().body, 'body_happy', 'curious 也是 ^ ^');
    a.clock.advance(2100);
    assert.strictEqual(a.mood.getSnapshot().state, 'idle', 'curious 到点回 normal（forgiven 计时已被顶掉）');
    const b = fresh();
    for (let i = 0; i < 5; i += 1) { b.mood.tap(); b.clock.advance(70); }
    b.mood.submitChat('对不起');
    b.mood.interrupt('drag');
    assert.strictEqual(b.mood.getSnapshot().state, 'idle', 'interrupt 直接复位');
    assert.strictEqual(b.mood.getSnapshot().body, 'body_normal');
    b.clock.advance(3000);
    assert.strictEqual(b.mood.getSnapshot().state, 'idle', 'forgiven 计时已取消，不会复活');
    return 'tap→curious / interrupt→idle，forgiven 计时不复活';
  });
}

/* ---------------- S) 源码静态断言 ---------------- */

function staticChecks() {
  line('');
  line('=== S) 源码静态断言 ===');
  const mood = fs.readFileSync(MOOD_JS, 'utf8');
  const pet3d = fs.readFileSync(PET3D_JS, 'utf8');
  const main = fs.readFileSync(MAIN_JS, 'utf8');

  safe('S1) Mood3D：forgivenMs ∈ [1500,2000]；body 映射 curious/forgiven→happy、annoyed→impatient/back-turn', () => {
    const m = mood.match(/forgivenMs:\s*(\d+)/);
    assert.ok(m, '有 forgivenMs 常量');
    const ms = Number(m[1]);
    assert.ok(ms >= 1500 && ms <= 2000, 'forgivenMs=' + ms + ' 在 1.5~2s 区间');
    assert.ok(mood.includes("this.state === 'curious' || this.state === 'forgiven' ? 'body_happy'"),
      'forgiven 也映射 body_happy');
    assert.ok(mood.includes("'body_annoyed'\n            : 'body_normal'") ||
      /back-turn' \? 'body_annoyed'/.test(mood), 'impatient/back-turn 仍 annoyed');
    return 'forgivenMs=' + ms + '；body_happy 只在 curious/forgiven';
  });

  safe('S2) forgive()：apology 走 _enter(forgiven) 不调 onReset；timeout 直接 _setState(idle)+onReset', () => {
    const start = mood.indexOf('forgive(reason) {');
    const end = mood.indexOf('_onAutoTimeout() {', start); // 只切到 forgive 之后的定义，别命中 _enterBackTurn 里的引用
    const seg = mood.slice(start, end);
    assert.ok(seg.includes("if (reason === 'apology') {"), '道歉分支');
    assert.ok(seg.includes("_enter('forgiven', RULES.forgivenMs"), '进 forgiven 态');
    assert.ok(seg.includes('this.reset('), '到点 reset 回 normal');
    assert.ok(seg.includes('this.hooks.onForgive(LINES.forgive)'), '弹原谅气泡');
    assert.ok(seg.includes("this._setState('idle');") && seg.includes('this.hooks.onReset(reason);'),
      '8s 自动回保持原样（idle + onReset）');
    // 道歉分支内不得调 onReset（那会立刻 body_normal + 清气泡）；只切 if 分支，别把 else 包进来
    const apologyBranch = seg.slice(
      seg.indexOf("if (reason === 'apology') {"),
      seg.indexOf("} else {"),
    );
    assert.ok(apologyBranch.includes("_enter('forgiven'"), '切片确为道歉分支');
    assert.ok(!apologyBranch.includes('this.hooks.onReset('), '道歉分支不调 onReset');
    return 'apology → forgiven + onForgive；timeout → idle + onReset 原样';
  });

  safe('S3) pet3d.js onForgive：立刻 setMoodBody(body_happy) + cancelClickSpring，不用贴图眼睛', () => {
    const seg = pet3d.slice(pet3d.indexOf('onForgive(text) {'), pet3d.indexOf('onRejected() {'));
    assert.ok(seg.includes("setMoodBody('body_happy')"), '道歉没有 Q 弹峰值帧，body 必须立刻落 happy');
    assert.ok(seg.includes('cancelClickSpring()'), '取消可能残留的点击 Q 弹');
    assert.ok(seg.includes('moodUI.setBubble(text)'), '原谅气泡');
    assert.ok(!seg.includes('setEyeState') && !seg.includes('eyeTex') &&
      !seg.includes('CanvasTexture') && !seg.includes('eyeMats'), '不碰眼睛贴片（^ ^ 是烘焙的）');
    assert.ok(pet3d.includes("poseBone('head', moodPose.nodDeg || 0, moodPose.shakeDeg, moodPose.tiltDeg)"),
      'Head 点头接线（x 轴 nod）');
    assert.ok(pet3d.includes('nodDeg: +(pose.nodDeg || 0).toFixed(2)'), '验收读数暴露 nodDeg');
    return 'onForgive 立即 body_happy；无贴图眼睛；nod 接线 + 读数';
  });

  safe('S4) 不切 2D：本轮改动段无 play2dInterlude / chat-request / handoff；2D 常量未动', () => {
    const forgiveSeg = pet3d.slice(pet3d.indexOf('onForgive(text) {'), pet3d.indexOf('onRejected() {'));
    assert.ok(!forgiveSeg.includes('play2dInterlude') && !forgiveSeg.includes('chat-request') &&
      !forgiveSeg.includes('handoff'), '道歉回正全程不碰 2D 层');
    const moodForgive = mood.slice(mood.indexOf('forgive(reason) {'), mood.indexOf('_onAutoTimeout()'));
    assert.ok(!moodForgive.includes('2d') && !moodForgive.includes('gif'), '状态机无 2D 概念');
    assert.ok(main.includes('const backTurnMs = 8000') || mood.includes('backTurnMs: 8000'),
      '8s 常量未动');
    assert.ok(mood.includes("apology: '对不起'") && mood.includes("forgive: '原谅你啦~'"),
      '道歉常量未动');
    assert.ok(mood.includes('backTurnMs: 8000'), 'backTurnMs 未动');
    return '道歉回正零 2D 依赖；常量原样';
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

const readMood = (cdp) => cdp.eval('window.__pet3dMood ? window.__pet3dMood.info() : null');
const readState = async (cdp) => {
  const mark = logs.length;
  await cdp.eval(`window.pet3d.debug({ type: 'state' })`);
  await sleep(240);
  const raw = logs.slice(mark).find((l) => l.includes('[e2e] state '));
  try { return JSON.parse(raw.slice(raw.indexOf('{'))); } catch (_) { return null; }
};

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

/* ---------------- R) 真实 3D app ---------------- */

async function realApp() {
  line('');
  line('=== R) 真实 3D app：道歉回正 body_happy（^ ^）验收 ===');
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
  line('[e2e] 3D app pid=' + child.pid + ' port=' + PORT);

  let cdp = null;
  try {
    const ready = await waitFor(async () => {
      try {
        const t = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
        return t.some((x) => x.url.includes('pet3d.html')) && t.some((x) => x.url.includes('index.html'));
      } catch (_) { return false; }
    }, 40000, 'CDP targets');
    if (!ready) { check('R0) 真实 3D app 启动', false, 'CDP 未就绪'); return; }
    const targets = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
    cdp = new CDP(targets.find((x) => x.url.includes('pet3d.html')).webSocketDebuggerUrl);
    await cdp.ready;
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDefaultBackgroundColorOverride', {
      color: { r: 232, g: 236, b: 242, a: 1 },
    });
    const arrived = await waitFor(() => hasLog('桌面待机 = 3D Idle'), 45000, '3D Idle');
    await sleep(900);
    if (!arrived) { check('R0) 真实 3D app 启动', false, '没等到 3D Idle'); return; }
    check('R0) 真实 3D app 启动（3D Idle 就绪）', true, 'pid=' + child.pid);

    /* ---- 验收 1+2+4+8：背对 → 道歉 → 转回正面 body_happy（^ ^）+ 原谅气泡 + 💢收起 ---- */
    await cdp.eval(`window.__pet3dMood.reset()`);
    await sleep(220);
    await tapN(cdp, 5); // 第 5 下进 back-turn，聊天保持开（第 1 下开的）
    await sleep(400);
    const mBt = await readMood(cdp);
    const tApology = Date.now();
    const typed = await cdp.eval(`(function () {
      var i = document.getElementById('mood-chat-input');
      i.value = '对不起啦，我错了';
      window.__pet3dMood.ui.submit();
      return i.value;
    })()`);
    await sleep(300);
    const m1 = await readMood(cdp);
    const s1 = await readState(cdp);
    const pose1 = await cdp.eval('window.__pet3dMood.pose()');
    await shot(cdp, '01-forgiven-happy.png');
    check('R1) 验收1/2/4/8：道歉 → 转回正面 + body_happy（^ ^）+ 气泡「原谅你啦~」+ 💢收起 + 清计数',
      Boolean(m1) && m1.state === 'forgiven' && m1.body === 'body_happy' &&
        m1.visible.body_happy === true && m1.visible.body_annoyed === false &&
        m1.visible.body_normal === false && m1.visibleBodyCount === 1 &&
        m1.backTurn === false && Math.abs(m1.moodYawDeg) < 15 &&
        m1.armsCrossedApplied === false && m1.count === 0 &&
        m1.angerVisible === false && m1.chatOpen === false && m1.chatVisible === false &&
        m1.bubbleText === '原谅你啦~' &&
        Boolean(s1) && s1.layerInFront === '3d' && s1.win2dVisible === false,
      'state=' + (m1 && m1.state) + ' body=' + (m1 && m1.body) + ' yaw=' + (m1 && m1.moodYawDeg) +
        '° nod=' + (pose1 && pose1.nodDeg) + '° 💢=' + (m1 && m1.angerVisible) +
        ' bubble=' + (m1 && m1.bubbleText) + ' count=' + (m1 && m1.count) +
        ' layer=' + (s1 && s1.layerInFront) + ' (输入残留=' + JSON.stringify(typed) + ')');

    /* ---- 验收 3：眼睛是 ^ ^ —— 不用贴图眼睛（eyeRig 贴片保持 open=隐藏），^ ^ 来自 body_happy mesh ---- */
    check('R2) 验收3：^ ^ 眼来自 body_happy 自带烘焙（eyes=open 即贴片隐藏），截图取证',
      Boolean(m1) && m1.eyes === 'open' && m1.visible.body_happy === true &&
        m1.sameSkeleton === true && m1.transformsUnchanged === true,
      'eyes=' + (m1 && m1.eyes) + ' body_happy 可见、三 mesh 变换未改（见 01 截图弯眼）');

    /* ---- 验收 5+6：保持 1.5~2 秒后回 body_normal ---- */
    await sleep(400); // 距道歉 ~1.2s（仍在 forgiven 窗口内）
    const m2 = await readMood(cdp);
    check('R3a) 验收5：保持中——道歉 ~1.2s 后仍是 forgiven / body_happy / 气泡在',
      Boolean(m2) && m2.state === 'forgiven' && m2.body === 'body_happy' &&
        m2.visible.body_happy === true && m2.bubbleText === '原谅你啦~',
      'state=' + (m2 && m2.state) + ' body=' + (m2 && m2.body) + ' bubble=' + (m2 && m2.bubbleText));

    const switchWait = await waitFor(async () => {
      const m = await readMood(cdp);
      return m && m.state === 'idle' && m.body === 'body_normal';
    }, 3000, 'forgiven → idle');
    const holdMs = Date.now() - tApology; // 从提交「对不起」起到实测切回 normal
    const m3 = await readMood(cdp);
    await shot(cdp, '02-back-to-normal.png');
    check('R3b) 验收5/6：保持 1.5~2 秒后才回 body_normal（实测 ' + holdMs + 'ms），气泡清、💢不起',
      Boolean(switchWait && m3) && m3.state === 'idle' && m3.body === 'body_normal' &&
        m3.visible.body_normal === true && m3.visibleBodyCount === 1 &&
        holdMs >= 1500 && holdMs <= 2400 && m3.bubbleText === '' &&
        m3.angerVisible === false && m3.count === 0,
      'hold=' + holdMs + 'ms（规则 1800ms）state=' + (m3 && m3.state) +
        ' body=' + (m3 && m3.body) + ' bubble=' + JSON.stringify(m3 && m3.bubbleText));

    /* ---- 验收 7：8 秒自动转回 —— 不用 ^ ^、不弹原谅气泡 ---- */
    await tapN(cdp, 5);
    await sleep(400);
    const mBt2 = await readMood(cdp);
    const markAuto = logs.length;
    const tAuto = Date.now();
    const autoBack = await waitFor(async () => {
      const m = await readMood(cdp);
      return m && m.state === 'idle';
    }, 11000, '8s 自动回');
    const waited = Date.now() - tAuto;
    const m4 = await readMood(cdp);
    await shot(cdp, '03-auto-return-normal.png');
    const noForgiveLog = !logs.slice(markAuto).some((l) => l.includes('onForgive') ||
      l.includes('原谅你啦~'));
    check('R4) 验收7：8 秒自动转回 → body_normal（不用 ^ ^）、无「原谅你啦~」、💢收起、清计数',
      Boolean(autoBack && mBt2 && m4) && waited >= 6500 && waited <= 10500 &&
        m4.state === 'idle' && m4.body === 'body_normal' &&
        m4.visible.body_normal === true && m4.visible.body_happy === false &&
        m4.bubbleText === '' && m4.angerVisible === false && m4.count === 0 && noForgiveLog,
      '等待 ' + waited + 'ms → body=' + (m4 && m4.body) + ' bubble=' +
        JSON.stringify(m4 && m4.bubbleText) + ' 无原谅日志=' + noForgiveLog);

    /* ---- 验收 9：全程单角色 / 不切 2D ---- */
    const s5 = await readState(cdp);
    const peaks = [mBt, m1, m2, m3, mBt2, m4].filter(Boolean);
    check('R5) 验收9：全程恰好一个 body 可见、同一骨架、mesh 变换未改、2D 层始终在后台',
      peaks.every((m) => m.visibleBodyCount === 1) && peaks.every((m) => m.sameSkeleton) &&
        peaks.every((m) => m.transformsUnchanged === true) &&
        Boolean(s5) && s5.layerInFront === '3d' && s5.win2dVisible === false &&
        s5.interludeBusy === false,
      '采样 ' + peaks.map((m) => m.state + ':' + m.visibleBodyCount).join(' / ') +
        ' layer=' + (s5 && s5.layerInFront) + ' win2dVisible=' + (s5 && s5.win2dVisible));

    /* ---- 全程 0 error / warn ---- */
    const issues = logs.filter((l) => /console\.(error|warn)|Uncaught|失败：|异常/.test(l));
    check('R6) 3D 窗口控制台 0 error / 0 warn', issues.length === 0,
      issues.slice(0, 3).join(' | '));
  } finally {
    if (cdp) cdp.close();
    try { child.kill(); } catch (_) { /* ignore */ }
  }
}

/* ---------------- 收尾 ---------------- */

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  line('=== 道歉回正「原谅你啦~」body_happy（^ ^）验收 ===');
  line('时间 ' + new Date().toISOString());
  line('规则：道歉 → forgiven(body_happy ^ ^ +「原谅你啦~」+ 轻微点头) 保持 1800ms → body_normal');
  line('      8s 自动回 → 直接 body_normal，不弹气泡、不用 ^ ^');
  line('');

  unitChecks();
  staticChecks();
  await realApp();

  line('');
  const passed = results.filter((r) => r.ok).length;
  line('---------------------------------------');
  line('道歉回正验收：通过 ' + passed + ' / ' + results.length);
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
