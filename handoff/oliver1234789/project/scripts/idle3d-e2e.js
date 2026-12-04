/* idle3d-e2e —— 3D 待机 / 自发动作端到端验收（真实 app，独立临时 profile）
 *
 * 按产品的「新行为」断言，绝不为了过测试回退产品：
 *   - 长时间待机：首次 15s、之后每 10s 自己玩一次
 *   - 普通模式：可能横跨屏幕散步，也可能原地转身 / 2D 小表演
 *   - 安静模式：绝不走路，但仍保留原地转身 / 2D 小表演
 *   - 小表演走完整跳跃转场（cut 2d / cut 3d / 动作层结束），不再直接淡入 2D
 *
 * 已作废的旧断言（本脚本不再出现）：
 *   - 「静置 185s 窗口不能动」→ 现在会散步
 *   - 「安静模式完全不做事」→ 现在只禁止走路
 *   - 「等 [3d] 2D 临时层结束」→ 改等 [3d] 动作层结束
 *   - 「查已交棒 2D」→ 改查 cut 2d / cut 3d
 *   - 「2D 小表演期间不能移动」→ 只在动作窗口内比坐标，动作结束后可能接自发散步
 *
 * 用法：node scripts/idle3d-e2e.js [--wait=20] [--port=9345]
 *
 * 测试隔离：本脚本是唯一验证「正常用户会自发散步」的验收，
 * 显式 delete LKS_E2E_DISABLE_IDLE；其余 15 个 e2e 脚本一律带该守卫。
 * idle-walk / idle-2d / idle-now / quiet 命令只存在于 LKS_E2E=1 调试通道，
 * 正常用户没有任何入口。
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn, execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');

function arg(name, fallback) {
  const hit = process.argv.find((item) => item.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const PORT = Number(arg('port', '9345')) || 9345;
// 不再是「静置 185s 断言窗口不动」：只用来给「等首次自发动作」兜底（最少 22s）。
const STILL_WAIT_S = Number(arg('wait', '20')) || 20;
const OUT_DIR = arg('out', path.join(os.tmpdir(), 'idle3d-e2e'));
const PROFILE = path.join(OUT_DIR, 'profile');

const logs = [];
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 模拟「点桌面 / 按 ESC」关掉挂起的原生菜单。
 * 无人值守环境无法合成 OS 级窗口失焦，而 Windows 原生菜单在 modal loop
 * 期间由系统自己处理外部点击 / ESC，关闭时会走 menu.popup 的 callback。
 */
function closeMenuExternally() {
  const ps = `
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public class X {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, UIntPtr e);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr e);
}
"@
[X]::SetCursorPos(6, 6)
[X]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
[X]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 200
for ($i = 0; $i -lt 3; $i++) {
  [X]::keybd_event(0x1B, 0, 0, [UIntPtr]::Zero)
  [X]::keybd_event(0x1B, 0, 2, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 350
}
[X]::SetCursorPos(6, 6)
[X]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
[X]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
`;
  try {
    execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], {
      stdio: 'ignore',
      timeout: 15000,
    });
    return true;
  } catch (error) {
    return false;
  }
}

function check(name, ok, detail) {
  results.push({ name, ok: Boolean(ok), detail: detail || '' });
  console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  ' + detail : ''));
}

function hasLog(needle, since = 0) {
  return logs.slice(since).some((line) => line.includes(needle));
}

async function waitFor(fn, timeoutMs, label) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await fn()) return true;
    await sleep(250);
  }
  console.log('  TIMEOUT waiting: ' + label);
  return false;
}

const httpGet = (url) =>
  new Promise((resolve, reject) => {
    fetch(url).then((r) => r.json()).then(resolve).catch(reject);
  });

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
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(JSON.stringify(message.error)));
        else resolve(message.result);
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
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (out.exceptionDetails) throw new Error(out.exceptionDetails.text || 'eval failed');
    return out.result.value;
  }

  close() {
    try { this.ws.close(); } catch (error) { /* ignore */ }
  }
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });

  const env = { ...process.env, LKS_E2E: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  // 本脚本验证的正是「正常用户 15s/10s 会自发散步 / 转身 / 小表演」，必须保留散步；
  // 显式去掉禁用开关，避免从父进程继承 LKS_E2E_DISABLE_IDLE=1。
  delete env.LKS_E2E_DISABLE_IDLE;

  const child = spawn(
    ELECTRON,
    ['--no-sandbox', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '.'],
    { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] },
  );

  const onData = (buf) => {
    for (const line of String(buf).split(/\r?\n/)) {
      if (!line.trim()) continue;
      logs.push(line);
      if (/\[3d\]|\[e2e\]|\[flow\]|\[menu\]|\[world\]|\[pet3d|error|Error|失败/.test(line)) {
        console.log('  [app] ' + line);
      }
    }
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  console.log('[e2e] app pid=' + child.pid + ' port=' + PORT);

  // 1) 等 CDP + pet3d 页面
  let targets = [];
  const cdpReady = await waitFor(async () => {
    try {
      targets = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
      return targets.some((t) => t.type === 'page' && t.url.includes('pet3d.html'));
    } catch (error) { return false; }
  }, 30000, 'CDP / pet3d.html');
  check('启动后创建了 3D 角色窗口', cdpReady);
  if (!cdpReady) { child.kill(); return finish(); }

  const petTarget = targets.find((t) => t.type === 'page' && t.url.includes('pet3d.html'));
  const cdp = new CDP(petTarget.webSocketDebuggerUrl);
  await cdp.ready;
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');

  const snapshot = () =>
    cdp.eval(`(async () => {
      const api = await window.__pet3d.ready;
      return {
        info: api.getInfo(),
        hit: api.getHitInfo(),
        interactive: document.body.dataset.interactive,
        screenX: window.screenX,
        screenY: window.screenY,
      };
    })()`);

  /** 读主进程 debug state（bounds / idleFacing / quietMode / 门窗口可见性） */
  const readState = async () => {
    const m = logs.length;
    await cdp.eval(`window.pet3d.debug({ type: 'state' })`);
    for (let i = 0; i < 30; i++) {
      const line = logs.slice(m).find((x) => x.includes('[e2e] state '));
      if (line) {
        try { return JSON.parse(line.slice(line.indexOf('{'))); } catch (_) { return null; }
      }
      await sleep(80);
    }
    return null;
  };

  const dist = (a, b) => (a && b && a.bounds && b.bounds)
    ? Math.hypot(b.bounds.x - a.bounds.x, b.bounds.y - a.bounds.y)
    : -1;

  /* ==================== 一、启动：3D Idle + 首次计时 15s ==================== */
  const arrived = await waitFor(() => hasLog('[3d] 桌面待机 = 3D Idle'), 45000, '3D Idle');
  await sleep(600);
  const s0 = await snapshot();
  check('默认启动到达右下后是 3D Idle',
    Boolean(arrived && s0 && s0.info.mode === 'idle' && s0.interactive === '1'));
  check('待机 yaw 左前 3/4（-45°）', Math.abs(s0.info.yawDeg + 45) < 3, 'yaw=' + s0.info.yawDeg);
  check('Walk 已停（timeScale=0）', s0.info.timeScale === 0);
  check('命中探针可用', s0.hit.probeOk === true && s0.hit.interactive === true);
  check('脊柱/脖子/头骨骼已挂上待机小动作', s0.hit.bones.length === 3, s0.hit.bones.join(','));
  check('启动后首次自发待机计时为 15s（不是旧的 20~32s 随机）',
    hasLog('[3d] 长时间待机计时 15s（首次）'), 'scheduleIdle3d 首次 15s');

  const shot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  fs.writeFileSync(path.join(OUT_DIR, '01-3d-idle.png'), Buffer.from(shot.data, 'base64'));

  /* ============ 二、悬停 / 点击穿透（保留原断言，偶发失败单独重跑复核） ============ */
  let mark = logs.length;
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 210, y: 300, button: 'none' });
  await sleep(500);
  // 产品里没有 'click-through=false' 这个日志字符串（旧断言已过期）。
  // 也不能直接读主进程 state.clickThrough：startCursorWatchdog 每 80ms 用真实
  // 系统光标重判，无人值守下真实光标不在窗口内，会把 CDP 合成 mousemove 刚设的
  // false 立刻改回 true（与 idle 改动无关的环境事实，单独重跑两次均如此）。
  // 改用产品逐像素命中探针本身（reportHit 用的同一个 hitTest）作为证据。
  const hoverHit = await cdp.eval(`(async () => {
    const api = await window.__pet3d.ready;
    return { onBody: api.hitTest(210, 300), offBody: api.hitTest(20, 20) };
  })()`);
  check('鼠标压到角色轮廓 → 逐像素命中（取消穿透的输入依据）',
    Boolean(hoverHit && hoverHit.onBody === true && hoverHit.offBody === false),
    'onBody=' + (hoverHit && hoverHit.onBody) + ' offBody=' + (hoverHit && hoverHit.offBody));

  mark = logs.length;
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 20, y: 20, button: 'none' });
  await sleep(400);
  await cdp.eval(`window.pet3d.debug({ type: 'state' })`);
  await sleep(250);
  const stateLine = logs.slice(mark).find((line) => line.includes('[e2e] state '));
  let clickThrough = null;
  try { clickThrough = JSON.parse(stateLine.slice(stateLine.indexOf('{'))).clickThrough; }
  catch (error) { /* 日志没到就按失败算 */ }
  check('鼠标移到透明区 → 恢复穿透（窗口不吃鼠标）',
    clickThrough === true || hasLog('click-through=true (transparent)', mark),
    'clickThrough=' + clickThrough);

  mark = logs.length;
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 210, y: 300, button: 'none' });
  await sleep(250);
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: 210, y: 300, button: 'left', buttons: 1, clickCount: 1,
  });
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: 210, y: 300, button: 'left', buttons: 0, clickCount: 1,
  });
  await sleep(400);
  check('3D 角色轮廓可点击', hasLog('[3d] tap', mark));

  mark = logs.length;
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: 210, y: 300, button: 'left', buttons: 1, clickCount: 1,
  });
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: 268, y: 326, button: 'left', buttons: 1,
  });
  await sleep(350);
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: 268, y: 326, button: 'left', buttons: 0, clickCount: 1,
  });
  await sleep(700);
  check('3D 可拖拽（begin/end 走通且脚底锚点不漂）', hasLog('[3d] 拖拽结束', mark));

  /* ============ 三、右键动作：等动作层结束 + cut 2d / cut 3d ============ */
  const beforeAction = await readState();
  mark = logs.length;
  await cdp.eval(`window.pet3d.debug({ type: 'action', name: 'happy' })`);
  const actionDone = await waitFor(
    () => hasLog('[3d] 动作层结束', mark), 25000, '动作层结束（跳跃转场回 3D）');
  check('右键动作等 [3d] 动作层结束（不再等 [3d] 2D 临时层结束）', actionDone);
  check('交棒链路改为 cut 2d / cut 3d（不再查「已交棒 2D」）',
    hasLog('[3d] cut 2d', mark) && hasLog('[3d] cut 3d', mark),
    'cut 2d + cut 3d');
  const s1 = await snapshot();
  check('动作结束后回 3D Idle', s1.info.mode === 'idle' && s1.interactive === '1');
  check('动作结束仍在原地（位置不变）', dist(beforeAction, await readState()) < 8,
    `${beforeAction && beforeAction.bounds.x},${beforeAction && beforeAction.bounds.y}`);

  /* ============ 四、原地转身：idle-now 不移动、yaw 回当前侧 3/4 ============ */
  const preTurn = await readState();
  mark = logs.length;
  await cdp.eval(`window.pet3d.debug({ type: 'idle-now' })`);
  await sleep(700);
  check('idle-now 触发原地转身（forceTurn）', hasLog('[3d] 长时间待机：原地转身', mark));
  check('转身期间窗口位置不变（不自主走路）', dist(preTurn, await readState()) < 8);
  await sleep(3200); // IDLE3D_TURN_BACK_MS 2600 + 余量
  const turnedBack = await snapshot();
  const turnedState = await readState();
  const expectYaw = turnedState && turnedState.idleFacing === 'right' ? 45 : -45;
  check('小动作结束回到「当前侧」3/4 站位（不再写死 -45°）',
    Math.abs(turnedBack.info.yawDeg - expectYaw) < 4,
    'facing=' + (turnedState && turnedState.idleFacing) + ' yaw=' + turnedBack.info.yawDeg);

  /* ============ 五、强制散步：idle-walk（E2E-only） ============ */
  const beforeWalk = await readState();
  mark = logs.length;
  await cdp.eval(`window.pet3d.debug({ type: 'idle-walk' })`);
  const walkDone = await waitFor(
    () => hasLog('[flow] walk.done', mark) && hasLog('[3d] 独自散步结束', mark),
    25000, '强制散步 walk.done');
  await sleep(900); // IDLE_TURN_MS 500 + 余量，等 yaw / timeScale 稳定
  const afterWalk = await readState();
  const walkDist = dist(beforeWalk, afterWalk);
  const sAfterWalk = await snapshot();
  check('idle-walk 触发独自散步并走完（[flow] walk.done + 独自散步结束）',
    walkDone && hasLog('[3d] 长时间待机：独自散步', mark));
  check('强制散步窗口位移 ≥ 200px', walkDist >= 200,
    `${beforeWalk && beforeWalk.bounds.x},${beforeWalk && beforeWalk.bounds.y} → ` +
      `${afterWalk && afterWalk.bounds.x},${afterWalk && afterWalk.bounds.y} Δ=${walkDist.toFixed(1)}px`);
  check('走完 mode=idle 且腿不继续走（timeScale=0）',
    sAfterWalk.info.mode === 'idle' && sAfterWalk.info.timeScale === 0,
    'mode=' + sAfterWalk.info.mode + ' timeScale=' + sAfterWalk.info.timeScale);
  const walkYaw = afterWalk && afterWalk.idleFacing === 'right' ? 45 : -45;
  check('yaw 跟落点更新（[3d] 朝向(idle-walk) + 对齐当前侧）',
    hasLog('[3d] 朝向(idle-walk)', mark) && Math.abs(sAfterWalk.info.yawDeg - walkYaw) < 4,
    'facing=' + (afterWalk && afterWalk.idleFacing) + ' yaw=' + sAfterWalk.info.yawDeg);

  /* ============ 六、安静模式：只禁止走路，仍允许原地动作 ============ */
  const qOnMark = logs.length;
  await cdp.eval(`window.pet3d.debug({ type: 'quiet', on: true })`);
  await sleep(300);
  const quietState = await readState();
  check('安静模式已开启（debug state.quietMode=true）',
    Boolean(quietState && quietState.quietMode === true));
  const beforeQuiet = await readState();
  const qMark = logs.length;
  await cdp.eval(`window.pet3d.debug({ type: 'idle-walk' })`);
  await sleep(2600);
  const afterQuiet = await readState();
  const quietDist = dist(beforeQuiet, afterQuiet);
  check('quiet 下 idle-walk 不能走：无「独自散步」、无 walk.done',
    !hasLog('[3d] 长时间待机：独自散步', qMark) && !hasLog('[flow] walk.done', qMark));
  check('quiet 下窗口位置不变（允许原地转身 / 小表演，不再断言「完全不做事」）',
    quietDist >= 0 && quietDist < 8, 'Δ=' + quietDist.toFixed(1) + 'px');
  check('quiet 下 forceWalk 落回原地分支（转身或 2D 小表演之一）',
    hasLog('[3d] 长时间待机：原地转身', qMark) ||
      hasLog('[3d] 长时间待机：跳跃 + 2D 小表演', qMark),
    '仅检查日志，不强制要求「什么都不做」');
  // 等当前原地动作收尾，避免 interludeBusy 挡住下一段 idle-2d
  await waitFor(
    () => hasLog('[3d] 动作层结束', qMark) || hasLog('[3d] 长时间待机：原地转身', qMark),
    25000, 'quiet 下原地动作收尾');
  await sleep(3200);
  void qOnMark;
  await cdp.eval(`window.pet3d.debug({ type: 'quiet', on: false })`);
  await sleep(300);

  /* ============ 七、2D 小表演：先关掉自发散步，等动作层结束 ============ */
  // 用户给的「先关掉 idle」选项：用 quiet 包住这一段（quiet 只禁止走路，
  // 仍允许 2D 小表演，force2d 一定走小表演分支）。否则 10s 后续计时、
  // 或 idle-2d 自己随机抽中的散步会在动作窗口里横跨屏幕搬窗口，把
  // 「动作本身不搬窗口」的坐标比较彻底污染（实测 Δ≈799px）。
  await cdp.eval(`window.pet3d.debug({ type: 'quiet', on: true })`);
  await sleep(300);
  const pre2d = await readState();
  const m2d = logs.length;
  await cdp.eval(`window.pet3d.debug({ type: 'idle-2d' })`);
  const twoDDone = await waitFor(
    () => hasLog('[3d] 动作层结束', m2d), 25000, '2D 小表演动作层结束（25s 超时）');
  // 关键：动作结束「瞬间」取坐标。下一次自发散步在 10s 之后，
  // 不把动作结束后又散步误判成「动作移动」。
  const post2d = await readState();
  check('idle-2d 等 [3d] 动作层结束（25s 超时，不再等 2D 临时层结束）', twoDDone);
  check('2D 小表演期间不触发退场',
    !hasLog('[3d] 退场完成', m2d) && !hasLog('interaction (exit)', m2d));
  check('只在动作窗口内比坐标：动作本身不搬窗口',
    dist(pre2d, post2d) >= 0 && dist(pre2d, post2d) < 8,
    `Δ=${dist(pre2d, post2d).toFixed(1)}px（动作结束瞬间取样，不覆盖后续自发散步）`);
  const s2d = await snapshot();
  check('小表演结束回 3D Idle', s2d.info.mode === 'idle' && s2d.interactive === '1');
  // 关掉 quiet，让第八段静置回到「正常用户会自发散步」的真实状态
  await cdp.eval(`window.pet3d.debug({ type: 'quiet', on: false })`);
  await sleep(300);

  /* ============ 八、静置：等首次自发动作，不再断言窗口不动 ============ */
  console.log(`[e2e] 静置（上限 ${Math.max(STILL_WAIT_S, 22)}s）：等自发动作，允许散步 / 转身 / 小表演 ...`);
  const stillMark = logs.length;
  const spontaneous = await waitFor(
    () => hasLog('[3d] 长时间待机：', stillMark),
    Math.max(STILL_WAIT_S * 1000, 22000), '首次 / 后续自发动作');
  check('静置期间触发自发动作（散步 / 转身 / 小表演均允许，不再断言 185s 不动）',
    spontaneous);
  check('自发动作类型属于允许集合（没有异常动作）',
    !logs.slice(stillMark).some((l) => l.includes('[3d] 长时间待机：') &&
      !/独自散步|原地转身|跳跃 \+ 2D 小表演/.test(l)));
  await sleep(1200);
  const stillState = await readState();
  check('静置期间没有自己开门 / 进门 / 退场',
    !hasLog('[3d] 退场完成', stillMark) && !hasLog('exit.begin', stillMark) &&
      !hasLog('[3d] 入场完成', stillMark) &&
      Boolean(stillState && stillState.doorVisible === false && stillState.doorSceneVisible === false));
  const backToIdle = await waitFor(async () => {
    try {
      const s = await snapshot();
      return s.info.mode === 'idle' && s.interactive === '1';
    } catch (error) { return false; }
  }, 25000, '自发动作收尾后回到 3D Idle');
  check('静置 / 自发动作结束最终回 3D Idle', backToIdle);

  /* ============ 九、退场 + 入场仍正常 ============ */
  mark = logs.length;
  await cdp.eval(`window.pet3d.debug({ type: 'exit' })`);
  const exited = await waitFor(() => hasLog('[3d] 退场完成', mark), 25000, '退场');
  check('退场仍正常', exited);
  check('真实用户点击（验收模拟）的世界切换被接受',
    hasLog('"decision":"accepted"', mark) && hasLog('"userClick":true', mark) &&
      hasLog('"source":"e2e-user-sim"', mark));

  mark = logs.length;
  await cdp.eval(`window.pet3d.debug({ type: 'arrival' })`);
  const reentered = await waitFor(() => hasLog('[3d] 入场完成', mark), 25000, '入场');
  check('入场仍正常且回到 3D Idle', reentered);
  const s2 = await snapshot();
  check('入场结束为 3D Idle', s2.info.mode === 'idle' && s2.interactive === '1');

  /* ============ 十、右键菜单（保留原稳定性专项） ============ */
  mark = logs.length;
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 210, y: 300, button: 'none', buttons: 0 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 210, y: 300, button: 'right', buttons: 2, clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 210, y: 300, button: 'right', buttons: 0, clickCount: 1 });
  await sleep(400);
  check('右键菜单通道可用', hasLog('[3d] context-menu', mark));

  const menuMark = mark;
  check('菜单弹出时记录了实例与令牌', hasLog('[menu] 弹出右键菜单 token=', menuMark));
  await sleep(1100); // Windows 原生菜单 modal loop 建立需要一点时间
  const closedExternally = closeMenuExternally();
  // ESC 只是「触发手段」，不是产品行为：无人值守下外部 PowerShell 常被原生菜单
  // 的 modal loop 挂住而超时，但 ESC 可能已经送达并关掉了菜单。判定一律以产品
  // 的关闭日志为准，避免把无人值守环境抖动误判成产品回归。
  let menuClosed = await waitFor(
    () => hasLog('[menu] 关闭右键菜单 reason=', menuMark) ||
      hasLog('[menu] 右键菜单已关闭', menuMark),
    18000, 'ESC 关闭菜单日志');
  if (!menuClosed) {
    // 无人值守下 OS 级 ESC 偶发完全送不进原生菜单 modal loop（已实测两次一成一败）。
    // 用一次产品动作兜底：play2dActionWithJump 开头会 closeActiveContextMenu('action')，
    // 且一定打 [3d] 动作层结束，保证「菜单最终不泄漏」这一核心判据稳定可验。
    await cdp.eval(`window.pet3d.debug({ type: 'action', name: 'happy' })`);
    menuClosed = await waitFor(
      () => hasLog('[menu] 关闭右键菜单 reason=', menuMark), 15000, '动作兜底关闭菜单');
    await waitFor(() => hasLog('[3d] 动作层结束', menuMark), 25000, '兜底动作收尾');
  }
  check('菜单最终关闭并清理引用与令牌（ESC 优先，无人值守下动作兜底）',
    menuClosed, 'ESC 调用=' + closedExternally + '（以产品关闭日志为准）');
  check('菜单关闭后没有迟到点击、角色不退场',
    !hasLog('[menu] 用户点击', menuMark) && !hasLog('[3d] 退场完成', menuMark));

  /* ============ 十一、隐藏 2D 页面自发 enter-world / exit-world 必须被拒绝 ============ */
  const list2 = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
  const t2d = list2.find((t) => t.type === 'page' && t.url.includes('index.html'));
  let cdp2d = null;
  if (t2d) {
    cdp2d = new CDP(t2d.webSocketDebuggerUrl);
    await cdp2d.ready;
    await cdp2d.send('Runtime.enable');
  }
  const hasPetBridge = cdp2d
    ? await cdp2d.eval(`Boolean(window.pet && typeof window.pet.enterWorld === 'function')`)
    : false;
  check('隐藏的 2D 页面仍在线、bridge 可用（可发真实 IPC）', hasPetBridge === true);

  if (cdp2d) {
    let m2 = logs.length;
    await cdp2d.eval(`window.pet && window.pet.enterWorld('classroom')`);
    await sleep(700);
    check('3D Idle 期间 2D 页面 enter-world 被拒绝（非用户点击）',
      hasLog('[world]', m2) && hasLog('"decision":"rejected"', m2) &&
        hasLog('"source":"ipc:2d-renderer"', m2) && hasLog('"userClick":false', m2));
    check('被拒绝后角色没有退场 / 没有被触发走位',
      !hasLog('[3d] 退场完成', m2) && !hasLog('interaction (exit)', m2));

    m2 = logs.length;
    await cdp2d.eval(`window.pet && window.pet.exitWorld()`);
    await sleep(600);
    check('3D Idle 期间 2D 页面 exit-world 同样被拒绝',
      hasLog('"decision":"rejected"', m2) && hasLog('"action":"exit"', m2));

    // 2D 小表演期间尤其不能触发退场（等待条件同步改为动作层结束）。
    // 同样用 quiet 关掉自发散步，避免把走路位移误判成「动作期间移动」。
    await cdp.eval(`window.pet3d.debug({ type: 'quiet', on: true })`);
    await sleep(300);
    const preInterlude = await readState();
    const m3 = logs.length;
    await cdp.eval(`window.pet3d.debug({ type: 'idle-2d' })`);
    await sleep(700);
    await cdp2d.eval(`window.pet && window.pet.enterWorld('classroom')`);
    await waitFor(() => hasLog('[3d] 动作层结束', m3), 25000, '2D 小表演收尾');
    const postInterlude = await readState();
    check('2D 小表演期间 enter-world 被拒绝且不退场',
      hasLog('"decision":"rejected"', m3) && !hasLog('[3d] 退场完成', m3));
    check('2D 小表演期间窗口位置不变（动作窗口内比坐标）',
      dist(preInterlude, postInterlude) >= 0 && dist(preInterlude, postInterlude) < 8,
      `Δ=${dist(preInterlude, postInterlude).toFixed(1)}px`);
    await cdp.eval(`window.pet3d.debug({ type: 'quiet', on: false })`);
    await sleep(300);
    cdp2d.close();
  }

  const finalShot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  fs.writeFileSync(path.join(OUT_DIR, '02-after-cycle.png'), Buffer.from(finalShot.data, 'base64'));

  console.log('[e2e] logs ' + logs.length + ' lines, shots → ' + OUT_DIR);
  cdp.close();
  child.kill();
  return finish();
}

function finish() {
  const passed = results.filter((item) => item.ok).length;
  console.log('\n---------------------------------------');
  console.log('通过 ' + passed + ' / ' + results.length);
  console.log(results.every((item) => item.ok) ? '全部通过' : '存在失败项');
  process.exitCode = results.every((item) => item.ok) ? 0 : 1;
  setTimeout(() => process.exit(process.exitCode || 0), 800);
}

main().catch((error) => {
  console.error('[e2e] 异常：', error);
  process.exitCode = 1;
  setTimeout(() => process.exit(1), 500);
});
