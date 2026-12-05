/* DoorSceneWindow —— 「门后场景」窗口
 * 420×420 透明置顶窗，与 DoorWindow 同 bounds、同点击穿透，只负责门后的
 * 暖色房间（door-scene.html → door3d.js scene 层），不画门、不承载任何宠物逻辑。
 *
 * 为什么独立于门窗口：
 *   - 层级固定为「门后场景 → 角色窗口 → 门框/门板窗口」：场景层永远垫在角色
 *     下面，角色走近门口时不会被后墙/地板盖住；门板关上时由门窗口的实体像素
 *     遮挡角色，场景层直到门完全关闭之后才隐藏。
 *   - 不用全屏透明覆盖层，避免挡住桌面点击。
 *
 * 交互约定：
 *   - 窗口 focusable:false + setIgnoreMouseEvents(true, {forward:true})，
 *     纯视觉层，任何点击都穿透到桌面
 *   - 没有动画指令（画面是静态暖色房间），只需要 show / hide / raise
 *   - ready 用 did-finish-load + 超时兜底，绝不把主流程挂死
 */
'use strict';

const { BrowserWindow, screen } = require('electron');
const path = require('node:path');

const SIZE = 420;
// 必须与 DoorWindow.BOTTOM_GAP 一致（与门窗口严格同 bounds 才能对齐）
const BOTTOM_GAP = 30;
const READY_TIMEOUT_MS = 5000;

/** 当前实例 */
let current = null;

class DoorSceneWindow {
  constructor(options) {
    const opts = options || {};
    this.size = opts.size || SIZE;
    this.bottomGap = typeof opts.bottomGap === 'number' ? opts.bottomGap : BOTTOM_GAP;
    this.scale = typeof opts.scale === 'number' ? opts.scale : 1;

    this.win = null;
    this.readyPromise = null;
    this.resolveReady = null;

    current = this;
  }

  /* ---------------- 窗口 ---------------- */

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

    this.win.webContents.on('render-process-gone', () => {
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

    // 静态房间页面没有 IPC 回包：加载完成即视为就绪（超时兜底）
    this.win.webContents.once('did-finish-load', () => {
      // 给 WebGL 首帧留一拍，避免「就绪了但画面还没画」
      setTimeout(() => {
        if (this.resolveReady) this.resolveReady();
      }, 120);
    });

    this.win.loadFile(path.join(__dirname, '..', '..', 'door-scene.html'), { search: this.pageSearch() }).catch((error) => {
      console.error('[door-scene] door-scene.html 加载失败：', error);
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
      this.win.loadFile(path.join(__dirname, '..', '..', 'door-scene.html'), { search: this.pageSearch() })
        .catch((error) => console.error('[door-scene] 缩放 reload 失败：', error));
    }
  }

  centerBounds() {
    const { workArea } = screen.getPrimaryDisplay();
    return {
      x: Math.round(workArea.x + (workArea.width - this.size) / 2),
      y: Math.round(workArea.y + (workArea.height - this.size) / 2),
    };
  }

  /** 与门窗口严格同 bounds（画面用同一相机，窗口不重合就会错位） */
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
   * 垫回三层里的最底层（固定层级 restack 的一部分）：
   * 同一 alwaysOnTop 层级里，谁最后 moveTop 谁在上，所以 restack 按
   * 场景 → 角色 → 门框/门板 的顺序依次调用各窗的 raise。
   */
  raise() {
    if (!this.win || this.win.isDestroyed()) return;
    this.win.setAlwaysOnTop(true, 'floating');
    this.win.moveTop();
  }

  isVisible() {
    return Boolean(this.win && !this.win.isDestroyed() && this.win.isVisible());
  }

  destroy() {
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = null;
    this.readyPromise = null;
    if (current === this) current = null;
  }
}

DoorSceneWindow.SIZE = SIZE;
DoorSceneWindow.BOTTOM_GAP = BOTTOM_GAP;

module.exports = DoorSceneWindow;
