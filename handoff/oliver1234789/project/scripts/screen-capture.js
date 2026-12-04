/* screen-capture —— 验收用整屏录制（独立进程，不参与桌宠逻辑）
 *
 * 用法：
 *   electron scripts/screen-capture.js --out=DIR --ms=200 --dur=12000
 * 每 ms 毫秒抓一帧，dur 毫秒后自动退出。
 */
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, ipcMain, screen, desktopCapturer } = require('electron');

function arg(name, fallback) {
  const hit = process.argv.find((item) => item.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
}

const OUT = arg('out', path.join(__dirname, '..', '.capture'));
const INTERVAL = Math.max(60, Number(arg('ms', '200')) || 200);
const DURATION = Math.max(1000, Number(arg('dur', '12000')) || 12000);
// 可选：只截屏幕的一块（DIP 坐标 x,y,w,h）并放大，用来看清脚底 / 门槛这类几像素的细节
const CROP = arg('crop', '');
const SCALE = Math.max(1, Number(arg('scale', '1')) || 1);

app.commandLine.appendSwitch('allow-file-access-from-files');

let seq = 0;
let startedAt = 0;
let timer = null;

app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (const file of fs.readdirSync(OUT)) {
    if (file.endsWith('.png')) fs.unlinkSync(path.join(OUT, file));
  }

  const primary = screen.getPrimaryDisplay();
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: 1, height: 1 },
  });
  const source =
    sources.find((item) => String(item.display_id) === String(primary.id)) || sources[0];
  if (!source) {
    console.error('[cap] 没有可用的屏幕源');
    app.quit();
    return;
  }

  const win = new BrowserWindow({
    width: 200,
    height: 150,
    show: false,
    frame: false,
    webPreferences: {
      preload: path.join(__dirname, 'screen-capture-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  win.loadFile(path.join(__dirname, 'screen-capture.html'), {
    search:
      `?source=${encodeURIComponent(source.id)}&ms=${INTERVAL}` +
      `&crop=${encodeURIComponent(CROP)}&scale=${SCALE}`,
  });

  ipcMain.on('cap:ready', (_event, info) => {
    startedAt = Date.now();
    console.log('[cap] 开始录制 ' + info.width + 'x' + info.height + '，间隔 ' + INTERVAL + 'ms');
    timer = setTimeout(() => {
      console.log('[cap] 结束，共 ' + seq + ' 帧 → ' + OUT);
      app.quit();
    }, DURATION);
  });

  ipcMain.on('cap:frame', (_event, dataUrl) => {
    if (typeof dataUrl !== 'string' || !startedAt) return;
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    seq += 1;
    const name = `cap-${String(seq).padStart(3, '0')}-${Date.now() - startedAt}ms.png`;
    try {
      fs.writeFileSync(path.join(OUT, name), Buffer.from(base64, 'base64'));
    } catch (error) {
      console.error('[cap] 写盘失败：', error);
    }
  });

  ipcMain.on('cap:fail', (_event, message) => {
    console.error('[cap] 采集失败：' + message);
    app.quit();
  });
});

app.on('before-quit', () => {
  if (timer) clearTimeout(timer);
});
