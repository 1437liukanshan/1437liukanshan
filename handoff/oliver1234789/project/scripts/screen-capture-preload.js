const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cap', {
  ready(info) {
    ipcRenderer.send('cap:ready', info);
  },
  frame(dataUrl) {
    ipcRenderer.send('cap:frame', dataUrl);
  },
  fail(message) {
    ipcRenderer.send('cap:fail', message);
  },
});
