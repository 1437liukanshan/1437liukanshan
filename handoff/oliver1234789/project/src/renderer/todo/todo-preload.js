/* todo-preload —— 待办面板的白名单桥（不把 ipcRenderer 交给页面） */
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('todo', {
  list() {
    return ipcRenderer.invoke('todo:list');
  },
  add(payload) {
    return ipcRenderer.invoke('todo:add', payload || {});
  },
  toggle(id) {
    return ipcRenderer.invoke('todo:toggle', id);
  },
  remove(id) {
    return ipcRenderer.invoke('todo:remove', id);
  },
  update(id, patch) {
    return ipcRenderer.invoke('todo:update', id, patch || {});
  },
  onChanged(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('todo:changed', (_event, list) => {
      try {
        callback(list);
      } catch (error) {
        console.error('[todo-preload] onChanged callback error:', error);
      }
    });
  },
});
