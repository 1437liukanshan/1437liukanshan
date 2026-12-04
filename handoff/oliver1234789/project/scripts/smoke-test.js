/* smoke-test.js —— 无 GUI 环境下的逻辑冒烟测试（纯 Node，零依赖）
 * 用最小 DOM / 定时器 stub 真实执行 src/renderer/pet 里的状态机与控制器，
 * 验证戳一戳状态流转、冷却、安静模式、5px 拖拽判定。
 * 用法：node scripts/smoke-test.js
 */
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert');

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
        const index = list.indexOf(fn);
        if (index >= 0) list.splice(index, 1);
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
  localStorage: {
    _data: {},
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(this._data, key) ? this._data[key] : null;
    },
    setItem(key, value) {
      this._data[key] = String(value);
    },
  },
  dispatchEvent: () => true,
});

global.window = windowStub;
global.document = makeEventTarget({
  createElement: () => makeEventTarget({ style: {}, classList: { add() {}, remove() {}, toggle() {} } }),
});

/* ---------------- 加载被测模块 ---------------- */

const base = path.join(__dirname, '..', 'src', 'renderer', 'pet');
require(path.join(base, 'PetStateMachine.js'));
require(path.join(base, 'PokeController.js'));
require(path.join(base, 'PointerController.js'));
require(path.join(base, 'IdleTurn.js'));

const { facingForBounds, facingToWalk } = require(path.join(
  __dirname,
  '..',
  'src',
  'main',
  'facing.js',
));

const geo = require(path.join(__dirname, '..', 'src', 'main', 'petGeometry.js'));

const LKS = windowStub.LKS;

/* ---------------- 测试脚手架 ---------------- */

const results = [];

function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
    console.log('  PASS  ' + name);
  } catch (error) {
    results.push({ name, ok: false, error });
    console.log('  FAIL  ' + name + ' → ' + error.message);
  }
}

function freshHarness(options) {
  const opts = options || {};
  const rendered = [];
  const activities = [];
  const states = [];

  const stage = {
    render(def) {
      rendered.push(def.name);
    },
    setGrabbed() {},
    playDrop() {},
    bodyEl: makeEventTarget(),
  };

  const manifest = {
    defaultState: 'idle',
    get(name) {
      return {
        name,
        assetName: name + '.gif',
        src: 'stub://' + name,
        type: 'gif',
        loop: true,
        eyes: { overlay: false },
      };
    },
  };

  const eyeOverlay = { sync() {} };

  const sm = new LKS.PetStateMachine({
    stage,
    manifest,
    eyeOverlay,
    onStateChange: (state) => states.push(state),
    onActivity: (event) => activities.push(event),
  });

  const poke = new LKS.PokeController({
    sm,
    isQuiet: () => Boolean(opts.quiet),
    openChat: () => {},
  });

  return { sm, poke, stage, rendered, activities, states };
}

function lastState(states) {
  return states[states.length - 1];
}

/* ---------------- 用例 ---------------- */

console.log('\n[1] 单击 → curious（1.5s）→ idle');
test('单击进入 curious，1.5 秒后回 idle', () => {
  const h = freshHarness();
  h.poke.handleTap();
  assert.strictEqual(h.sm.getState(), 'curious');
  advance(1500);
  assert.strictEqual(h.sm.getState(), 'idle');
});

console.log('\n[2] 2 秒内 3 连击 → annoyed → 冷却');
test('2 秒内第 3 次点击进入 annoyed', () => {
  const h = freshHarness();
  h.poke.handleTap();
  advance(300);
  h.poke.handleTap();
  advance(300);
  h.poke.handleTap();
  assert.strictEqual(h.sm.getState(), 'annoyed');
});

test('annoyed 持续 2.6 秒后回 idle 并进入冷却', () => {
  const h = freshHarness();
  h.poke.handleTap();
  h.poke.handleTap();
  h.poke.handleTap();
  assert.strictEqual(h.sm.getState(), 'annoyed');
  advance(2600);
  assert.strictEqual(h.sm.getState(), 'idle');
  assert.strictEqual(h.sm.getSnapshot().coolingDown, true);
});

test('冷却期内的 3 连击不会再生气', () => {
  const h = freshHarness();
  h.poke.handleTap();
  h.poke.handleTap();
  h.poke.handleTap();
  advance(2600); // 回 idle，冷却开始

  h.poke.handleTap();
  h.poke.handleTap();
  h.poke.handleTap();
  assert.strictEqual(h.sm.getState(), 'curious');
});

test('冷却 10 秒后可以重新生气', () => {
  const h = freshHarness();
  h.poke.handleTap();
  h.poke.handleTap();
  h.poke.handleTap();
  advance(2600 + 10000);

  h.poke.handleTap();
  h.poke.handleTap();
  h.poke.handleTap();
  assert.strictEqual(h.sm.getState(), 'annoyed');
});

console.log('\n[3] annoyed → dodge → cold → forgive → idle');
test('annoyed 后第 4 次点击仍保持 annoyed（不跳到独立 dodge）', () => {
  const h = freshHarness();
  h.poke.handleTap();
  h.poke.handleTap();
  h.poke.handleTap();
  assert.strictEqual(h.sm.getState(), 'annoyed');
  h.poke.handleTap();
  assert.strictEqual(h.sm.getState(), 'annoyed', '第 4 次只续命，不换状态');
});

test('第 5 次点击进入 cold，且戳戳计数清零', () => {
  const h = freshHarness();
  h.poke.handleTap();
  h.poke.handleTap();
  h.poke.handleTap();
  h.poke.handleTap();
  assert.strictEqual(h.sm.getState(), 'annoyed');
  h.poke.handleTap();
  assert.strictEqual(h.sm.getState(), 'cold');
  assert.strictEqual(h.sm.getSnapshot().pokeCount, 0, 'cold 后计数必须清零');

  // 冷战结束回到 idle 后，计数重新从 1 开始（不会直接又生气）
  advance(8000 + 900);
  assert.strictEqual(h.sm.getState(), 'idle');
  h.poke.handleTap();
  assert.strictEqual(h.sm.getState(), 'curious');
});

test('cold 8 秒后自动 forgive → idle', () => {
  const h = freshHarness();
  h.poke.handleTap();
  h.poke.handleTap();
  h.poke.handleTap();
  h.poke.handleTap();
  h.poke.handleTap();
  assert.strictEqual(h.sm.getState(), 'cold');

  advance(8000);
  assert.strictEqual(h.sm.getState(), 'forgive');
  advance(900);
  assert.strictEqual(h.sm.getState(), 'idle');
});

test('cold 时点击「对不起」立刻 forgive', () => {
  const h = freshHarness();
  h.poke.handleTap();
  h.poke.handleTap();
  h.poke.handleTap();
  h.poke.handleTap();
  h.poke.handleTap();
  assert.strictEqual(h.sm.getState(), 'cold');

  assert.strictEqual(h.sm.dispatch({ type: 'forgive' }), true);
  assert.strictEqual(h.sm.getState(), 'forgive');
  advance(900);
  assert.strictEqual(h.sm.getState(), 'idle');
});

test('cold 期间点击不会推进状态', () => {
  const h = freshHarness();
  h.poke.handleTap();
  h.poke.handleTap();
  h.poke.handleTap();
  h.poke.handleTap();
  h.poke.handleTap();
  const before = h.sm.getState();
  h.sm.dispatch({ type: 'tap', burst: 1 });
  assert.strictEqual(h.sm.getState(), before);
});

console.log('\n[4] 事件上报');
test('依次上报 poked_curious / poked_angry / poked_cold', () => {
  const h = freshHarness();
  h.poke.handleTap();
  h.poke.handleTap();
  h.poke.handleTap();
  h.poke.handleTap();
  h.poke.handleTap();

  const names = h.activities;
  assert.deepStrictEqual(names, ['poked_curious', 'poked_angry', 'poked_cold']);
});

console.log('\n[5] 安静模式');
test('安静模式下点击不改变状态', () => {
  const h = freshHarness({ quiet: true });
  h.poke.handleTap();
  h.poke.handleTap();
  h.poke.handleTap();
  assert.strictEqual(h.sm.getState(), 'idle');
});

test('打开安静模式会把正在进行的情绪收回 idle', () => {
  const h = freshHarness();
  h.poke.handleTap();
  assert.strictEqual(h.sm.getState(), 'curious');
  h.sm.dispatch({ type: 'setQuiet', enabled: true });
  assert.strictEqual(h.sm.getState(), 'idle');
});

console.log('\n[6] 指针判定：5px 阈值');
test('位移 4px 算点击', () => {
  const h = freshHarness();
  let taps = 0;
  let drags = 0;

  const pointer = new LKS.PointerController({
    target: h.stage.bodyEl,
    stage: h.stage,
    bridge: { beginDrag() {}, endDrag() {} },
    onTap: () => {
      taps += 1;
    },
    onDragStart: () => {},
    onDragEnd: () => {
      drags += 1;
    },
  }).bind();

  h.stage.bodyEl.fire('pointerdown', {
    button: 0,
    pointerId: 1,
    screenX: 100,
    screenY: 100,
    preventDefault() {},
  });
  windowStub.fire('pointermove', { pointerId: 1, screenX: 104, screenY: 100 });
  windowStub.fire('pointerup', { pointerId: 1 });

  assert.strictEqual(taps, 1, '应判定为点击');
  assert.strictEqual(drags, 0, '不应判定为拖拽');
  pointer.destroy();
});

test('位移 6px 算拖拽，且不触发点击', () => {
  const h = freshHarness();
  let taps = 0;
  let drags = 0;
  let begun = 0;

  const pointer = new LKS.PointerController({
    target: h.stage.bodyEl,
    stage: h.stage,
    bridge: {
      beginDrag() {
        begun += 1;
      },
      endDrag() {
        drags += 1;
      },
    },
    onTap: () => {
      taps += 1;
    },
    onDragStart: () => {},
    onDragEnd: () => {},
  }).bind();

  h.stage.bodyEl.fire('pointerdown', {
    button: 0,
    pointerId: 2,
    screenX: 200,
    screenY: 200,
    preventDefault() {},
  });
  windowStub.fire('pointermove', { pointerId: 2, screenX: 206, screenY: 200 });
  windowStub.fire('pointerup', { pointerId: 2 });

  assert.strictEqual(begun, 1, '应调用 beginDrag');
  assert.strictEqual(drags, 1, '应调用 endDrag');
  assert.strictEqual(taps, 0, '拖拽不应触发点击');
  pointer.destroy();
});

/* ---------------- [7] manifest 降级解析（异步） ---------------- */

async function testAsync(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log('  PASS  ' + name);
  } catch (error) {
    results.push({ name, ok: false, error });
    console.log('  FAIL  ' + name + ' → ' + error.message);
  }
}

function installFakeImage(missingFiles) {
  global.Image = class FakeImage {
    constructor() {
      this.naturalWidth = 0;
      this.complete = false;
      this.onload = null;
      this.onerror = null;
    }

    set src(value) {
      this._src = value;
      const file = String(value).split('/').pop();
      const missing = missingFiles.indexOf(file) >= 0;
      setTimeout(() => {
        if (missing) {
          if (this.onerror) this.onerror();
          return;
        }
        this.naturalWidth = 320;
        this.complete = true;
        if (this.onload) this.onload();
      }, 0);
    }

    get src() {
      return this._src;
    }
  };
}

(async () => {
  console.log('\n[7] manifest 缺素材时的降级');

  require(path.join(base, 'manifest.js'));
  require(path.join(__dirname, '..', 'assets', 'pet', 'manifest.data.js'));

  const loader = windowStub.LKS.manifestLoader;

  await testAsync('三视图缺失时先退到占位图，不跌到 greeting/idle', async () => {
    installFakeImage([
      'front.png',
      'front_happy.png',
      'front_angry.png',
      'side.png',
      'back.png',
    ]);

    const manifest = await loader.load('file:///app/assets/pet/manifest.json');

    assert.strictEqual(manifest.get('idle').assetName, 'idle.gif', 'idle 不受三视图影响');
    assert.strictEqual(manifest.get('curious').assetName, 'placeholder/front.svg');
    assert.strictEqual(manifest.get('annoyed').assetName, 'placeholder/front.svg');
    assert.strictEqual(manifest.get('forgive').assetName, 'placeholder/front.svg');
    assert.strictEqual(manifest.get('dodge').assetName, 'placeholder/front.svg');
    assert.strictEqual(manifest.get('cold').assetName, 'placeholder/back.svg');
    assert.strictEqual(manifest.missing.length, 0, '不应有完全缺失的状态');
    assert.ok(manifest.degraded.length >= 4, '应记录降级信息');
  });

  await testAsync('占位图带眼睛层，GIF 素材不叠眼睛', async () => {
    installFakeImage([
      'front.png',
      'front_happy.png',
      'front_angry.png',
      'side.png',
      'back.png',
    ]);

    const manifest = await loader.load('file:///app/assets/pet/manifest.json');

    assert.strictEqual(manifest.get('curious').eyes.overlay, true, '正面占位没画眼睛，应由眼睛层补上');
    assert.strictEqual(manifest.get('annoyed').eyes.squint, true, '生气要能眯眼');
    assert.strictEqual(manifest.get('idle').eyes.overlay, false, 'GIF 自带眼睛');
    assert.strictEqual(manifest.get('cold').eyes.overlay, false, '背面占位没有眼睛');
  });

  await testAsync('占位图也缺失时才继续往下退到 GIF', async () => {
    installFakeImage([
      'front.png',
      'front_happy.png',
      'front_angry.png',
      'side.png',
      'back.png',
      'front.svg',
      'side.svg',
      'back.svg',
    ]);

    const manifest = await loader.load('file:///app/assets/pet/manifest.json');

    assert.strictEqual(manifest.get('curious').assetName, 'greeting.gif');
    assert.strictEqual(manifest.get('dodge').assetName, 'wander.gif');
    assert.strictEqual(manifest.get('cold').assetName, 'idle.gif');
    assert.strictEqual(manifest.get('curious').eyes.overlay, false, '退到 GIF 后不该再叠眼睛');
  });

  await testAsync('连待机 GIF 都丢了也能起来（占位兜底）', async () => {
    installFakeImage([
      'front.png',
      'front_happy.png',
      'front_angry.png',
      'side.png',
      'back.png',
      'idle.gif',
      'greeting.gif',
      'wander.gif',
      'thinking.gif',
      'sleepy.gif',
      'happy.gif',
      'placeholder/back.svg',
    ]);

    const manifest = await loader.load('file:///app/assets/pet/manifest.json');

    assert.strictEqual(manifest.get('idle').assetName, 'placeholder/front.svg');
    assert.strictEqual(manifest.get('dodge').assetName, 'placeholder/front.svg');
    assert.ok(manifest.get('unknown-state'), '未知状态应回落到默认态');
    assert.strictEqual(
      manifest.get('idle').eyes.overlay,
      true,
      '占位正面没画眼睛，应由眼睛层补上',
    );
    assert.ok(manifest.get('curious').src, '所有状态都必须能解析出素材');
  });

  await testAsync('素材齐备时优先用表情变体，再退三视图 PNG', async () => {
    installFakeImage([]);

    const manifest = await loader.load('file:///app/assets/pet/manifest.json');

    assert.strictEqual(manifest.get('curious').assetName, 'front_happy.png', '好奇用笑脸版');
    assert.strictEqual(manifest.get('annoyed').assetName, 'front_angry.png', '生气用横眉版');
    assert.strictEqual(manifest.get('forgive').assetName, 'front.png');
    assert.strictEqual(manifest.get('dodge').assetName, 'front.png');
    assert.strictEqual(manifest.get('cold').assetName, 'back.png');
    assert.strictEqual(manifest.get('curious').eyes.overlay, false, '真实素材自带眼睛');
  });

  await testAsync('表情变体缺失时退回 front.png', async () => {
    installFakeImage(['front_happy.png', 'front_angry.png']);

    const manifest = await loader.load('file:///app/assets/pet/manifest.json');

    assert.strictEqual(manifest.get('curious').assetName, 'front.png');
    assert.strictEqual(manifest.get('annoyed').assetName, 'front.png');
  });

  /* ---------------- [8] 朝向：位置 ↔ 素材 ---------------- */

  /** 待机转身用的小舞台：setFacing 会像真 PetStage 一样重渲当前状态 */
  function turnHarness(options) {
    const opts = options || {};

    const stage = {
      facing: 'right',
      currentDef: null,
      changes: [],
      renders: [],
      turnCalls: [],
      render(def) {
        this.currentDef = def;
        this.renders.push(def ? def.name : '?');
      },
      setFacing(next, setOptions) {
        const value = next === 'left' ? 'left' : 'right';
        if (this.facing === value && !(setOptions && setOptions.force)) return value;
        this.facing = value;
        this.changes.push(value);
        if (this.currentDef) this.render(this.currentDef);
        return value;
      },
      getFacing() {
        return this.facing;
      },
      setGrabbed() {},
      playDrop() {},
      bodyEl: makeEventTarget(),
    };

    // 支持翻转的舞台（真 PetStage 有 turnTo；这里只记录调用）
    if (opts.withTurn) {
      stage.turnTo = (next, turnOptions) => {
        const value = next === 'left' ? 'left' : 'right';
        stage.turnCalls.push({
          next: value,
          duration: turnOptions && turnOptions.duration,
        });
        stage.facing = value;
        return Promise.resolve(value);
      };
      stage.isTurning = () => false;
    }

    let sm;
    if (opts.realStateMachine) {
      sm = new LKS.PetStateMachine({
        stage,
        manifest: {
          defaultState: 'idle',
          has: (name) => name === 'idle',
          get: (name) => ({
            name: name || 'idle',
            assetName: (name || 'idle') + '.gif',
            src: 'stub://' + (name || 'idle'),
            type: 'gif',
            loop: true,
            eyes: { overlay: false },
          }),
        },
        eyeOverlay: { sync() {} },
      });
    } else {
      sm = {
        isIdle: () => opts.idle !== false,
        getState: () => (opts.idle === false ? 'curious' : 'idle'),
        getSnapshot: () => ({ locked: Boolean(opts.locked) }),
      };
    }

    const turn = new LKS.IdleTurn({
      sm,
      stage,
      bubble: { isOpen: Boolean(opts.bubbleOpen) },
      isBusy: () => Boolean(opts.busy),
      isWorld: () => Boolean(opts.world),
    });
    turn.start();

    return { turn, stage, sm };
  }

  console.log('\n[8] 朝向与位置联动');

  test('拖到左边 → 脸朝右；拖到右边 → 脸朝左', () => {
    const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
    const size = { width: 300, height: 400 };

    // 左上角
    assert.strictEqual(
      facingForBounds(Object.assign({ x: 40, y: 40 }, size), workArea),
      'right',
      '左半边应面朝右',
    );
    // 右下角
    assert.strictEqual(
      facingForBounds(Object.assign({ x: 1560, y: 600 }, size), workArea),
      'left',
      '右半边应面朝左',
    );
  });

  test('中线压线、负坐标（主屏左侧的副屏）也按主屏中线判断', () => {
    const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
    const size = { width: 300, height: 400 };

    // 中心 660 → 左半边
    assert.strictEqual(facingForBounds(Object.assign({ x: 510, y: 300 }, size), workArea), 'right');
    // 中心 1260 → 右半边
    assert.strictEqual(facingForBounds(Object.assign({ x: 1110, y: 300 }, size), workArea), 'left');
    // 中心正好 960 → 压线算右半边
    assert.strictEqual(facingForBounds(Object.assign({ x: 810, y: 300 }, size), workArea), 'left');
    // 负坐标：仍以主屏中线为准
    assert.strictEqual(facingForBounds(Object.assign({ x: -600, y: 300 }, size), workArea), 'right');
  });

  test('走向目标时按目标的左右定朝向', () => {
    const from = { x: 1200, y: 500 };
    assert.strictEqual(facingToWalk(from, { x: 400, y: 500 }), 'left');
    assert.strictEqual(facingToWalk(from, { x: 1800, y: 500 }), 'right');
    assert.strictEqual(facingToWalk(from, { x: 1200, y: 500 }), null, '原地不动保持朝向');
  });

  test('待机转身：20 秒内不动，35 秒内必转一次且方向取反', () => {
    const h = turnHarness();

    advance(19999);
    assert.strictEqual(h.stage.changes.length, 0, '不到 20 秒不该转身');

    advance(35000 - 19999);
    assert.ok(h.stage.changes.length >= 1, '35 秒内应该转一次');
    assert.strictEqual(h.stage.changes[0], 'left', '从 right 转过去应该是 left');
    assert.strictEqual(h.stage.getFacing(), 'left');
  });

  test('待机转身不动状态机、不产生戳戳计数', () => {
    const h = turnHarness({ realStateMachine: true });

    advance(36000);

    assert.ok(h.stage.changes.length >= 1, '应该转过身');
    assert.strictEqual(h.sm.getState(), 'idle', '转身不能改状态');
    assert.strictEqual(h.sm.getSnapshot().pokeCount, 0, '转身不能加戳戳计数');
    assert.strictEqual(
      h.stage.renders.filter((name) => name !== 'idle').length,
      0,
      '只应重渲 idle',
    );
  });

  test('有气泡 / 非 idle / 拖拽中 / 情景模式里都不转身', () => {
    const cases = [
      { name: '气泡开着', options: { bubbleOpen: true } },
      { name: '正在播动作', options: { idle: false } },
      { name: '拖拽中', options: { busy: true } },
      { name: '情景模式', options: { world: true } },
      { name: '状态机锁定', options: { locked: true } },
    ];

    cases.forEach((item) => {
      const h = turnHarness(item.options);
      advance(60000);
      assert.strictEqual(h.stage.changes.length, 0, item.name + ' 时不该转身');
      h.turn.stop();
    });
  });

  /* ---------------- [9] 翻转转身 ---------------- */

  console.log('\n[9] 翻转转身（90° 换图）');

  test('待机转身走 turnTo(360ms)，不是直接换素材', () => {
    const h = turnHarness({ withTurn: true });

    advance(36000);

    assert.strictEqual(h.stage.turnCalls.length, 1, '35 秒内应翻转一次');
    assert.strictEqual(h.stage.turnCalls[0].next, 'left');
    assert.strictEqual(h.stage.turnCalls[0].duration, 360, '全程 360ms');
    assert.strictEqual(h.turn.getSnapshot().lastMode, 'turn');
    assert.strictEqual(h.stage.changes.length, 0, '不该走 setFacing 硬切那条路');
  });

  /* ---------------- [10] 拖动上下范围 ---------------- */

  console.log('\n[10] 拖动上下范围：按角色可见区域夹取');

  test('可以拖到屏幕上方：窗口最多出屏 156px，角色头顶贴屏幕上边', () => {
    const area = { x: 0, y: 0, width: 1920, height: 1040 };
    const result = geo.clampToWorkArea({ x: 400, y: -999, width: 300, height: 400 }, area);

    assert.strictEqual(result.x, 400, '水平不动');
    assert.strictEqual(result.y, -156, '窗口 y 最小 = workArea.top - 156');
    assert.strictEqual(
      geo.petRect({ x: result.x, y: result.y, width: 300, height: 400 }).y,
      0,
      '角色顶边正好落在屏幕顶',
    );
  });

  test('可以拖到屏幕下方：窗口最多出屏 24px，脚底贴任务栏上沿', () => {
    const area = { x: 0, y: 0, width: 1920, height: 1040 };
    const result = geo.clampToWorkArea({ x: 400, y: 5000, width: 300, height: 400 }, area);

    assert.strictEqual(result.y, 664, '窗口 y 最大 = workArea.bottom - 376');
    const rect = geo.petRect({ x: 400, y: result.y, width: 300, height: 400 });
    assert.strictEqual(rect.y + rect.height, 1040, '脚底正好贴屏幕下边');
  });

  test('水平方向仍要求整个窗口在屏幕内', () => {
    const area = { x: 0, y: 0, width: 1920, height: 1040 };
    assert.strictEqual(geo.clampToWorkArea({ x: -80, y: 100, width: 300, height: 400 }, area).x, 0);
    assert.strictEqual(
      geo.clampToWorkArea({ x: 1900, y: 100, width: 300, height: 400 }, area).x,
      1620,
    );
  });

  test('存档位置：角色还在屏幕上就恢复，整只跑出屏幕才丢', () => {
    const area = { x: 0, y: 0, width: 1920, height: 1040 };

    assert.strictEqual(geo.overlapsWorkArea({ x: 200, y: -156, width: 300, height: 400 }, area), true);
    assert.strictEqual(geo.overlapsWorkArea({ x: 200, y: 664, width: 300, height: 400 }, area), true);
    assert.strictEqual(geo.overlapsWorkArea({ x: 200, y: -600, width: 300, height: 400 }, area), false);
  });

  /* ---------------- [11] 3D 门：相机与开门角度 ---------------- */

  console.log('\n[11] 3D 门：正视图 + 120° 开门');

  test('开门角度 120°、相机 azimuth 0（正视图）', () => {
    const source = fs.readFileSync(
      path.join(__dirname, '..', 'src', 'renderer', 'door', 'door3d.js'),
      'utf8',
    );

    const readNumber = (key) => {
      const match = source.match(new RegExp(key + ':\\s*([^,\\n]+)'));
      assert.ok(match, 'door3d.js 的 CONFIG 里找不到 ' + key);
      return new Function('Math', 'return (' + match[1] + ');')(Math);
    };

    const openAngle = readNumber('openAngle');
    const openDeg = (openAngle * 180) / Math.PI;
    assert.ok(Math.abs(openDeg - 120) < 0.01, '开门角度应为 120°，实际 ' + openDeg.toFixed(2) + '°');
    assert.strictEqual(readNumber('azimuthDeg'), 0, '相机要保持正视图（azimuth 0）');
  });

  /* ---------------- 汇总 ---------------- */

  const failed = results.filter((item) => !item.ok);
  console.log('\n---------------------------------------');
  console.log('通过 ' + (results.length - failed.length) + ' / ' + results.length);
  if (failed.length) {
    failed.forEach((item) => console.log('失败：' + item.name + ' → ' + item.error.stack));
    process.exitCode = 1;
  } else {
    console.log('全部通过');
  }
})();
