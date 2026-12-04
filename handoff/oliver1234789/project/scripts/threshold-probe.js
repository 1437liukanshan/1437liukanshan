/* threshold-probe —— 量门槛顶面 / 角色脚底锚点在屏幕上的 Y（只读）
 *
 * 启动一次真实 app，通过 CDP 读门页面与角色页面的几何：
 *   - 门窗口 screenY + 门槛顶面在窗口内的 CSS y  → 门槛顶面屏幕 Y
 *   - 角色窗口 screenY + 窗口高 - footInset       → 脚底锚点屏幕 Y（站门口时）
 * 差值就是脚底穿进门槛的像素数，用来定 thresholdLiftPx。
 *
 * 只读：不注入、不改行为、不写存档。用法：node scripts/threshold-probe.js
 */
'use strict';

const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PORT = 9403;
const PROFILE = path.join(os.tmpdir(), 'lks-threshold-' + Date.now());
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

async function readTarget(target, expression) {
  const cdp = new CDP(target.webSocketDebuggerUrl);
  await cdp.ready;
  try {
    await cdp.send('Runtime.enable');
    return await cdp.eval(expression);
  } finally {
    cdp.close();
  }
}

async function main() {
  const env = { ...process.env, LKS_E2E: '1', LKS_E2E_DISABLE_IDLE: '1' };
  delete env.ELECTRON_RUN_AS_NODE;

  const child = spawn(
    ELECTRON,
    ['--no-sandbox', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '.'],
    { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] },
  );

  const logs = [];
  const onData = (buf) => {
    for (const l of String(buf).split(/\r?\n/)) if (l.trim()) logs.push(l);
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);

  let list = [];
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    try { list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); } catch (_) { list = []; }
    const hasDoor = list.some((t) => t.url.includes('door.html'));
    const hasPet = list.some((t) => t.url.includes('pet3d.html'));
    const entered = logs.some((l) => l.includes('[3d] 入场完成'));
    if (hasDoor && hasPet && entered) break;
    await sleep(500);
  }
  await sleep(1200);

  const doorTarget = list.find((t) => t.url.includes('door.html'));
  const petTarget = list.find((t) => t.url.includes('pet3d.html'));
  if (!doorTarget || !petTarget) {
    console.error('找不到 door.html / pet3d.html target');
    child.kill();
    process.exitCode = 1;
    return;
  }

  const door = await readTarget(doorTarget, `(async () => {
    const api = await window.__door3d.ready;
    return {
      screenX: window.screenX,
      screenY: window.screenY,
      angles: api && api.getAngles ? api.getAngles() : null,
      threshold: api && api.getThreshold ? api.getThreshold() : null,
    };
  })()`);

  const pet = await readTarget(petTarget, `(async () => {
    const api = await window.__pet3d.ready;
    const info = api.getInfo();
    return {
      screenX: window.screenX,
      screenY: window.screenY,
      size: info.size,
      footInset: info.footInset,
      charHeightPx: info.charHeightPx,
    };
  })()`);

  console.log('=== 门槛 / 脚底锚点测量（真实 app，只读）===');
  console.log('门窗口 screenY = ' + door.screenY + '，screenX = ' + door.screenX);
  console.log('门角度 = ' + JSON.stringify(door.angles));
  console.log('门槛几何（窗口内 CSS px）= ' + JSON.stringify(door.threshold));
  console.log('');
  console.log('角色窗口 screenY = ' + pet.screenY + '，size = ' + pet.size + '，footInset = ' + pet.footInset);

  const th = door.threshold;
  if (!th) {
    console.log('!! 没有 Threshold 节点，无法测量');
    child.kill();
    process.exitCode = 1;
    return;
  }

  const doorFrameBottomY = door.screenY + (th.windowSize - th.bottomGapPx);
  const thresholdTopY = door.screenY + th.topY;
  // 角色站在门槛上时窗口 boundsForAnchor 的 y：脚底落在 doorFrameBottomY
  const petFeetAtDoorY = doorFrameBottomY;
  const penetration = +(petFeetAtDoorY - thresholdTopY).toFixed(2);

  console.log('门框底面  屏幕 Y = ' + doorFrameBottomY.toFixed(2) + '（窗口底上方 ' + th.bottomGapPx + 'px）');
  console.log('门槛顶面  屏幕 Y = ' + thresholdTopY.toFixed(2) + '（窗口底上方 ' + (th.windowSize - th.topY).toFixed(2) + 'px）');
  console.log('门槛底面  屏幕 Y = ' + (door.screenY + th.bottomY).toFixed(2));
  console.log('角色脚底锚点（站门口）屏幕 Y = ' + petFeetAtDoorY.toFixed(2));
  console.log('');
  console.log('=> 脚底穿进门槛 = ' + penetration + 'px');
  console.log('=> thresholdLiftPx 应取 = ' + penetration + '（门槛顶面 - 门框底面）');
  console.log('=> 门槛厚度（顶-底）= ' + th.liftPx + 'px');

  child.kill();
  setTimeout(() => process.exit(process.exitCode || 0), 400);
}

main().catch((error) => {
  console.error('FATAL ' + (error && error.stack ? error.stack : String(error)));
  process.exitCode = 1;
});
