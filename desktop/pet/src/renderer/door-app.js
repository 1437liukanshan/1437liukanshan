/* door-app —— 门窗口的装配
 * 只响应主进程的 open / close 指令，动画交给 DoorController（纯 CSS）。
 * 播完回一个 done，主进程据此推进流程；回包失败也不会卡住主流程（主进程有超时）。
 */
(function (global) {
  'use strict';

  const LKS = (global.LKS = global.LKS || {});
  const api = global.doorApi || null;

  function boot() {
    const root = document.getElementById('door-root');
    if (!root || !LKS.DoorController) {
      console.error('[door] 初始化失败：缺少 #door-root 或 DoorController');
      return;
    }

    const door = new LKS.DoorController(root);
    // 初始是「没有门」的状态，等主进程发指令再出现
    door.el.classList.add('is-gone');

    if (!api) {
      console.info('[door] 没有 doorApi，门只会停在隐藏状态');
      return;
    }

    let chain = Promise.resolve();

    api.onCommand((payload) => {
      if (!payload || typeof payload.action !== 'string') return;
      const duration = Number(payload.durationMs) || 0;

      // 串行处理：上一条指令没播完时，新指令排在后面，避免两段动画互相打断
      chain = chain
        .then(() => runDoor(door, payload.action, duration))
        .then(() => api.done(payload.action))
        .catch((error) => {
          console.error('[door] 播放失败：', error);
          api.done(payload.action);
        });
    });

    api.ready();
  }

  function runDoor(door, action, duration) {
    if (action === 'open') {
      return door.open({ duration: duration || 1600, skippable: false });
    }
    if (action === 'close') {
      return door.close({ duration: duration || 900 });
    }
    return Promise.resolve();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})(window);
