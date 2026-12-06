/* world-preload —— 情景模式世界窗与主进程的最小通道 */
const { contextBridge, ipcRenderer } = require('electron');

let sceneMemory;
contextBridge.exposeInMainWorld('world', {
  readMemory() {
    if (sceneMemory === undefined) sceneMemory = ipcRenderer.sendSync('world:read-memory');
    return sceneMemory;
  },
  saveMemory(value) {
    if (ipcRenderer.sendSync('world:save-memory', value)) sceneMemory = value;
  },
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
