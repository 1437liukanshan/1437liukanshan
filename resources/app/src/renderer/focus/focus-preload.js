'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('focusBridge', {
  start(minutes) {
    ipcRenderer.send('focus:start', Number(minutes) || 25);
  },
  cancel() {
    ipcRenderer.send('focus:cancel');
  },
  onPrefill(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('focus:prefill', (_event, minutes) => callback(minutes));
  },
});
