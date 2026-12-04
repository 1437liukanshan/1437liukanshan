/* world-preload —— 情景模式世界窗与主进程的最小通道 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('world', {
  ready() {
    ipcRenderer.send('world:ready');
  },
  error(message) {
    ipcRenderer.send('world:error', String(message == null ? '' : message));
  },
  exit() {
    ipcRenderer.send('world:exit');
  },
});
