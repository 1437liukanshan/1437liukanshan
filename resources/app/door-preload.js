/* door-preload —— 门窗口的白名单桥
 * 门页面只做两件事：收「开/关」指令、播完回一声 done。
 * 不暴露 ipcRenderer 本体。
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('doorApi', {
  onCommand(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('door:command', (_event, payload) => {
      try {
        callback(payload);
      } catch (error) {
        console.error('[door-preload] onCommand error:', error);
      }
    });
  },

  ready() {
    ipcRenderer.send('door:ready');
  },

  done(action) {
    ipcRenderer.send('door:done', { action: String(action || '') });
  },

  /** 关门时逐帧上报门板自由边的 x（门窗口内 CSS px） */
  edge(x) {
    const value = Number(x);
    if (!Number.isFinite(value)) return;
    ipcRenderer.send('door:edge', value);
  },
});
