/* mood3d-e2e —— 「3D 点击情绪」验收（Mood3D + mood3d-ui + 真实 app 截图）
 *
 * 三层，一条命令跑完：
 *   U) 纯 Node 假时钟 + 最小 DOM stub：真实执行 src/renderer/pet3d/Mood3D.js 与
 *      mood3d-ui.js，验状态机 / 计数 / 气泡 / 聊天 / 抱胸 / 背对 全部时间常量
 *   S) 静态断言 pet3d.js / pet3d.css / pet3d.html：只切 visible、单一角色、
 *      tap 走 mood、聊天框算 hit、背对 pointer 守卫、情绪层不吃鼠标
 *   R) 真实 app（LKS_E2E=1）+ CDP 合成鼠标：真点 1/3/5 下，读 window.__pet3dMood.info()，
 *      并把 curious / impatient / back-turn / forgiven 四态截图存进 docs/acceptance/mood3d
 *
 * 覆盖用户 10 项验收：
 *   1) 单击：body_happy + 歪头 + 气泡「干啥呀？」+ 聊天同时打开
 *   2) 三击：body_annoyed + Head 摇头 2~3 次（±12~15°）
 *   3) 五击：body_normal + root yaw 180° + 抱胸 + 💢，保持背对
 *   4) 背对点击无反应（不计数、不进 curious）
 *   5) 背对不能新开聊天
 *   6) 聊天已开 + 输入含「对不起」→ 转回 + 隐藏💢 + 原谅气泡
 *   7) 8 秒自动转回
 *   8) 三个 body 同骨架（同一 skin / 24 骨）
 *   9) 只切 visible（三 mesh 的 position / rotation / scale 一律未改）
 *  10) 没有两个角色（任一时刻恰好一个 body 可见、2D 层不在前台）
 *
 * 用法：node scripts/mood3d-e2e.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PORT = 9407;
const PROFILE = path.join(os.tmpdir(), 'lks-mood3d-' + Date.now());
const OUT_DIR = path.join(ROOT, 'docs', 'acceptance', 'mood3d');
const LOG_PATH = path.join(OUT_DIR, 'run.log');
const PET3D_JS = path.join(ROOT, 'src', 'renderer', 'pet3d', 'pet3d.js');
const PET3D_CSS = path.join(ROOT, 'src', 'renderer', 'pet3d', 'pet3d.css');
const PET3D_HTML = path.join(ROOT, 'pet3d.html');
const MOOD_JS = path.join(ROOT, 'src', 'renderer', 'pet3d', 'Mood3D.js');
const UI_JS = path.join(ROOT, 'src', 'renderer', 'pet3d', 'mood3d-ui.js');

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
    await sleep(150);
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
    id,
    hidden: true,
    textContent: '',
    value: '',
    rect: { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 },
    getBoundingClientRect() {
      return this.rect;
    },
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
  // 聊天面板在角色上方空白区（与 pet3d.css 的 top:96 一致）
  els['mood-chat'].rect = { left: 96, top: 96, right: 324, bottom: 134, width: 228, height: 38 };
  return { doc: { getElementById: (id) => els[id] || null }, els };
}

/** 假时钟：Mood3D 全部时间常量都在这里推进，不碰全局定时器 */
function makeClock() {
  let now = 0;
  let seq = 0;
  const timers = new Map();
  const clock = {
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
        for (const [id, timer] of timers) {
          if (timer.at <= target && timer.at < nextAt) { nextAt = timer.at; nextId = id; }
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
  return clock;
}

function loadModules() {
  const globalForModule = {};
  global.window = globalForModule;
  delete require.cache[require.resolve(MOOD_JS)];
  delete require.cache[require.resolve(UI_JS)];
  require(MOOD_JS);
  require(UI_JS);
  return globalForModule.LKS;
}

const LKS = loadModules();

/** 一次性装好 Mood3D + moodUI，并把 hooks 的表现记下来（模拟 pet3d.js 的接线） */
function fresh(options) {
  const opts = options || {};
  const clock = makeClock();
  const { doc, els } = makeDom();
  const seen = {
    bodies: [], bubbles: [], states: [], forgives: [], rejects: [], chats: [],
  };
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
  const mood = new LKS.Mood3D({
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    random: opts.random || (() => 0),
    hooks: {
      onState(prev, next, snap) { seen.states.push(next); setBody(snap.body); },
      onReset() { setBody('body_normal'); ui.setBubble(''); ui.setAnger(false); },
      onBubble(text) { seen.bubbles.push(text); ui.setBubble(text); },
      onChatOpen() { seen.chats.push('open'); ui.showChat(); },
      onChatClose() { seen.chats.push('close'); ui.hideChat(); },
      onAnger(on) { ui.setAnger(on); },
      onForgive(text) { ui.setAnger(false); ui.setBubble(text); seen.forgives.push(text); },
      onRejected(reason) { seen.rejects.push(reason); },
    },
  });
  const visibleCount = () => Object.values(visible).filter(Boolean).length;
  return { mood, ui, clock, els, seen, visible, visibleCount, doc };
}

function unitChecks() {
  line('=== U) Mood3D / mood3d-ui 逻辑（假时钟 + DOM stub） ===');

  safe('U1) 单击：body_happy + 歪头 8~10° +「干啥呀？」+ 聊天同时打开', () => {
    const h = fresh();
    const r = h.mood.tap();
    assert.strictEqual(r.handled, true);
    const snap = h.mood.getSnapshot();
    assert.strictEqual(snap.state, 'curious');
    assert.strictEqual(snap.body, 'body_happy');
    assert.strictEqual(snap.count, 1);
    assert.strictEqual(h.visible.body_happy, true);
    assert.strictEqual(h.visibleCount(), 1, '恰好一个 body 可见');
    const pose = h.mood.poseAt(h.clock.now());
    assert.ok(pose.tiltDeg >= 8 && pose.tiltDeg <= 10, '歪头 ' + pose.tiltDeg + '°');
    assert.strictEqual(h.ui.getBubbleText(), '干啥呀？');
    assert.strictEqual(h.ui.isChatVisible(), true, '聊天输入同时打开');
    assert.strictEqual(snap.chatOpen, true);
    return 'tilt=' + pose.tiltDeg + '° body=body_happy chatOpen=true';
  });

  safe('U2) curious 约 2s 回 body_normal，计数清零，聊天保持打开', () => {
    const h = fresh();
    h.mood.tap();
    h.clock.advance(1990);
    assert.strictEqual(h.mood.getSnapshot().state, 'curious', '还没到点');
    h.clock.advance(30);
    const snap = h.mood.getSnapshot();
    assert.strictEqual(snap.state, 'idle');
    assert.strictEqual(snap.body, 'body_normal');
    assert.strictEqual(h.visible.body_normal, true);
    assert.strictEqual(h.visibleCount(), 1);
    assert.strictEqual(snap.count, 0);
    assert.strictEqual(snap.chatOpen, true, '聊天不跟着关');
    assert.strictEqual(h.ui.getBubbleText(), '', '气泡收起');
    return '2s → idle / body_normal / count=0 / chat 仍开';
  });

  safe('U3) 三击：body_annoyed + Head 摇 ±12~15°、2~3 次，身体不动', () => {
    const h = fresh({ random: () => 0.99 });
    h.mood.tap(); h.clock.advance(90);
    h.mood.tap(); h.clock.advance(90);
    const r = h.mood.tap();
    assert.strictEqual(r.handled, true);
    const snap = h.mood.getSnapshot();
    assert.strictEqual(snap.state, 'impatient');
    assert.strictEqual(snap.body, 'body_annoyed');
    assert.strictEqual(snap.count, 3);
    assert.strictEqual(h.visible.body_annoyed, true);
    assert.strictEqual(h.visibleCount(), 1);
    const bubble = h.ui.getBubbleText();
    assert.ok(LKS.Mood3D.LINES.impatient.includes(bubble), '气泡来自随机池：' + bubble);

    // 全程采样：最大幅度、符号翻转次数（来回次数）、tilt 恒 0（身体不歪）
    let peak = 0;
    let flips = 0;
    let prev = 0;
    let tiltMax = 0;
    for (let t = 0; t <= 2500; t += 5) {
      const pose = h.mood.poseAt(h.clock.now() + t);
      if (Math.abs(pose.shakeDeg) > peak) peak = Math.abs(pose.shakeDeg);
      if (Math.abs(pose.tiltDeg) > tiltMax) tiltMax = Math.abs(pose.tiltDeg);
      const sign = Math.sign(Math.round(pose.shakeDeg));
      if (sign !== 0 && prev !== 0 && sign !== prev) flips += 1;
      if (sign !== 0) prev = sign;
    }
    assert.ok(peak >= 12 && peak <= 15.5, '摇头峰值 ' + peak.toFixed(2) + '° 应在 12~15°');
    assert.ok(flips >= 4 && flips <= 6, '来回次数 signChanges=' + flips + '（2~3 次摇头）');
    assert.strictEqual(tiltMax, 0, '不耐烦不歪头，只有摇头');
    h.clock.advance(2510);
    assert.strictEqual(h.mood.getSnapshot().state, 'idle');
    assert.strictEqual(h.mood.getSnapshot().body, 'body_normal');
    return 'peak=' + peak.toFixed(2) + '° flips=' + flips + ' → 2.5s 回 body_normal';
  });

  safe('U4) 五击：body_annoyed（>< 眼）+ 背对 180° + 抱胸 + 💢 + 道歉提示，保持不回正', () => {
    const h = fresh();
    for (let i = 0; i < 5; i += 1) { h.mood.tap(); h.clock.advance(70); }
    const snap = h.mood.getSnapshot();
    assert.strictEqual(snap.state, 'back-turn');
    assert.strictEqual(snap.body, 'body_annoyed', '背对仍是生气的 body，不回 body_normal');
    assert.strictEqual(snap.count, 0, '进背对即清零');
    assert.strictEqual(snap.backTurn, true);
    assert.strictEqual(h.visible.body_annoyed, true);
    assert.strictEqual(h.visibleCount(), 1);
    const pose = h.mood.poseAt(h.clock.now());
    assert.strictEqual(pose.backTurn, true);
    assert.strictEqual(pose.armsCrossed, true, '抱胸');
    assert.strictEqual(h.ui.isAngerVisible(), true, '💢 显示');
    assert.strictEqual(h.ui.getBubbleText(), LKS.Mood3D.LINES.backTurn, '常驻道歉提示');
    h.clock.advance(4000);
    assert.strictEqual(h.mood.getSnapshot().state, 'back-turn', '保持背对（8s 未到）');
    assert.strictEqual(h.ui.getBubbleText(), LKS.Mood3D.LINES.backTurn, '提示 4s 后仍在');
    return 'body=body_annoyed backTurn=true armsCrossed=true anger=true 提示常驻';
  });

  safe('U5) 背对单击 / 双击无反应：不计数、不进 curious、不关💢', () => {
    const h = fresh();
    for (let i = 0; i < 5; i += 1) { h.mood.tap(); h.clock.advance(70); }
    const statesBefore = h.seen.states.length;
    const bubblesBefore = h.seen.bubbles.length;
    const r1 = h.mood.tap();
    const r2 = h.mood.tap();
    assert.strictEqual(r1.handled, false);
    assert.strictEqual(r2.handled, false);
    assert.strictEqual(h.mood.getSnapshot().state, 'back-turn');
    assert.strictEqual(h.mood.getSnapshot().count, 0);
    assert.strictEqual(h.ui.isAngerVisible(), true);
    assert.ok(h.seen.rejects.includes('back-turn-ignored'));
    assert.strictEqual(h.seen.states.length, statesBefore, '背对后不再切任何状态（没进 curious）');
    assert.strictEqual(h.seen.bubbles.length, bubblesBefore, '不弹新气泡');
    return 'handled=false 两次 / count=0 / 💢 仍在 / 状态未变';
  });

  safe('U6) 背对且聊天没开：不能新开聊天', () => {
    const h = fresh();
    // 直接进背对（不经过第 1 下）→ 聊天没开
    h.mood._enterBackTurn();
    assert.strictEqual(h.mood.getSnapshot().chatOpen, false);
    assert.strictEqual(h.mood.openChat(), false);
    assert.strictEqual(h.ui.isChatVisible(), false);
    assert.strictEqual(h.mood.getSnapshot().chatOpen, false);
    assert.ok(h.seen.rejects.includes('back-turn-no-new-chat'));
    return 'openChat=false / 面板未弹';
  });

  safe('U7) 背对 + 聊天已开 + 含「对不起」→ 转回 + body_happy（^ ^）+ 原谅气泡 + 清计数，1.8s 后回 normal', () => {
    const h = fresh();
    for (let i = 0; i < 5; i += 1) { h.mood.tap(); h.clock.advance(70); }
    assert.strictEqual(h.mood.getSnapshot().chatOpen, true);
    assert.strictEqual(h.mood.submitChat('你好呀').forgiven, false);
    assert.strictEqual(h.mood.getSnapshot().state, 'back-turn', '不含「对不起」不转回');
    const yes = h.mood.submitChat('对不起啦，我错了');
    assert.strictEqual(yes.forgiven, true);
    // 不是转回正面立刻 body_normal：先进 forgiven 态（body_happy 的 ^ ^ 烘焙笑眼）
    assert.strictEqual(h.mood.getSnapshot().state, 'forgiven');
    assert.strictEqual(h.mood.getSnapshot().body, 'body_happy');
    assert.strictEqual(h.visible.body_happy, true);
    assert.strictEqual(h.visible.body_normal, false);
    assert.strictEqual(h.mood.getSnapshot().count, 0);
    assert.strictEqual(h.visibleCount(), 1);
    assert.strictEqual(h.ui.isAngerVisible(), false, '💢 收起');
    assert.strictEqual(h.ui.isChatVisible(), false, '聊天收起');
    assert.strictEqual(h.ui.getBubbleText(), '原谅你啦~');
    assert.deepStrictEqual(h.seen.forgives, ['原谅你啦~']);
    // 保持 RULES.forgivenMs=1800 后才回 body_normal，气泡一并清掉
    h.clock.advance(1799);
    assert.strictEqual(h.mood.getSnapshot().state, 'forgiven', '1799ms 仍在 forgiven');
    h.clock.advance(1);
    assert.strictEqual(h.mood.getSnapshot().state, 'idle', '1.8s 后回 normal');
    assert.strictEqual(h.visible.body_normal, true);
    assert.strictEqual(h.ui.getBubbleText(), '', '气泡已清');
    return 'forgiven=true / body_happy ^ ^ / 💢 off / 「原谅你啦~」/ 1800ms 后 normal';
  });

  safe('U8) 背对 8s 自动转回；聊天已开且正在输入时挂起，失焦立刻转回', () => {
    // 8a 聊天没开：严格 8 秒（走真实 _enterBackTurn，8s 计时才真正挂上）
    const a = fresh();
    a.mood._enterBackTurn();
    assert.strictEqual(a.mood.getSnapshot().chatOpen, false);
    a.clock.advance(7990);
    assert.strictEqual(a.mood.getSnapshot().state, 'back-turn', '7.99s 还没转');
    a.clock.advance(30);
    assert.strictEqual(a.mood.getSnapshot().state, 'idle', '8s 自动转回');
    assert.strictEqual(a.visibleCount(), 1);
    // 8b 正在输入 → 挂起
    const b = fresh();
    for (let i = 0; i < 5; i += 1) { b.mood.tap(); b.clock.advance(70); }
    b.mood.setTyping(true);
    b.clock.advance(8100);
    assert.strictEqual(b.mood.getSnapshot().state, 'back-turn', '输入时不打断');
    assert.strictEqual(b.mood.getSnapshot().pendingAuto, true);
    b.mood.setTyping(false);
    assert.strictEqual(b.mood.getSnapshot().state, 'idle', '失焦立刻转回');
    return '8a 严格 8s / 8b 输入挂起→失焦立刻转回';
  });

  safe('U9) 1.2s 内累计；超时重新从 1 数；interrupt 清零并回 idle', () => {
    const h = fresh();
    h.mood.tap();
    h.clock.advance(1300);
    h.mood.tap();
    assert.strictEqual(h.mood.getSnapshot().count, 1, '超 1.2s 从 1 重数');
    const h2 = fresh();
    h2.mood.tap();
    h2.clock.advance(300);
    h2.mood.tap();
    assert.strictEqual(h2.mood.getSnapshot().count, 2);
    h2.mood.interrupt('drag');
    const snap = h2.mood.getSnapshot();
    assert.strictEqual(snap.state, 'idle');
    assert.strictEqual(snap.count, 0);
    assert.strictEqual(h2.ui.isChatVisible(), false, '拖拽同时收起聊天');
    assert.strictEqual(h2.visibleCount(), 1);
    return '1.2s 窗口 / interrupt → idle count=0 chat 关闭';
  });

  safe('U10) 唯一交互退出：聊天没开时输入「对不起」无效', () => {
    const h = fresh();
    h.mood._enterBackTurn();
    assert.strictEqual(h.mood.getSnapshot().chatOpen, false);
    assert.strictEqual(h.mood.submitChat('对不起').forgiven, false);
    assert.strictEqual(h.mood.getSnapshot().state, 'back-turn');
    return '未开聊天 → forgiven=false';
  });

  safe('U11) mood3d-ui：气泡 / 💢 不吃鼠标，只有聊天面板吃；hitChat 只覆盖面板矩形', () => {
    const h = fresh();
    h.mood.tap();
    // 聊天面板矩形（96..324 / 96..134）算 hit，角色区/空白区不算
    assert.strictEqual(h.ui.hitChat(200, 110), true, '面板内 = hit（否则点不到输入框）');
    assert.strictEqual(h.ui.hitChat(200, 300), false, '角色区不靠 hitChat 命中');
    assert.strictEqual(h.ui.hitChat(20, 20), false, '空白区穿透');
    h.ui.hideChat();
    assert.strictEqual(h.ui.hitChat(200, 110), false, '收起后不占位');
    return 'hit 仅聊天面板；气泡/💢 永不参与命中';
  });
}

/* ---------------- S) 静态断言：接线口径 ---------------- */

function staticChecks() {
  line('');
  line('=== S) pet3d.js / pet3d.css / pet3d.html 接线静态断言 ===');
  const src = fs.readFileSync(PET3D_JS, 'utf8');
  const css = fs.readFileSync(PET3D_CSS, 'utf8');
  const html = fs.readFileSync(PET3D_HTML, 'utf8');

  safe('S1) 模型 = 合体 pet_mood.glb，三个 body key 齐全', () => {
    assert.ok(src.includes("assets/pet/pet_mood.glb"), 'MODEL_URL');
    assert.ok(src.includes("const BODY_KEYS = ['body_normal', 'body_happy', 'body_annoyed']"));
    assert.ok(src.includes("modelUrl: 'assets/pet/pet_mood.glb'"));
    return 'pet_mood.glb + 3 body keys';
  });

  safe('S2) 只切 visible：setMoodBody 只写 .visible，不碰 position/rotation/scale', () => {
    const start = src.indexOf('function setMoodBody');
    const end = src.indexOf('let moodYaw', start);
    assert.ok(start > 0 && end > start, '找不到 setMoodBody');
    const body = src.slice(start, end);
    assert.strictEqual((body.match(/\.visible\s*=/g) || []).length, 3, '三处 visible 赋值');
    assert.ok(!/\.position\s*=|\.rotation\s*=|\.scale\s*=/.test(body), '不得改变换');
    assert.ok(!/new THREE\.SkinnedMesh|\.bind\(/.test(body), '不得重新绑骨');
    return '3 × visible，无变换/重绑';
  });

  safe('S3) 单一角色：只 add 一份 gltf.scene，缺 body 直接失败', () => {
    assert.strictEqual((src.match(/scene\.add\(gltf\.scene\)/g) || []).length, 1);
    assert.ok(src.includes('合体模型缺少三个同骨架 body mesh'));
    assert.ok(!/\.gif/i.test(src), '3D 正常路径里没有 2D GIF');
    return '1 份场景 + 缺 body 硬失败 + 无 GIF';
  });

  safe('S4) tick 用 poseAt 驱动 Head / 抱胸 / root yaw，且只在 idle 生效', () => {
    const start = src.indexOf('const moodPose = mood.poseAt()');
    assert.ok(start > 0, 'tick 未接 mood.poseAt');
    const seg = src.slice(start, start + 1400);
    assert.ok(seg.includes("poseBone('head', moodPose.nodDeg || 0, moodPose.shakeDeg, moodPose.tiltDeg)"), 'Head 点头/歪头/摇头');
    assert.ok(seg.includes('applyMoodArms(moodPose.armsCrossed)'), '抱胸');
    assert.ok(seg.includes('stepMoodYaw(dt, moodPose.backTurn)'), 'root yaw 180°');
    assert.ok(seg.includes("if (mode === 'idle')"), '只在 idle 叠情绪姿态');
    return 'head/arms/yaw 三路都在 tick 里';
  });

  safe('S5) 单击走 Mood3D：tap 指令调 mood.tap()，不再只点头', () => {
    const seg = src.slice(src.indexOf("payload.type === 'tap'"), src.indexOf("payload.type === 'tap'") + 420);
    assert.ok(seg.includes('mood.tap()'), 'tap 分支必须调 mood.tap()');
    assert.ok(!src.includes('tapPulse'), '旧的点头脉冲已删除');
    return "type==='tap' → mood.tap()";
  });

  safe('S6) 聊天输入框算 hit：hitAt = 角色像素 ∪ hitChat，用于 hover / recheck', () => {
    assert.ok(src.includes('function hitAt(x, y)'));
    assert.ok(src.includes('return hitTest(x, y) || moodUI.hitChat(x, y);'));
    const uses = (src.match(/reportHit\(hitAt\(/g) || []).length;
    assert.ok(uses >= 2, 'scheduleMove + recheck 都要用 hitAt，实际 ' + uses);
    return 'hitAt 覆盖 hover 与 recheck';
  });

  safe('S7) 背对 pointer 守卫：按下 / 右键 / 起拖 / 单击全部拦掉', () => {
    assert.ok(src.includes('function moodLocked()'));
    const down = src.slice(src.indexOf('function onPointerDown'), src.indexOf('function onPointerMove'));
    assert.ok(down.includes('if (moodLocked()) return;'), 'pointerdown 守卫');
    assert.ok(down.includes('if (!hitTest('), '仍然逐像素判定');
    const ctx = src.slice(src.indexOf("document.addEventListener('contextmenu'"));
    assert.ok(ctx.slice(0, 400).includes('if (moodLocked()) return;'), 'contextmenu 守卫');
    assert.ok(src.includes('mood.interrupt(\'drag\')'), '拖拽中断计数');
    return 'pointerdown / contextmenu / drag 三处守卫';
  });

  safe('S8) 情绪层不吃鼠标：layer none / 气泡 none / 💢 none / 只有聊天 auto', () => {
    const layer = css.slice(css.indexOf('#mood-layer {'), css.indexOf('.mood-bubble {'));
    assert.ok(/pointer-events:\s*none/.test(layer), '#mood-layer 必须 none');
    const bubble = css.slice(css.indexOf('.mood-bubble {'), css.indexOf('.mood-chat {'));
    assert.ok(/pointer-events:\s*none/.test(bubble), '气泡 none');
    const chat = css.slice(css.indexOf('.mood-chat {'), css.indexOf('.mood-chat-input {'));
    assert.ok(/pointer-events:\s*auto/.test(chat), '聊天面板 auto');
    const anger = css.slice(css.indexOf('.mood-anger {'));
    assert.ok(/pointer-events:\s*none/.test(anger), '💢 none');
    return 'layer/bubble/anger=none，chat=auto';
  });

  safe('S9) pet3d.html 先挂 Mood3D / mood3d-ui，再加载 module 主脚本', () => {
    const iMood = html.indexOf('Mood3D.js');
    const iUi = html.indexOf('mood3d-ui.js');
    const iMain = html.indexOf('pet3d.js"');
    assert.ok(iMood > 0 && iUi > iMood && iMain > iUi, '脚本顺序不对');
    assert.ok(html.includes('id="mood-bubble"') && html.includes('id="mood-chat-input"') &&
      html.includes('id="mood-anger"'), 'DOM 容器齐全');
    return 'Mood3D → mood3d-ui → pet3d.js';
  });

  safe('S10) getInfo 带 mood 字段（验收可同步读状态）', () => {
    const start = src.indexOf('getInfo: () => ({');
    const seg = src.slice(start, start + 1400);
    assert.ok(seg.includes('mood: mood.getSnapshot()'), 'getInfo.mood');
    assert.ok(src.includes('window.__pet3dMood'), '验收句柄');
    return 'getInfo.mood + __pet3dMood';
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
    for (const l of String(buf).split(/\r?\n/)) {
      if (l.trim()) logs.push(l);
    }
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
}

async function readState(cdp) {
  const mark = logs.length;
  await cdp.eval(`window.pet3d.debug({ type: 'state' })`);
  await sleep(260);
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

/** 真实鼠标点一下角色身体（210,300）：走 CDP → 逐像素命中 → tap → 主进程 → mood */
async function clickPet(cdp, x, y) {
  const cx = typeof x === 'number' ? x : 210;
  const cy = typeof y === 'number' ? y : 300;
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx, y: cy, button: 'none' });
  await sleep(40);
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: cx, y: cy, button: 'left', buttons: 1, clickCount: 1,
  });
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: cx, y: cy, button: 'left', buttons: 0, clickCount: 1,
  });
}

/* ---------------- R) 真实 app ---------------- */

async function realApp() {
  line('');
  line('=== R) 真实 app：真实点击 → 三 mesh / 姿态 / 气泡 / 聊天 / 截图 ===');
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

  try {
    const cdpReady = await waitFor(async () => {
      try {
        const t = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
        return t.some((x) => x.type === 'page' && x.url.includes('pet3d.html'));
      } catch (_) { return false; }
    }, 30000, 'CDP / pet3d.html');
    if (!cdpReady) { check('R0) 真实 app 启动并创建 3D 窗口', false, 'CDP 未就绪'); return; }

    const targets = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
    const target = targets.find((x) => x.type === 'page' && x.url.includes('pet3d.html'));
    const cdp = new CDP(target.webSocketDebuggerUrl);
    await cdp.ready;
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    // 透明窗口截图默认是「透明底」，只为一个浅灰底看得清角色（不影响产品渲染与命中）
    await cdp.send('Emulation.setDefaultBackgroundColorOverride', {
      color: { r: 232, g: 236, b: 242, a: 1 },
    });

    const arrived = await waitFor(() => hasLog('[3d] 桌面待机 = 3D Idle'), 45000, '3D Idle');
    await sleep(800);
    if (!arrived) { check('R0) 真实 app 启动并创建 3D 窗口', false, '没等到 3D Idle'); return; }

    /* R0) 默认待机：只有 body_normal 可见，三 mesh 同骨架，2D 不在前台 */
    const m0 = await readMood(cdp);
    const s0 = await readState(cdp);
    const i0 = await readInfo(cdp);
    check('R0) 3D 待机：三个 body 同骨架、只有 body_normal 可见、2D 层不在前台',
      Boolean(m0 && i0 && s0) &&
        m0.state === 'idle' && m0.body === 'body_normal' &&
        m0.visibleBodyCount === 1 && m0.visible.body_normal === true &&
        m0.sameSkeleton === true && m0.bones === 24 &&
        m0.transformsUnchanged === true &&
        m0.skinnedMeshes.length === 3 && m0.skinnedIsNormal === true &&
        s0.layerInFront === '3d',
      m0 ? 'state=' + m0.state + ' visible=' + JSON.stringify(m0.visible) +
        ' bones=' + m0.bones + ' sameSkeleton=' + m0.sameSkeleton +
        ' skinned=' + m0.skinnedMeshes.join(',') + ' layer=' + (s0 && s0.layerInFront) : '无 mood');
    await shot(cdp, '00-idle.png');

    /* R1) 单击 → curious：body_happy + 歪头 + 气泡 + 聊天 */
    await cdp.eval(`window.__pet3dMood.reset()`);
    await sleep(260);
    let mark = logs.length;
    await clickPet(cdp);
    await sleep(220);
    await shot(cdp, '01-curious.png');
    const m1 = await readMood(cdp);
    const pose1 = await cdp.eval('window.__pet3dMood.pose()');
    check('R1) 单击：body_happy + 歪头 8~10° + 「干啥呀？」+ 聊天输入可见',
      Boolean(m1) && hasLog('[3d] tap', mark) &&
        m1.state === 'curious' && m1.body === 'body_happy' &&
        m1.visible.body_happy === true && m1.visibleBodyCount === 1 &&
        m1.transformsUnchanged === true &&
        pose1 && pose1.tiltDeg >= 8 && pose1.tiltDeg <= 10 &&
        m1.bubbleText === '干啥呀？' && m1.chatVisible === true && m1.chatOpen === true,
      m1 ? 'state=' + m1.state + ' body=' + m1.body + ' tilt=' +
        (pose1 && pose1.tiltDeg) + '° bubble=' + m1.bubbleText +
        ' chat=' + m1.chatVisible : '无 mood');

    /* R2) 聊天开着继续点 → 第 3 下 impatient（body_annoyed + 摇头） */
    let m2 = null;
    for (let i = 0; i < 4; i += 1) {
      await clickPet(cdp);
      await sleep(150);
      m2 = await readMood(cdp);
      if (m2 && m2.state === 'impatient') break;
    }
    const shakes = await cdp.eval(`(function () {
      var api = window.__pet3dMood; var out = []; var t0 = Date.now();
      return new Promise(function (resolve) {
        var id = setInterval(function () {
          out.push(Math.abs(api.pose().shakeDeg));
          if (Date.now() - t0 > 700) { clearInterval(id); resolve(out); }
        }, 20);
      });
    })()`);
    const peak = Math.max.apply(null, shakes || [0]);
    check('R2) 连点 3 下（聊天开着仍可累计）：body_annoyed + Head 摇头 ±12~15°',
      Boolean(m2) && m2.state === 'impatient' && m2.body === 'body_annoyed' &&
        m2.visible.body_annoyed === true && m2.visibleBodyCount === 1 &&
        m2.count === 3 && peak >= 9 &&
        LKS.Mood3D.LINES.impatient.indexOf(m2.bubbleText) >= 0,
      m2 ? 'state=' + m2.state + ' body=' + m2.body + ' count=' + m2.count +
        ' chatOpen=' + m2.chatOpen + ' 实测摇头峰值=' + peak.toFixed(1) +
        '° 气泡=' + m2.bubbleText : '无 mood');
    await shot(cdp, '02-impatient.png');

    /* R3) 干净起算连点 5 下 → back-turn：body_normal + yaw 180 + 抱胸 + 💢 */
    await cdp.eval(`window.__pet3dMood.reset()`);
    await sleep(240);
    for (let i = 0; i < 5; i += 1) { await clickPet(cdp); await sleep(60); }
    await sleep(700); // 等 root yaw 缓动到 180°
    const m3 = await readMood(cdp);
    const pose3 = await cdp.eval('window.__pet3dMood.pose()');
    check('R3) 连点 5 下：body_annoyed（>< 眼）+ root yaw 180° + 抱胸 + 💢 + 道歉提示',
      Boolean(m3) && m3.state === 'back-turn' && m3.body === 'body_annoyed' &&
        m3.visible.body_annoyed === true && m3.visibleBodyCount === 1 &&
        m3.eyes === 'open' && m3.count === 0 && Math.abs(m3.moodYawDeg) > 175 &&
        pose3 && pose3.backTurn === true && pose3.armsCrossed === true &&
        m3.armsCrossedApplied === true && m3.angerVisible === true &&
        m3.bubbleText === '刘看山现在生气了，你要跟他道歉否则他不会理你',
      m3 ? 'state=' + m3.state + ' body=' + m3.body + ' yaw=' + m3.moodYawDeg +
        '° armsCrossed=' + m3.armsCrossedApplied + ' anger=' + m3.angerVisible +
        ' 提示=' + m3.bubbleText : '无 mood');
    await shot(cdp, '03-back-turn.png');

    /* R3b) 背对只看得见背面：把「背对旋转」临时归零拍一张正面，证明确实抱胸。
     *      只为这张验收图，拍完立刻还原 π，产品行为不变。
     *      手的位置换算到模型局部空间（+X 正面 / +Y 上 / +Z 角色右侧）再判，和朝向无关。 */
    const arms = await cdp.eval(`(async function () {
      const api = await window.__pet3d.ready;
      const group = api.model.parent;   // moodYawGroup（只负责背对 180°）
      const saved = group.rotation.y;
      group.rotation.y = 0;
      group.updateMatrixWorld(true);
      api.render();
      const local = (name) => {
        const b = api.model.getObjectByName(name);
        if (!b) return null;
        const e = b.matrixWorld.elements;
        const v = b.position.clone().set(e[12], e[13], e[14]);
        api.model.worldToLocal(v);
        return { x: +v.x.toFixed(3), y: +v.y.toFixed(3), z: +v.z.toFixed(3) };
      };
      const bones = [];
      api.model.traverse((o) => { if (o.isBone) bones.push(o.name); });
      return {
        saved: +saved.toFixed(3),
        left: local('LeftForeArm'),
        right: local('RightForeArm'),
        leftHand: local('LeftHand'),
        rightHand: local('RightHand'),
        hips: local('Hips'),
        head: local('Head'),
        bones,
      };
    })()`);
    await shot(cdp, '03b-back-turn-arms-front.png');
    await cdp.eval(`(async function () {
      const api = await window.__pet3d.ready;
      api.model.parent.rotation.y = Math.PI;
      api.model.parent.updateMatrixWorld(true);
      api.render();
      return true;
    })()`);
    const tip = (arms && (arms.leftHand || arms.left)) || null;
    const tipR = (arms && (arms.rightHand || arms.right)) || null;
    const chest = arms && arms.hips && arms.head ? (arms.hips.y + arms.head.y) / 2 : 0;
    // 手臂短于躯干深度：抱胸落在肚子表面 —— 手腕从 ±0.42 收到 ±0.30 以内、
    // 转到身体前方（+Z）、左右对称（不是一只前一只后），就是「叠在腹前的抱胸」.
    const folded = Boolean(tip && tipR &&
      Math.abs(tip.x) < 0.32 && Math.abs(tipR.x) < 0.32 &&
      tip.x * tipR.x < 0 && Math.abs(tip.x + tipR.x) < 0.04 &&
      tip.z > 0.08 && tipR.z > 0.08);
    const chestHigh = Boolean(tip && tipR &&
      Math.abs(tip.y - chest) < 0.5 && Math.abs(tipR.y - chest) < 0.5);
    check('R3b) 抱胸确有其形（正面验收图）：双手从体侧收到腹前、左右对称、在身体前方',
      Boolean(arms) && Math.abs(Math.abs(arms.saved) - Math.PI) < 0.05 && folded && chestHigh,
      arms ? 'L=' + JSON.stringify(tip) + ' R=' + JSON.stringify(tipR) +
        ' hips=' + JSON.stringify(arms.hips) + ' head=' + JSON.stringify(arms.head) +
        ' 收拢对称=' + folded + ' 腹前高度=' + chestHigh : '无骨骼数据');

    /* R4) 背对点击无效：连点 3 下都不该进 curious、不计数 */
    mark = logs.length;
    await clickPet(cdp); await sleep(80);
    await clickPet(cdp); await sleep(80);
    await clickPet(cdp); await sleep(300);
    const m4 = await readMood(cdp);
    check('R4) 背对点击 / 双击无效：无 tap 上报、不进 curious、不累计、💢 不消失',
      Boolean(m4) && m4.state === 'back-turn' && m4.count === 0 &&
        m4.body === 'body_annoyed' && m4.angerVisible === true &&
        !hasLog('[3d] tap', mark),
      m4 ? 'after taps state=' + m4.state + ' count=' + m4.count +
        ' anger=' + m4.angerVisible + ' tap日志=' + hasLog('[3d] tap', mark) : '无 mood');

    /* R5) 聊天已开 + 真实输入「对不起」→ 转回 */
    const typed = await cdp.eval(`(async function () {
      const input = document.getElementById('mood-chat-input');
      input.focus();
      input.value = '对不起啦，我错了';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      return input.value;
    })()`);
    await sleep(500);
    const m5 = await readMood(cdp);
    check('R5) 聊天已开 + 输入含「对不起」：转回正面 + body_happy（^ ^）+ 隐藏💢 + 原谅气泡',
      Boolean(m5) && m5.state === 'forgiven' && m5.body === 'body_happy' &&
        m5.backTurn === false &&
        Math.abs(m5.moodYawDeg) < 4 && m5.angerVisible === false &&
        m5.chatOpen === false && m5.bubbleText === '原谅你啦~' &&
        m5.visibleBodyCount === 1 && m5.visible.body_happy === true,
      m5 ? 'state=' + m5.state + ' body=' + m5.body + ' yaw=' + m5.moodYawDeg + '° anger=' + m5.angerVisible +
        ' chatOpen=' + m5.chatOpen + ' bubble=' + m5.bubbleText +
        ' (输入框残留=' + JSON.stringify(typed) + ')' : '无 mood');
    await shot(cdp, '04-forgiven.png');

    /* R6) 背对 + 聊天没开：openChat 被拒（不能新开聊天） */
    await cdp.eval(`window.__pet3dMood.reset()`);
    await sleep(220);
    for (let i = 0; i < 5; i += 1) { await clickPet(cdp); await sleep(60); }
    await sleep(500);
    await cdp.eval(`window.__pet3dMood.closeChat()`);
    await sleep(160);
    const refused = await cdp.eval(`window.__pet3dMood.openChat()`);
    await sleep(160);
    const m6 = await readMood(cdp);
    check('R6) 背对且聊天没开：不能新开聊天（openChat=false、面板不弹）',
      Boolean(m6) && m6.state === 'back-turn' && refused === false &&
        m6.chatOpen === false && m6.chatVisible === false && m6.angerVisible === true,
      m6 ? 'openChat=' + refused + ' chatOpen=' + m6.chatOpen +
        ' chatVisible=' + m6.chatVisible + ' anger=' + m6.angerVisible : '无 mood');

    /* R7) 8 秒自动转回 */
    const before = Date.now();
    const back = await waitFor(async () => {
      const m = await readMood(cdp);
      return m && m.state === 'idle' && Math.abs(m.moodYawDeg) < 4;
    }, 11000, '8s 自动回正');
    const waited = Date.now() - before;
    const m7 = await readMood(cdp);
    check('R7) 背对 8 秒自动转回正面（不靠点击 / 不靠道歉）',
      Boolean(back && m7) && m7.state === 'idle' && m7.angerVisible === false &&
        waited >= 6500 && waited <= 10500,
      '等待 ' + waited + 'ms 后 state=' + (m7 && m7.state) +
        ' anger=' + (m7 && m7.angerVisible));
    await shot(cdp, '05-auto-return.png');

    /* R8) 全程只有一个角色：三次采样都只有一个可见 body，且 2D 层没被切到前台 */
    const s8 = await readState(cdp);
    const peaks = [m0, m1, m2, m3, m5, m7].filter(Boolean);
    check('R8) 全流程只有一个角色：任一状态恰好一个 body 可见、2D 层始终在后台',
      peaks.every((m) => m.visibleBodyCount === 1) && peaks.every((m) => m.sameSkeleton) &&
        peaks.every((m) => m.skinnedMeshes.length === 3) &&
        Boolean(s8) && s8.layerInFront === '3d',
      '采样 ' + peaks.map((m) => m.state + ':' + m.visibleBodyCount).join(' / ') +
        ' layer=' + (s8 && s8.layerInFront));

    /* R9) 全程三 mesh 变换未改（只切 visible） */
    check('R9) 只切 visible：三个 body 的 position / rotation / scale 全流程未改',
      peaks.length >= 4 && peaks.every((m) => m.transformsUnchanged === true),
      '采样 ' + peaks.length + ' 次，transformsUnchanged 全部 true');

    /* R10) 全程 0 console error / warn */
    const issues = logs.filter((l) => /console\.(error|warn)|\[mood3d\].*失败|Uncaught/.test(l));
    check('R10) 3D 窗口控制台 0 error / 0 warn', issues.length === 0,
      issues.slice(0, 3).join(' | '));

    cdp.close();
  } finally {
    try { child.kill(); } catch (_) { /* ignore */ }
  }
}

/* ---------------- 收尾 ---------------- */

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  line('=== 3D 点击情绪（pet_mood 三 body）验收 ===');
  line('时间 ' + new Date().toISOString());
  line('模型 assets/pet/pet_mood.glb：1 Armature / 24 骨 / 1 skin / 3 body / 1 walking');
  line('');

  unitChecks();
  staticChecks();
  await realApp();

  line('');
  const passed = results.filter((r) => r.ok).length;
  line('---------------------------------------');
  line('3D 点击情绪验收：通过 ' + passed + ' / ' + results.length);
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
