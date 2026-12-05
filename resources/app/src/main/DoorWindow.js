/* DoorWindow —— 「门框/门板」窗口
 * 420×420 透明置顶窗，只画门框/门板/合页/门槛（door3d.js frame 层），
 * 永远压在角色窗口上面 —— 门板关上时的实体像素就是「门板挡住角色」。
 * 门后的暖色房间在 DoorSceneWindow（door-scene.html）里，垫在角色窗口下面。
 *
 * 为什么要独立窗口：
 *   - 门要出现在屏幕正中，而 PetWindow 只有 300×400 且要能拖到任何位置；
 *     把门画在 PetWindow 里就只能跟着宠物走。
 *   - 不用全屏透明覆盖层，避免挡住桌面点击。
 *
 * 交互约定：
 *   - 窗口 focusable:false + setIgnoreMouseEvents(true, {forward:true})，
 *     纯视觉层，任何点击都穿透到桌面
 *   - 开门/关门由页面里的 DoorController 播动画，动画结束回 'door:done'
 *   - 页面没回包也有超时兜底，绝不把主流程挂死
 */
'use strict';

const { BrowserWindow, ipcMain, screen } = require('electron');
const path = require('node:path');

const SIZE = 420;
// 门底到窗口底边的距离，必须和 door.css 的 --door-bottom 一致（角色脚底对齐门底）
const BOTTOM_GAP = 30;
const READY_TIMEOUT_MS = 2500;
const DONE_SLACK_MS = 1200;

/** 当前实例：door 页面的 IPC 只回给这一个窗口 */
let current = null;
let ipcBound = false;

function bindIpc() {
  if (ipcBound) return;
  ipcBound = true;

  ipcMain.on('door:ready', (event) => {
    if (current && current.accepts(event.sender)) current.handleReady();
  });

  ipcMain.on('door:done', (event, payload) => {
    if (current && current.accepts(event.sender)) current.handleDone(payload);
  });

  // 门板自由边的屏幕位置（CSS px，门窗口内坐标）：关门时逐帧上报，
  // 主进程据此把「角色被门板挡住」这一段裁出来。
  ipcMain.on('door:edge', (event, x) => {
    if (current && current.accepts(event.sender)) current.handleEdge(x);
  });
}

class DoorWindow {
  constructor(options) {
    const opts = options || {};
    this.size = opts.size || SIZE;
    this.bottomGap = typeof opts.bottomGap === 'number' ? opts.bottomGap : BOTTOM_GAP;
    this.scale = typeof opts.scale === 'number' ? opts.scale : 1;

    this.win = null;
    this.readyPromise = null;
    this.resolveReady = null;
    this.pending = null;
    /** 门板自由边位置的回调（只有退场关门时需要，平时为 null） */
    this.edgeHandler = null;

    current = this;
    bindIpc();
  }

  /* ---------------- 窗口 ---------------- */

  accepts(sender) {
    return Boolean(this.win && !this.win.isDestroyed() && sender === this.win.webContents);
  }

  ensure() {
    if (this.win && !this.win.isDestroyed()) {
      return this.readyPromise || Promise.resolve(true);
    }
    this.create();
    return this.readyPromise || Promise.resolve(true);
  }

  create() {
    const bounds = this.centerBounds();

    this.win = new BrowserWindow({
      width: this.size,
      height: this.size,
      x: bounds.x,
      y: bounds.y,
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
        preload: path.join(__dirname, '..', '..', 'door-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
      },
    });

    this.win.setAlwaysOnTop(true, 'floating');
    this.win.setMenuBarVisibility(false);
    // 纯视觉层：所有点击穿透到桌面
    this.win.setIgnoreMouseEvents(true, { forward: true });

    this.win.on('closed', () => {
      this.win = null;
      this.readyPromise = null;
      this.resolveReady = null;
    });

    this.win.webContents.on('render-process-gone', (_event, details) => {
      console.error('[door] 渲染进程退出：', details && details.reason);
      if (this.resolveReady) this.resolveReady();
    });

    this.readyPromise = new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.resolveReady = null;
        resolve(true);
      };
      const timer = setTimeout(finish, READY_TIMEOUT_MS);
      this.resolveReady = finish;
    });

    this.win.loadFile(path.join(__dirname, '..', '..', 'door.html'), { search: this.pageSearch() }).catch((error) => {
      console.error('[door] door.html 加载失败：', error);
      if (this.resolveReady) this.resolveReady();
    });
  }

  pageSearch() {
    return '?size=' + this.size + '&bottom=' + this.bottomGap + '&scale=' + this.scale;
  }

  /** 切换桌宠大小：更新窗口尺寸 / 门槛 gap / 页面 query，保持居中，不重建窗口。 */
  applyScale(size, bottomGap, scale) {
    this.size = size;
    this.bottomGap = bottomGap;
    this.scale = typeof scale === 'number' ? scale : 1;
    if (this.win && !this.win.isDestroyed()) {
      this.placeAtCenter();
      this.win.loadFile(path.join(__dirname, '..', '..', 'door.html'), { search: this.pageSearch() })
        .catch((error) => console.error('[door] 缩放 reload 失败：', error));
    }
  }

  centerBounds() {
    const { workArea } = screen.getPrimaryDisplay();
    return {
      x: Math.round(workArea.x + (workArea.width - this.size) / 2),
      y: Math.round(workArea.y + (workArea.height - this.size) / 2),
    };
  }

  placeAtCenter() {
    if (!this.win || this.win.isDestroyed()) return;
    const bounds = this.centerBounds();
    this.win.setBounds({
      x: bounds.x,
      y: bounds.y,
      width: this.size,
      height: this.size,
    });
  }

  /**
   * 门在屏幕上的锚点（屏幕坐标）：
   *   centerX     门的水平中线
   *   doorBottomY 门底（角色脚底要对齐到这里）
   */
  getAnchor() {
    const bounds = this.centerBounds();
    return {
      centerX: bounds.x + this.size / 2,
      doorBottomY: bounds.y + this.size - this.bottomGap,
    };
  }

  show() {
    if (!this.win || this.win.isDestroyed()) return;
    this.placeAtCenter();
    this.win.showInactive();
    this.win.setAlwaysOnTop(true, 'floating');
  }

  hide() {
    if (!this.win || this.win.isDestroyed()) return;
    this.win.hide();
  }

  /**
   * 把门窗口提到最前（同一 alwaysOnTop 层级里，谁最后 moveTop 谁在上）。
   * 用于「宠物藏在门后」：门开着的那段时间，门要盖住宠物窗。
   */
  raise() {
    if (!this.win || this.win.isDestroyed()) return;
    this.win.setAlwaysOnTop(true, 'floating');
    this.win.moveTop();
  }

  /* ---------------- 动画 ---------------- */

  handleReady() {
    if (this.resolveReady) this.resolveReady();
  }

  handleDone(payload) {
    if (!this.pending) return;
    if (!payload || payload.action !== this.pending.action) return;
    this.pending.finish(true);
  }

  /** 注册/清除「门板自由边」回调；传 null 即停止同步 */
  setEdgeHandler(handler) {
    this.edgeHandler = typeof handler === 'function' ? handler : null;
  }

  handleEdge(x) {
    if (!this.edgeHandler) return;
    const value = Number(x);
    if (!Number.isFinite(value)) return;
    try {
      this.edgeHandler(value);
    } catch (error) {
      console.error('[door] edge 回调失败：', error);
    }
  }

  /** 发一条动画指令并等页面回包（超时算完成，不阻塞主流程） */
  command(action, durationMs) {
    const win = this.win;
    if (!win || win.isDestroyed()) return Promise.resolve(false);

    // 只允许一个等待中的指令，旧的直接作废
    if (this.pending) this.pending.finish(false);

    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (this.pending && this.pending.finish === finish) this.pending = null;
        resolve(ok);
      };

      const timer = setTimeout(() => finish(false), durationMs + DONE_SLACK_MS);
      this.pending = { action, finish };

      win.webContents.send('door:command', { action, durationMs });
    });
  }

  /** 开门：窗口居中显示，门从合上到打开 */
  async open(options) {
    const opts = options || {};
    const durationMs = Number(opts.durationMs) || 1200;

    await this.ensure();
    if (!this.win || this.win.isDestroyed()) return false;

    this.show();

    // 门窗口一显示就压在最上面。三层固定层级由调用方（CharacterFlow.restack）
    // 统一排：场景 → 角色 → 门框/门板，这里只通知调用方「门已经出现在最前」。
    if (typeof opts.onShown === 'function') {
      try {
        opts.onShown();
      } catch (error) {
        console.error('[door] onShown 回调失败：', error);
      }
    }

    return this.command('open', durationMs);
  }

  /** 关门：门合上后把窗口藏起来，不一直挡桌面 */
  async close(options) {
    const opts = options || {};
    const durationMs = Number(opts.durationMs) || 700;

    if (!this.win || this.win.isDestroyed()) return false;

    const ok = await this.command('close', durationMs);
    // keepVisible：门合上后先别藏窗口，留给调用方一段「门关上了」的停顿
    if (opts.keepVisible !== true) this.hide();
    return ok;
  }

  destroy() {
    if (this.pending) this.pending.finish(false);
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = null;
    this.readyPromise = null;
    if (current === this) current = null;
  }
}

DoorWindow.SIZE = SIZE;
DoorWindow.BOTTOM_GAP = BOTTOM_GAP;

module.exports = DoorWindow;
