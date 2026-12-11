/* exitdoor-e2e —— 退场门「方向相关层级 + 统一显隐」验收
 *
 * 架构（本次修复目标）：
 *   scene      DoorSceneWindow  门后暖色房间  —— 永远垫在最底
 *   pet        pet3dWindow      刘看山        —— 动态层
 *   doorFrame  DoorWindow       门框/门板     —— 动态层
 *
 *   - pet 与 doorFrame 谁在上，按方向切换一次：
 *       出场(enter)：doorFrame 在上（角色从门后出来）→ 走出 26px 后 pet 切到上面；
 *       退场(exit)：pet 在上（角色在门外，门不挡角色）→ 到门槛前 doorFrame 切到上面；
 *   - scene 与 doorFrame 的 show/hide 由唯一 DoorStack 在同一 tick 成对完成：
 *       退场开始一起出现，关门完成后（角色先隐藏）再一起消失；
 *   - 门内地板与门槛重叠，门槛处无透明缝。
 *
 * 三层：
 *   U) 纯 Node 单测：stub 注入 CharacterFlow / DoorStack，断言方向切换与同 tick 显隐；
 *   S) 静态断言：DoorStack 是唯一显隐入口、幂等只切一次、两层页面分工、接缝延伸、窗口冻结；
 *   R) 真实 app CDP：单门/单角色/单场景、门外 z-order=pet<door<scene、
 *      门开满暖色房间 + 两层门框外零 alpha、门槛无缝、关门半程场景仍在、
 *      收尾 scene 与 door 同 tick 隐藏、不切 2D。
 *
 * 用法：node scripts/exitdoor-e2e.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn, execSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const FLOW_JS = path.join(ROOT, 'src', 'main', 'CharacterFlow.js');
const STACK_JS = path.join(ROOT, 'src', 'main', 'DoorStack.js');
const DOOR3D_JS = path.join(ROOT, 'src', 'renderer', 'door', 'door3d.js');
const DOORWIN_JS = path.join(ROOT, 'src', 'main', 'DoorWindow.js');
const SCENEWIN_JS = path.join(ROOT, 'src', 'main', 'DoorSceneWindow.js');
const MAIN_JS = path.join(ROOT, 'main.js');

const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PORT = 9443;
const PROFILE = path.join(os.tmpdir(), 'lks-exitdoor-' + Date.now());
const OUT_DIR = path.join(ROOT, 'docs', 'acceptance', 'exitdoor');
const LOG_PATH = path.join(OUT_DIR, 'run.log');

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
    if (detail && typeof detail.then === 'function') {
      return detail.then(
        (d) => check(name, d !== false, typeof d === 'string' ? d : ''),
        (error) => check(name, false, error.message),
      );
    }
    check(name, detail !== false, typeof detail === 'string' ? detail : '');
  } catch (error) {
    check(name, false, error.message);
  }
}
function hasLog(needle, since = 0) {
  return logs.slice(since).some((l) => l.includes(needle));
}
function logIndex(needle, since = 0) {
  for (let i = since; i < logs.length; i += 1) if (logs[i].includes(needle)) return i;
  return -1;
}
/** 统计某段日志里出现过几次（只数日志行，不数单行内的重复子串） */
function logCount(needle, since = 0) {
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

/** CDP 调用超时保护：透明窗口上 captureScreenshot / eval 偶发挂起，不能把验收吊死 */
function withTimeout(promise, ms, tag) {
  return Promise.race([
    promise,
    sleep(ms).then(() => { throw new Error('timeout: ' + (tag || 'cdp')); }),
  ]);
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

function pump(child) {
  const onData = (buf) => {
    for (const l of String(buf).split(/\r?\n/)) if (l.trim()) logs.push(l);
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
}

async function readState(cdp) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const mark = logs.length;
    try {
      await withTimeout(cdp.eval(`window.pet3d.debug({ type: 'state' })`), 5000, 'state-eval');
    } catch (_) { /* 重试 */ }
    await sleep(200);
    const raw = logs.slice(mark).find((l) => l.includes('[e2e] state '));
    try {
      const parsed = JSON.parse(raw.slice(raw.indexOf('{')));
      if (parsed) return parsed;
    } catch (_) { /* 重试 */ }
  }
  return null;
}
const readInfo = (cdp) =>
  withTimeout(cdp.eval('window.__pet3d.ready.then(function (a) { return a.getInfo(); })'), 5000, 'info')
    .catch(() => null);

/** 门页面轻采样（scene / frame 通用）：关键点 RGBA + 角度 + 门槛过渡带扫描 */
const LAYER_PIXELS_FN = (layer) => `(async function () {
  const bridge = window.__door3d;
  if (!bridge || !bridge.ready) return null;
  const api = await bridge.ready;
  if (!api || !api.render || api.layer !== '${layer}') return null;
  api.render();
  const gl = api.getRenderer().getContext();
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const px = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  function at(nx, ny) {
    const x = Math.min(w - 1, Math.max(0, Math.round(nx * (w - 1))));
    const y = Math.min(h - 1, Math.max(0, Math.round((1 - ny) * (h - 1))));
    const i = (y * w + x) * 4;
    return [px[i], px[i + 1], px[i + 2], px[i + 3]];
  }
  // 门槛过渡带（门槛顶面 ≈382.8 .. scene 延伸带底边 ≈388.5，cssY 376..388）逐行平均 alpha。
  // 388.5 以下是门框底面区域（scene 层合法透明、由 frame 层门槛实体补齐），不在缝的判定范围。
  // readPixels 第 0 行是窗口底：buffer 行 = (1-ny)*h
  const band = [];
  const y0 = Math.round((1 - 388 / 420) * h), y1 = Math.round((1 - 376 / 420) * h);
  for (let y = y0; y <= y1; y++) {
    let sum = 0, n = 0;
    for (let x = Math.round(w * 0.40); x < Math.round(w * 0.58); x += 2) {
      sum += px[(y * w + x) * 4 + 3]; n++;
    }
    band.push(Math.round(sum / n));
  }
  return { w, h,
    // 门框外：两层都必须零 alpha（无矩形 / 灰底 / 地板延伸）
    outside: {
      topLeft: at(0.03, 0.03), topMid: at(0.35, 0.02), leftMid: at(0.02, 0.5),
      bottomLeft: at(0.03, 0.95), bottomLeftMid: at(0.30, 0.97), rightMid: at(0.95, 0.5),
    },
    // 门洞内关键点（避开右侧旋出的门板）
    inArch: { upper: at(0.42, 0.34), mid: at(0.42, 0.52), low: at(0.46, 0.68),
              seam: at(0.46, 0.915), seamLow: at(0.5, 0.925) },
    band,
    angles: api.getAngles(),
  };
})()`;
const readFramePixels = (cdp) =>
  withTimeout(cdp.eval(LAYER_PIXELS_FN('frame')), 6000, 'frame-pixels').catch(() => null);
const readScenePixels = (cdp) =>
  withTimeout(cdp.eval(LAYER_PIXELS_FN('scene')), 6000, 'scene-pixels').catch(() => null);

/** 门页面重帧：完整 readPixels + base64（只在关键时刻调，用于合成验收 PNG） */
const LAYER_FRAME_FN = (layer) => `(async function () {
  const bridge = window.__door3d;
  if (!bridge || !bridge.ready) return null;
  const api = await bridge.ready;
  if (!api || !api.render || api.layer !== '${layer}') return null;
  api.render();
  const gl = api.getRenderer().getContext();
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const px = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  let bin = '';
  const CH = 32768;
  for (let i = 0; i < px.length; i += CH) {
    bin += String.fromCharCode.apply(null, px.subarray(i, i + CH));
  }
  return { w, h, rgba: btoa(bin), angles: api.getAngles() };
})()`;
const readLayerFrame = (cdp, layer) =>
  withTimeout(cdp.eval(LAYER_FRAME_FN(layer)), 8000, 'frame').catch(() => null);

/* ---------- Win32 z-order（PowerShell，十进制 HWND 从顶到底） ---------- */

function win32ZOrder(pid) {
  const ps = `
$ProgressPreference = 'SilentlyContinue'
$sig = '[DllImport("user32.dll")] public static extern IntPtr GetTopWindow(IntPtr h);
[DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint c);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);'
$t = Add-Type -MemberDefinition $sig -Name W$pid -Namespace Win -PassThru
$h = $t::GetTopWindow([IntPtr]::Zero)
$out = @()
while ($h -ne [IntPtr]::Zero) {
  $p = [uint32]0
  [void]$t::GetWindowThreadProcessId($h, [ref]$p)
  if ($p -eq ${pid} -and $t::IsWindowVisible($h)) { $out += ([int64]$h).ToString() }
  $h = $t::GetWindow($h, 2)
}
$out -join ','
`;
  const b64 = Buffer.from(ps, 'utf16le').toString('base64');
  try {
    const out = execSync(
      `powershell -NoProfile -NonInteractive -EncodedCommand ${b64}`,
      { encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'ignore'] },
    );
    return out.trim().split(',').filter(Boolean);
  } catch (error) {
    line('  [zorder] PowerShell 失败：' + (error && error.message));
    return null;
  }
}

/* ---------- PNG 编码（无第三方依赖，从 interior-shot.js 同款） ---------- */

function encodePng(width, height, rgb) {
  const zlib = require('node:zlib');
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 3;
      const d = y * (width * 4 + 1) + 1 + x * 4;
      raw[d] = rgb[s];
      raw[d + 1] = rgb[s + 1];
      raw[d + 2] = rgb[s + 2];
      raw[d + 3] = 255;
    }
  }
  const table = encodePng.table || (encodePng.table = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    return t;
  })());
  const crc = (buf) => {
    let c = -1;
    for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc(body), 0);
    return Buffer.concat([len, body, crcBuf]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 1 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** 门页面帧合成到纯色底。
 * readPixels(gl.RGBA) 返回 R,G,B,A 字节序（不是 toBitmap 的 BGRA）；
 * WebGL 默认 premultipliedAlpha:true —— buffer 是预乘的，直接叠加 + 底色*(1-a)，
 * 再乘一次 a 会把半透明柔光错误压暗。readPixels 第 0 行是窗口底，先翻转。 */
function compositeFrame(frame, bg) {
  if (!frame || !frame.rgba) return null;
  const w = frame.w, h = frame.h;
  const raw = Buffer.from(frame.rgba, 'base64');
  const rgb = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    const srcY = h - 1 - y; // 翻转
    for (let x = 0; x < w; x++) {
      const s = (srcY * w + x) * 4;
      const d = (y * w + x) * 3;
      const a = raw[s + 3] / 255;
      const [br, bgc, bb] = bg;
      rgb[d] = Math.min(255, Math.round(raw[s] + br * (1 - a)));
      rgb[d + 1] = Math.min(255, Math.round(raw[s + 1] + bgc * (1 - a)));
      rgb[d + 2] = Math.min(255, Math.round(raw[s + 2] + bb * (1 - a)));
    }
  }
  return encodePng(w, h, rgb);
}
const saveFrame = (frame, name, bg) => {
  const png = compositeFrame(frame, bg || [244, 239, 230]);
  if (png) fs.writeFileSync(path.join(OUT_DIR, name), png);
  return Boolean(png);
};

/* ---------------- U) 纯 Node 单测：stub 注入 CharacterFlow ---------------- */

function makeStubs() {
  const calls = [];
  const bounds = { x: 500, y: 200, width: 420, height: 420 };
  let hidden = false;

  const petWindow = {
    isDestroyed: () => false,
    getBounds: () => ({ ...bounds }),
    setPosition: (x, y) => { bounds.x = x; bounds.y = y; },
    setBounds: (b) => Object.assign(bounds, b),
    showInactive: () => { hidden = false; calls.push(['pet.show']); },
    hide: () => { hidden = true; calls.push(['pet.hide']); },
    setAlwaysOnTop: () => {},
    moveTop: () => calls.push(['pet.moveTop']),
    setIgnoreMouseEvents: () => {},
    isVisible: () => !hidden,
    webContents: { send: (_t, p) => calls.push(['pet.send', p.type]) },
  };

  const doorWindow = {
    win: null,
    size: 420,
    centerBounds: () => ({ x: 500, y: 200 }),
    getAnchor: () => ({ centerX: 710, doorBottomY: 590 }),
    ensure: async () => true,
    show: () => calls.push(['door.show']),
    hide: () => calls.push(['door.hide']),
    raise: () => calls.push(['door.moveTop']),
    command: async (a, d) => { calls.push(['door.command', a, d]); return true; },
    close: async (o) => { calls.push(['door.close', o && o.durationMs, o && o.keepVisible]); return true; },
    setEdgeHandler: () => {},
  };

  const sceneWindow = {
    ensure: async () => true,
    show: () => calls.push(['scene.show']),
    hide: () => calls.push(['scene.hide']),
    raise: () => calls.push(['scene.moveTop']),
  };

  return { petWindow, doorWindow, sceneWindow, calls, bounds };
}

/** kinds 里连续出现 a→b→c 的次数 */
function countSeq(kinds, a, b, c) {
  let n = 0;
  for (let i = 0; i < kinds.length - 2; i += 1) {
    if (kinds[i] === a && kinds[i + 1] === b && kinds[i + 2] === c) n += 1;
  }
  return n;
}

function stubFlow(stubs) {
  const CharacterFlow = require(FLOW_JS);
  const flow = new CharacterFlow({
    petWindow: stubs.petWindow,
    doorWindow: stubs.doorWindow,
    sceneWindow: stubs.sceneWindow,
    size: 420,
    speed: 5000,
    log: () => {},
  });
  // stub 环境没有 electron screen：几何换算全部走「原样返回」的假工作区
  flow.clampBounds = (b) => b;
  flow.doorWorkArea = () => ({ x: 0, y: 0, width: 2000, height: 1000 });
  flow.primaryWorkArea = () => ({ x: 0, y: 0, width: 2000, height: 1000 });
  return flow;
}

function unitChecks() {
  line('');
  line('=== U) 单测：stub 注入 CharacterFlow / DoorStack，断言方向切换与同 tick 显隐 ===');
  const assert = require('node:assert');

  const u1 = safe('U1) 退场：showAll(pet-above) → 开门 → 到门槛前 restackDoorAbovePet（一次）→ 关门 keepVisible → 先藏角色 → hideAll（door+scene 同 tick）', async () => {
    const s = makeStubs();
    const flow = stubFlow(s);
    const result = await flow.exit();
    const kinds = s.calls.map((c) => c.join(':'));
    line('  [U1] 调用序列: ' + JSON.stringify(s.calls));
    assert.ok(result.ok === true, 'exit 成功');
    assert.ok(kinds[0] === 'door.show' && kinds[1] === 'scene.show',
      'scene 与 doorFrame 同一 tick 一起出现（相邻两条）');
    assert.ok(kinds.indexOf('door.command:open:700') > 1, '先 showAll 再发开门指令');
    // 初始 pet-above：scene → door → pet
    const openIdx = kinds.indexOf('door.command:open:700');
    const head = kinds.slice(0, openIdx);
    const hs = head.indexOf('scene.moveTop');
    const hd = head.indexOf('door.moveTop');
    const hp = head.indexOf('pet.moveTop');
    assert.ok(hs >= 0 && hd > hs && hp > hd, '退场初始 pet-above（scene<door<pet）');
    // 到门槛前切一次 door-above
    assert.strictEqual(countSeq(kinds, 'scene.moveTop', 'pet.moveTop', 'door.moveTop'), 1,
      'door-above 只切一次');
    const closeIdx = kinds.findIndex((k) => k.startsWith('door.close:'));
    assert.ok(closeIdx > openIdx, '关门在开门之后');
    assert.ok(s.calls[closeIdx][2] === true, '关门 keepVisible:true（不许 DoorWindow 单独 hide）');
    const ph = kinds.indexOf('pet.hide');
    const dh = kinds.indexOf('door.hide');
    const sh = kinds.indexOf('scene.hide');
    assert.ok(ph > closeIdx, '角色隐藏在关门之后');
    assert.ok(dh === sh - 1, 'doorFrame 与 scene 同一 tick 一起隐藏（相邻两条）');
    assert.ok(dh > ph, '角色隐藏后最后再隐藏 scene+doorFrame');
    return '序列 door.show+scene.show→open→…→restackDoorAbovePet→close(keepVisible)→pet.hide→door.hide+scene.hide';
  });

  const u2 = safe('U2) 出场：showAll(door-above) → 开门 → 角色 show → enforce → 走出 26px restackPetAboveDoor（一次）→ 关门 → hideAll', async () => {
    const s = makeStubs();
    const flow = stubFlow(s);
    const result = await flow.enter();
    const kinds = s.calls.map((c) => c.join(':'));
    line('  [U2] 调用序列: ' + JSON.stringify(s.calls));
    assert.ok(result.ok === true, 'enter 成功');
    assert.ok(kinds[0] === 'door.show' && kinds[1] === 'scene.show',
      'scene 与 doorFrame 同一 tick 一起出现');
    const openIdx = kinds.indexOf('door.command:open:1200');
    assert.ok(openIdx > 1, '先 showAll 再发开门指令');
    // 初始 door-above：scene → pet → door
    const head = kinds.slice(0, openIdx);
    const hs = head.indexOf('scene.moveTop');
    const hp = head.indexOf('pet.moveTop');
    const hd = head.indexOf('door.moveTop');
    assert.ok(hs >= 0 && hp > hs && hd > hp, '出场初始 door-above（scene<pet<door）');
    const petShow = kinds.indexOf('pet.show');
    assert.ok(petShow > openIdx, '角色在门开之后才出现（从门后出来）');
    // 角色 show 后会 enforce 一次（不打切换日志），随后走出 26px 切 pet-above
    assert.strictEqual(countSeq(kinds, 'scene.moveTop', 'door.moveTop', 'pet.moveTop'), 1,
      'pet-above 只切一次');
    const dh = kinds.indexOf('door.hide');
    const sh = kinds.indexOf('scene.hide');
    assert.ok(dh >= 0 && sh === dh + 1, 'doorFrame 与 scene 同一 tick 一起隐藏');
    assert.ok(!kinds.includes('pet.hide'), '出场角色留在桌面，不隐藏');
    return '序列 door.show+scene.show→open→pet.show→enforce→…→restackPetAboveDoor→close→door.hide+scene.hide';
  });

  safe('U3) DoorStack 方向层级：showAll 的 moveTop 顺序 scene→pet→door（door-above）/ scene→door→pet（pet-above）', () => {
    const DoorStack = require(STACK_JS);
    const s = makeStubs();
    const stack = new DoorStack({ petWindow: s.petWindow, doorWindow: s.doorWindow, sceneWindow: s.sceneWindow });
    s.calls.length = 0;
    stack.showAll(DoorStack.DOOR_ABOVE);
    const k1 = s.calls.map((c) => c.join(':'));
    assert.deepStrictEqual(k1,
      ['door.show', 'scene.show', 'scene.moveTop', 'pet.moveTop', 'door.moveTop'],
      'door-above：scene 最底、door 最顶：' + k1.join(','));
    s.calls.length = 0;
    stack.restackPetAboveDoor();
    const k2 = s.calls.map((c) => c.join(':'));
    assert.deepStrictEqual(k2, ['scene.moveTop', 'door.moveTop', 'pet.moveTop'],
      'pet-above：scene 最底、pet 最顶：' + k2.join(','));
    return 'scene 永远最先 raise；door-above=scene→pet→door，pet-above=scene→door→pet';
  });

  safe('U4) DoorStack 幂等：同 mode 不重排；enforce 重排但不改 mode、不打切换日志', () => {
    const DoorStack = require(STACK_JS);
    const s = makeStubs();
    const stack = new DoorStack({ petWindow: s.petWindow, doorWindow: s.doorWindow, sceneWindow: s.sceneWindow });
    stack.showAll(DoorStack.DOOR_ABOVE);
    s.calls.length = 0;
    const r1 = stack.restackDoorAbovePet(); // 同 mode
    assert.strictEqual(r1, false, '同 mode restack 返回 false');
    assert.strictEqual(s.calls.length, 0, '同 mode 不产生任何 moveTop（不反复切、不闪帧）');
    s.calls.length = 0;
    stack.enforce();
    assert.strictEqual(s.calls.length, 3, 'enforce 重排三层');
    assert.strictEqual(stack.getMode(), DoorStack.DOOR_ABOVE, 'enforce 不改 mode');
    const r2 = stack.restackPetAboveDoor();
    assert.strictEqual(r2, true, 'mode 变化才重排');
    const r3 = stack.restackPetAboveDoor();
    assert.strictEqual(r3, false, '再次同 mode 不再切（只切一次）');
    return 'restack 幂等；enforce 仅强化不改 mode';
  });

  safe('U5) 门槛抬升曲线不变：THRESHOLD_LIFT/RAMP 冻结；方向阈值 26px', () => {
    const CharacterFlow = require(FLOW_JS);
    assert.ok(CharacterFlow.THRESHOLD_LIFT_PX > 0, 'THRESHOLD_LIFT_PX=' + CharacterFlow.THRESHOLD_LIFT_PX);
    assert.strictEqual(CharacterFlow.THRESHOLD_RAMP_PX, 24, 'THRESHOLD_RAMP_PX=24');
    assert.strictEqual(CharacterFlow.PET_ABOVE_AFTER_PX, 26, '出场翻层距离 26px');
    assert.strictEqual(CharacterFlow.DOOR_CLOSE_AFTER_PX, 120, '离门口 120px 关门');
    return 'LIFT=' + CharacterFlow.THRESHOLD_LIFT_PX + ' RAMP=24 出场翻层=26px';
  });

  return u1.then(() => u2);
}

/* ---------------- S) 静态断言 ---------------- */

function staticChecks() {
  line('');
  line('=== S) 静态断言：DoorStack 唯一显隐 / 幂等只切一次 / 两层分工 / 接缝延伸 ===');
  const assert = require('node:assert');
  const fs2 = require('node:fs');
  const flow = fs2.readFileSync(FLOW_JS, 'utf8');
  const stackSrc = fs2.readFileSync(STACK_JS, 'utf8');
  const door3d = fs2.readFileSync(DOOR3D_JS, 'utf8');
  const doorWin = fs2.readFileSync(DOORWIN_JS, 'utf8');
  const sceneWin = fs2.readFileSync(SCENEWIN_JS, 'utf8');
  const main = fs2.readFileSync(MAIN_JS, 'utf8');
  const doorHtml = fs2.readFileSync(path.join(ROOT, 'door.html'), 'utf8');
  const doorSceneHtml = fs2.readFileSync(path.join(ROOT, 'door-scene.html'), 'utf8');

  const exitSeg = flow.slice(flow.indexOf('  async exit() {'), flow.indexOf('CharacterFlow.EDGE_MARGIN'));
  const enterSeg = flow.slice(flow.indexOf('async enter(options) {'), flow.indexOf('  /**\n   * 退场：'));

  safe('S1) exit()：openDoor(700,{mode:PET_ABOVE}) 先于 walk；先藏角色再 hideAll；关门 keepVisible', () => {
    const openAt = exitSeg.indexOf('await this.openDoor(700');
    const walkAt = exitSeg.indexOf('await this.walkToBounds(target');
    assert.ok(openAt >= 0 && walkAt > openAt, 'openDoor(700) 在 walkToBounds 之前');
    assert.ok(exitSeg.includes('DoorStack.PET_ABOVE'), '退场初始 pet 在 doorFrame 上');
    assert.ok(exitSeg.includes('this.doorStack.restackDoorAbovePet()'), '到门槛前切 doorFrame 到上');
    const petHideAt = exitSeg.indexOf('this.petWindow.hide()');
    const hideAllAt = exitSeg.indexOf('this.doorStack.hideAll()');
    assert.ok(petHideAt > 0 && hideAllAt > petHideAt, '角色隐藏后才 hideAll（scene 最后收）');
    assert.ok(exitSeg.includes('await this.closeDoor(700)'), '关门调用');
    return 'openDoor→walk→restackDoorAbovePet→close→pet.hide→hideAll';
  });

  safe('S2) 唯一显隐入口：CharacterFlow 不再单独 show/hide scene 或 door，全部走 doorStack', () => {
    assert.ok(!flow.includes('this.sceneWindow.show()'), '无 scene 单独 show');
    assert.ok(!flow.includes('this.sceneWindow.hide()'), '无 scene 单独 hide');
    assert.ok(!flow.includes('this.doorWindow.show()'), '无 doorFrame 单独 show');
    assert.ok(!flow.includes('this.doorWindow.hide()'), '无 doorFrame 单独 hide');
    assert.ok(flow.includes('this.doorStack.showAll('), '显示统一经 showAll');
    assert.ok(flow.includes('this.doorStack.hideAll()'), '隐藏统一经 hideAll');
    return 'scene/door 的显隐只经 DoorStack.showAll/hideAll';
  });

  safe('S3) 出场语义：openDoor(1200,{mode:DOOR_ABOVE}) → 角色 show → enforce → 走出 26px restackPetAboveDoor', () => {
    assert.ok(enterSeg.includes('await this.openDoor(1200, { mode: DoorStack.DOOR_ABOVE })'),
      '出场初始 doorFrame 在 pet 上');
    const petShowAt = enterSeg.indexOf('this.petWindow.showInactive()');
    const enforceAt = enterSeg.indexOf('this.doorStack.enforce()');
    assert.ok(petShowAt > 0 && enforceAt > petShowAt, '角色 show 后同步 enforce 把门压回上面');
    assert.ok(enterSeg.includes('this.doorStack.restackPetAboveDoor()'), '走出 26px 切 pet 到上');
    assert.ok(enterSeg.includes('PET_ABOVE_AFTER_PX'), '使用 26px 阈值');
    assert.ok(enterSeg.includes('this.doorStack.hideAll()'), '收尾 hideAll');
    return 'openDoor(DOOR_ABOVE)→pet.show→enforce→restackPetAboveDoor→hideAll';
  });

  safe('S4) DoorStack：五个入口齐全；showAll/hideAll 内两窗口同步成对；restack 幂等；scene 永远最先 raise；无 setTimeout', () => {
    ['showAll(', 'hideAll(', 'restack(', 'restackPetAboveDoor(', 'restackDoorAbovePet(']
      .forEach((m) => assert.ok(stackSrc.includes(m), 'DoorStack 缺少 ' + m));
    // showAll：door.show 紧挨 scene.show（用带 { 的方法定义做锚点，避开文件头注释）
    const showSeg = stackSrc.slice(stackSrc.indexOf('showAll(mode) {'), stackSrc.indexOf('hideAll() {'));
    const dShow = showSeg.indexOf('this.doorWindow.show()');
    const sShow = showSeg.indexOf('this.sceneWindow.show()');
    assert.ok(dShow >= 0 && sShow > dShow && showSeg.slice(dShow, sShow).indexOf('await') === -1,
      'showAll 内两个 show 相邻、中间无 await（同一 tick）');
    const hideSeg = stackSrc.slice(stackSrc.indexOf('hideAll() {'), stackSrc.indexOf('restack(mode) {'));
    const dHide = hideSeg.indexOf('this.doorWindow.hide()');
    const sHide = hideSeg.indexOf('this.sceneWindow.hide()');
    assert.ok(dHide >= 0 && sHide > dHide && hideSeg.slice(dHide, sHide).indexOf('await') === -1,
      'hideAll 内两个 hide 相邻、中间无 await（同一 tick）');
    assert.ok(stackSrc.includes('if (this.mode === m) return false;'), 'restack 幂等（同 mode 直接返回）');
    const applySeg = stackSrc.slice(stackSrc.indexOf('_apply(mode, logSwitch)'));
    const sceneRaise = applySeg.indexOf('this.sceneWindow.raise()');
    const petRaise = applySeg.indexOf('this._raisePet()');
    const doorRaise = applySeg.indexOf('this.doorWindow.raise()');
    assert.ok(sceneRaise >= 0 && sceneRaise < petRaise && sceneRaise < doorRaise,
      'scene 永远最先 raise（最底）');
    assert.ok(!stackSrc.includes('setTimeout'), 'DoorStack 内无 setTimeout');
    return 'showAll/hideAll 同 tick 成对；restack 幂等；scene 恒最底；无定时器';
  });

  safe('S5) door3d 分层：frame 层无 interior、scene 层不画门模型、接缝延伸常量、120°/配色冻结', () => {
    assert.ok(door3d.includes("const LAYER = window.__DOOR_LAYER__ === 'scene' ? 'scene' : 'frame';"), '层标志读取');
    assert.ok(door3d.includes("if (LAYER === 'frame') scene.add(model);"), '只有 frame 层把模型加入场景');
    const sceneBranch = door3d.slice(door3d.indexOf("if (LAYER === 'scene')"), door3d.indexOf('/* ---------------- frame 层'));
    assert.ok(!sceneBranch.includes('scene.add(model)'), 'scene 层不画门（无第二扇门）');
    assert.ok(door3d.includes('floorExtendY: -1.01'), '地板延伸常量（与门槛顶面重叠）');
    assert.ok(door3d.includes('openAngle: (Math.PI * 2) / 3'), '开门 120° 不变');
    assert.ok(door3d.includes('wallNear: 0xc9a276') && door3d.includes('wallFar: 0xb98a5e'), '暖色后墙渐变');
    assert.ok(door3d.includes('floorNear: 0xd8b58a') && door3d.includes('floorFar: 0xa97b52'), '暖色地板渐变');
    assert.ok(door3d.includes("side: 0xb08a62") && door3d.includes('ceil: 0xc7a37a'), '左右侧壁 + 拱顶');
    assert.ok(door3d.includes('warm: 0xffb070'), '门内暖光色不变');
    assert.ok(door3d.includes('maskScale: 1.028') && door3d.includes('ReplaceStencilOp'), 'stencil 拱形裁切（门框外零像素）');
    assert.ok(door3d.includes('door_final_colored.glb'), 'GLB 模型不变');
    assert.ok(!door3d.includes('setPetBehind'), 'setPetBehind 机制已删');
    return 'INTERIOR 常量 / stencil / 120° / GLB 未动；两层分工清晰';
  });

  safe('S6) 页面分工：door.html 只有门 canvas（frame），door-scene.html 只有房间 canvas（scene）', () => {
    assert.ok(doorHtml.includes('layer-flag.js'), 'door.html 加载 layer-flag（默认 frame）');
    assert.ok(!doorHtml.includes('data-layer="scene"'), 'door.html 不是 scene 层');
    assert.ok(doorSceneHtml.includes('data-layer="scene"'), 'door-scene.html 是 scene 层');
    assert.ok(doorSceneHtml.includes('id="door-spot"'), '地面光斑在 scene 层页面');
    assert.ok(!doorSceneHtml.includes('DoorController'), 'scene 层页面无门动画控制器');
    return '门与房间分别在两个页面，互不混画';
  });

  safe('S7) 窗口冻结 + debug 读数：穿透/420/keepVisible/同 bounds；state 含 doorStackMode + 三层 HWND', () => {
    assert.ok(doorWin.includes("setIgnoreMouseEvents(true, { forward: true })"), '门窗口点击穿透');
    assert.ok(doorWin.includes('focusable: false'), '门窗口纯视觉层');
    assert.ok(doorWin.includes('const SIZE = 420;'), '门窗口 420');
    assert.ok(doorWin.includes("if (opts.keepVisible !== true) this.hide();"), 'close 支持 keepVisible');
    assert.ok(!doorWin.includes('setPetBehind'), 'DoorWindow 无 setPetBehind');
    assert.ok(sceneWin.includes("setIgnoreMouseEvents(true, { forward: true })"), '场景窗口点击穿透');
    assert.ok(sceneWin.includes('focusable: false'), '场景窗口纯视觉层');
    assert.ok(sceneWin.includes('const SIZE = 420;'), '场景窗口 420');
    assert.ok(sceneWin.includes('placeAtCenter()'), '场景窗口与门窗口同 bounds 居中');
    assert.ok(sceneWin.includes('raise()'), '场景窗口支持 raise');
    assert.ok(main.includes('doorStackMode: doorStack ? doorStack.getMode() : null'), 'state 含 doorStackMode');
    assert.ok(main.includes('doorSceneVisible: Boolean('), 'state 含 doorSceneVisible');
    assert.ok(main.includes('hwnds: {'), 'state 含三层窗口 HWND');
    assert.ok(main.includes('doorStack = new DoorStack({'), 'main 创建唯一 DoorStack');
    assert.ok(main.includes('sceneWindow: doorSceneWindow'), 'CharacterFlow 收到场景窗口');
    return '两层窗口穿透/420/居中/keepVisible + debug 三层读数全部保留';
  });
}

/* ---------------- R) 真实 3D app ---------------- */

async function realApp() {
  line('');
  line('=== R) 真实 3D app：方向层级 z-order + 场景同 tick 显隐 + 门槛无缝 ===');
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
  let cdpDoor = null;
  let cdpScene = null;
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
    await cdp3d.ready;
    await cdp3d.send('Runtime.enable');
    await cdp3d.send('Page.enable');

    const arrived = await waitFor(() => hasLog('桌面待机 = 3D Idle'), 45000, '3D Idle');
    await sleep(900);
    if (!arrived) { check('R0) 真实 3D app 启动', false, '没等到 3D Idle'); return; }
    check('R0) 真实 3D app 启动并到达 3D Idle', true);

    /* ---- 准备态退场 + 再入场（保证门/场景页面就绪，同时验证出场方向层级） ---- */
    let mark = logs.length;
    await cdp3d.eval(`window.pet3d.debug({ type: 'exit' })`);
    const prepped = await waitFor(() => hasLog('[3d] 退场完成', mark), 30000, '准备态退场');
    check('R-pre) 准备态退场完成（门/场景窗口已创建加载）', prepped);
    await sleep(600);

    mark = logs.length;
    await cdp3d.eval(`window.pet3d.debug({ type: 'arrival' })`);
    const reentered = await waitFor(() => hasLog('桌面待机 = 3D Idle', mark), 40000, '再入场');
    const enterDoorTopIdx = logIndex('[flow] layer door-top', mark);
    const enterPetTopIdx = logIndex('[flow] layer pet-top', mark);
    const enterDoorTopCount = logCount('[flow] layer door-top', mark);
    const enterPetTopCount = logCount('[flow] layer pet-top', mark);
    check('R-pre2) 再入场回右下角 + 出场层级方向：door-top → pet-top 各一次（门后出来，走出 26px 翻层）',
      reentered && enterDoorTopCount === 1 && enterPetTopCount === 1 &&
        enterDoorTopIdx >= 0 && enterPetTopIdx > enterDoorTopIdx,
      'door-top=' + enterDoorTopCount + '@' + enterDoorTopIdx + ' pet-top=' + enterPetTopCount + '@' + enterPetTopIdx);
    await sleep(900);
    if (!reentered) { line('  [fatal] 再入场未完成，跳过正式退场'); return; }

    /* ---- 页面数与两层就绪 ---- */
    const targets2 = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
    const doorTargets = targets2.filter((x) => x.url.includes('door.html'));
    const sceneTargets = targets2.filter((x) => x.url.includes('door-scene.html'));
    const petTargets = targets2.filter((x) => x.url.includes('pet3d.html'));
    check('R1) 单门单角色单场景：door.html×1、door-scene.html×1、pet3d.html×1',
      doorTargets.length === 1 && sceneTargets.length === 1 && petTargets.length === 1,
      'door=' + doorTargets.length + ' scene=' + sceneTargets.length + ' pet=' + petTargets.length);
    if (doorTargets.length !== 1 || sceneTargets.length !== 1) { line('  [fatal] 页面数异常'); return; }
    cdpDoor = new CDP(doorTargets[0].webSocketDebuggerUrl);
    await cdpDoor.ready;
    await cdpDoor.send('Runtime.enable');
    cdpScene = new CDP(sceneTargets[0].webSocketDebuggerUrl);
    await cdpScene.ready;
    await cdpScene.send('Runtime.enable');

    const layerFrame = await cdpDoor.eval(
      'window.__door3d ? window.__door3d.ready.then(function (s) { return s ? s.layer : null }) : null',
    );
    const layerScene = await cdpScene.eval(
      'window.__door3d ? window.__door3d.ready.then(function (s) { return s ? s.layer : null }) : null',
    );
    check('R2) 两层 3D 场景就绪且层标志正确（frame / scene）',
      layerFrame === 'frame' && layerScene === 'scene',
      'frame=' + layerFrame + ' scene=' + layerScene);

    /* ---- 正式退场：高频轮询时间线（frame 角度 + 两层像素 + 可见性/层级状态） ---- */
    mark = logs.length;
    const tExit = Date.now();
    const samples = [];
    let openFrameDoor = null;
    let openFrameScene = null;
    let halfFrameDoor = null;
    let halfSampleScene = null;
    let closedFrameDoor = null;
    let closedSampleScene = null;
    let zOrder = null;
    let zOrderMode = null;
    let firstOpenSeen = false;
    const pollPromise = (async () => {
      let stateTick = 0;
      for (;;) {
        const at = Date.now() - tExit;
        const fpx = await readFramePixels(cdpDoor);
        const spx = await readScenePixels(cdpScene);
        const info = await readInfo(cdp3d);
        let vis = null;
        stateTick += 1;
        if (stateTick % 3 === 0) {
          vis = await readState(cdp3d);
        }
        samples.push({ at, angles: fpx && fpx.angles, mode: info && info.mode, fpx, spx, vis });
        // 关键时刻就地抓重帧（门状态稍纵即逝，事后补拍会失真）
        if (fpx && fpx.angles) {
          const a = fpx.angles;
          if (!firstOpenSeen && a.current >= a.open - 0.06) {
            firstOpenSeen = true;
            // 门开满：此时角色还在门外（退场初始 pet-above），抓 z-order 硬证据
            openFrameDoor = await readLayerFrame(cdpDoor, 'frame');
            openFrameScene = await readLayerFrame(cdpScene, 'scene');
            zOrder = win32ZOrder(child.pid);
            zOrderMode = 'pet-above';
          }
          if (firstOpenSeen && !halfFrameDoor && at > 1500 && a.current < a.open - 0.15) {
            await sleep(280); // 关门刚开始，稍等门板扫过角色半程再抓
            halfFrameDoor = await readLayerFrame(cdpDoor, 'frame');
            halfSampleScene = await readScenePixels(cdpScene);
          }
          if (firstOpenSeen && !closedFrameDoor && at > 3000 && a.current <= a.closed + 0.03) {
            closedFrameDoor = await readLayerFrame(cdpDoor, 'frame');
            closedSampleScene = await readScenePixels(cdpScene);
          }
        }
        if (closedFrameDoor && closedSampleScene) {
          // 门已关满：继续采几轮可见性，等角色/门/场景一起隐藏
          for (let i = 0; i < 14; i++) {
            await sleep(150);
            const v = await readState(cdp3d);
            samples.push({ at: Date.now() - tExit, vis: v });
            if (v && !v.doorVisible && !v.doorSceneVisible) break;
          }
          break;
        }
        if (at > 26000) break;
        await sleep(60);
      }
    })();

    await cdp3d.eval(`window.pet3d.debug({ type: 'exit' })`);
    await pollPromise;

    /* ---- 时间线分析 ---- */
    const withAngles = samples.filter((s) => s.angles);
    const withModes = samples.filter((s) => s.mode);
    const firstMove = withAngles.find((s) => s.angles.current > s.angles.closed + 0.05);
    const firstOpen = withAngles.find((s) => s.angles.current >= s.angles.open - 0.06);
    const firstWalk = withModes.find((s) => s.mode === 'walk');
    const closeStart = withAngles.find((s) => s.at > 1500 && s.angles.current < s.angles.open - 0.15);

    check('R3) 触发退场后门立即出现并开始开门（<900ms 内门板已在转）',
      Boolean(firstMove) && firstMove.at < 900,
      '门板开始转动距触发 ' + (firstMove ? firstMove.at : -1) + 'ms（采样 ' + samples.length + ' 轮）');
    // 采样稀疏时「门开满」与「起步」可能落在同一帧；用「起步前的 mode 全 idle +
    // 产品日志 doorReady 早于 walk.start」双重证明，而不是要求存在开满前的 idle 帧。
    const modesBeforeWalk = firstWalk
      ? withModes.filter((s) => s.at < firstWalk.at) : [];
    const doorReadyIdx = logIndex('[flow] exit.doorReady', mark);
    const firstWalkLogIdx = logIndex('[flow] walk.start', mark);
    const beforeWalkIdle = modesBeforeWalk.every((s) => s.mode === 'idle');
    check('R4) 门开到 120° 之前角色未起步（起步前 mode 恒 idle；日志 doorReady 早于 walk.start）',
      Boolean(firstOpen) && Boolean(firstWalk) &&
        firstWalk.at >= firstOpen.at - 150 && beforeWalkIdle &&
        doorReadyIdx >= 0 && firstWalkLogIdx > doorReadyIdx,
      '开门完成 +' + (firstOpen ? firstOpen.at : -1) + 'ms，起步 +' +
        (firstWalk ? firstWalk.at : -1) + 'ms；起步前采样 ' + modesBeforeWalk.length +
        ' 点（全 idle=' + beforeWalkIdle + '）；日志 doorReady@' + doorReadyIdx +
        ' < walk.start@' + firstWalkLogIdx);

    /* ---- 门开满：两层像素 ---- */
    const sceneSnap = (samples.find((s) => s.spx && s.fpx && s.fpx.angles &&
      s.fpx.angles.current >= s.fpx.angles.open - 0.06) || samples.find((s) => s.spx && s.spx.inArch) || {}).spx;
    const frameSnap = (samples.find((s) => s.fpx && s.fpx.angles &&
      s.fpx.angles.current >= s.fpx.angles.open - 0.06) || {}).fpx;

    const sceneArchVals = sceneSnap ? [sceneSnap.inArch.mid, sceneSnap.inArch.low] : [];
    const sceneArchOpaque = sceneSnap && sceneArchVals.every((p) => p[3] >= 240);
    const sceneArchWarm = sceneSnap && sceneArchVals.every((p) => p[0] > p[2] && p[0] > 120);
    const depthDelta = sceneSnap
      ? Math.max(
          Math.abs(sceneSnap.inArch.mid[0] - sceneSnap.inArch.low[0]),
          Math.abs(sceneSnap.inArch.mid[1] - sceneSnap.inArch.low[1]),
        )
      : 0;
    check('R5) 门后是完整暖色房间（scene 层）：门洞不透明、暖色、有纵深',
      Boolean(sceneSnap) && sceneArchOpaque && sceneArchWarm && depthDelta > 8,
      sceneSnap ? 'inArch=' + JSON.stringify(sceneSnap.inArch) + ' 纵深Δ=' + depthDelta.toFixed(0) : '无像素');

    const outsideClear = (snap) => {
      if (!snap) return false;
      return Object.values(snap.outside).every((p) => p[3] <= 10);
    };
    check('R6) 门框外零像素：scene 层 + frame 层四角/边缘全部透明（无矩形/灰底/地板延伸）',
      outsideClear(sceneSnap) && outsideClear(frameSnap),
      'scene outside=' + JSON.stringify(sceneSnap && sceneSnap.outside) +
      ' frame outside=' + JSON.stringify(frameSnap && frameSnap.outside));

    /* ---- 门槛接缝：scene 层过渡带扫描 ---- */
    const band = sceneSnap && sceneSnap.band ? sceneSnap.band : null;
    const bandSeamCount = band ? band.filter((a) => a < 60).length : -1;
    const seamPt = sceneSnap && sceneSnap.inArch.seam ? sceneSnap.inArch.seam : null;
    const seamPtOpaque = seamPt ? seamPt[3] >= 240 : false;
    check('R7) 门槛与地板无透明缝：scene 层门槛过渡带（cssY 376..388）逐行 alpha≥60，门槛处有延伸带像素',
      band && bandSeamCount === 0 && seamPtOpaque,
      'band=' + (band ? band.length + ' 行，透明行 ' + bandSeamCount + ' 个' : '无') +
      ' seam=' + JSON.stringify(seamPt));

    /* ---- z-order：退场门开满时 pet 在最顶（角色在门外不被门框挡） ---- */
    const sMid = await readState(cdp3d);
    const hwnds = sMid && sMid.hwnds;
    let zOk = false;
    let zDetail = 'zOrder=' + (zOrder ? zOrder.join('<') : 'null') +
      ' hwnds=' + JSON.stringify(hwnds) + ' 采样层级=' + zOrderMode;
    if (zOrder && hwnds && hwnds.door && hwnds.pet && hwnds.scene) {
      const iDoor = zOrder.indexOf(hwnds.door);
      const iPet = zOrder.indexOf(hwnds.pet);
      const iScene = zOrder.indexOf(hwnds.scene);
      // 数值小 = 更靠顶；退场初始 pet-above → pet 最顶、scene 最底
      zOk = iDoor >= 0 && iPet >= 0 && iScene >= 0 && iPet < iDoor && iDoor < iScene;
      zDetail += ' → pet[' + iPet + '] < door[' + iDoor + '] < scene[' + iScene + ']（数值小=更靠顶）';
    }
    check('R8) 退场门开满（角色在门外）Win32 z-order = pet > doorFrame > scene：门不挡角色',
      zOk, zDetail);

    saveFrame(openFrameScene, '01-scene-layer-open-room.png');
    saveFrame(openFrameDoor, '02-frame-layer-open-door.png');

    /* ---- 走位 → 关门半程 → 关门完成 ---- */
    const holdSamples = firstOpen && closeStart
      ? withAngles.filter((s) => s.at >= firstOpen.at && s.at < closeStart.at) : [];
    const badHold = holdSamples.filter((s) => s.angles.current < s.angles.open - 0.12);
    check('R9) 角色走位 → 到门口 → 转身 → 迈进门洞：门全程保持打开（≈120° 不回落）',
      Boolean(firstOpen) && Boolean(closeStart) && closeStart.at - firstOpen.at > 1000 &&
        holdSamples.length >= 2 && badHold.length === 0,
      '开门完成 +' + (firstOpen ? firstOpen.at : -1) + 'ms → 关门开始 +' +
        (closeStart ? closeStart.at : -1) + 'ms，角度采样 ' + holdSamples.length +
        ' 点，回落点 ' + badHold.length + ' 个');

    if (halfFrameDoor) saveFrame(halfFrameDoor, '03-door-half-closed.png');
    if (closedFrameDoor) saveFrame(closedFrameDoor, '04-door-closed.png');

    /* ---- 场景与门同显同隐：可见性时间线 ---- */
    const visSamples = samples.filter((s) => s.vis);
    // 统一显隐的核心证据：任何采样里 doorVisible 与 doorSceneVisible 必须相等
    const splitSamples = visSamples.filter((s) => s.vis.doorVisible !== s.vis.doorSceneVisible);
    const bothOn = visSamples.filter((s) => s.vis.doorVisible && s.vis.doorSceneVisible);
    const sceneGoneBeforeDoor = visSamples.filter((s) =>
      s.vis.doorVisible === true && s.vis.doorSceneVisible === false);
    const exitedLog = hasLog('[3d] 退场完成', mark);
    const sEnd = await readState(cdp3d);
    check('R10) scene 与 doorFrame 全程同显同隐：门开着期间都可见、门关完一起隐藏（无「一亮一灭」）',
      visSamples.length >= 1 && splitSamples.length === 0 && bothOn.length >= 1 &&
        sceneGoneBeforeDoor.length === 0 &&
        Boolean(sEnd) && sEnd.doorVisible === false && sEnd.doorSceneVisible === false && exitedLog,
      '可见采样 ' + visSamples.length + ' 点，door/scene 不一致 ' + splitSamples.length +
        ' 点，同时可见 ' + bothOn.length + ' 点；末态 door=' + (sEnd && sEnd.doorVisible) +
        ' scene=' + (sEnd && sEnd.doorSceneVisible));

    /* ---- 关门半程：场景仍在；关门完成：门板遮住门洞 ---- */
    function framePixelAt(frame, nx, ny) {
      if (!frame || !frame.rgba) return null;
      const raw = Buffer.from(frame.rgba, 'base64');
      const { w, h } = frame;
      const x = Math.min(w - 1, Math.max(0, Math.round(nx * (w - 1))));
      const yBuf = Math.min(h - 1, Math.max(0, Math.round((1 - ny) * (h - 1))));
      const i = (yBuf * w + x) * 4;
      return [raw[i], raw[i + 1], raw[i + 2], raw[i + 3]];
    }
    let halfOk = false;
    let halfDetail = '缺关门半程重帧';
    if (halfFrameDoor && halfSampleScene && halfSampleScene.inArch) {
      const sceneMidOpaque = halfSampleScene.inArch.mid[3] >= 240;
      halfOk = sceneMidOpaque;
      halfDetail = '关门半程 scene 层 mid=' + JSON.stringify(halfSampleScene.inArch.mid) +
        '（房间未被提前收走）frame 半程重帧=' + Boolean(halfFrameDoor);
    }
    check('R11) 门关到一半：场景层门洞仍不透明（场景没有被提前收走），frame 半程重帧已抓到',
      halfOk, halfDetail);

    const closedArch = framePixelAt(closedFrameDoor, 0.42, 0.52);
    const openArchRef = framePixelAt(openFrameDoor, 0.42, 0.52);
    const changed = closedArch && openArchRef &&
      (Math.abs(closedArch[0] - openArchRef[0]) + Math.abs(closedArch[1] - openArchRef[1]) +
        Math.abs(closedArch[2] - openArchRef[2]) +
        Math.abs(closedArch[3] - openArchRef[3])) > 15;
    check('R12) 门板关上后门洞中心变为门板色（frame 层：房间/门洞被门板实体遮住）',
      Boolean(closedArch) && closedArch[3] >= 240 && Boolean(changed),
      'closed mid=' + JSON.stringify(closedArch) + ' vs open mid=' + JSON.stringify(openArchRef));

    /* ---- 收尾 ---- */
    check('R13) 收尾：角色/门/场景全部隐藏、2D 未切、无 interlude',
      exitedLog && Boolean(sEnd) && sEnd.visible === false && sEnd.doorVisible === false &&
        sEnd.doorSceneVisible === false && sEnd.win2dVisible === false &&
        sEnd.interludeBusy === false && sEnd.doorStackVisible === false &&
        sEnd.layerInFront === '2d',
      'pet=' + (sEnd && sEnd.visible) + ' door=' + (sEnd && sEnd.doorVisible) +
        ' scene=' + (sEnd && sEnd.doorSceneVisible) + ' stack=' + (sEnd && sEnd.doorStackVisible) +
        ' win2d=' + (sEnd && sEnd.win2dVisible));
    const exitPetTopIdx = logIndex('[flow] layer pet-top', mark);
    const exitDoorTopIdx = logIndex('[flow] layer door-top', mark);
    const exitPetTopCount = logCount('[flow] layer pet-top', mark);
    const exitDoorTopCount = logCount('[flow] layer door-top', mark);
    check('R14) 退场层级：pet-top → door-top 各一次（到门槛前切一次，不反复）；全程不切 2D',
      exitedLog && sEnd.win2dVisible === false &&
        !hasLog('handoff3dTo2d', mark) && !hasLog('2D 临时层', mark) &&
        exitPetTopCount === 1 && exitDoorTopCount === 1 &&
        exitPetTopIdx >= 0 && exitDoorTopIdx > exitPetTopIdx,
      'pet-top=' + exitPetTopCount + '@' + exitPetTopIdx + ' door-top=' + exitDoorTopCount +
        '@' + exitDoorTopIdx + ' win2d=' + sEnd.win2dVisible);

    line('');
    line('--- [flow] 时序日志 ---');
    for (const l of logs.slice(mark)) {
      if (l.includes('[flow]')) line('  ' + l);
    }
  } catch (error) {
    check('R) 实机异常', false, error && error.message);
  } finally {
    if (cdp3d) cdp3d.close();
    if (cdpDoor) cdpDoor.close();
    if (cdpScene) cdpScene.close();
    try { child.kill(); } catch (_) { /* ignore */ }
    // child.kill() 只杀主进程；确保整棵进程树都退（renderer/GPU 残留会占端口、脏桌面）
    await sleep(1500);
    try {
      execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' });
    } catch (_) { /* 已退即报错，忽略 */ }
    await sleep(600);
    fs.rmSync(PROFILE, { recursive: true, force: true });
  }
}

async function finish() {
  const passed = results.filter((r) => r.ok).length;
  line('');
  line('---------------------------------------');
  line('退场门验收：通过 ' + passed + ' / ' + results.length);
  fs.writeFileSync(LOG_PATH, logs.join('\n') + '\n');
  process.exitCode = results.every((r) => r.ok) ? 0 : 1;
  setTimeout(() => process.exit(process.exitCode || 0), 600);
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  line('=== 退场门「方向相关层级 + 统一显隐」验收 ===');
  line('时间 ' + new Date().toISOString());
  await unitChecks();
  staticChecks();
  // 调试用：LKS_UNIT_ONLY=1 只跑 U/S（不启动真实 app）
  if (process.env.LKS_UNIT_ONLY !== '1') await realApp();
  await finish();
}

main().catch((error) => {
  line('FATAL ' + (error && error.stack ? error.stack : String(error)));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(LOG_PATH, logs.join('\n') + '\n');
  process.exitCode = 1;
  setTimeout(() => process.exit(1), 600);
});
