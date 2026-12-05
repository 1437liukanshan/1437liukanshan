/* PokeController —— 把「点击」递交给状态机
 * 计数已经收进 PetStateMachine（那里才是状态权威），这里只做两件事：
 *   1. 安静模式下不戳，直接开聊天
 *   2. 其余情况把 tap 事件交给状态机，不干预状态
 * 气泡由 app.js 监听状态变化后决定弹不弹，控制器不参与。
 */
(function (global) {
  'use strict';

  const LKS = (global.LKS = global.LKS || {});

  class PokeController {
    constructor(options) {
      this.sm = options.sm;
      this.isQuiet = options.isQuiet || function () { return false; };
      this.openChat = options.openChat || function () {};
    }

    handleTap() {
      if (this.isQuiet()) {
        // 安静模式：不产生情绪，只响应「用户主动点我」
        this.openChat();
        return null;
      }

      return this.sm.dispatch({ type: 'tap' });
    }

    reset() {
      // 计数在状态机里，这里留一个空实现保持接口稳定
    }
  }

  LKS.PokeController = PokeController;
})(window);
