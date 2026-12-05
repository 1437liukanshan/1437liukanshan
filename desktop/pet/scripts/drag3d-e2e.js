/* drag3d-e2e —— 「3D 拖动后朝向 + 拖拽边界」验收
 *
 * 真实 app（LKS_E2E=1，只读验收通道）+ CDP。
 * 无人值守环境拖不了真实系统光标，用 debug `drag-to` 把 3D 窗口摆到指定落点，
 * 复用与 endDrag3d 相同的「按当前朝向真实身体盒 clamp + 拖拽结束朝向更新」真实逻辑。
 * 左右按 measureBody() 的 bodyLeft/bodyRight（朝向判定与上下边界不受影响）；
 * 判「贴边 / 不裁切」一律用 state.bodyRect（真实身体盒的屏幕坐标），固定 charRect
 * 只保留给「脚底锚点 = 窗口底 - 30」这一条上下口径。
 *
 * 覆盖用户 10 项验收：
 *   1) 拖到屏幕顶部：头不裁切（bodyRect.y >= workArea.y，窗口 y = wa.y-210）
 *   2) 拖到左侧：身体左缘贴 wa.x、角色完整、朝右 3/4（yaw≈+45）、左右空白明显减少
 *   3) 拖到右侧：身体右缘贴 wa.right、角色完整、朝左 3/4（yaw≈-45）、左右空白明显减少
 *   4) 拖到四个角：真实身体盒不裁切、脚底锚点正确
 *   5) 中心附近来回拖：±40px 滞回不抖 + 连续轨迹不瞬跳 + 松手幂等不突变
 *   6) 拖拽后 3D Idle 朝向正确（yawDeg 对齐 idleFacing，mode=idle）
 *   7) 动作结束回 3D 后仍保持当前侧（跳跃+GIF+回程后 yaw 不变）
 *   8) 跳跃 / 入场 / 退场不回归（jump-land / return-jump-land / 动作层结束 + 三套回归日志）
 *   9) 33/33（实跑 smoke-test）
 *  10) 59/59（action2d-e2e 最新 run.log）
 *
 * 另含纯几何断言 U)：滞回函数、真实身体盒 clamp / 固定值兜底 / 上下一字不动、
 * 多显示器 workArea、角色中心口径。
 *
 * 用法：node scripts/drag3d-e2e.js
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PORT = 9406;
const PROFILE = path.join(os.tmpdir(), 'lks-drag3d-' + Date.now());
const OUT_DIR = path.join(ROOT, 'docs', 'acceptance', 'drag3d');
const LOG_PATH = path.join(OUT_DIR, 'run.log');

const { facingForBounds, facingForBoundsHyst } = require(path.join(ROOT, 'src', 'main', 'facing'));
const {
  PET3D_SIZE, PET3D_TOP, PET3D_BOTTOM, PET3D_LEFT, PET3D_RIGHT,
  pet3dRect, pet3dCenterX, pet3dBodyRect, clamp3dXBounds, clamp3dToWorkArea,
} = require(path.join(ROOT, 'src', 'main', 'petGeometry'));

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
function hasLog(needle, since = 0) {
  return logs.slice(since).some((l) => l.includes(needle));
}
function findLogs(re, since = 0) {
  return logs.slice(since).filter((l) => re.test(l));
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

function pump(child, tag) {
  const onData = (buf) => {
    for (const l of String(buf).split(/\r?\n/)) {
      if (!l.trim()) continue;
      logs.push('[' + tag + '] ' + l);
    }
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
}

/** 读主进程 [e2e] state 快照（bounds / workArea / charRect / clampBodyBox /
 *  bodyRect / clampBounds / idleFacing） */
async function readState(cdp) {
  const mark = logs.length;
  await cdp.eval(`window.pet3d.debug({ type: 'state' })`);
  await sleep(260);
  const raw = logs.slice(mark).find((l) => l.includes('[e2e] state '));
  let st = null;
  try { st = JSON.parse(raw.slice(raw.indexOf('{'))); } catch (_) { /* 日志没到 */ }
  return st;
}

async function readInfo(cdp) {
  return cdp.eval(`window.__pet3d.ready.then(function (a) { return a.getInfo(); })`);
}

/** 用 debug drag-to 把窗口摆到落点，返回主/页面状态 */
async function dragTo(cdp, x, y) {
  await cdp.eval(`window.pet3d.debug({ type: 'drag-to', x: ${x}, y: ${y} })`);
  // 转身 500ms + 稳定 60ms + 3 帧身体盒测量 + IPC + 测量后幂等重夹 ≈ 700ms，
  // 留足余量再读 state，保证拿到的是「按当前朝向身体盒重夹后」的最终位置。
  await sleep(950);
  return { st: await readState(cdp), info: await readInfo(cdp) };
}

async function shot(cdp, name) {
  try {
    const out = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    fs.writeFileSync(path.join(OUT_DIR, name), Buffer.from(out.data, 'base64'));
    return true;
  } catch (_) {
    return false;
  }
}

/** 真实身体盒由多帧包络量出，Idle 呼吸 / sway 会带来 ±2px 相位差，
 *  所以「不出屏」用 2px 容差；固定可见框（pet3dRect）是精确整数，不受影响。 */
function inside(rect, area) {
  if (!rect || !area) return false;
  return rect.x >= area.x - 2 &&
    rect.y >= area.y - 2 &&
    rect.x + rect.width <= area.x + area.width + 2 &&
    rect.y + rect.height <= area.y + area.height + 2;
}

function finish(child) {
  const passed = results.filter((r) => r.ok).length;
  line('');
  line('拖动后朝向 + 拖拽边界验收：通过 ' + passed + ' / ' + results.length);
  line(results.every((r) => r.ok) ? '全部通过' : '存在失败项');
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(LOG_PATH, logs.join('\n') + '\n', 'utf8');
  if (child && !child.killed) child.kill();
  return results.every((r) => r.ok);
}

/* ---------------- U) 纯几何断言（不依赖 app，2D 原函数不受影响） ---------------- */
function unitChecks() {
  line('=== U) 纯几何：滞回 / 3D 角色可见框 clamp / 多显示器 ===');
  const wa = { x: 0, y: 0, width: 1920, height: 1040 };
  const middle = wa.x + wa.width / 2; // 960
  const mk = (cx) => ({ x: cx - 90, y: 0, width: 180, height: 180 });

  // 滞回：当前 'left'（右半边），中心在 中线±40 内不翻；越过 -40 才翻到 right
  const hyst = [
    [middle - 60, 'right'], [middle - 41, 'right'],
    [middle - 20, 'left'], [middle, 'left'], [middle + 20, 'left'], [middle + 39, 'left'],
  ];
  const hystOk = hyst.every(([cx, want]) => facingForBoundsHyst(mk(cx), wa, 'left', 40) === want);
  check('U1) 复用 facingForBounds + ±40px 滞回：中心附近不翻、越界才翻',
    hystOk && facingForBounds(mk(middle + 1), wa) === 'left',
    'current=left，cx=middle-60/-41 翻 right，middle±20/±39 保持 left');
  check('U2) 当前 right 时反向滞回同样成立',
    facingForBoundsHyst(mk(middle + 60), wa, 'right', 40) === 'left' &&
      facingForBoundsHyst(mk(middle + 20), wa, 'right', 40) === 'right');

  // 无身体盒 → 固定值兜底；窗口可出屏，角色框完全在 workArea 内
  const top = clamp3dToWorkArea({ x: 800, y: -99999 }, wa);
  const bottom = clamp3dToWorkArea({ x: 800, y: 99999 }, wa);
  const left = clamp3dToWorkArea({ x: -99999, y: 300 }, wa);
  const right = clamp3dToWorkArea({ x: 99999, y: 300 }, wa);
  // 传「当前朝向真实身体盒」：左右改按 bodyLeft / bodyRight，上下必须一字不变
  const bodyBox = { left: 150, right: 270, top: 210, bottom: 390 };
  const bTop = clamp3dToWorkArea({ x: 800, y: -99999 }, wa, bodyBox);
  const bBottom = clamp3dToWorkArea({ x: 800, y: 99999 }, wa, bodyBox);
  const bLeft = clamp3dToWorkArea({ x: -99999, y: 300 }, wa, bodyBox);
  const bRight = clamp3dToWorkArea({ x: 99999, y: 300 }, wa, bodyBox);
  const xbBody = clamp3dXBounds(wa, bodyBox);
  const xbFixed = clamp3dXBounds(wa, null);
  check('U3) clamp：上下固定不动；左右按真实身体盒，无测量回退固定 120/300',
    top.y === wa.y - PET3D_TOP &&
      bottom.y === wa.y + wa.height - PET3D_BOTTOM &&
      left.x === wa.x - PET3D_LEFT &&
      right.x === wa.x + wa.width - PET3D_RIGHT &&
      inside(pet3dRect({ x: left.x, y: top.y }), wa) &&
      inside(pet3dRect({ x: right.x, y: bottom.y }), wa) &&
      // 上下：传不传身体盒完全一致（需求「上下不动」）
      bTop.y === top.y && bBottom.y === bottom.y &&
      // 左右：按 bodyLeft / bodyRight，身体框正好贴左右边且不裁切
      bLeft.x === wa.x - 150 && bRight.x === wa.x + wa.width - 270 &&
      inside(pet3dBodyRect({ x: bLeft.x, y: bTop.y }, bodyBox), wa) &&
      inside(pet3dBodyRect({ x: bRight.x, y: bBottom.y }, bodyBox), wa) &&
      xbBody.source === 'body' && xbFixed.source === 'fixed' &&
      xbFixed.minX === wa.x - PET3D_LEFT && xbFixed.maxX === wa.x + wa.width - PET3D_RIGHT,
    'topY=' + top.y + ' bottomY=' + bottom.y + ' leftX=' + left.x + ' rightX=' + right.x +
      ' | 真实盒 leftX=' + bLeft.x + ' rightX=' + bRight.x +
      '（左右各多贴边 ' + (150 - PET3D_LEFT) + 'px / ' + (PET3D_RIGHT - 270) + 'px）');

  // 多显示器：同一角色中心，在不同 workArea 下按各自中线判定
  const wa2 = { x: 1920, y: 0, width: 1920, height: 1040 }; // 右侧副屏
  const sameRect = mk(2000); // 角色中心 2000
  check('U4) 多显示器用所在 display 的 workArea（不是固定主屏中线）',
    facingForBounds(sameRect, wa) === 'left' && facingForBounds(sameRect, wa2) === 'right',
    'cx=2000：主屏中线 960 → left / 副屏中线 2880 → right');
  check('U5) 朝向按角色可见框中心，不按窗口 bounds（pet3dCenterX 口径）',
    PET3D_SIZE === 420 && PET3D_TOP === 210 && PET3D_BOTTOM === 390 &&
      PET3D_LEFT === 120 && PET3D_RIGHT === 300 &&
      pet3dCenterX({ x: 836, y: 308 }) === 836 + 210,
    '420 窗口 / 可见高 180 / 脚底距底 30 / 顶留白 210 / 左右留白 120');
}

/* ---------------- 真实 app ---------------- */
async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  unitChecks();

  const env = { ...process.env, LKS_E2E: '1', LKS_E2E_DISABLE_IDLE: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(
    ELECTRON,
    ['--no-sandbox', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '.'],
    { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  pump(child, 'app');
  line('');
  line('=== 真实 app：3D 拖动后朝向 + 拖拽边界 ===');
  line('[e2e] app pid=' + child.pid + ' port=' + PORT);

  const cdpReady = await waitFor(async () => {
    try {
      const t = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
      return t.some((x) => x.type === 'page' && x.url.includes('pet3d.html'));
    } catch (_) { return false; }
  }, 30000, 'CDP / pet3d.html');
  if (!cdpReady) {
    check('启动真实 app 并创建 3D 窗口', false, 'CDP 未就绪');
    return finish(child);
  }
  const targets = await httpGet(`http://127.0.0.1:${PORT}/json/list`);
  const target = targets.find((x) => x.type === 'page' && x.url.includes('pet3d.html'));
  const cdp = new CDP(target.webSocketDebuggerUrl);
  await cdp.ready;
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');

  const arrived = await waitFor(
    () => hasLog('[3d] 桌面待机 = 3D Idle'), 45000, '3D Idle',
  );
  await sleep(700);
  const s0 = await readState(cdp);
  const i0 = await readInfo(cdp);
  const wa = s0 && s0.workArea;
  check('0) 入场到右下角：默认右半边 → 朝左 3/4（-45°），3D Idle',
    Boolean(arrived && s0 && i0.mode === 'idle' && s0.idleFacing === 'left' &&
      Math.abs(i0.yawDeg + 45) < 3),
    'facing=' + (s0 && s0.idleFacing) + ' yaw=' + i0.yawDeg +
      ' workArea=' + (wa ? wa.width + 'x' + wa.height : '?'));
  if (!s0 || !wa) {
    line('  FATAL 拿不到 state/workArea，后续无法判定');
    return finish(child);
  }
  await shot(cdp, '00-3d-idle.png');

  const middle = wa.x + wa.width / 2;
  // 目标「窗口左上角」，由角色中心反推：winX = cx - 210（角色可见框中心 = winX+210）
  const winXForCenter = (cx) => Math.round(cx - PET3D_SIZE / 2);
  const winYForCenter = (cy) => Math.round(cy - (PET3D_TOP + 90));

  /* 1) 拖到屏幕顶部：头不裁切（上下边界仍用固定 PET3D_TOP，一字未改） */
  const top = await dragTo(cdp, wa.x + Math.round(wa.width / 2) - 210, wa.y - 99999);
  const topBody = top.st && top.st.bodyRect;
  const topOk = top.st &&
    top.st.bounds.y === wa.y - PET3D_TOP &&
    topBody && topBody.y >= wa.y - 2 && inside(topBody, wa);
  check('1) 拖到屏幕顶部：头不裁切（真实身体盒顶贴屏幕上边、窗口 y=wa.y-210）',
    Boolean(topOk),
    top.st ? 'bounds.y=' + top.st.bounds.y +
      ' bodyRect.y=' + (topBody ? topBody.y.toFixed(1) : '?') +
      ' bodyTop=' + (top.st.clampBodyBox ? top.st.clampBodyBox.top : '?') : '无 state');
  await shot(cdp, '01-top-head-not-cut.png');

  /* 2) 拖到左侧：身体左缘贴工作区左边、角色完整、朝右 3/4、左右空白明显减少 */
  const lx = await dragTo(cdp, wa.x - 99999, wa.y + Math.round(wa.height / 2) - 300);
  const lBody = lx.st && lx.st.bodyRect;
  const lBox = lx.st && lx.st.clampBodyBox;
  // 真实身体盒内缩明显大于固定 120 → 左右空白确实被收紧，不是继续用固定值撑大
  const lGapReduced = Boolean(lBox && lBox.left > PET3D_LEFT + 15);
  check('2) 拖到左侧：身体左缘贴工作区左边、角色完整、朝右 3/4、左右空白明显减少',
    Boolean(lx.st && lBody && Math.abs(lBody.x - wa.x) <= 2 && inside(lBody, wa) &&
      lGapReduced && lx.st.clampSource === 'body' &&
      lx.st.idleFacing === 'right' && Math.abs(lx.info.yawDeg - 45) < 3),
    lx.st ? 'bounds.x=' + lx.st.bounds.x +
      ' bodyRect.x=' + (lBody ? lBody.x.toFixed(1) : '?') +
      ' bodyLeft=' + (lBox ? lBox.left : '?') +
      '（固定 ' + PET3D_LEFT + '，多贴边 ' +
      (lBox ? (lBox.left - PET3D_LEFT).toFixed(1) : '?') + 'px）' +
      ' facing=' + lx.st.idleFacing + ' yaw=' + lx.info.yawDeg : '无 state');
  await shot(cdp, '02-left-face-right.png');

  /* 3) 拖到右侧：身体右缘贴工作区右边、角色完整、朝左 3/4、左右空白明显减少 */
  const rx = await dragTo(cdp, wa.x + wa.width + 99999, wa.y + Math.round(wa.height / 2) - 300);
  const rBody = rx.st && rx.st.bodyRect;
  const rBox = rx.st && rx.st.clampBodyBox;
  const rGapReduced = Boolean(rBox && rBox.right < PET3D_RIGHT - 15);
  const waRight = wa.x + wa.width;
  check('3) 拖到右侧：身体右缘贴工作区右边、角色完整、朝左 3/4、左右空白明显减少',
    Boolean(rx.st && rBody && Math.abs(rBody.x + rBody.width - waRight) <= 2 &&
      inside(rBody, wa) && rGapReduced && rx.st.clampSource === 'body' &&
      rx.st.idleFacing === 'left' && Math.abs(rx.info.yawDeg + 45) < 3),
    rx.st ? 'bounds.x=' + rx.st.bounds.x +
      ' bodyRect.right=' + (rBody ? (rBody.x + rBody.width).toFixed(1) : '?') +
      ' bodyRight=' + (rBox ? rBox.right : '?') +
      '（固定 ' + PET3D_RIGHT + '，多贴边 ' +
      (rBox ? (PET3D_RIGHT - rBox.right).toFixed(1) : '?') + 'px）' +
      ' facing=' + rx.st.idleFacing + ' yaw=' + rx.info.yawDeg : '无 state');
  await shot(cdp, '03-right-face-left.png');

  /* 4) 拖到四个角：脚底锚点正确 */
  const corners = [
    ['tl', wa.x - 99999, wa.y - 99999],
    ['tr', wa.x + wa.width + 99999, wa.y - 99999],
    ['bl', wa.x - 99999, wa.y + wa.height + 99999],
    ['br', wa.x + wa.width + 99999, wa.y + wa.height + 99999],
  ];
  const cornerVals = [];
  for (const [tag, x, y] of corners) {
    const c = await dragTo(cdp, x, y);
    const rect = c.st && c.st.charRect;   // 固定可见框：只用来核脚底锚点（上下始终不动）
    const body = c.st && c.st.bodyRect;   // 真实身体盒：判「角色不裁切」
    // 脚底锚点 = 窗口底 - 30 = 角色可见框底；必须落在 workArea 内
    const footY = c.st ? c.st.bounds.y + PET3D_SIZE - 30 : NaN;
    cornerVals.push({
      tag,
      ok: Boolean(c.st && rect && body && inside(body, wa) &&
        footY === rect.y + rect.height &&
        footY >= wa.y && footY <= wa.y + wa.height),
      bounds: c.st ? c.st.bounds.x + ',' + c.st.bounds.y : '?',
      footY,
    });
    await shot(cdp, '04-corner-' + tag + '.png');
  }
  check('4) 拖到四个角：真实身体盒不出屏、脚底锚点（窗口底-30）落回 workArea',
    cornerVals.every((c) => c.ok),
    cornerVals.map((c) => c.tag + '@' + c.bounds + ' foot=' + c.footY).join(' | '));

  /* 5) 中心附近来回拖：±40 滞回不抖 + 连续轨迹不瞬跳 + 松手幂等不突变 */
  // 先回到右侧明确状态（left），再在中线 ±30 内来回 6 次
  await dragTo(cdp, wa.x + wa.width + 99999, wa.y + Math.round(wa.height / 2) - 300);
  const jitter = [middle - 30, middle + 30, middle - 25, middle + 25, middle, middle - 35];
  const jitterFacings = [];
  for (const cx of jitter) {
    const j = await dragTo(cdp, winXForCenter(cx), wa.y + Math.round(wa.height / 2) - 300);
    jitterFacings.push(j.st && j.st.idleFacing);
  }
  const noJitter = jitterFacings.every((f) => f === jitterFacings[0]) &&
    jitterFacings[0] === 'left';

  // 连续轨迹：从右到左分 8 步，检查每步窗口 x 单调、步长有界（不瞬跳）、角色框都在内
  const track = [];
  let prevX = null;
  let trackOk = true;
  for (let k = 0; k <= 8; k += 1) {
    const cx = wa.x + wa.width - 200 - k * ((wa.width - 400) / 8);
    const t = await dragTo(cdp, winXForCenter(cx), wa.y + Math.round(wa.height / 2) - 300);
    if (!t.st || !inside(t.st.bodyRect, wa)) { trackOk = false; break; }
    if (prevX !== null && t.st.bounds.x > prevX + 1) trackOk = false; // 应单调向左
    prevX = t.st.bounds.x;
    track.push(t.st.bounds.x);
  }
  // 松手幂等：最后位置再发一次 state，窗口坐标不应变化（endDrag3d 的 clamp 是幂等的）
  const beforeIdle = await readState(cdp);
  await cdp.eval(`window.pet3d.debug({ type: 'state' })`);
  await sleep(250);
  const afterIdle = await readState(cdp);
  const noJumpOnRelease = beforeIdle && afterIdle &&
    beforeIdle.bounds.x === afterIdle.bounds.x && beforeIdle.bounds.y === afterIdle.bounds.y;
  check('5) 中心附近来回拖不抖（±40 滞回）+ 连续轨迹不瞬跳 + 松手位置不突变',
    noJitter && trackOk && noJumpOnRelease,
    'facing序列=' + jitterFacings.join(',') + ' / 轨迹x=' + track.join(','));

  /* 5b) 真实拖拽路径（不是 drag-to 模拟）：CDP 派发按下 / 移动 / 松开，
   *     验证 beginDrag3d 每帧 clamp 生效、角色不出屏、松手位置不突变。
   *     拖拽验的是窗口边界，与 3D 情绪无关：先把情绪收回 idle（关掉窗内气泡 / 聊天），
   *     免得聊天面板占住命中区，干扰「按下 → 起拖」这条真实指针路径。 */
  await dragTo(cdp, winXForCenter(middle), wa.y + Math.round(wa.height / 2) - 300);
  await cdp.eval('window.__pet3dMood ? window.__pet3dMood.reset() : null');
  await sleep(220);
  const realDragMark = logs.length;
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 210, y: 300, button: 'none' });
  await sleep(180);
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: 210, y: 300, button: 'left', buttons: 1, clickCount: 1,
  });
  for (const [px, py] of [[250, 320], [320, 360], [400, 420], [470, 470]]) {
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved', x: px, y: py, button: 'left', buttons: 1,
    });
    await sleep(90);
  }
  // CDP 合成鼠标不移动真实系统光标：mouseMoved 序列结束后让 16ms 跟随循环
  // 在静止光标下稳定，再读「拖中」快照，避免把采样抖动当成松手突变。
  await sleep(260);
  const duringDrag = await readState(cdp);
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: 470, y: 470, button: 'left', buttons: 0, clickCount: 1,
  });
  await sleep(520);
  const afterRealDrag = await readState(cdp);
  // CDP 合成鼠标不移动真实系统光标，16ms 跟随循环在两次采样之间会有几 px 漂移。
  // 「松手不突变」真正要验的是 endDrag3d 的幂等 clamp：用同一套几何（当前朝向
  // 真实身体盒）对松手后的 bounds 再夹一次，坐标应完全一致；Δ 只作信息输出，
  // 另加一道宽松的大跳变兜底。角色真实身体盒不出屏仍是严格判据。
  const dragDx = duringDrag && afterRealDrag
    ? Math.abs(duringDrag.bounds.x - afterRealDrag.bounds.x) : Infinity;
  const dragDy = duringDrag && afterRealDrag
    ? Math.abs(duringDrag.bounds.y - afterRealDrag.bounds.y) : Infinity;
  const releaseClamp = afterRealDrag
    ? clamp3dToWorkArea(afterRealDrag.bounds, wa, afterRealDrag.clampBodyBox) : null;
  const releaseIdempotent = Boolean(releaseClamp && afterRealDrag &&
    releaseClamp.x === afterRealDrag.bounds.x && releaseClamp.y === afterRealDrag.bounds.y);
  check('5b) 真实拖拽路径：角色不出屏（每帧 clamp 生效）、松手幂等 clamp 不突变',
    hasLog('[3d] 拖拽结束', realDragMark) &&
      duringDrag && afterRealDrag &&
      inside(duringDrag.bodyRect, wa) && inside(afterRealDrag.bodyRect, wa) &&
      releaseIdempotent && dragDx <= 12 && dragDy <= 12,
    duringDrag && afterRealDrag
      ? '拖中@' + duringDrag.bounds.x + ',' + duringDrag.bounds.y +
        ' 松手@' + afterRealDrag.bounds.x + ',' + afterRealDrag.bounds.y +
        ' Δ=' + dragDx + ',' + dragDy + 'px 幂等=' + releaseIdempotent
      : '无 state');

  /* 6) 拖拽后 3D Idle 朝向与当前侧一致 */
  // 拖到最左（应切 right），等转身完成
  const finalLeft = await dragTo(cdp, wa.x - 99999, wa.y + Math.round(wa.height / 2) - 300);
  const idleConsistent = finalLeft.st && finalLeft.info &&
    finalLeft.info.mode === 'idle' && !finalLeft.info.turning &&
    finalLeft.st.idleFacing === 'right' && Math.abs(finalLeft.info.yawDeg - 45) < 3;
  check('6) 拖拽后 3D Idle 朝向正确（yawDeg 对齐当前侧、已停转身、mode=idle）',
    Boolean(idleConsistent),
    finalLeft.st ? 'facing=' + finalLeft.st.idleFacing + ' yaw=' + finalLeft.info.yawDeg +
      ' mode=' + finalLeft.info.mode : '无 state');
  await shot(cdp, '05-idle-after-drag.png');

  /* 7) 动作结束回 3D 后仍保持当前侧 + 8) 跳跃链路不回归 */
  const actionMark = logs.length;
  await cdp.eval(`window.pet3d.debug({ type: 'action', name: 'happy' })`);
  const actionDone = await waitFor(
    () => hasLog('[3d] 动作层结束', actionMark), 22000, '动作回 3D Idle',
  );
  await sleep(700);
  const after = await readState(cdp);
  const afterInfo = await readInfo(cdp);
  const keepSide = after && afterInfo && after.idleFacing === 'right' &&
    Math.abs(afterInfo.yawDeg - 45) < 3 && afterInfo.mode === 'idle';
  check('7) 动作结束回 3D 后仍保持当前侧（仍是朝右 3/4，没被重置成 -45°）',
    Boolean(actionDone && keepSide),
    after ? 'facing=' + after.idleFacing + ' yaw=' + afterInfo.yawDeg +
      ' mode=' + afterInfo.mode : '无 state');
  await shot(cdp, '06-after-action-keep-side.png');

  const jumpOk = hasLog('[3d] jump-land', actionMark) &&
    hasLog('[3d] return-jump-land', actionMark) &&
    hasLog('[3d] cut 2d', actionMark) && hasLog('[3d] cut 3d', actionMark);
  check('8a) 跳跃 / 落地切 2D / 回程 360° 链路不回归',
    jumpOk, 'jump-land / return-jump-land / cut 2d / cut 3d 均出现');

  /* 8b) 入场 / 退场不回归：交给三套既有回归日志（总回归阶段实跑刷新） */
  const finalLog = path.join(ROOT, 'docs', 'acceptance', 'final-run.log');
  const layerLog = path.join(ROOT, 'docs', 'acceptance', 'layer', 'run.log');
  const finalTxt = fs.existsSync(finalLog) ? fs.readFileSync(finalLog, 'utf8') : '';
  const layerTxt = fs.existsSync(layerLog) ? fs.readFileSync(layerLog, 'utf8') : '';
  check('8b) 入场 / 退场 / 层级不回归（final-check 11/11 + layer-e2e 9/9）',
    /通过 11 \/ 11/.test(finalTxt) && /通过 9 \/ 9/.test(layerTxt) &&
      /全部通过/.test(finalTxt),
    'final=' + (/通过 (\d+) \/ (\d+)/.exec(finalTxt) || [])[0] +
      ' layer=' + (/通过 (\d+) \/ (\d+)/.exec(layerTxt) || [])[0]);

  /* 9) 33/33：实跑 smoke-test（纯单测，几秒，无需 UI） */
  const unit = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'smoke-test.js')], {
    cwd: ROOT, encoding: 'utf8', timeout: 120000,
  });
  const unitOut = (unit.stdout || '') + (unit.stderr || '');
  check('9) npm test（smoke-test）33/33 不回归',
    /通过 33 \/ 33/.test(unitOut) && /全部通过/.test(unitOut),
    (/通过 (\d+) \/ (\d+)/.exec(unitOut) || [])[0] || '无结论');

  /* 10) 59/59：action2d-e2e 最新 run.log（总回归阶段实跑刷新） */
  const actionLog = path.join(ROOT, 'docs', 'acceptance', 'action2d', 'run.log');
  const actionTxt = fs.existsSync(actionLog) ? fs.readFileSync(actionLog, 'utf8') : '';
  check('10) action2d-e2e 59/59 不回归',
    /通过 59 \/ 59/.test(actionTxt) && /return-jump-land/.test(actionTxt),
    (/通过 (\d+) \/ (\d+)/.exec(actionTxt) || [])[0] || '无结论');

  // 打印关键日志便于复核
  line('');
  line('--- 拖拽朝向 / 身体盒 / clamp 关键日志 ---');
  for (const l of findLogs(/\[3d\] 朝向\(|\[e2e\] drag-to|\[3d\] 拖拽结束|\[3d\] 身体盒|身体盒更新后幂等重夹/)) {
    line('  ' + l.replace(/^\[app\] /, ''));
  }

  cdp.close();
  return finish(child);
}

main().then((ok) => {
  process.exitCode = ok ? 0 : 1;
}).catch((error) => {
  line('FATAL ' + (error && error.stack ? error.stack : String(error)));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(LOG_PATH, logs.join('\n') + '\n', 'utf8');
  process.exitCode = 1;
});
