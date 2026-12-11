/* TodoWindow —— 「待办与提醒」面板窗口（单例）
 *
 * 约 380×520 的普通窗口，只做展示与编辑，不承载提醒调度：
 *   - 关掉面板只是 hide()，窗口留着；提醒由 TodoReminderService 独立跑
 *   - 数据主进程唯一持有，面板只通过 todo:* IPC 读写
 *   - 右键宠物 / 托盘菜单共用同一个 open()
 */
'use strict';

const { BrowserWindow } = require('electron');
const path = require('node:path');

const WIDTH = 380;
const HEIGHT = 520;
const HTML = path.join(__dirname, '..', 'renderer', 'todo', 'todo.html');
const PRELOAD = path.join(__dirname, '..', 'renderer', 'todo', 'todo-preload.js');

class TodoWindow {
  constructor() {
    this.win = null;
  }

  ensure() {
    if (this.win && !this.win.isDestroyed()) return this.win;
    this.win = new BrowserWindow({
      width: WIDTH,
      height: HEIGHT,
      minWidth: 340,
      minHeight: 420,
      title: '待办与提醒',
      show: false,
      resizable: true,
      backgroundColor: '#1b1d22',
      webPreferences: {
        preload: PRELOAD,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });
    // 关闭 = 隐藏：面板不参与提醒生命周期，反复打开不会重新加载、也不会丢草稿
    this.win.on('close', (event) => {
      event.preventDefault();
      if (!this.win.isDestroyed()) this.win.hide();
    });
    this.win.loadFile(HTML);
    return this.win;
  }

  open() {
    const win = this.ensure();
    if (win.isVisible()) win.focus();
    else win.show();
    win.focus();
    return win;
  }

  /** 数据变化后推给面板（面板没开也无害，下次打开会自己拉一次） */
  broadcast(list) {
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    win.webContents.send('todo:changed', list);
  }

  destroy() {
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = null;
  }
}

module.exports = TodoWindow;
