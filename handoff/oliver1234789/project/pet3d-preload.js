/* pet3d-preload —— 3D 角色窗口的指令通道（只暴露白名单方法）
 *
 * 上行（页面 → 主进程）：
 *   ready / fail / ack     —— 生命周期
 *   pointer({hit})         —— 逐像素命中结果：压到角色身上 = true
 *   dragBegin / dragEnd    —— 拖拽（窗口位移由主进程按光标跟随，跟手且不刷 IPC）
 *   contextMenu            —— 右键菜单必须走系统原生菜单，画不进 420 窗口
 *   tap({x,y})             —— 单击角色（轮廓内）
 * 下行（主进程 → 页面）：onCommand
 */
const { contextBridge, ipcRenderer } = require('electron');

function safeSend(channel, payload) {
  try {
    ipcRenderer.send(channel, payload);
  } catch (error) {
    console.error('[pet3d-preload] send failed:', channel, error);
  }
}

contextBridge.exposeInMainWorld('pet3d', {
  ready(size) {
    safeSend('pet3d:ready', { size });
  },
  fail(reason, message) {
    safeSend('pet3d:fail', { reason: reason || '', message: message || '' });
  },
  ack(payload) {
    safeSend('pet3d:ack', payload);
  },
  pointer(payload) {
    safeSend('pet3d:pointer', payload || {});
  },
  dragBegin(payload) {
    safeSend('pet3d:drag-begin', payload || {});
  },
  dragEnd() {
    safeSend('pet3d:drag-end');
  },
  contextMenu() {
    safeSend('pet3d:context-menu');
  },
  // 进入情景模式（和右键菜单同一入口；方便快捷键/自动化调用）
  scenario() {
    safeSend('pet3d:scenario');
  },
  tap(payload) {
    safeSend('pet3d:tap', payload || {});
  },
  // 3D 聊天框提交：主进程先用 parseReminderText 判「提醒我」，再决定是加待办
  // 还是保持原聊天行为。白名单只传文本，不给页面 ipcRenderer。
  chatSubmit(text) {
    safeSend('pet3d:chat-submit', String(text == null ? '' : text));
  },
  // 提醒卡片「10分钟后再提醒」：主进程排一个延后提醒
  todoSnooze(text, minutes) {
    safeSend('pet3d:todo-snooze', {
      text: String(text == null ? '' : text),
      minutes: Number(minutes) || 10,
    });
  },
  // 专注片尾 GIF 播完：主进程此时再发 3D 回程跳跃
  focusExitDone() {
    safeSend('pet3d:focus-exit-done');
  },
  // 聊天打开 / 输入框聚焦时上报：主进程据此暂停 15s/10s 自发待机
  uiState(payload) {
    safeSend('pet3d:ui-state', payload || {});
  },
  // 3D 动作播完（或被打断）：主进程据此收尾、重新计时长时间待机
  actionDone(payload) {
    safeSend('pet3d:action-done', payload || {});
  },
  // 跳跃落地：主进程在这一帧硬切到 2D 的落地姿态（切点两边同压扁、同脚底）
  jumpDone(payload) {
    safeSend('pet3d:jump-done', payload || {});
  },
  // 验收通道：主进程只在 LKS_E2E=1 时监听，正常运行是彻底的 no-op
  debug(payload) {
    safeSend('pet3d:debug', payload || {});
  },
  onCommand(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('pet3d:command', (_event, payload) => {
      try {
        callback(payload);
      } catch (error) {
        console.error('[pet3d-preload] 指令处理失败：', error);
      }
    });
  },
});
