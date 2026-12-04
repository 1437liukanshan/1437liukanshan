/* idle3d-probe —— 阶段 1 / 阶段 2 的可行性探针
 *
 * 只做三件事，不改产品代码：
 *   1) 逐像素命中 vs 真实渲染像素：网格采样，比较 hitTest() 与 capturePage 的 alpha
 *   2) 命中测试耗时：单次 readPixels 的代价（mousemove 节流要用）
 *   3) 待机时脚是否移动：取最低的一批蒙皮顶点，6 秒内的屏幕位移
 *
 * 用法：
 *   electron scripts/idle3d-probe.js
 *   electron scripts/idle3d-probe.js --settle=1200 --seconds=6
 */
const path = require('node:path');
const { app, BrowserWindow, ipcMain, screen } = require('electron');

function arg(name, fallback) {
  const hit = process.argv.find((item) => item.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const SIZE = 420;
const STEP = Number(arg('step', '6')) || 6;
const SETTLE = Number(arg('settle', '1200')) || 1200;
const SECONDS = Number(arg('seconds', '6')) || 6;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round((p / 100) * (sorted.length - 1))));
  return sorted[index];
}

app.whenReady().then(async () => {
  const display = screen.getPrimaryDisplay();
  console.log(
    '[probe] display ' +
      JSON.stringify({ workArea: display.workArea, scaleFactor: display.scaleFactor }),
  );

  const win = new BrowserWindow({
    width: SIZE,
    height: SIZE,
    x: 80,
    y: 80,
    show: true,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    skipTaskbar: true,
    hasShadow: false,
    roundedCorners: false,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'pet3d-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  win.setAlwaysOnTop(true, 'floating');

  win.webContents.on('console-message', (_event, level, message) => {
    console.log('[page] ' + message);
  });
  win.webContents.on('did-fail-load', (_event, code, description) => {
    console.error('[probe] 加载失败 ' + code + ' ' + description);
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('[probe] 渲染进程退出 ' + JSON.stringify(details));
  });

  const ready = new Promise((resolve) => {
    ipcMain.once('pet3d:ready', () => resolve(true));
    ipcMain.once('pet3d:fail', (_e, payload) => {
      console.error('[probe] 页面报告失败：', payload);
      resolve(false);
    });
    setTimeout(() => resolve(false), 20000);
  });

  await win.loadFile(path.join(__dirname, '..', 'pet3d.html'), {
    search: `?size=${SIZE}&interactive=1`,
  });

  const ok = await ready;
  if (!ok) {
    console.error('[probe] 3D 页面没就绪');
    app.quit();
    return;
  }

  const run = (code) => win.webContents.executeJavaScript(code, true);

  // 待机：朝左（和入场到位后一致），等缓动落位 + 呼吸稳定
  win.webContents.send('pet3d:command', { type: 'idle', yaw: Math.atan2(0, -1) });
  await sleep(SETTLE);

  const info = await run('window.__pet3d.ready.then((api) => api.getInfo())');
  const hitInfo = await run('window.__pet3d.ready.then((api) => api.getHitInfo())');
  console.log('[probe] info ' + JSON.stringify(info));
  console.log('[probe] hit ' + JSON.stringify(hitInfo));

  /* ---- 1) 网格采样：hitTest vs 真实像素 ---- */
  const points = [];
  for (let y = STEP / 2; y < SIZE; y += STEP) for (let x = STEP / 2; x < SIZE; x += STEP) points.push([x, y]);

  const hits = await run(`(async () => {
    const api = await window.__pet3d.ready;
    const out = new Uint8Array(${points.length});
    ${JSON.stringify(points)}.forEach((p, i) => { out[i] = api.hitTest(p[0], p[1]) ? 1 : 0; });
    return Array.from(out);
  })()`);

  const image = await win.webContents.capturePage();
  const size = image.getSize();
  const bitmap = image.toBitmap(); // BGRA
  const dpr = size.width / SIZE;

  let agree = 0;
  let falsePos = 0;
  let falseNeg = 0;
  let edge = 0;
  const mismatches = [];

  points.forEach((point, index) => {
    const bx = Math.min(size.width - 1, Math.round(point[0] * dpr));
    const by = Math.min(size.height - 1, Math.round(point[1] * dpr));
    const alpha = bitmap[(by * size.width + bx) * 4 + 3];
    const hit = hits[index] === 1;

    if (alpha > 30 && alpha < 220) {
      edge += 1; // 抗锯齿边缘，不作判据
      return;
    }
    const solid = alpha >= 220;
    if (hit === solid) agree += 1;
    else if (hit && !solid) {
      falsePos += 1;
      mismatches.push({ x: point[0], y: point[1], alpha, hit });
    } else {
      falseNeg += 1;
      mismatches.push({ x: point[0], y: point[1], alpha, hit });
    }
  });

  const judged = points.length - edge;
  console.log(
    '[probe] hitTest vs pixels ' +
      JSON.stringify({
        grid: points.length,
        step: STEP,
        judged,
        edge,
        agree,
        agreeRate: +(agree / Math.max(1, judged)).toFixed(4),
        falsePos,
        falseNeg,
        dpr,
      }),
  );
  if (mismatches.length) console.log('[probe] mismatch sample ' + JSON.stringify(mismatches.slice(0, 12)));

  /* ---- 2) 命中耗时 ---- */
  const timing = await run(`(async () => {
    const api = await window.__pet3d.ready;
    const samples = [];
    for (let i = 0; i < 120; i++) {
      const x = 190 + (i % 40);
      const y = 250 + (i % 60);
      const t0 = performance.now();
      api.hitTest(x, y);
      samples.push(performance.now() - t0);
    }
    return samples;
  })()`);
  console.log(
    '[probe] hitTest cost ' +
      JSON.stringify({
        avg: +(timing.reduce((a, b) => a + b, 0) / timing.length).toFixed(3),
        p50: +percentile(timing, 50).toFixed(3),
        p95: +percentile(timing, 95).toFixed(3),
        max: +Math.max(...timing).toFixed(3),
      }),
  );

  /* ---- 3) 待机时脚动不动 ---- */
  const feet = await run(`(async () => {
    const api = await window.__pet3d.ready;
    let skinned = null;
    api.model.traverse((n) => { if (!skinned && n.isSkinnedMesh) skinned = n; });
    if (!skinned) return { error: 'no skinned mesh' };

    const position = skinned.geometry.getAttribute('position');
    const v = new (skinned.position.constructor)();
    const camera = api.camera;

    // 取 bind 姿态最低的 200 个顶点（= 脚）
    const verts = [];
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i);
      verts.push({ i, y: v.y });
    }
    verts.sort((a, b) => a.y - b.y);
    const footIndices = verts.slice(0, 200).map((item) => item.i);

    const project = () => {
      api.model.updateMatrixWorld(true);
      skinned.skeleton.update();
      const out = [];
      for (const index of footIndices) {
        skinned.getVertexPosition(index, v);
        v.applyMatrix4(skinned.matrixWorld);
        v.project(camera);
        out.push([v.x, v.y]);
      }
      return out;
    };

    const first = project();
    let maxDx = 0, maxDy = 0;
    const started = performance.now();
    while (performance.now() - started < ${SECONDS * 1000}) {
      await new Promise((r) => requestAnimationFrame(r));
      const now = project();
      for (let i = 0; i < now.length; i++) {
        maxDx = Math.max(maxDx, Math.abs(now[i][0] - first[i][0]));
        maxDy = Math.max(maxDy, Math.abs(now[i][1] - first[i][1]));
      }
    }
    // NDC → 屏幕像素（窗口 420px 宽）
    return {
      verts: footIndices.length,
      maxDxPx: +((maxDx / 2) * ${SIZE}).toFixed(3),
      maxDyPx: +((maxDy / 2) * ${SIZE}).toFixed(3),
    };
  })()`);
  console.log('[probe] feet drift ' + JSON.stringify(feet));

  // 顺手留一张待机图给人工核对
  const outDir = arg('out', path.join(app.getPath('temp'), 'idle3d-probe'));
  require('node:fs').mkdirSync(outDir, { recursive: true });
  const shot = await win.webContents.capturePage();
  require('node:fs').writeFileSync(path.join(outDir, 'idle-left.png'), shot.toPNG());
  console.log('[probe] shot → ' + path.join(outDir, 'idle-left.png'));

  app.quit();
});

app.on('window-all-closed', () => app.quit());
