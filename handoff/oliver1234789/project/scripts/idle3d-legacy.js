/* idle3d-legacy —— 验收 --no-character3d 下旧 2D 流程一行没变
 *
 * 独立临时 profile 启动 electron . --no-character3d，检查：
 *   - 没有 pet3d.html 目标（3D 窗口根本不创建）
 *   - 2D 窗口存在、可见、状态机在 idle、朝向锁为 null
 *   - 主进程日志走的是旧 playArrival（[flow] 入场完成），没有 [3d] 相关日志
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PORT = 9361;
const PROFILE = path.join(ROOT, '.run-legacy-' + Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logs = [];

function check(name, ok, detail) {
  console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : ''));
  if (!ok) process.exitCode = 1;
}

class CDP {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.onopen = () => resolve();
      this.ws.onerror = reject;
    });
    this.ws.onmessage = (event) => {
      const m = JSON.parse(event.data);
      if (m.id && this.pending.has(m.id)) {
        const p = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) p.reject(new Error(JSON.stringify(m.error)));
        else p.resolve(m.result);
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
    if (out.exceptionDetails) throw new Error(out.exceptionDetails.text);
    return out.result.value;
  }
  close() { try { this.ws.close(); } catch (e) {} }
}

async function main() {
  fs.mkdirSync(PROFILE, { recursive: true });
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.LKS_E2E;

  const child = spawn(
    ELECTRON,
    ['--no-sandbox', '--no-character3d', `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${PROFILE}`, '.'],
    { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const collect = (buf) => {
    for (const line of String(buf).split(/\r?\n/)) {
      if (line.trim()) logs.push(line);
    }
  };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);

  let targets = [];
  for (let i = 0; i < 120; i++) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      if (targets.some((t) => t.type === 'page' && t.url.includes('index.html'))) break;
    } catch (e) {}
    await sleep(250);
  }

  check('没有创建 3D 角色窗口', !targets.some((t) => t.url.includes('pet3d.html')));
  const target = targets.find((t) => t.type === 'page' && t.url.includes('index.html'));
  if (!target) {
    console.log('[legacy] targets ' + JSON.stringify(targets.map((t) => t.url)));
    console.log('[legacy] app logs ' + JSON.stringify(logs.slice(-12)));
  }
  check('2D 窗口存在', Boolean(target));

  // 等旧 2D 入场流程走完（门开 + 走路 + 关门）
  let arrived = false;
  for (let i = 0; i < 120; i++) {
    if (logs.some((line) => line.includes('[flow] 入场完成'))) { arrived = true; break; }
    await sleep(250);
  }
  check('旧 playArrival 入场流程跑完', arrived);
  check('没有任何 3D 主流程日志', !logs.some((line) => line.includes('[3d]')));

  if (target) {
    const cdp = new CDP(target.webSocketDebuggerUrl);
    await cdp.ready;
    await cdp.send('Runtime.enable');
    const snap = await cdp.eval(`(function () {
      const a = window.LKS && window.LKS.app;
      return {
        state: a && a.getSnapshot ? a.getSnapshot().state : null,
        facingLock: a && a.getFacingLock ? a.getFacingLock() : 'missing',
        hasStage: Boolean(a && a.getStage && a.getStage()),
      };
    })()`);
    console.log('[legacy] snapshot ' + JSON.stringify(snap));
    check('2D 状态机停在 idle', snap.state === 'idle', 'state=' + snap.state);
    check('朝向锁未被 3D 改动（null）', snap.facingLock === null, String(snap.facingLock));
    check('2D 舞台/素材正常', snap.hasStage === true);
    cdp.close();
  }

  child.kill();
  await sleep(500);
  console.log('\n通过 ' + (process.exitCode ? '存在失败项' : '全部通过'));
}

main().catch((error) => {
  console.error('[legacy] 异常：', error);
  process.exitCode = 1;
});
