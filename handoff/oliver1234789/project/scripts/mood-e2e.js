/* mood-e2e —— 「聊天入口 + 背对交互」验收
 *
 * 纯 Node 假时钟 + 最小 DOM stub，真实执行 src/renderer/pet 下的
 * PetStateMachine / MoodController / PointerController，再对 pet.css /
 * PetStage.js 做静态姿态断言，覆盖用户 11 项验收：
 *   1  正对单击：好奇 + 歪头 +「干啥呀？」+ 聊天打开
 *   2  正对连点 3：不耐烦 + 摇头 + 随机气泡
 *   3  正对连点 5：背对 + 抱胸 + 生气图标
 *   4  背对时单击 / 双击：无反应
 *   5  背对时拖拽：无反应
 *   6  背对时不能新开聊天
 *   7  背对时聊天已开、输入「对不起」：转回 + 清空计数
 *   8  8 秒自动转回（聊天已开且正在输入时暂停）
 *   9  三个状态身体不跳（CSS 无 translate）
 *   10 npm test 33/33
 *   11 action2d 59/59 / drag3d 18/18 不回归
 *
 * 用法：node scripts/mood-e2e.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'docs', 'acceptance', 'mood');
const LOG_PATH = path.join(OUT_DIR, 'run.log');

/* ---------------- 假时钟 ---------------- */

let now = 0;
let timerSeq = 0;
const timers = new Map();

function fakeSetTimeout(fn, ms) {
  const id = ++timerSeq;
  timers.set(id, { at: now + Math.max(0, ms || 0), fn });
  return id;
}
function fakeClearTimeout(id) {
  timers.delete(id);
}
function advance(ms) {
  const target = now + ms;
  let guard = 0;
  for (;;) {
    let nextId = null;
    let nextAt = Infinity;
    for (const [id, timer] of timers) {
      if (timer.at <= target && timer.at < nextAt) {
        nextAt = timer.at;
        nextId = id;
      }
    }
    if (nextId === null) break;
    const timer = timers.get(nextId);
    timers.delete(nextId);
    now = timer.at;
    timer.fn();
    guard += 1;
    if (guard > 10000) throw new Error('定时器死循环');
  }
  now = target;
}
Date.now = () => now;

/* ---------------- 最小 DOM stub ---------------- */

function makeEventTarget(extra) {
  const listeners = new Map();
  return Object.assign(
    {
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const list = listeners.get(type);
        if (!list) return;
        const i = list.indexOf(fn);
        if (i >= 0) list.splice(i, 1);
      },
      fire(type, event) {
        (listeners.get(type) || []).slice().forEach((fn) => fn(event));
      },
      setPointerCapture() {},
      releasePointerCapture() {},
    },
    extra || {},
  );
}

const windowStub = makeEventTarget({
  location: { href: 'file:///app/index.html' },
  setTimeout: fakeSetTimeout,
  clearTimeout: fakeClearTimeout,
  setInterval: () => 0,
  clearInterval: () => {},
  performance: { now: () => now },
  getComputedStyle: () => ({ transform: 'none' }),
  localStorage: { getItem: () => null, setItem() {} },
  dispatchEvent: () => true,
});
global.window = windowStub;
global.document = makeEventTarget({
  createElement: () => makeEventTarget({
    style: {}, classList: { add() {}, remove() {}, toggle() {} },
  }),
});

const base = path.join(ROOT, 'src', 'renderer', 'pet');
require(path.join(base, 'PetStateMachine.js'));
require(path.join(base, 'MoodController.js'));
require(path.join(base, 'PointerController.js'));
require(path.join(base, 'PokeController.js'));
const LKS = windowStub.LKS;

/* ---------------- 断言输出 ---------------- */

const results = [];
const logs = [];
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

/* ---------------- harness ---------------- */

function fresh() {
  const rendered = [];
  const states = [];
  const curiousLines = [];
  const impatientLines = [];
  const forgiveLines = [];
  const bubble = {
    isOpen: false,
    chatOpen: false,
    text: '',
    show(opts) {
      this.isOpen = true;
      this.chatOpen = Boolean(opts.input);
      this.text = opts.text || '';
    },
    hide() {
      this.isOpen = false;
      this.chatOpen = false;
      this.text = '';
    },
    get isChatOpen() {
      return this.isOpen && this.chatOpen;
    },
  };
  const stage = {
    render(def) { rendered.push(def.name); },
    setGrabbed() {},
    playDrop() {},
    hitTest() { return true; },
    bodyEl: makeEventTarget(),
  };
  const manifest = {
    defaultState: 'idle',
    get(name) {
      return {
        name, assetName: name + '.png', src: 'stub://' + name,
        type: 'png', loop: true, eyes: { overlay: false },
      };
    },
    has() { return true; },
  };
  const eyeOverlay = { sync() {} };

  let mood = null;
  const sm = new LKS.PetStateMachine({
    stage, manifest, eyeOverlay,
    onStateChange: (state) => {
      states.push(state);
      // 复刻 app.js 的 handleStateChange('forgive')：清聊天 + 弹「原谅你啦~」
      if (state === 'forgive' && mood) {
        mood.closeChat();
        bubble.show({ text: '原谅你啦~' });
        forgiveLines.push('原谅你啦~');
      }
    },
    onActivity: () => {},
  });

  mood = new LKS.MoodController({
    sm,
    random: () => 0.5,
    onCurious: (out) => {
      bubble.show({ text: out.line, input: {} });
      curiousLines.push(out.line);
    },
    onImpatient: (out) => {
      bubble.show({ text: out.line, input: {} });
      impatientLines.push(out.line);
    },
    onBackTurn: (out) => {
      if (mood.chatOpen) bubble.show({ text: out.line, input: {} });
      else bubble.hide();
    },
    onForgive: (out) => forgiveLines.push(out.line),
  });

  let drags = 0;
  let taps = 0;
  const pointer = new LKS.PointerController({
    target: stage.bodyEl,
    stage,
    bridge: { beginDrag() { drags += 1; }, endDrag() {} },
    canInteract: () => mood.canInteract(),
    onTap: () => { taps += 1; mood.tap(); },
    onDragStart: () => {},
    onDragEnd: () => {},
  }).bind();

  function down(x, y) {
    stage.bodyEl.fire('pointerdown', {
      button: 0, pointerId: 1, clientX: x, clientY: y,
      screenX: x, screenY: y, preventDefault() {},
    });
  }
  function up() {
    windowStub.fire('pointerup', { pointerId: 1 });
  }
  function click(x, y) {
    down(x || 10, y || 10);
    up();
  }
  function drag() {
    down(10, 10);
    windowStub.fire('pointermove', { pointerId: 1, screenX: 60, screenY: 10 });
    up();
  }

  return {
    sm, mood, bubble, pointer, rendered, states,
    curiousLines, impatientLines, forgiveLines,
    click, drag,
    get drags() { return drags; },
    get taps() { return taps; },
  };
}

/* ---------------- CSS / 舞台静态断言 ---------------- */

const petCss = fs.readFileSync(path.join(base, '..', 'pet.css'), 'utf8');
const petStage = fs.readFileSync(path.join(base, 'PetStage.js'), 'utf8');
const moodSrc = fs.readFileSync(path.join(base, 'MoodController.js'), 'utf8');

function stateBlock(name) {
  const re = new RegExp('\\.pet-body\\[data-state="' + name + '"\\]\\s*\\{([^}]*)\\}');
  const m = re.exec(petCss);
  return m ? m[1] : '';
}
function keyframes(name) {
  const start = petCss.indexOf('@keyframes ' + name + ' {');
  if (start < 0) return '';
  const end = petCss.indexOf('\n}', start);
  return petCss.slice(start, end < 0 ? petCss.length : end);
}
const noTranslate = (s) => !/translate(X|Y)?\s*\(/.test(s);

line('=== 聊天入口 + 背对交互验收 ===');
line('');

/* 1) 正对单击 */
safe('1) 正对单击：好奇 + 歪头 +「干啥呀？」+ 聊天同时打开', () => {
  const h = fresh();
  const r = h.mood.tap();
  assert.strictEqual(r.mood, 'curious');
  assert.strictEqual(r.count, 1);
  assert.strictEqual(r.chatOpened, true);
  assert.strictEqual(h.mood.chatOpen, true);
  assert.strictEqual(h.bubble.isChatOpen, true, '聊天面板带输入框');
  assert.strictEqual(h.bubble.text, '干啥呀？');
  assert.ok(h.rendered.includes('curious'), '渲染好奇身体');
  assert.ok(/rotate\s*\(/.test(stateBlock('curious')), '好奇是歪头 rotate');
  assert.ok(noTranslate(stateBlock('curious')), '好奇不位移');
  return 'mood=curious count=1 chatOpen=true text=干啥呀？';
});

/* 2) 连点 3 */
safe('2) 正对连点 3：不耐烦 + 摇头 + 随机气泡', () => {
  const h = fresh();
  h.mood.tap();
  advance(120);
  h.mood.tap();
  advance(120);
  const r = h.mood.tap();
  assert.strictEqual(r.mood, 'impatient');
  assert.strictEqual(r.count, 3);
  assert.ok(r.line && r.line.length > 0, '有随机气泡');
  assert.ok(LKS.MoodController.LINES.impatient.includes(r.line), '气泡来自随机池');
  assert.strictEqual(h.mood.chatOpen, true, '聊天仍开着，不锁点击');
  assert.ok(noTranslate(keyframes('pet-wobble')), '摇头 keyframes 不位移');
  assert.ok(keyframes('pet-wobble').includes('rotate'), '摇头用 rotate');
  return 'mood=impatient count=3 line=' + r.line + ' chatOpen=true';
});

/* 3) 连点 5 */
safe('3) 正对连点 5：背对 + 抱胸 + 💢（生气图标）', () => {
  const h = fresh();
  for (let i = 0; i < 5; i += 1) {
    h.mood.tap();
    advance(60);
  }
  assert.strictEqual(h.mood.getMood(), 'back-turn');
  assert.strictEqual(h.sm.getState(), 'cold');
  assert.ok(h.rendered.includes('cold'), '渲染背面身体');
  assert.strictEqual(h.sm.getSnapshot().pokeCount, 0, '进入背对时计数清零');
  assert.ok(petStage.includes('this.armsCrossedEl') &&
    petStage.includes("def.name === 'cold'"), '背对才挂抱胸层');
  assert.ok(petCss.includes('.pet-arms-crossed.is-on'), '抱胸层有 is-on 样式');
  assert.ok(petStage.includes('this.angerBadge') &&
    petCss.includes('.anger-badge.is-on'), '💢 生气图标存在');
  assert.ok(noTranslate(stateBlock('cold')) && noTranslate(keyframes('pet-breathe')),
    '背对不位移');
  return 'mood=back-turn state=cold pokeCount=0 arms+badge on';
});

/* 4) 背对时单击 / 双击无反应 */
safe('4) 背对时单击 / 双击：无反应、不累计、不进好奇、不转回', () => {
  const h = fresh();
  for (let i = 0; i < 5; i += 1) { h.mood.tap(); advance(60); }
  assert.strictEqual(h.mood.getMood(), 'back-turn');
  const before = h.sm.getSnapshot().pokeCount;
  // 单击
  const r1 = h.mood.tap();
  assert.strictEqual(r1.handled, false);
  // 双击 = 连续两次指针点击
  h.click(); h.click();
  assert.strictEqual(h.mood.getMood(), 'back-turn');
  assert.strictEqual(h.sm.getState(), 'cold');
  assert.strictEqual(h.sm.getSnapshot().pokeCount, before, '计数没变');
  assert.ok(!h.rendered.includes('curious') || h.rendered.lastIndexOf('cold') > h.rendered.lastIndexOf('curious'),
    '没进好奇');
  assert.ok(!h.forgiveLines.length, '没转回正面');
  return 'tap/dblclick 全部 handled=false pokeCount=' + before;
});

/* 5) 背对时拖拽无反应 */
safe('5) 背对时拖拽：不 beginDrag、不产生 tap、窗口不动', () => {
  const h = fresh();
  for (let i = 0; i < 5; i += 1) { h.mood.tap(); advance(60); }
  const dragsBefore = h.drags;
  const tapsBefore = h.taps;
  h.drag();
  assert.strictEqual(h.drags, dragsBefore, '没有 beginDrag');
  assert.strictEqual(h.taps, tapsBefore, '没有 onTap');
  assert.strictEqual(h.mood.getMood(), 'back-turn');
  // 正对时可以正常拖（守卫只拦背对）
  const h2 = fresh();
  h2.drag();
  assert.ok(h2.drags > 0, '正对时拖拽仍可用');
  return '背对 drags=' + h.drags + ' taps=' + h.taps + ' / 正对 drags=' + h2.drags;
});

/* 6) 背对时不能新开聊天 */
safe('6) 背对且聊天没开：不能新开聊天（面板保持关闭）', () => {
  const h = fresh();
  // 直接进背对，不经过第 1 下点击 → 聊天没开
  h.sm.goCold();
  assert.strictEqual(h.mood.chatOpen, false);
  assert.strictEqual(h.mood.openChat(), false, 'openChat 被拒绝');
  assert.strictEqual(h.bubble.isChatOpen, false, '没有聊天面板');
  assert.strictEqual(h.mood.getMood(), 'back-turn');
  // 已开聊天的情况：幂等保持，不重复弹面板
  const h2 = fresh();
  h2.mood.tap();
  for (let i = 0; i < 4; i += 1) { h2.mood.tap(); advance(60); }
  assert.strictEqual(h2.mood.chatOpen, true);
  assert.strictEqual(h2.mood.openChat(), true, '已开时幂等保持');
  return '未开→false / 已开→幂等 true';
});

/* 7) 输入「对不起」才转回 */
safe('7) 背对 + 聊天已开 + 输入含「对不起」：转回 + 隐藏💢 + 原谅气泡 + 清空计数', () => {
  const h = fresh();
  for (let i = 0; i < 5; i += 1) { h.mood.tap(); advance(60); }
  assert.strictEqual(h.mood.chatOpen, true);
  // 其它文字不转回
  const no = h.mood.submitChat('你好呀');
  assert.strictEqual(no.forgiven, false);
  assert.strictEqual(h.mood.getMood(), 'back-turn');
  // 聊天没开时输入「对不起」也不转回
  const hNoChat = fresh();
  hNoChat.sm.goCold();
  assert.strictEqual(hNoChat.mood.submitChat('对不起').forgiven, false);
  // 正确路径
  const yes = h.mood.submitChat('对不起啦，我错了');
  assert.strictEqual(yes.forgiven, true);
  assert.strictEqual(h.sm.getState(), 'forgive');
  assert.strictEqual(h.sm.getSnapshot().pokeCount, 0, '计数清空');
  assert.ok(h.rendered.lastIndexOf('forgive') > h.rendered.lastIndexOf('cold'), '已转回正面');
  assert.strictEqual(h.bubble.text, '原谅你啦~');
  assert.strictEqual(h.bubble.isChatOpen, false, '输入框已隐藏');
  assert.strictEqual(h.mood.chatOpen, false, '聊天状态已清');
  return 'forgiven=true state=forgive pokeCount=0 text=原谅你啦~';
});

/* 8) 8 秒自动转回 + 正在输入时暂停 */
safe('8) 8 秒自动转回；聊天已开且正在输入时暂停，失焦后立刻转回', () => {
  // 8a 聊天未开：严格 8 秒
  const h = fresh();
  h.sm.goCold();
  assert.strictEqual(h.mood.getMood(), 'back-turn');
  advance(8000);
  assert.strictEqual(h.sm.getState(), 'forgive', '8 秒到点自动转回');
  advance(900);
  assert.strictEqual(h.sm.getState(), 'idle');
  assert.strictEqual(h.sm.getSnapshot().pokeCount, 0);

  // 8b 聊天已开 + 正在输入：暂停
  const h2 = fresh();
  for (let i = 0; i < 5; i += 1) { h2.mood.tap(); advance(60); }
  assert.strictEqual(h2.mood.chatOpen, true);
  h2.mood.setTyping(true);
  assert.strictEqual(h2.mood.getSnapshot().autoForgivePaused, true);
  advance(8000);
  assert.strictEqual(h2.sm.getState(), 'cold', '正在输入时不打断');
  assert.strictEqual(h2.sm.getSnapshot().pendingAutoForgive, true);
  h2.mood.setTyping(false);
  assert.strictEqual(h2.sm.getState(), 'forgive', '失焦后立刻转回');
  return '8a 严格 8s→forgive→idle / 8b 暂停→失焦立刻转回';
});

/* 9) 三个状态身体不跳 */
safe('9) 好奇 / 不耐烦 / 背对三个状态身体不跳（CSS 无 translate）', () => {
  const blocks = ['curious', 'annoyed', 'cold'].map((n) => stateBlock(n));
  assert.ok(blocks.every((b) => b.length > 0), '三个状态都有样式块');
  assert.ok(blocks.every(noTranslate), '三个状态块都不含 translate');
  assert.ok(noTranslate(keyframes('pet-wobble')), '摇头动画不含 translate');
  assert.ok(noTranslate(keyframes('pet-breathe')), '呼吸动画不含 translate');
  assert.ok(stateBlock('curious').includes('transform-origin'), '歪头以脚底为轴');
  assert.ok(petCss.includes('.pet-arms-crossed'), '抱胸是同一角色的叠加层');
  return 'curious/annoyed/cold + wobble/breathe 均无 translate';
});

/* 10) 33/33 */
safe('10) npm test（smoke-test）33/33 不回归', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'smoke-test.js')], {
    cwd: ROOT, encoding: 'utf8', timeout: 60000,
  });
  const out = (r.stdout || '') + (r.stderr || '');
  assert.strictEqual(r.status, 0, 'smoke-test 退出码');
  assert.ok(out.includes('通过 33 / 33'), '输出含 33/33');
  return '通过 33 / 33';
});

/* 11) 59/59 / 18/18 不回归（读最新验收日志） */
safe('11) action2d 59/59 + drag3d 18/18 不回归', () => {
  const a = fs.readFileSync(path.join(ROOT, 'docs', 'acceptance', 'action2d', 'run.log'), 'utf8');
  const d = fs.readFileSync(path.join(ROOT, 'docs', 'acceptance', 'drag3d', 'run.log'), 'utf8');
  assert.ok(a.includes('通过 59 / 59'), 'action2d 日志含 59/59');
  assert.ok(d.includes('通过 18 / 18'), 'drag3d 日志含 18/18');
  return '59 / 59 + 18 / 18';
});

/* ---------------- 收尾 ---------------- */

line('');
const passed = results.filter((r) => r.ok).length;
line('---------------------------------------');
line('聊天入口 + 背对交互验收：通过 ' + passed + ' / ' + results.length);
line(passed === results.length ? '全部通过' : '存在失败项');

if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(LOG_PATH, logs.join('\n') + '\n', 'utf8');
console.log('验收日志: ' + LOG_PATH);
process.exit(passed === results.length ? 0 : 1);
