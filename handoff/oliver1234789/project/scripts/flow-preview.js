/* flow-preview —— 3D 刘看山入场/退场的行为验证进程
 *
 * 只验证行为，不接进现有 2D 桌宠主流程：
 *   门窗口用真的 DoorWindow（同一个 3D 门、同样的 1200/700ms 时长）
 *   角色窗口用 pet3d.html（3D 模型 + Walk）
 *   走位/朝向/开关门时机由 src/main/CharacterFlow.js 负责
 *
 * 用法：
 *   electron scripts/flow-preview.js --scenario=enter
 *   electron scripts/flow-preview.js --scenario=exit --from=br
 *   --from=br|bl|tl|tr  退场起点（默认 br）
 *   --speed=180         走速 px/s
 */
const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, ipcMain, screen, desktopCapturer } = require('electron');

const DoorWindow = require('../src/main/DoorWindow');
const CharacterFlow = require('../src/main/CharacterFlow');

app.commandLine.appendSwitch('allow-file-access-from-files');

function arg(name, fallback) {
  const hit = process.argv.find((item) => item.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const SCENARIO = arg('scenario', 'enter');
const FROM = arg('from', 'br');
const SPEED = Number(arg('speed', '180')) || 180;
const SIZE = Number(arg('size', '420')) || 420;
const CAPTURE_DIR = arg('capture', '');
/** 合成截图目录：两个窗口各自 capturePage 再叠到棋盘格上（不阻塞主线程） */
const COMPOSITE_DIR = arg('composite', '');
/** 开门前的预热等待（门窗口是 10MB 的 3D 门，冷启要时间；录屏验收时调小） */
const WARMUP = Number(arg('warmup', '2200')) || 0;

const log = (event, data) => {
  console.log('[flow] ' + event + ' ' + JSON.stringify(data || {}));
};

/* ---------------- 合成截图 ---------------- */

let compositeTimer = null;
let compositeSeq = 0;
let compositeStart = 0;

function blendWindow(base, baseW, baseH, image, bounds) {
  // capturePage 给的是按 DPR 放大的图，先按 DIP 尺寸重采样成 1x，索引才对得上
  const sized = image.resize({ width: bounds.width, height: bounds.height, quality: 'good' });
  const bitmap = sized.toBitmap(); // BGRA, 1x
  const w = bounds.width;
  const h = bounds.height;

  for (let y = 0; y < h; y++) {
    const dy = bounds.y + y;
    if (dy < 0 || dy >= baseH) continue;
    for (let x = 0; x < w; x++) {
      const dx = bounds.x + x;
      if (dx < 0 || dx >= baseW) continue;

      const si = (y * w + x) * 4;
      const alpha = bitmap[si + 3];
      if (alpha === 0) continue;

      const di = (dy * baseW + dx) * 3;
      const a = alpha / 255;
      base[di] = Math.round(bitmap[si + 2] * a + base[di] * (1 - a));
      base[di + 1] = Math.round(bitmap[si + 1] * a + base[di + 1] * (1 - a));
      base[di + 2] = Math.round(bitmap[si] * a + base[di + 2] * (1 - a));
    }
  }
}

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
    for (let i = 0; i < buf.length; i++) c = (c >>> 8) ^ table[(c ^ buf[i]) & 0xff];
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

async function compositeOnce() {
  if (!COMPOSITE_DIR || !petWindow || !doorWindow) return;
  const display = screen.getPrimaryDisplay();
  const dpr = display.scaleFactor || 1;
  const W = display.size.width;
  const H = display.size.height;

  const base = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = (Math.floor(x / 14) + Math.floor(y / 14)) % 2 ? 226 : 198;
      const i = (y * W + x) * 3;
      base[i] = c;
      base[i + 1] = c;
      base[i + 2] = c;
    }
  }

  const doorWin = doorWindow.win;
  const doorVisible = doorWin && !doorWin.isDestroyed() && doorWin.isVisible();
  // hidden 窗口的 capturePage 仍有内容，必须用流程标记判断角色是否真的已经摆出来
  const petVisible = Boolean(petWindow && !petWindow.isDestroyed() && flow && flow.petPlaced);

  // 先门后角色 = 角色在上；角色刚出门口时门在上，用 flow 的层级标记决定
  const petOnTop = flow && flow.petOnTop !== false;

  const shots = [];
  if (petVisible) shots.push({ kind: 'pet', win: petWindow });
  if (doorVisible) shots.push({ kind: 'door', win: doorWin });

  shots.sort((a, b) => {
    if (a.kind === b.kind) return 0;
    if (a.kind === 'door') return petOnTop ? -1 : 1;
    return petOnTop ? 1 : -1;
  });

  for (const shot of shots) {
    try {
      const image = await shot.win.webContents.capturePage();
      if (image.isEmpty()) continue;
      blendWindow(base, W, H, image, shot.win.getBounds());
    } catch (error) {
      /* 窗口刚销毁时忽略 */
    }
  }

  compositeSeq += 1;
  const name = `shot-${String(compositeSeq).padStart(3, '0')}-${Date.now() - compositeStart}ms.png`;
  try {
    fs.writeFileSync(path.join(COMPOSITE_DIR, name), encodePng(W, H, base));
  } catch (error) {
    console.error('[flow] 合成图写入失败：', error);
  }
  log('composite', { name, petVisible, doorVisible, petOnTop });
}

function startComposite() {
  if (!COMPOSITE_DIR) return;
  fs.mkdirSync(COMPOSITE_DIR, { recursive: true });
  for (const file of fs.readdirSync(COMPOSITE_DIR)) {
    if (file.endsWith('.png')) fs.unlinkSync(path.join(COMPOSITE_DIR, file));
  }
  compositeStart = Date.now();
  compositeTimer = setInterval(compositeOnce, 260);
}

function stopComposite() {
  if (compositeTimer) {
    clearInterval(compositeTimer);
    compositeTimer = null;
  }
}

/** 整屏截图（含所有透明窗口的合成结果），用 desktopCapturer，不依赖外部工具 */
let captureTimer = null;
let captureSeq = 0;
let captureStart = 0;

async function captureOnce() {
  if (!CAPTURE_DIR) return;
  try {
    const display = screen.getPrimaryDisplay();
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      // 用 DIP 尺寸抓（不乘 scaleFactor）：整屏 2560×1600 太慢，1280×800 足够验收且能压到 ~250ms 一帧
      thumbnailSize: { width: display.size.width, height: display.size.height },
    });
    const source =
      sources.find((item) => String(item.display_id) === String(display.id)) || sources[0];
    if (!source) return;
    captureSeq += 1;
    const name = `cap-${String(captureSeq).padStart(3, '0')}-${Date.now() - captureStart}ms.png`;
    fs.writeFileSync(path.join(CAPTURE_DIR, name), source.thumbnail.toPNG());
  } catch (error) {
    console.error('[flow] 截图失败：', error);
  }
}

function startCapture() {
  if (!CAPTURE_DIR) return;
  fs.mkdirSync(CAPTURE_DIR, { recursive: true });
  for (const file of fs.readdirSync(CAPTURE_DIR)) {
    if (file.endsWith('.png')) fs.unlinkSync(path.join(CAPTURE_DIR, file));
  }
  captureStart = Date.now();
  captureTimer = setInterval(captureOnce, 320);
}

function stopCapture() {
  if (captureTimer) {
    clearInterval(captureTimer);
    captureTimer = null;
  }
}

let petWindow = null;
let doorWindow = null;
let flow = null;

function cornerBounds(area, corner) {
  const margin = 24;
  const right = area.x + area.width - SIZE - margin;
  const bottom = area.y + area.height - SIZE - margin;
  const left = area.x + margin;
  const top = area.y + margin;
  const table = {
    br: { x: right, y: bottom },
    bl: { x: left, y: bottom },
    tl: { x: left, y: top },
    tr: { x: right, y: top },
  };
  const point = table[corner] || table.br;
  return { x: Math.round(point.x), y: Math.round(point.y), width: SIZE, height: SIZE };
}

function createPetWindow() {
  const win = new BrowserWindow({
    width: SIZE,
    height: SIZE,
    x: 0,
    y: 0,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: false,
    hasShadow: false,
    roundedCorners: false,
    alwaysOnTop: true,
    title: '刘看山 3D 行为验证',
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
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, '..', 'pet3d.html'), { search: `?size=${SIZE}` }).catch((error) => {
    console.error('[flow] pet3d.html 加载失败：', error);
  });

  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2) console.log('[pet3d:page]', message);
  });

  return win;
}

function waitForPetReady(timeoutMs) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok, payload) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(ok ? payload : null);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    ipcMain.once('pet3d:ready', (_event, payload) => finish(true, payload));
  });
}

app.whenReady().then(async () => {
  const primary = screen.getPrimaryDisplay();
  log('display', {
    workArea: primary.workArea,
    size: primary.size,
    scaleFactor: primary.scaleFactor,
    scenario: SCENARIO,
    from: FROM,
    speed: SPEED,
    windowSize: SIZE,
  });

  ipcMain.on('pet3d:ack', (_event, payload) => {
    console.log('[pet3d:ack] ' + JSON.stringify(payload || {}));
  });

  petWindow = createPetWindow();
  doorWindow = new DoorWindow({ size: 420 });

  flow = new CharacterFlow({
    petWindow,
    doorWindow,
    size: SIZE,
    speed: SPEED,
    log,
  });

  const ready = await waitForPetReady(20000);
  log('pet.ready', ready || { timeout: true });
  // 透明窗口在 Windows 上偶尔忽略 show:false，这里显式藏起来：
  // 角色要等门开了、被摆到门槛上才允许露面
  if (petWindow && !petWindow.isDestroyed()) petWindow.hide();
  if (!ready) {
    app.quit();
    return;
  }

  // 预热门窗口：真机里门窗口在启动时就建好了，预览里先建好再跑流程，
  // 否则 10MB 的 3D 门还在加载，「门先开」会看起来变成「门后开」
  doorWindow.ensure();
  await new Promise((r) => setTimeout(r, WARMUP));

  // 给渲染层一点时间稳定（首帧 + 相机取景）
  await new Promise((r) => setTimeout(r, 600));

  startCapture();
  startComposite();

  try {
    if (SCENARIO === 'enter') {
      await flow.enter();
    } else if (SCENARIO === 'exit') {
      const area = screen.getPrimaryDisplay().workArea;
      const start = cornerBounds(area, FROM);
      petWindow.setBounds(start);
      petWindow.showInactive();
      flow.petPlaced = true;
      petWindow.setAlwaysOnTop(true, 'floating');
      petWindow.moveTop();
      doorWindow.ensure();
      log('exit.start',
        { corner: FROM, bounds: start, anchor: flow.anchorOf(start) });
      await new Promise((r) => setTimeout(r, 700));
      await flow.exit();
    } else if (SCENARIO === 'idle') {
      const area = screen.getPrimaryDisplay().workArea;
      petWindow.setBounds(cornerBounds(area, FROM));
      petWindow.showInactive();
      flow.send({ type: 'idle' });
      log('idle.shown', { corner: FROM });
    }
  } catch (error) {
    console.error('[flow] 场景失败：', error);
  }

  log('scenario.end', { scenario: SCENARIO });

  // 留一点时间抓「结束态」再停
  await new Promise((r) => setTimeout(r, 900));
  stopCapture();
  stopComposite();
  log('capture.end', { frames: captureSeq, composite: compositeSeq, dir: CAPTURE_DIR || COMPOSITE_DIR });
  if (arg('quit', '') === '1') app.quit();
});

app.on('window-all-closed', () => app.quit());
