/* interior-shot —— 门内空间视觉验收（真门窗口，非逐窗口合成、非视频）
 *
 * 直接加载 door.html，拿 window.__door3d.ready 的 scene，手动摆开门角度，
 * 用 capturePage 抓透明窗口，再合成到浅色 / 深色两种桌面底色上。
 *
 *   electron --no-sandbox scripts/interior-shot.js --out=<dir> --pet=1
 *
 * 只用于验收，不参与产品运行。
 */
'use strict';

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { app, BrowserWindow, screen } = require('electron');

app.commandLine.appendSwitch('allow-file-access-from-files');

function arg(name, fallback) {
  const hit = process.argv.find((item) => item.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const ROOT = path.join(__dirname, '..');
const OUT = arg('out', path.join(os.tmpdir(), 'interior-shot'));
const SIZE = Number(arg('size', '420')) || 420;
const WITH_PET = arg('pet', '0') !== '0';
const ONLY = arg('only', '');

const LIGHT_BG = [244, 239, 230]; // 米白壁纸
const DARK_BG = [35, 40, 48]; // 深蓝灰壁纸

/* ---------- PNG 编码（无第三方依赖） ---------- */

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

function compositeToBg(bmp, w, h, bg) {
  const rgb = Buffer.alloc(w * h * 3);
  const [br, bgc, bb] = bg;
  for (let i = 0; i < w * h; i++) {
    const s = i * 4;
    const d = i * 3;
    const a = bmp[s + 3] / 255;
    // capturePage().toBitmap() 是「预乘 alpha」的 BGRA：rgb 已经乘过 a，
    // 只能直接叠加 + 底色*(1-a)，再乘一次 a 会把半透明光斑错误地压暗。
    rgb[d] = Math.min(255, bmp[s + 2] + br * (1 - a));
    rgb[d + 1] = Math.min(255, bmp[s + 1] + bgc * (1 - a));
    rgb[d + 2] = Math.min(255, bmp[s] + bb * (1 - a));
  }
  return rgb;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function shoot(win, tag) {
  const image = await win.webContents.capturePage();
  if (image.isEmpty()) {
    console.log(`[shot] ${tag}: EMPTY`);
    return;
  }
  const { width, height } = image.getSize();
  const bmp = image.toBitmap();
  if (tag === 'open') {
    for (const [x, y] of [[420, 800], [420, 600], [100, 100]]) {
      const i = (y * width + x) * 4;
      console.log(`[raw] (${x},${y}) BGRA = ${bmp[i]},${bmp[i + 1]},${bmp[i + 2]},${bmp[i + 3]}`);
    }
  }
  for (const [suffix, bg] of [['light', LIGHT_BG], ['dark', DARK_BG]]) {
    const rgb = compositeToBg(bmp, width, height, bg);
    fs.writeFileSync(path.join(OUT, `${tag}-${suffix}.png`), encodePng(width, height, rgb));
  }
  console.log(`[shot] ${tag}: ${width}x${height}`);
}

/* ---------- 窗口 ---------- */

function makeWindow(file, search) {
  const wa = screen.getPrimaryDisplay().workArea;
  const win = new BrowserWindow({
    width: SIZE,
    height: SIZE,
    x: Math.round(wa.x + (wa.width - SIZE) / 2),
    y: Math.round(wa.y + (wa.height - SIZE) / 2),
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    roundedCorners: false,
    alwaysOnTop: true,
    focusable: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  win.setAlwaysOnTop(true, 'floating');
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadFile(path.join(ROOT, file), search ? { search } : undefined).catch((e) => {
    console.error('[shot] loadFile 失败', e);
  });
  win.showInactive();
  return win;
}

async function waitDoor(win) {
  return win.webContents.executeJavaScript(`
    (async () => {
      const t0 = Date.now();
      while (!window.__door3d && Date.now() - t0 < 15000) {
        await new Promise((r) => setTimeout(r, 60));
      }
      if (!window.__door3d) return { ok: false, reason: 'no module' };
      const s = await window.__door3d.ready;
      window.__scene = s;
      return {
        ok: Boolean(s),
        reason: window.__door3d.state && window.__door3d.state.reason,
        angles: s ? s.getAngles() : null,
        config: s ? s.getConfig() : null,
      };
    })()
  `, true);
}

async function setAngle(win, ratio) {
  return win.webContents.executeJavaScript(`
    (() => {
      const s = window.__scene;
      if (!s) return null;
      const a = s.getAngles();
      s.getPivot().rotation.y = a.closed + (a.open - a.closed) * ${ratio};
      s.render();
      return s.getAngles();
    })()
  `, true);
}

async function runDoor() {
  const win = makeWindow('door.html');
  const ready = await waitDoor(win);
  console.log('[door] ready =', JSON.stringify(ready));
  if (!ready.ok) {
    console.error('[door] 3D 门不可用，无法验收');
    return;
  }
  await sleep(600);

  await setAngle(win, 0);
  await sleep(250);
  await shoot(win, 'closed');

  await setAngle(win, 0.45);
  await sleep(250);
  await shoot(win, 'half');

  await setAngle(win, 1);
  await sleep(300);
  await shoot(win, 'open');

  await setAngle(win, 0);
  await sleep(250);
  await shoot(win, 'reclosed');

  win.destroy();
}

async function runPet() {
  // 不传 search：pet3d.html 默认就是 size=420 / interactive=0，避开 file:// 带 query 的偶发 ERR_FAILED
  const win = makeWindow('pet3d.html');
  // pet3d 加载 15MB GLB，等 window.__pet3d.ready
  const info = await win.webContents.executeJavaScript(`
    (async () => {
      const t0 = Date.now();
      while (!window.__pet3d && Date.now() - t0 < 20000) {
        await new Promise((r) => setTimeout(r, 100));
      }
      if (!window.__pet3d) return null;
      const api = await window.__pet3d.ready;
      return api && typeof api.info === 'function' ? api.info() : { ok: Boolean(api) };
    })()
  `, true).catch((e) => ({ error: e.message }));
  console.log('[pet] info =', JSON.stringify(info));
  await sleep(900);
  await shoot(win, 'pet');
  win.destroy();
}

app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of fs.readdirSync(OUT)) if (f.endsWith('.png')) fs.unlinkSync(path.join(OUT, f));
  try {
    if (ONLY !== 'pet') await runDoor();
    if (WITH_PET || ONLY === 'pet') await runPet();
  } catch (error) {
    console.error('[shot] 异常：', error);
  }
  console.log('[shot] DONE -> ' + OUT);
  app.exit(0);
});
