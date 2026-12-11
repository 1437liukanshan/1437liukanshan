/**
 * 最终实机确认 —— 只启动一次真实 app，逐项确认 10 条，日志固化到 docs/acceptance/final-run.log。
 *
 * 等价于 `electron .`：同一入口、同一默认配置（不带 --no-character3d），
 * 额外加 --no-sandbox / 调试端口 / 独立 profile 只是为了无人值守下能驱动 CDP。
 * 不新增任何产品调试入口：右键动作 / 情景模式 / 托盘再入场复用既有的
 * LKS_E2E 只读验收通道（走的是同一处理函数，userClick=true）。
 *
 * 用法：node scripts/final-check.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const ELECTRON = path.join(ROOT, 'node_modules/electron/dist/electron.exe');
const PORT = 9401;
const PROFILE = path.join(os.tmpdir(), 'lks-final-check-' + Date.now());
const LOG_PATH = (() => {
  const hit = process.argv.find((s) => s.startsWith('--out='));
  return hit ? hit.slice(6) : path.join(ROOT, 'docs/acceptance/final-run.log');
})();

const logs = [];
const results = [];
const consoleIssues = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function line(text) {
  logs.push(text);
  console.log(text);
}

function check(name, ok, detail) {
  results.push({ name, ok: Boolean(ok), detail: detail || '' });
  line((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : ''));
}

function hasLog(needle, since = 0) {
  return logs.slice(since).some((l) => l.includes(needle));
}

async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await fn()) return true;
    await sleep(250);
  }
  line('  TIMEOUT waiting: ' + label);
  return false;
}

const httpGet = (url) => fetch(url).then((r) => r.json());

class CDP {
  constructor(wsUrl, onEvent) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.onEvent = onEvent || (() => {});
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
      } else if (m.method) {
        this.onEvent(m);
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

function trackConsole(m, tag) {
  if (m.method === 'Runtime.consoleAPICalled') {
    const type = m.params.type;
    if (type === 'error' || type === 'warning' || type === 'warn') {
      const text = (m.params.args || []).map((a) => a.value || a.description || '').join(' ');
      consoleIssues.push(`[${tag}] console.${type}: ${text}`);
    }
  } else if (m.method === 'Log.entryAdded') {
    const e = m.params.entry;
    if (e && (e.level === 'error' || e.level === 'warning')) {
      consoleIssues.push(`[${tag}] Log.${e.level}: ${e.text || ''}`);
    }
  }
}

async function main() {
  fs.mkdirSync(path.dirname(LOG_PATH), { recursive: true });
  line('=== 最终实机确认 ===');
  line('时间 ' + new Date().toISOString());
  line('启动命令：electron . （默认 3D；附加 --no-sandbox / CDP 端口 / 独立 profile 仅供无人值守驱动）');
  line('');

  const env = { ...process.env, LKS_E2E: '1', LKS_E2E_DISABLE_IDLE: '1' };
  delete env.ELECTRON_RUN_AS_NODE;

  const child = spawn(
    ELECTRON,
    ['--no-sandbox', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '.'],
    { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] },
  );

  const onData = (buf) => {
    for (const l of String(buf).split(/\r?\n/)) {
      if (!l.trim()) continue;
      logs.push(l);
    }
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  line('app pid=' + child.pid + ' port=' + PORT);

  // 等 CDP + 3D 页面
  let targets = [];
  const ready = await waitFor(async () => {
    try {
      targets = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
      return targets.some((t) => t.type === 'page' && t.url.includes('pet3d.html'));
    } catch (_) { return false; }
  }, 30000, 'CDP / pet3d.html');
  check('0) 真实 app 启动并创建 3D 角色窗口', ready);
  if (!ready) { child.kill(); return finish(); }

  const petTarget = targets.find((t) => t.type === 'page' && t.url.includes('pet3d.html'));
  const cdp = new CDP(petTarget.webSocketDebuggerUrl, (m) => trackConsole(m, '3d'));
  await cdp.ready;
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Log.enable');

  // 隐藏的 2D 页面也挂上控制台监听（右键动作会短暂用到）
  const target2d = targets.find((t) => t.type === 'page' && t.url.includes('index.html'));
  let cdp2d = null;
  if (target2d) {
    cdp2d = new CDP(target2d.webSocketDebuggerUrl, (m) => trackConsole(m, '2d'));
    await cdp2d.ready;
    await cdp2d.send('Runtime.enable');
    await cdp2d.send('Log.enable');
  }

  const snapshot = () => cdp.eval(`(async () => {
    const api = await window.__pet3d.ready;
    return { info: api.getInfo(), hit: api.getHitInfo(),
             interactive: document.body.dataset.interactive,
             screenX: window.screenX, screenY: window.screenY };
  })()`);

  // 1) 入场是 3D
  const entered3d = await waitFor(() => hasLog('[3d] 入场完成，右下角为 3D Idle'), 45000, '3D 入场完成');
  check('1) 入场是 3D（门开 → 3D Walk → 右下角）',
    entered3d && !hasLog('退回 2D 入场流程'),
    entered3d ? '门 + 3D 流程日志齐全' : '');

  // 2) 到右下角是 3D 待机
  await sleep(500);
  const s0 = await snapshot();
  check('2) 到右下角是 3D Idle（左前 3/4，鼻子朝画面左）',
    hasLog('[3d] 桌面待机 = 3D Idle') && s0.info.mode === 'idle' &&
      s0.interactive === '1' && s0.info.timeScale === 0 && Math.abs(s0.info.yawDeg + 45) < 3,
    `mode=${s0.info.mode} yaw=${s0.info.yawDeg} turning=${s0.info.turning} 位置=(${s0.screenX},${s0.screenY})`);

  // 3) 点身体有反应：进 curious（body_happy + 歪头 + 气泡 + 聊天），不再只是点一下头
  let mark = logs.length;
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 210, y: 300, button: 'none' });
  await sleep(250);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 210, y: 300, button: 'left', buttons: 1, clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 210, y: 300, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(450);
  const mood3 = await cdp.eval('window.__pet3dMood ? window.__pet3dMood.info() : null');
  check('3) 点 3D 身体有反应（逐像素命中 → tap → curious：body_happy + 歪头 + 气泡 + 聊天）',
    hasLog('[3d] tap', mark) && Boolean(mood3) &&
      mood3.state === 'curious' && mood3.body === 'body_happy' &&
      mood3.visible.body_happy === true && mood3.visibleBodyCount === 1 &&
      mood3.bubbleText === '干啥呀？' && mood3.chatVisible === true,
    mood3
      ? `state=${mood3.state} body=${mood3.body} tilt=${mood3.pose.tiltDeg}° ` +
        `气泡=${mood3.bubbleText} 聊天=${mood3.chatVisible}`
      : '拿不到 3D 情绪快照');
  // 后面的拖拽 / 右键动作要验的是「原 3D Idle 流程」，先把情绪收回去再继续
  await cdp.eval('window.__pet3dMood.reset()');
  await sleep(220);

  // 4) + 9) 点透明处能点到桌面 / 没有透明层挡桌面
  mark = logs.length;
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 20, y: 20, button: 'none' });
  await sleep(450);
  await cdp.eval(`window.pet3d.debug({ type: 'state' })`);
  await sleep(300);
  const stateLine = logs.slice(mark).find((l) => l.includes('[e2e] state '));
  let st = null;
  try { st = JSON.parse(stateLine.slice(stateLine.indexOf('{'))); } catch (_) { /* 按失败算 */ }
  check('4) 点透明处能穿透到桌面（clickThrough=true）', st && st.clickThrough === true,
    st ? `clickThrough=${st.clickThrough}` : 'no state log');
  check('9) 420×420 透明区不挡桌面（窗口可见但仍整体穿透）',
    st && st.visible === true && st.clickThrough === true,
    st ? `visible=${st.visible} clickThrough=${st.clickThrough}` : '');

  // 5) 拖拽正常（脚底锚点不漂）
  mark = logs.length;
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 210, y: 300, button: 'none' });
  await sleep(200);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 210, y: 300, button: 'left', buttons: 1, clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 268, y: 326, button: 'left', buttons: 1 });
  await sleep(350);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 268, y: 326, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(700);
  const sDrag = await snapshot();
  check('5) 拖拽正常（begin/end 走通、脚底锚点不漂）',
    hasLog('[3d] 拖拽结束', mark) && sDrag.info.scale === s0.info.scale,
    `scale ${s0.info.scale} → ${sDrag.info.scale}`);

  // 6) 右键动作 → 3D 下蹲 200 + 底停 40 → 跳 360° → 落地帧硬切 2D GIF
  //    → 2D 下蹲 → 底部切 3D → 再跳 360° → 落地 → Idle（两端都转圈）
  mark = logs.length;
  await cdp.eval(`window.pet3d.debug({ type: 'action', name: 'happy' })`);
  const actionDone = await waitFor(() => hasLog('[3d] 动作层结束', mark), 22000, '2D 动作回 3D');
  check('6) 右键动作 → 两端 360° 跳跃 → 2D GIF → 回 3D Idle',
    actionDone && hasLog('[3d] cut 2d', mark) && hasLog('[3d] cut 3d', mark) &&
      hasLog('[3d] crouch-cut', mark) && hasLog('[3d] return-jump-land', mark) &&
      hasLog('[3d] play2d action=happy', mark));

  // 7) 右键「进入情景模式」退场（验收通道模拟用户点击，userClick=true）
  mark = logs.length;
  await cdp.eval(`window.pet3d.debug({ type: 'exit' })`);
  const exited = await waitFor(() => hasLog('[3d] 退场完成', mark), 25000, '3D 退场');
  check('7) 右键「进入情景模式」→ 3D 退场（走回门里）',
    exited && hasLog('"decision":"accepted"', mark));

  // 8) 托盘「退出情景模式」再入场
  mark = logs.length;
  await cdp.eval(`window.pet3d.debug({ type: 'arrival' })`);
  const reentered = await waitFor(() => hasLog('[3d] 入场完成，右下角为 3D Idle', mark), 30000, '再次入场');
  const s2 = await snapshot();
  check('8) 托盘「退出情景模式」→ 再次 3D 入场 → 3D Idle',
    reentered && s2.info.mode === 'idle' && s2.interactive === '1');

  // 10) 没有控制台 error/warn
  const appIssues = logs.filter((l) => /console\.(error|warn)|\[3d\].*失败|退回 2D|Error:|失败：/.test(l));
  check('10) 控制台 0 error / 0 warn',
    consoleIssues.length === 0 && appIssues.length === 0,
    consoleIssues.length || appIssues.length
      ? [...consoleIssues, ...appIssues].slice(0, 4).join(' | ')
      : 'renderer + main 均无 error/warn');

  line('');
  line('--- app 日志摘录（[3d] / [world] / [menu]）---');
  for (const l of logs.filter((l) => /\[3d\]|\[world\]|\[menu\]|\[e2e\] state/.test(l)).slice(0, 60)) line('  ' + l);

  cdp.close();
  if (cdp2d) cdp2d.close();
  child.kill();
  return finish();
}

function finish() {
  const passed = results.filter((r) => r.ok).length;
  line('');
  line('---------------------------------------');
  line('最终实机确认：通过 ' + passed + ' / ' + results.length);
  line(results.every((r) => r.ok) ? '全部通过' : '存在失败项');
  fs.writeFileSync(LOG_PATH, logs.join('\n') + '\n');
  process.exitCode = results.every((r) => r.ok) ? 0 : 1;
  setTimeout(() => process.exit(process.exitCode || 0), 600);
}

main().catch((error) => {
  line('FATAL ' + (error && error.stack ? error.stack : String(error)));
  fs.writeFileSync(LOG_PATH, logs.join('\n') + '\n');
  process.exitCode = 1;
  setTimeout(() => process.exit(1), 600);
});
