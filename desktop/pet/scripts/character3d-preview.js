/* character3d-preview —— 3D 角色预览的独立主进程
 *
 * 只给预览用：开一个 420×420 透明窗口加载 character3d.html。
 * 不参与、不加载、不修改现有桌宠主流程（main.js / PetWindow / DoorWindow 都不动）。
 *
 * 用法：
 *   ./node_modules/electron/dist/electron.exe scripts/character3d-preview.js --no-sandbox --remote-debugging-port=9340
 *   CHAR3D_QUERY="?frame=8" 同上（或 --q="?frame=8"）
 */
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

// GLTFLoader 用 blob: 取纹理；file:// 下命中检测/ESM 也需要这个开关
app.commandLine.appendSwitch('allow-file-access-from-files');

function readQuery() {
  if (process.env.CHAR3D_QUERY) return process.env.CHAR3D_QUERY;
  const arg = process.argv.find((item) => item.startsWith('--q='));
  return arg ? arg.slice(4) : '';
}

const size = Number(process.env.CHAR3D_SIZE) || 420;

app.whenReady().then(() => {
  const query = readQuery();

  const win = new BrowserWindow({
    width: size,
    height: size,
    transparent: true,
    frame: false,
    resizable: true,
    hasShadow: false,
    backgroundColor: '#00000000',
    title: '刘看山 3D 预览',
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  win.loadFile(path.join(__dirname, '..', 'character3d.html'), query ? { search: query } : undefined);

  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2) console.log('[char3d:page]', message);
  });

  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('[char3d] 渲染进程退出：', details && details.reason);
  });

  if (process.env.CHAR3D_SHOW === '0') win.hide();
});

app.on('window-all-closed', () => {
  app.quit();
});
