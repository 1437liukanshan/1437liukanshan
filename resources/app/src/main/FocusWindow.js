/* FocusWindow —— 自定义番茄钟时长（单例轻量窗口） */
'use strict';

const { BrowserWindow } = require('electron');
const path = require('node:path');

const WIDTH = 340;
const HEIGHT = 300;
const HTML = path.join(__dirname, '..', 'renderer', 'focus', 'focus.html');
const PRELOAD = path.join(__dirname, '..', 'renderer', 'focus', 'focus-preload.js');

class FocusWindow {
  constructor() {
    this.win = null;
  }

  ensure() {
    if (this.win && !this.win.isDestroyed()) return this.win;
    this.win = new BrowserWindow({
      width: WIDTH,
      height: HEIGHT,
      resizable: false,
      title: '陪我专注（番茄钟）',
      show: false,
      backgroundColor: '#1b1d22',
      webPreferences: {
        preload: PRELOAD,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });
    this.win.on('close', (event) => {
      event.preventDefault();
      if (!this.win.isDestroyed()) this.win.hide();
    });
    this.win.loadFile(HTML);
    return this.win;
  }

  open(prefillMinutes) {
    const win = this.ensure();
    if (Number.isFinite(Number(prefillMinutes))) {
      win.webContents.send('focus:prefill', Number(prefillMinutes));
    }
    if (!win.isVisible()) win.show();
    win.focus();
    return win;
  }

  close() {
    if (this.win && !this.win.isDestroyed()) this.win.hide();
  }

  destroy() {
    if (this.win && !this.win.isDestroyed()) this.win.destroy();
    this.win = null;
  }
}

module.exports = FocusWindow;
