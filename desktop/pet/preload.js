/* preload —— 只暴露白名单方法，不把 ipcRenderer 交给页面
 * 白名单（需求指定）：
 *   openChat / enterWorld / exitWorld / setQuietMode / onState
 * 另外三个是为了「桌面级交互」必需的具体方法（依然不是 ipcRenderer 本体）：
 *   beginDrag / endDrag —— 无边框透明窗无法用 -webkit-app-region 拖动的同时保留点击，
 *                          所以由主进程按光标位置跟手移动窗口
 *   openContextMenu     —— 右键菜单必须用系统原生菜单，否则会被 360×460 的窗口裁掉
 */
const { contextBridge, ipcRenderer } = require('electron');

const STATE_CHANNEL = 'pet:state';

function safeSend(channel, payload) {
  try {
    ipcRenderer.send(channel, payload);
  } catch (error) {
    console.error('[preload] send failed:', channel, error);
  }
}

contextBridge.exposeInMainWorld('pet', {
  chatSubmit(text) { safeSend('pet3d:chat-submit', String(text || '')); },
  /* ---- 需求白名单 ---- */
  openChat() {
    safeSend('pet:open-chat');
  },

  enterWorld(worldId) {
    safeSend('pet:enter-world', typeof worldId === 'string' && worldId ? worldId : 'default');
  },

  exitWorld() {
    safeSend('pet:exit-world');
  },

  setQuietMode(enabled) {
    safeSend('pet:set-quiet', Boolean(enabled));
  },

  onState(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.on(STATE_CHANNEL, (_event, payload) => {
      try {
        callback(payload);
      } catch (error) {
        console.error('[preload] onState callback error:', error);
      }
    });
  },

  /* ---- 窗口拖拽 / 原生右键菜单 ---- */
  beginDrag() {
    safeSend('pet:drag-begin');
  },

  endDrag() {
    safeSend('pet:drag-end');
  },

  openContextMenu() {
    safeSend('pet:context-menu');
  },
});
