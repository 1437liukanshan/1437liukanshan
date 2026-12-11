/* seam-probe —— 量「门内地板 ↔ 门槛」接缝 + 三层窗口冒烟（只读，不改产品）
 *
 * 启动真实 app（拆层后：door.html 门框/门板层 + door-scene.html 门后场景层），
 * 走一次「准备态退场 → 再入场 → 正式退场」，在门开满时从两层页面 CDP 采样：
 *   - scene 层：门洞内带状区逐行 alpha（找透明缝）、门框外四角（必须零像素）、
 *     inArch 关键点（必须不透明、暖色）
 *   - frame 层：门框外四角（必须零像素）、inArch（门开着时应为门洞透出…frame
 *     层门洞透明，此采样主要为记录门板角度）
 *
 * 只读：不注入、不改行为、不写存档。用法：node scripts/seam-probe.js
 */
'use strict';

const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const ELECTRON = fs.existsSync(path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe'))
  ? path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe')
  : path.join(ROOT, 'node_modules', 'electron', 'dist', 'Electron.app', 'Contents', 'MacOS', 'Electron');
const PORT = 9435;
const PROFILE = path.join(os.tmpdir(), 'lks-seam-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await fn()) return true;
    await sleep(150);
  }
  console.log('TIMEOUT waiting: ' + label);
  return false;
}

const httpGet = (url) => fetch(url).then((r) => r.json());

/* 门页面一次采样：带状区逐行 alpha + 关键点 + 门框外 */
const SAMPLE_FN = `(async function () {
  const bridge = window.__door3d;
  if (!bridge || !bridge.ready) return null;
  const api = await bridge.ready;
  if (!api || !api.render) return null;
  api.render();
  const gl = api.getRenderer().getContext();
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const px = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const x0 = Math.round(w * 0.40), x1 = Math.round(w * 0.58);
  const rows = [];
  for (let y = 0; y < h; y++) {
    let sum = 0, n = 0;
    for (let x = x0; x < x1; x += 2) { sum += px[(y * w + x) * 4 + 3]; n++; }
    // readPixels 第 0 行是窗口底：翻转成「从窗口顶算」的 ny，与 at() 一致
    rows.push({ ny: +(1 - y / h).toFixed(4), a: Math.round(sum / n) });
  }
  function at(nx, ny) {
    const x = Math.min(w - 1, Math.max(0, Math.round(nx * (w - 1))));
    const y = Math.min(h - 1, Math.max(0, Math.round((1 - ny) * (h - 1))));
    const i = (y * w + x) * 4;
    return [px[i], px[i + 1], px[i + 2], px[i + 3]];
  }
  const outside = {
    topLeft: at(0.03, 0.03), topMid: at(0.35, 0.02), leftMid: at(0.02, 0.5),
    bottomLeft: at(0.03, 0.95), bottomLeftMid: at(0.30, 0.97), rightMid: at(0.95, 0.5),
  };
  const inArch = { upper: at(0.42, 0.34), mid: at(0.42, 0.52), low: at(0.46, 0.68), seam: at(0.46, 0.915), seam2: at(0.5, 0.92) };
  const th = typeof api.getThreshold === 'function' ? api.getThreshold() : null;
  const angles = api.getAngles();
  return { w, h, rows, outside, inArch, threshold: th, angles, layer: api.layer };
})()`;

async function main() {
  const env = { ...process.env, LKS_E2E: '1', LKS_E2E_DISABLE_IDLE: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(
    ELECTRON,
    ['--no-sandbox', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '.'],
    { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const logs = [];
  child.stdout.on('data', (b) => { for (const l of String(b).split(/\r?\n/)) if (l.trim()) { logs.push(l); console.log('[app] ' + l); } });
  child.stderr.on('data', (b) => { for (const l of String(b).split(/\r?\n/)) if (l.trim()) logs.push(l); });
  console.log('app pid=' + child.pid + ' port=' + PORT);
  const hasLog = (needle, since = 0) => logs.slice(since).some((l) => l.includes(needle));

  let cdpFrame = null, cdpScene = null, cdpPet = null;
  try {
    const ready = await waitFor(async () => {
      try {
        const t = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
        return t.some((x) => x.url.includes('pet3d.html'));
      } catch (_) { return false; }
    }, 40000, 'pet3d.html target');
    if (!ready) throw new Error('pet3d.html target 未出现');

    const arrived = await waitFor(() => hasLog('桌面待机 = 3D Idle'), 45000, '3D Idle');
    if (!arrived) throw new Error('没等到 3D Idle');

    const targets = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
    const doorTarget = targets.find((x) => x.url.includes('door.html'));
    const sceneTarget = targets.find((x) => x.url.includes('door-scene.html'));
    if (!doorTarget) throw new Error('door.html target 未出现');
    if (!sceneTarget) throw new Error('door-scene.html target 未出现');
    cdpFrame = new CDP(doorTarget.webSocketDebuggerUrl);
    await cdpFrame.ready;
    cdpScene = new CDP(sceneTarget.webSocketDebuggerUrl);
    await cdpScene.ready;
    const petTarget = targets.find((x) => x.url.includes('pet3d.html'));
    cdpPet = new CDP(petTarget.webSocketDebuggerUrl);
    await cdpPet.ready;
    await cdpPet.send('Runtime.enable');

    // 两层就绪自检
    const layerOk = await cdpScene.eval(
      'window.__door3d ? window.__door3d.ready.then(function (s) { return s ? s.layer : null }) : null',
    );
    const frameOk = await cdpFrame.eval(
      'window.__door3d ? window.__door3d.ready.then(function (s) { return s ? s.layer : null }) : null',
    );
    console.log('door3d layers: frame=' + frameOk + ' scene=' + layerOk);

    await sleep(1500);

    /* ---- 与 exitdoor-e2e 一致：准备态退场 → 再入场，再正式采 ---- */
    let mark = logs.length;
    await cdpPet.eval(`window.pet3d.debug({ type: 'exit' })`).catch(() => {});
    const prepped = await waitFor(() => hasLog('[3d] 退场完成', mark), 30000, '准备态退场');
    if (!prepped) throw new Error('准备态退场未完成');
    await sleep(600);
    mark = logs.length;
    await cdpPet.eval(`window.pet3d.debug({ type: 'arrival' })`).catch(() => {});
    const reentered = await waitFor(() => hasLog('桌面待机 = 3D Idle', mark), 40000, '再入场');
    if (!reentered) throw new Error('再入场未完成');
    await sleep(900);

    // 正式退场：抓「门开满」样本（角色还没走到门口）
    await cdpPet.eval(`window.pet3d.debug({ type: 'exit' })`).catch(() => {});
    let frameSample = null, sceneSample = null;
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      const f = await cdpFrame.eval(SAMPLE_FN).catch(() => null);
      const s = await cdpScene.eval(SAMPLE_FN).catch(() => null);
      if (s && s.rows && !sceneSample) sceneSample = s;
      if (f && f.angles && f.angles.current >= f.angles.open - 0.06 && f.rows) {
        frameSample = f;
        if (!sceneSample) sceneSample = s;
        break;
      }
      await sleep(50);
    }
    if (!frameSample) throw new Error('未采到「门开满」样本');
    if (!sceneSample) throw new Error('未采到 scene 层样本');

    console.log('\n=== frame 层（门框/门板） ===');
    console.log('threshold =', JSON.stringify(frameSample.threshold));
    console.log('angles =', JSON.stringify(frameSample.angles));
    console.log('outside =', JSON.stringify(frameSample.outside));
    console.log('inArch =', JSON.stringify(frameSample.inArch));

    console.log('\n=== scene 层（门后暖色房间） ===');
    console.log('outside =', JSON.stringify(sceneSample.outside));
    console.log('inArch =', JSON.stringify(sceneSample.inArch));

    console.log('\n=== scene 层门洞带状区逐行 alpha（ny 从窗口顶算；重点 370-400 cssY 过渡区） ===');
    let seamStart = null, seamEnd = null, firstOpaque = null, lastOpaque = null;
    for (const r of sceneSample.rows) {
      if (r.a >= 200) { if (firstOpaque === null) firstOpaque = r; lastOpaque = r; }
      if (r.a < 60) { if (seamStart === null) seamStart = r.ny; seamEnd = r.ny; }
      const cssY = r.ny * 420;
      if (cssY >= 370 && cssY <= 400) {
        console.log(`  ny=${r.ny.toFixed(4)}  cssY≈${cssY.toFixed(1)}  alpha=${r.a}${r.a < 60 ? '  SEAM' : ''}`);
      }
    }
    if (firstOpaque) console.log('首/末不透明行 ny=' + firstOpaque.ny + '/' + lastOpaque.ny +
      '（cssY ' + (firstOpaque.ny * 420).toFixed(1) + '..' + (lastOpaque.ny * 420).toFixed(1) + '）');
    if (seamStart !== null) {
      console.log(`>>> 透明行区间 ny ${seamStart} .. ${seamEnd}（cssY ${(seamStart * 420).toFixed(1)} .. ${(seamEnd * 420).toFixed(1)}）`);
    } else {
      console.log('>>> 带状区无 alpha<60 的行（无透明缝）');
    }
    process.exitCode = 0;
  } catch (error) {
    console.error('PROBE ERROR: ' + (error && error.message));
    process.exitCode = 1;
  } finally {
    if (cdpFrame) cdpFrame.close();
    if (cdpScene) cdpScene.close();
    if (cdpPet) cdpPet.close();
    try { child.kill(); } catch (_) { /* ignore */ }
    await sleep(1500);
    try {
      const { execSync } = require('node:child_process');
      execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' });
    } catch (_) { /* ignore */ }
    await sleep(600);
    fs.rmSync(PROFILE, { recursive: true, force: true });
  }
}

main();
