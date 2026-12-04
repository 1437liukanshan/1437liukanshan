/* chat3d-e2e —— 3D 模式右键「聊天」不切 2D 验收
 *
 * 本轮唯一改动：所有聊天入口统一走 requestChat()；3D 分支不再借 2D 临时层，
 * 直接给 pet3dWindow 发 { type: 'open-chat' }，在 3D 窗口内开面板。
 * 冻结项（模型 / 门 / 入场退场 / 跳跃转场 / 拖拽边界 / 点击 Q 弹）由回归套件守住。
 *
 * 三层，一条命令跑完：
 *   U) 纯 Node 假时钟 + DOM stub：moodUI.openChat() / mood.openChat() 语义、背对拒绝、
 *      8s 自动回 /「对不起」道歉不变、聊天开着仍可计数、幂等
 *   S) 源码静态断言：3D 分支只发 open-chat、4 个入口全部统一、2D 分支原路径不变、
 *      open-chat 命令处理不改 body/Head/计数、CSS 与头部锚点定位、冻结项常量未动
 *   R) 真实 3D app（LKS_E2E=1）+ CDP：8 项验收逐条实机取证 + 截图
 *   D) 真实 2D app（--no-character3d）：pet:open-chat 仍走原来的 chat-request
 *
 * 用法：node scripts/chat3d-e2e.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PORT = 9432;
const PORT_2D = 9433;
const PROFILE = path.join(os.tmpdir(), 'lks-chat3d-' + Date.now());
const PROFILE_2D = path.join(os.tmpdir(), 'lks-chat3d-2d-' + Date.now());
const OUT_DIR = path.join(ROOT, 'docs', 'acceptance', 'chat3d');
const LOG_PATH = path.join(OUT_DIR, 'run.log');
const MAIN_JS = path.join(ROOT, 'main.js');
const PET3D_JS = path.join(ROOT, 'src', 'renderer', 'pet3d', 'pet3d.js');
const PET3D_CSS = path.join(ROOT, 'src', 'renderer', 'pet3d', 'pet3d.css');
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
function countLog(needle, since = 0) {
  return logs.slice(since).filter((l) => l.includes(needle)).length;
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
const NEAR = (v, target, tol) => typeof v === 'number' && Math.abs(v - target) <= tol;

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
  els['mood-chat'].rect = { left: 96, top: 96, right: 324, bottom: 134, width: 228, height: 38 };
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

/** 模拟 pet3d.js 的接线：onChatOpen → moodUI.openChat() */
function fresh() {
  const clock = makeClock();
  const { doc, els } = makeDom();
  const seen = {
    chatOpens: [], states: [], counts: 0, tapAccepted: 0, rejects: [], bubbles: [], forgives: [],
  };
  let mood;
  const ui = LKS.createMoodUI(doc, {
    onSubmit: (text) => mood.submitChat(text),
    onTyping: (on) => mood.setTyping(on),
  });
  mood = new LKS.Mood3D({
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    random: () => 0,
    hooks: {
      onState(prev, next) { seen.states.push(next); },
      onReset() { ui.setBubble(''); ui.setAnger(false); },
      onBubble(text) { seen.bubbles.push(text); ui.setBubble(text); },
      onChatOpen() { seen.chatOpens.push('open'); ui.openChat(); },
      onChatClose() { seen.chatOpens.push('close'); ui.hideChat(); },
      onAnger(on) { ui.setAnger(on); },
      onForgive(text) { seen.forgives.push(text); ui.setAnger(false); ui.setBubble(text); },
      onRejected(reason) { seen.rejects.push(reason); },
      onCount() { seen.counts += 1; },
      onTapAccepted() { seen.tapAccepted += 1; },
    },
  });
  return { mood, ui, clock, els, seen };
}

function unitChecks() {
  line('=== U) Mood3D / mood3d-ui 逻辑（假时钟 + DOM stub） ===');

  safe('U1) moodUI.openChat() 只显示聊天面板：不碰气泡 / 💢 / 输入值 / 焦点', () => {
    const { ui, els } = fresh();
    ui.setBubble('别戳啦！');
    ui.setAnger(true);
    els['mood-chat-input'].value = '草稿';
    assert.strictEqual(ui.isChatVisible(), false);
    ui.openChat();
    assert.strictEqual(ui.isChatVisible(), true, '面板已显示');
    assert.strictEqual(ui.getBubbleText(), '别戳啦！', '气泡没被清');
    assert.strictEqual(ui.isAngerVisible(), true, '💢 没被清');
    assert.strictEqual(els['mood-chat-input'].value, '草稿', '输入值没被清');
    assert.strictEqual(els['mood-chat-input'].hidden, true, '没改焦点相关属性');
    return 'isChatVisible=true，bubble/anger/input.value 全部原样';
  });

  safe('U2) idle 下 mood.openChat()：chatOpen=true，但 state / body / count / Head 姿态全不动', () => {
    const h = fresh();
    const before = h.mood.getSnapshot();
    const beforePose = h.mood.poseAt();
    const ok = h.mood.openChat();
    const after = h.mood.getSnapshot();
    const afterPose = h.mood.poseAt();
    assert.strictEqual(ok, true);
    assert.strictEqual(after.chatOpen, true, '聊天状态已开');
    assert.strictEqual(after.state, before.state, 'state 不变（仍 idle）');
    assert.strictEqual(after.body, before.body, 'body 不变（仍 body_normal）');
    assert.strictEqual(after.count, before.count, '计数不变（0）');
    assert.deepStrictEqual(afterPose, beforePose, 'Head 姿态不变（tilt/shake 全 0）');
    assert.strictEqual(h.seen.counts, 0, '没触发 onCount');
    assert.strictEqual(h.seen.tapAccepted, 0, '没触发点击 Q 弹');
    assert.strictEqual(h.seen.rejects.length, 0, '没被拒绝');
    assert.strictEqual(h.ui.isChatVisible(), true, 'hook 打开了面板');
    assert.strictEqual(h.seen.chatOpens.filter((x) => x === 'open').length, 1);
    return 'chatOpen=true / state=idle / body=body_normal / count=0 / pose(0,0)';
  });

  safe('U3) 背对且聊天没开：mood.openChat() 返回 false，面板不弹、状态不动', () => {
    const h = fresh();
    for (let i = 0; i < 5; i += 1) h.mood.tap(); // 第 5 下进 back-turn，第 1 下会开聊天
    assert.strictEqual(h.mood.getSnapshot().state, 'back-turn');
    h.mood.closeChat();
    assert.strictEqual(h.mood.getSnapshot().chatOpen, false);
    assert.strictEqual(h.ui.isChatVisible(), false);
    const opens = h.seen.chatOpens.filter((x) => x === 'open').length;
    const ok = h.mood.openChat();
    assert.strictEqual(ok, false, 'openChat 被拒');
    assert.strictEqual(h.mood.getSnapshot().chatOpen, false, 'chatOpen 仍 false');
    assert.strictEqual(h.ui.isChatVisible(), false, '面板没弹');
    assert.strictEqual(h.seen.chatOpens.filter((x) => x === 'open').length, opens, '没重复弹面板');
    assert.ok(h.seen.rejects.includes('back-turn-no-new-chat'), '收到拒绝原因');
    assert.strictEqual(h.mood.getSnapshot().state, 'back-turn', '背对没被打断');
    return 'openChat=false / chatOpen=false / 面板未弹 / 仍 back-turn';
  });

  safe('U4) 8 秒自动转回 +「对不起」道歉逻辑不变（假时钟）', () => {
    // 8a：背对且聊天没开 → 严格 8s 自动回 idle
    const h1 = fresh();
    for (let i = 0; i < 5; i += 1) h1.mood.tap();
    h1.mood.closeChat();
    h1.clock.advance(7999);
    assert.strictEqual(h1.mood.getSnapshot().state, 'back-turn', '7.999s 仍背对');
    h1.clock.advance(1);
    assert.strictEqual(h1.mood.getSnapshot().state, 'idle', '8s 自动转回');
    assert.strictEqual(h1.mood.getSnapshot().count, 0, '计数清零');
    // 8b：聊天已开 + 背对 + 输入含「对不起」→ forgive
    const h2 = fresh();
    h2.mood.tap(); // 第 1 下：curious + 开聊天
    assert.strictEqual(h2.mood.getSnapshot().chatOpen, true);
    for (let i = 0; i < 4; i += 1) h2.mood.tap(); // 共 5 下 → back-turn，聊天保持开
    assert.strictEqual(h2.mood.getSnapshot().state, 'back-turn');
    assert.strictEqual(h2.mood.getSnapshot().chatOpen, true, '背对时聊天仍开');
    assert.strictEqual(h2.mood.submitChat('你好呀').forgiven, false, '别的输入不原谅');
    assert.strictEqual(h2.mood.submitChat('对不起啦，我错了').forgiven, true, '含「对不起」原谅');
    assert.strictEqual(h2.mood.getSnapshot().state, 'forgiven', '转回正面但先进 forgiven（body_happy ^ ^）');
    assert.strictEqual(h2.mood.getSnapshot().body, 'body_happy');
    assert.strictEqual(h2.mood.getSnapshot().chatOpen, false, '聊天关闭');
    assert.ok(h2.seen.forgives.includes('原谅你啦~'), '原谅气泡');
    return '8s=8000ms 自动回；道歉 forgive → forgiven(body_happy) +「原谅你啦~」';
  });

  safe('U5) 聊天已开时戳角色仍能计数（curious + count=1），面板保持打开', () => {
    const h = fresh();
    h.mood.openChat();
    const r = h.mood.tap();
    assert.strictEqual(r.handled, true);
    assert.strictEqual(h.mood.getSnapshot().state, 'curious');
    assert.strictEqual(h.mood.getSnapshot().count, 1);
    assert.strictEqual(h.mood.getSnapshot().body, 'body_happy');
    assert.strictEqual(h.mood.getSnapshot().chatOpen, true, '聊天没被关');
    assert.strictEqual(h.ui.isChatVisible(), true, '面板仍可见');
    assert.ok(h.seen.bubbles.includes('干啥呀？'), '好奇气泡');
    return 'state=curious count=1 body=body_happy chatVisible=true';
  });

  safe('U6) openChat 幂等：重复调用只弹一次面板，不重复计数', () => {
    const h = fresh();
    assert.strictEqual(h.mood.openChat(), true);
    assert.strictEqual(h.mood.openChat(), true);
    assert.strictEqual(h.mood.openChat(), true);
    assert.strictEqual(h.seen.chatOpens.filter((x) => x === 'open').length, 1, 'onChatOpen 只 1 次');
    assert.strictEqual(h.mood.getSnapshot().count, 0);
    assert.strictEqual(h.ui.isChatVisible(), true);
    return '3 次调用 → 1 次 onChatOpen，count=0';
  });
}

/* ---------------- S) 源码静态断言 ---------------- */

function staticChecks() {
  line('');
  line('=== S) 源码静态断言 ===');
  const main = fs.readFileSync(MAIN_JS, 'utf8');
  const pet3d = fs.readFileSync(PET3D_JS, 'utf8');
  const css = fs.readFileSync(PET3D_CSS, 'utf8');
  const mood = fs.readFileSync(MOOD_JS, 'utf8');
  const ui = fs.readFileSync(UI_JS, 'utf8');

  const reqChat = main.slice(main.indexOf('async function requestChat(options)'),
    main.indexOf('/* ---------------- IPC ----------------'));
  const req3d = reqChat.slice(
    reqChat.indexOf("if (CHARACTER3D && pet3dAvailable && layerInFront === '3d')"),
    reqChat.indexOf('sendToRenderer({ type:'));

  safe('S1) 3D 分支只发 open-chat：不调 play2dInterlude / 不 handoff / 不发 chat-request / 不隐藏 3D', () => {
    assert.ok(reqChat.includes("layerInFront === '3d'"), '仍是 3D 层判定');
    assert.ok(req3d.includes("sendPet3dCommand({ type: 'open-chat' })"), '直发 open-chat');
    assert.ok(req3d.includes('pushPet3dViewport()'), '先同步头部锚点视口');
    assert.ok(!req3d.includes('play2dInterlude'), '3D 聊天分支不再调 play2dInterlude');
    assert.ok(!req3d.includes('handoff3dTo2d'), '不 handoff3dTo2d');
    assert.ok(!req3d.includes('chat-request'), '3D 分支不发 chat-request');
    assert.ok(!req3d.includes('win.hide') && !req3d.includes('pet3dWindow.hide'), '不隐藏 3D');
    assert.ok(!req3d.includes('win.show') && !req3d.includes('showInactive'), '不显示 2D');
    return 'sendPet3dCommand({type:open-chat}) + pushPet3dViewport，无任何 2D 层动作';
  });

  safe('S2) 4 个聊天入口全部统一走 requestChat()；2D 分支仍是原来的 chat-request', () => {
    assert.ok(main.includes("{ label: '聊天', click: g('聊天', requestChat) }"),
      '右键菜单「聊天」→ requestChat');
    const ipc = main.slice(main.indexOf("ipcMain.on('pet:open-chat'"),
      main.indexOf("ipcMain.on('pet:enter-world'"));
    assert.ok(ipc.includes('requestChat();'), 'pet:open-chat IPC → requestChat()');
    assert.ok(!ipc.includes('sendToRenderer'), 'IPC 不再自己直接 sendToRenderer');
    const dbg = main.slice(main.indexOf("case 'chat':"), main.indexOf("case 'exit':"));
    assert.ok(dbg.includes('requestChat();'), 'pet3d:debug chat → requestChat()');
    assert.ok(reqChat.includes("sendToRenderer({ type: 'chat-request', fromTap: Boolean(opts.fromTap) })"),
      '2D 分支原路径不变');
    assert.ok(main.includes('async function requestChat(options)'), '统一入口存在');
    return '菜单 / pet:open-chat / debug chat / 2D 分支全部汇聚 requestChat()';
  });

  safe('S3) 全仓不再有「3D 分支借 play2dInterlude 开聊天」', () => {
    assert.ok(!main.includes('play2dInterlude(null'), '没有 play2dInterlude(null, {chat-request})');
    assert.ok(!main.includes("waitForChatClose: true"), '不再为聊天等待 2D 层关闭');
    // 剩下的 play2dInterlude 调用都是动作 / 待机小表演，不是聊天
    const calls = [...main.matchAll(/play2dInterlude\(/g)].map((m) => m.index);
    calls.forEach((pos) => {
      const seg = main.slice(Math.max(0, pos - 90), pos + 90);
      assert.ok(!seg.includes('chat-request'), '动作调用里没混聊天');
    });
    return 'play2dInterlude 调用 ' + calls.length + ' 处，均为动作 / 待机';
  });

  safe('S4) pet3d.js 处理 open-chat：只开面板，不改 body / Head / 计数，不加入 LEAVE_IDLE', () => {
    const seg = pet3d.slice(pet3d.indexOf("payload.type === 'open-chat'"),
      pet3d.indexOf("payload.type === 'tap'"));
    assert.ok(seg.includes('mood.openChat()'), '走状态机入口（背对拒绝 / 幂等 / 8s 不变）');
    assert.ok(seg.includes('moodUI.openChat()'), '调 moodUI.openChat() 显示面板');
    assert.ok(!seg.includes('mood.tap('), '不触发点击计数');
    assert.ok(!seg.includes('setMoodBody') && !seg.includes('_setState') &&
      !seg.includes('poseAt(') && !seg.includes('mood.interrupt('), '不改 body / Head 姿态 / 情绪');
    assert.ok(!seg.includes('yawGroup') && !seg.includes('scale'), '不动 transform');
    const leave = pet3d.slice(pet3d.indexOf('const LEAVE_IDLE = new Set('),
      pet3d.indexOf('window.pet3d.onCommand'));
    assert.ok(!leave.includes("'open-chat'"), 'open-chat 不在 LEAVE_IDLE（不打断情绪）');
    return 'mood.openChat() → onChatOpen hook → moodUI.openChat()；不动 body/Head/count';
  });

  safe('S5) moodUI.openChat() 已暴露；onChatOpen hook 与头部锚点定位接线不变', () => {
    assert.ok(ui.includes('function openChat()'), 'mood3d-ui 有 openChat');
    assert.ok(ui.includes('setBubble, setAnger, showChat, openChat, hideChat'), 'openChat 已导出');
    assert.ok(ui.includes('function showChat()'), 'showChat 保留兼容旧脚本');
    assert.ok(pet3d.includes('onChatOpen() { moodUI.openChat(); layoutMoodUI(true); }'),
      'hook 打开面板并立刻按头部锚点摆位');
    assert.ok(pet3d.includes('moodUI.placeChat(left, top)') && pet3d.includes('headBox()'),
      '聊天框仍按头部锚点定位');
    return 'openChat 导出 + hook 接线 + placeChat/headBox 不变';
  });

  safe('S6) 聊天输入框可点、气泡不挡点击；8s / 道歉 / 冻结项常量全部未动', () => {
    const chatCss = css.slice(css.indexOf('.mood-chat {'), css.indexOf('.mood-chat-input'));
    assert.ok(chatCss.includes('pointer-events: auto'), '聊天面板可接收输入');
    const bubbleCss = css.slice(css.indexOf('.mood-bubble {'), css.indexOf('.mood-bubble::after'));
    assert.ok(bubbleCss.includes('pointer-events: none'), '气泡不挡点击');
    assert.ok(mood.includes('backTurnMs: 8000'), '8s 常量未改');
    assert.ok(mood.includes("apology: '对不起'") && mood.includes("forgive: '原谅你啦~'"),
      '道歉常量未改');
    assert.ok(mood.includes('submitChat(text)') && mood.includes('_onAutoTimeout()'),
      '道歉 / 自动转回逻辑未删');
    assert.ok(pet3d.includes('const CROUCH_MS = 200;') &&
      pet3d.includes('const AIR_MS = 500;') && pet3d.includes('const JUMP_HEIGHT_PX = 25;'),
      '跳跃时序未改');
    assert.ok(main.includes('const JUMP_MS = 740;') && main.includes('const LAND_HOLD_MS = 80;'),
      '主进程跳跃编排未改');
    assert.ok(pet3d.includes("modelUrl: 'assets/pet/pet_mood.glb'"), '模型资产未改');
    assert.ok(main.includes('const IDLE3D_HYST_PX = 40;'), '拖拽边界常量未改');
    return 'CSS + 8s/道歉 + 跳跃/模型/拖拽边界常量全部原样';
  });

  safe('S7) 验收读数接线：debug state 暴露 win2dVisible / interludeBusy', () => {
    assert.ok(main.includes('win2dVisible: Boolean(win && !win.isDestroyed() && win.isVisible())'),
      '2D 窗口可见性读数');
    assert.ok(main.includes('interludeBusy: Boolean(interludeBusy)'), '2D 临时层忙碌读数');
    return '可实机证明「不显示 2D / 没启动 interlude」';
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
  await sleep(240);
  const raw = logs.slice(mark).find((l) => l.includes('[e2e] state '));
  try { return JSON.parse(raw.slice(raw.indexOf('{'))); } catch (_) { return null; }
}
const readMood = (cdp) => cdp.eval('window.__pet3dMood ? window.__pet3dMood.info() : null');
const readInfo = (cdp) => cdp.eval('window.__pet3d.ready.then(function (a) { return a.getInfo(); })');
const apiCall = (cdp, body) =>
  cdp.eval('window.__pet3d.ready.then(function (a) { ' + body + ' })');
const debugChat = (cdp) => cdp.eval(`window.pet3d.debug({ type: 'chat' })`);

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
  line('=== R) 真实 3D app：右键「聊天」8 项验收 ===');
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

  let cdp3d = null;
  let cdp2d = null;
  try {
    const ready = await waitFor(async () => {
      try {
        const t = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
        return t.some((x) => x.url.includes('pet3d.html')) && t.some((x) => x.url.includes('index.html'));
      } catch (_) { return false; }
    }, 40000, 'CDP targets');
    if (!ready) { check('R0) 真实 3D app 启动', false, 'CDP 未就绪'); return; }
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
    if (!arrived) { check('R0) 真实 3D app 启动', false, '没等到 3D Idle'); return; }

    // 2D 页面装一个 chat-request 计数器：3D 聊天绝不能给 2D 发 chat-request
    await cdp2d.eval(`(function () {
      window.__chatReqCount = 0;
      window.pet.onState(function (p) {
        if (p && p.type === 'chat-request') window.__chatReqCount += 1;
      });
      return true;
    })()`);

    const s0 = await readState(cdp3d);
    const m0 = await readMood(cdp3d);
    const info0 = await readInfo(cdp3d);
    check('R0) 3D 待机：layer=3d、3D 窗口可见、2D 窗口隐藏、只有一只角色、聊天未开',
      Boolean(s0) && s0.layerInFront === '3d' && s0.visible === true &&
        s0.win2dVisible === false && s0.interludeBusy === false &&
        Boolean(m0) && m0.visibleBodyCount === 1 && m0.skinnedMeshes.length === 3 &&
        m0.chatVisible === false && m0.state === 'idle' && info0.mode === 'idle',
      'layer=' + (s0 && s0.layerInFront) + ' 3dVisible=' + (s0 && s0.visible) +
        ' win2dVisible=' + (s0 && s0.win2dVisible) + ' interludeBusy=' +
        (s0 && s0.interludeBusy) + ' bodies=' + (m0 && m0.visibleBodyCount) +
        ' chatVisible=' + (m0 && m0.chatVisible));
    const bounds0 = s0 && s0.bounds;

    /* ---- 验收 1/2：3D 待机右键「聊天」→ 3D 聊天面板打开（不切 2D） ---- */
    const markChat = logs.length;
    await debugChat(cdp3d); // 验收通道 = 与右键菜单「聊天」同一个 requestChat()
    const sent = await waitFor(() => hasLog('[3d] chat -> pet3d:command open-chat', markChat),
      6000, 'open-chat 命令');
    await sleep(320);
    const m1 = await readMood(cdp3d);
    await shot(cdp3d, '01-chat-open-3d.png');
    check('R1) 验收1/2：右键「聊天」→ 3D 窗口聊天面板打开（chatVisible/chatOpen=true，不改 body/Head/计数）',
      sent && Boolean(m1) && m1.chatVisible === true && m1.chatOpen === true &&
        m1.state === 'idle' && m1.count === 0 && m1.body === 'body_normal' &&
        m1.pose.tiltDeg === 0 && m1.pose.shakeDeg === 0 &&
        m1.visible.body_normal === true && m1.visibleBodyCount === 1 &&
        m1.spring.on === false,
      'open-chat日志=' + sent + ' chatVisible=' + (m1 && m1.chatVisible) +
        ' chatOpen=' + (m1 && m1.chatOpen) + ' state=' + (m1 && m1.state) +
        ' count=' + (m1 && m1.count) + ' body=' + (m1 && m1.body) +
        ' pose=' + JSON.stringify(m1 && m1.pose));

    /* ---- 验收 3/4：角色仍是 3D；没有 2D 窗口 / 第二只角色 ---- */
    const s1 = await readState(cdp3d);
    const chatReq1 = await cdp2d.eval('window.__chatReqCount');
    const mood2d1 = await cdp2d.eval(
      'window.LKS && window.LKS.app && window.LKS.app.__mood ? ' +
        'window.LKS.app.__mood.getSnapshot() : null');
    const noHandoff = !hasLog('已交棒 2D', markChat) && !hasLog('2D 临时层结束', markChat) &&
      !hasLog('2D → 3D 交棒完成', markChat);
    check('R2) 验收3/4：仍是 3D、不隐藏 3D、不显示 2D、没有第二只角色（无 handoff / 无 interlude）',
      Boolean(s1) && s1.layerInFront === '3d' && s1.visible === true &&
        s1.win2dVisible === false && s1.interludeBusy === false && noHandoff &&
        chatReq1 === 0 && Boolean(m1) && m1.visibleBodyCount === 1 &&
        m1.skinnedMeshes.length === 3 && m1.sameSkeleton === true &&
        bounds0 && s1.bounds && bounds0.x === s1.bounds.x && bounds0.y === s1.bounds.y &&
        (!mood2d1 || mood2d1.chatOpen === false),
      'layer=' + (s1 && s1.layerInFront) + ' 3dVisible=' + (s1 && s1.visible) +
        ' win2dVisible=' + (s1 && s1.win2dVisible) + ' interludeBusy=' +
        (s1 && s1.interludeBusy) + ' noHandoff=' + noHandoff +
        ' 2d chatReq=' + chatReq1 + ' 2dChatOpen=' + (mood2d1 && mood2d1.chatOpen) +
        ' bodies=' + (m1 && m1.visibleBodyCount) + ' bounds=' +
        JSON.stringify(bounds0) + '→' + JSON.stringify(s1 && s1.bounds));

    /* ---- 验收 6（前半）：聊天面板按头部锚点定位、输入框可点 ---- */
    const domChat = await cdp3d.eval(`(function () {
      var c = document.getElementById('mood-chat');
      var i = document.getElementById('mood-chat-input');
      var rc = c.getBoundingClientRect(), ri = i.getBoundingClientRect();
      return { hidden: c.hidden, pe: getComputedStyle(c).pointerEvents,
        cx: ri.left + ri.width / 2, cy: ri.top + ri.height / 2,
        inputPe: getComputedStyle(i).pointerEvents, w: rc.width, h: rc.height,
        bubblePe: getComputedStyle(document.getElementById('mood-bubble')).pointerEvents };
    })()`);
    const hit = await cdp3d.eval(
      'window.__pet3dMood.ui.hitChat(' + domChat.cx + ',' + domChat.cy + ')');
    const mAnchor = await readMood(cdp3d);
    const cr = mAnchor && mAnchor.rects && mAnchor.rects.chat;
    const hb = mAnchor && mAnchor.headBox;
    const band = mAnchor && mAnchor.visibleBand;
    const anchored = Boolean(cr && hb && band) &&
      cr.top >= band.top - 1 && cr.bottom <= band.bottom + 1 &&
      Math.abs((cr.left + cr.right) / 2 - hb.x) <= 40;
    // 真实点击输入框：应拿到焦点，且不触发角色 tap（count 不变）
    const countBefore = mAnchor && mAnchor.count;
    await clickPet(cdp3d, domChat.cx, domChat.cy);
    await sleep(160);
    const active = await cdp3d.eval('document.activeElement ? document.activeElement.id : ""');
    const mAfterClick = await readMood(cdp3d);
    await shot(cdp3d, '02-chat-input-clickable.png');
    check('R3) 验收6：聊天输入框可点（真实点击拿到焦点）、按头部锚点定位、点输入框不算戳角色',
      domChat.hidden === false && domChat.pe === 'auto' && domChat.inputPe !== 'none' &&
        domChat.bubblePe === 'none' && hit === true && anchored &&
        active === 'mood-chat-input' && mAfterClick.count === countBefore &&
        mAfterClick.chatVisible === true && mAfterClick.chatOpen === true,
      'focus=' + active + ' hitChat=' + hit + ' pe=' + domChat.pe +
        ' bubblePe=' + domChat.bubblePe + ' 锚点chatX=' +
        (cr ? Math.round((cr.left + cr.right) / 2) : '?') + ' headX=' +
        (hb ? Math.round(hb.x) : '?') + ' count=' + countBefore + '→' + mAfterClick.count);
    await cdp3d.eval('document.activeElement && document.activeElement.blur()');

    /* ---- 验收 5：聊天期间戳角色 → 3D 好奇 + 计数 ---- */
    await apiCall(cdp3d, 'window.__pet3dMood.reset(); return true;');
    await sleep(240);
    await debugChat(cdp3d); // 重新开聊天（reset 会关掉面板）
    await sleep(280);
    const beforeTap = await readMood(cdp3d);
    await clickPet(cdp3d);
    await sleep(320);
    const mTap = await readMood(cdp3d);
    const sTap = await readState(cdp3d);
    const chatReqTap = await cdp2d.eval('window.__chatReqCount');
    await shot(cdp3d, '03-tap-during-chat-curious.png');
    check('R4) 验收5：聊天期间戳角色 → 3D curious + count=1 + body_happy +「干啥呀？」，聊天仍开、仍是 3D',
      Boolean(beforeTap) && beforeTap.chatVisible === true &&
        Boolean(mTap) && mTap.state === 'curious' && mTap.count === 1 &&
        mTap.body === 'body_happy' && mTap.bubbleText === '干啥呀？' &&
        NEAR(mTap.pose.tiltDeg, 9, 1.2) && mTap.chatVisible === true &&
        mTap.chatOpen === true && mTap.visibleBodyCount === 1 &&
        Boolean(sTap) && sTap.layerInFront === '3d' && sTap.win2dVisible === false &&
        chatReqTap === 0,
      'state=' + (mTap && mTap.state) + ' count=' + (mTap && mTap.count) +
        ' body=' + (mTap && mTap.body) + ' 气泡=' + (mTap && mTap.bubbleText) +
        ' tilt=' + (mTap && mTap.pose.tiltDeg) + ' chatVisible=' +
        (mTap && mTap.chatVisible) + ' layer=' + (sTap && sTap.layerInFront) +
        ' 2dChatReq=' + chatReqTap);

    /* ---- 验收 7：背对时右键「聊天」→ 被拒绝 ---- */
    await apiCall(cdp3d, 'window.__pet3dMood.reset(); return true;');
    await sleep(220);
    await tapN(cdp3d, 5); // 第 5 下进 back-turn，第 1 下会开聊天
    await sleep(320);
    await apiCall(cdp3d, 'window.__pet3dMood.closeChat(); return true;');
    await sleep(180);
    const mBack = await readMood(cdp3d);
    const markReject = logs.length;
    await debugChat(cdp3d);
    await sleep(420);
    const moodReject = await readMood(cdp3d);
    const sReject = await readState(cdp3d);
    const moodOpenRefused = await cdp3d.eval('window.__pet3dMood.openChat()');
    await shot(cdp3d, '04-backturn-chat-refused.png');
    check('R5) 验收7：背对时右键「聊天」被拒（主进程 + 3D 状态机双层），面板不弹、💢 还在、不切 2D',
      Boolean(mBack) && mBack.state === 'back-turn' && mBack.chatOpen === false &&
        hasLog('背对时不能新开聊天', markReject) &&
        countLog('[3d] chat -> pet3d:command open-chat', markReject) === 0 &&
        Boolean(moodReject) && moodReject.chatVisible === false &&
        moodReject.chatOpen === false && moodReject.state === 'back-turn' &&
        moodReject.angerVisible === true && moodOpenRefused === false &&
        Boolean(sReject) && sReject.layerInFront === '3d' && sReject.win2dVisible === false,
      'state=' + (moodReject && moodReject.state) + ' chatVisible=' +
        (moodReject && moodReject.chatVisible) + ' anger=' +
        (moodReject && moodReject.angerVisible) + ' 3D openChat()=' + moodOpenRefused +
        ' 拒绝日志=' + hasLog('背对时不能新开聊天', markReject) +
        ' open-chat增量=' + countLog('[3d] chat -> pet3d:command open-chat', markReject) +
        ' layer=' + (sReject && sReject.layerInFront));

    /* ---- 验收 8a：8 秒自动转回不变 ---- */
    const t8 = Date.now();
    const back = await waitFor(async () => {
      const m = await readMood(cdp3d);
      return m && m.state === 'idle' && Math.abs(m.moodYawDeg) < 6;
    }, 11000, '8s 自动回正');
    const waited = Date.now() - t8;
    const m8 = await readMood(cdp3d);
    check('R6) 验收8a：背对 8 秒自动转回正面（不靠点击 / 不靠道歉），anger 收起',
      Boolean(back && m8) && m8.state === 'idle' && m8.angerVisible === false &&
        waited >= 3000 && waited <= 10500,
      '等待 ' + waited + 'ms → state=' + (m8 && m8.state) +
        ' anger=' + (m8 && m8.angerVisible) + ' yaw=' + (m8 && m8.moodYawDeg) + '°');

    /* ---- 验收 8b：「对不起」道歉逻辑不变 ---- */
    await apiCall(cdp3d, 'window.__pet3dMood.reset(); return true;');
    await sleep(220);
    await debugChat(cdp3d); // 正面先开聊天
    await sleep(260);
    await tapN(cdp3d, 5); // 进 back-turn，聊天保持开
    await sleep(300);
    const mBt = await readMood(cdp3d);
    const typed = await cdp3d.eval(`(function () {
      var i = document.getElementById('mood-chat-input');
      i.value = '对不起啦，我错了';
      window.__pet3dMood.ui.submit();
      return i.value;
    })()`);
    await sleep(320);
    const mForgive = await readMood(cdp3d);
    await shot(cdp3d, '05-apology-forgiven.png');
    check('R7) 验收8b：聊天已开 + 背对 + 输入「对不起」→ 转回正面 + body_happy（^ ^）+「原谅你啦~」+ 清计数',
      Boolean(mBt) && mBt.state === 'back-turn' && mBt.chatOpen === true &&
        Boolean(mForgive) && mForgive.state === 'forgiven' && mForgive.body === 'body_happy' &&
        mForgive.backTurn === false &&
        mForgive.angerVisible === false && mForgive.chatOpen === false &&
        mForgive.chatVisible === false && mForgive.count === 0 &&
        mForgive.bubbleText === '原谅你啦~' && mForgive.visibleBodyCount === 1,
      '背对时chatOpen=' + (mBt && mBt.chatOpen) + ' → state=' +
        (mForgive && mForgive.state) + ' body=' + (mForgive && mForgive.body) +
        ' bubble=' + (mForgive && mForgive.bubbleText) +
        ' chatOpen=' + (mForgive && mForgive.chatOpen) + ' count=' + (mForgive && mForgive.count));

    /* ---- 统一入口：pet:open-chat IPC / pet3d:debug chat ---- */
    await apiCall(cdp3d, 'window.__pet3dMood.reset(); return true;');
    await sleep(220);
    const markIpc = logs.length;
    await cdp2d.eval('window.pet.openChat()');
    const ipcSent = await waitFor(() => hasLog('[3d] chat -> pet3d:command open-chat', markIpc),
      6000, 'pet:open-chat → open-chat');
    await sleep(300);
    const mIpc = await readMood(cdp3d);
    const sIpc = await readState(cdp3d);
    const chatReqIpc = await cdp2d.eval('window.__chatReqCount');
    check('R8) 统一入口：pet:open-chat IPC 在 3D 模式也走 open-chat（面板开、2D 没收到 chat-request）',
      ipcSent && Boolean(mIpc) && mIpc.chatVisible === true && mIpc.chatOpen === true &&
        Boolean(sIpc) && sIpc.layerInFront === '3d' && sIpc.win2dVisible === false &&
        chatReqIpc === 0,
      'open-chat日志=' + ipcSent + ' chatVisible=' + (mIpc && mIpc.chatVisible) +
        ' layer=' + (sIpc && sIpc.layerInFront) + ' win2dVisible=' +
        (sIpc && sIpc.win2dVisible) + ' 2dChatReq=' + chatReqIpc);

    const markDbg = logs.length;
    await debugChat(cdp3d);
    const dbgSent = await waitFor(() => hasLog('[3d] chat -> pet3d:command open-chat', markDbg),
      6000, 'debug chat → open-chat');
    await sleep(260);
    const mDbg = await readMood(cdp3d);
    const sDbg = await readState(cdp3d);
    check('R9) 统一入口：pet3d:debug chat 幂等重开面板，仍不切 2D / 不重复计数',
      dbgSent && Boolean(mDbg) && mDbg.chatVisible === true && mDbg.chatOpen === true &&
        mDbg.count === 0 && mDbg.state === 'idle' &&
        Boolean(sDbg) && sDbg.layerInFront === '3d' && sDbg.win2dVisible === false &&
        sDbg.interludeBusy === false,
      'chatVisible=' + (mDbg && mDbg.chatVisible) + ' count=' + (mDbg && mDbg.count) +
        ' state=' + (mDbg && mDbg.state) + ' layer=' + (sDbg && sDbg.layerInFront));

    /* ---- 全程 0 error / warn ---- */
    const issues = logs.filter((l) => /console\.(error|warn)|Uncaught|失败：|异常/.test(l));
    check('R10) 3D 窗口控制台 0 error / 0 warn', issues.length === 0,
      issues.slice(0, 3).join(' | '));
  } finally {
    if (cdp3d) cdp3d.close();
    if (cdp2d) cdp2d.close();
    try { child.kill(); } catch (_) { /* ignore */ }
  }
}

/* ---------------- D) 真实 2D app（2D 正常路径不变） ---------------- */

async function realApp2d() {
  line('');
  line('=== D) 真实 2D app（--no-character3d）：2D 聊天正常路径不变 ===');
  fs.rmSync(PROFILE_2D, { recursive: true, force: true });
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.LKS_E2E;
  const child = spawn(
    ELECTRON,
    ['--no-sandbox', '--no-character3d', `--remote-debugging-port=${PORT_2D}`,
      `--user-data-dir=${PROFILE_2D}`, '.'],
    { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  pump(child);
  line('[e2e] 2D app pid=' + child.pid + ' port=' + PORT_2D);

  let cdp = null;
  try {
    const ready = await waitFor(async () => {
      try {
        const t = await httpGet(`http://127.0.0.1:${PORT_2D}/json/list`);
        return t.some((x) => x.url.includes('index.html'));
      } catch (_) { return false; }
    }, 40000, '2D CDP targets');
    if (!ready) { check('D1) 2D 模式启动', false, 'CDP 未就绪'); return; }
    const targets = await httpGet(`http://127.0.0.1:${PORT_2D}/json/list`);
    const no3d = !targets.some((x) => x.url.includes('pet3d.html'));
    const arrived = await waitFor(() => hasLog('[flow] 入场完成'), 45000, '2D 入场完成');
    cdp = new CDP(targets.find((x) => x.url.includes('index.html')).webSocketDebuggerUrl);
    await cdp.ready;
    await cdp.send('Runtime.enable');
    check('D1) --no-character3d：只有 2D 窗口、旧入场流程跑完、没有 3D 窗口',
      no3d && arrived, 'no3d=' + no3d + ' 入场=' + arrived);
    if (!arrived) return;

    const mark = logs.length;
    await cdp.eval(`(function () {
      window.__chatReq2d = 0;
      window.pet.onState(function (p) {
        if (p && p.type === 'chat-request') window.__chatReq2d += 1;
      });
      window.pet.openChat();
      return true;
    })()`);
    await sleep(700);
    const snap = await cdp.eval(`(function () {
      var m = window.LKS && window.LKS.app && window.LKS.app.__mood;
      return { chatReq: window.__chatReq2d,
        snap: m ? m.getSnapshot() : null,
        bubble: m ? m.getBubble() : null };
    })()`);
    // 只查「open-chat 命令没被发出」；[3d] interaction (chat) 是 2D 模式也有的通用交互日志
    const noOpenChatLog = countLog('[3d] chat -> pet3d:command open-chat', mark) === 0 &&
      !hasLog('已交棒 2D', mark) && !hasLog('2D 临时层结束', mark);
    check('D2) 2D 模式：pet:open-chat 仍走原来的 chat-request，2D 聊天面板打开、不发 open-chat',
      snap && snap.chatReq >= 1 && snap.snap && snap.snap.chatOpen === true &&
        snap.bubble && snap.bubble.isChatOpen === true && noOpenChatLog,
      'chatReq=' + (snap && snap.chatReq) + ' 2dChatOpen=' +
        (snap && snap.snap && snap.snap.chatOpen) + ' bubble.isChatOpen=' +
        (snap && snap.bubble && snap.bubble.isChatOpen) + ' 无open-chat/交棒=' + noOpenChatLog);
  } finally {
    if (cdp) cdp.close();
    try { child.kill(); } catch (_) { /* ignore */ }
  }
}

/* ---------------- 收尾 ---------------- */

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  line('=== 3D 模式右键「聊天」不切 2D 验收 ===');
  line('时间 ' + new Date().toISOString());
  line('');
  unitChecks();
  staticChecks();
  await realApp();
  await realApp2d();
  line('');
  const passed = results.filter((r) => r.ok).length;
  line('---------------------------------------');
  line('3D 聊天入口验收：通过 ' + passed + ' / ' + results.length);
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
