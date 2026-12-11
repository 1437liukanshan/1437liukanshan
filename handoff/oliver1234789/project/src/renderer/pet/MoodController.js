/* MoodController —— 「聊天入口 + 背对交互」的规则层（纯逻辑，无 DOM 依赖）
 *
 * 用户语义名与内部状态名的对应（内部名不动，smoke-test 33/33 原样通过）：
 *   curious  = 好奇
 *   annoyed  = impatient（不耐烦）
 *   cold     = back-turn（背对 + 抱胸 + 生气图标）
 *
 * 规则：
 *   正对第 1 下  -> curious + 「干啥呀？」+ 同时打开聊天（聊天不锁点击）
 *   正对第 3 下  -> impatient + 摇头 + 随机气泡
 *   正对第 5 下  -> back-turn
 *   back-turn 时 -> 单击 / 双击 / 拖拽一律不响应，不新开聊天、不计数、不隐藏生气图标
 *   唯一交互退出 -> 聊天已打开 且 输入包含「对不起」→ 转回 + 清空计数 + 「原谅你啦~」
 *   超时兜底     -> back-turn 起 8 秒自动转回；聊天已开且正在输入时暂停，失焦后立刻转回
 *
 * 这里只决定「该发生什么」，气泡 / 输入框 / CSS 由 app.js 与 Bubble.js 呈现。
 */
(function (global) {
  'use strict';

  const LKS = (global.LKS = global.LKS || {});

  const CURIOUS_LINE = '干啥呀？';
  const IMPATIENT_LINES = ['还戳呀？', '别闹啦…', '一下一下的，痒！', '有话好好说嘛'];
  const BACK_TURN_LINE = '看山转过身去了。\n聊天里说句「对不起」就转回来。';
  const FORGIVE_LINE = '原谅你啦~';
  const APOLOGY = '对不起';

  function pick(list, random) {
    if (!list || !list.length) return '';
    const r = typeof random === 'function' ? random() : Math.random();
    const i = Math.floor(Math.max(0, Math.min(0.999999, r)) * list.length);
    return list[i];
  }

  class MoodController {
    constructor(options) {
      const opts = options || {};
      this.sm = opts.sm;
      this.random = opts.random || Math.random;

      this.chatOpen = false;
      this.typing = false;

      this.onCurious = opts.onCurious || function () {};
      this.onImpatient = opts.onImpatient || function () {};
      this.onBackTurn = opts.onBackTurn || function () {};
      this.onForgive = opts.onForgive || function () {};
      this.onChatOpen = opts.onChatOpen || function () {};
      this.onRejected = opts.onRejected || function () {};
    }

    /* ---------------- 查询 ---------------- */

    isBackTurn() {
      return this.sm.getState() === 'cold';
    }

    /** 背对时整个宠物不接任何指针交互（单击 / 双击 / 拖拽） */
    canInteract() {
      return !this.isBackTurn();
    }

    getMood() {
      return typeof this.sm.getMood === 'function' ? this.sm.getMood() : this.sm.getState();
    }

    getSnapshot() {
      const snapshot = this.sm.getSnapshot();
      return {
        state: this.sm.getState(),
        mood: this.getMood(),
        pokeCount: snapshot.pokeCount,
        chatOpen: this.chatOpen,
        typing: this.typing,
        canInteract: this.canInteract(),
        autoForgivePaused: Boolean(snapshot.autoForgivePaused),
        pendingAutoForgive: Boolean(snapshot.pendingAutoForgive),
      };
    }

    /* ---------------- 聊天面板 ---------------- */

    /** 背对且聊天没开时禁止新开；已开则幂等保持（不重复弹面板） */
    openChat() {
      if (this.isBackTurn() && !this.chatOpen) {
        this.onRejected('back-turn-no-new-chat');
        return false;
      }
      if (this.chatOpen) return true;
      this.chatOpen = true;
      this.onChatOpen();
      return true;
    }

    closeChat() {
      this.chatOpen = false;
      this.typing = false;
      this.syncAutoForgive();
    }

    setTyping(on) {
      this.typing = Boolean(on);
      this.syncAutoForgive();
    }

    /** 只在「聊天已开 + 背对 + 用户正在输入」时暂停 8 秒自动回转 */
    syncAutoForgive() {
      const pause = this.chatOpen && this.isBackTurn() && this.typing;
      if (typeof this.sm.setAutoForgivePaused === 'function') {
        this.sm.setAutoForgivePaused(pause);
      }
      return pause;
    }

    /* ---------------- 点击 ---------------- */

    tap() {
      if (!this.canInteract()) {
        this.onRejected('back-turn-ignored');
        return { handled: false, reason: 'back-turn', mood: this.getMood(), count: 0 };
      }

      const result = this.sm.dispatch({ type: 'tap' });
      if (!result || !result.handled) {
        return { handled: false, reason: result && result.reason, mood: this.getMood(), count: 0 };
      }

      const count = result.count;
      const mood = this.getMood();
      const out = { handled: true, count, mood, line: null, chatOpened: false };

      if (mood === 'curious') {
        out.line = CURIOUS_LINE;
        // 第 1 下才开聊天；之后继续点只累计，不重复开面板、不锁点击
        if (count === 1) out.chatOpened = this.openChat();
        this.onCurious(out);
      } else if (mood === 'impatient') {
        out.line = pick(IMPATIENT_LINES, this.random);
        this.onImpatient(out);
      } else if (mood === 'back-turn') {
        out.line = this.chatOpen ? BACK_TURN_LINE : null;
        this.onBackTurn(out);
        this.syncAutoForgive();
      }

      return out;
    }

    /* ---------------- 聊天输入 ---------------- */

    /**
     * 唯一交互退出：聊天已打开 + 当前背对 + 输入包含「对不起」。
     * 其它任何文字（含按钮、空串、非背对时的道歉）都不触发转回。
     */
    submitChat(text) {
      const value = String(text == null ? '' : text);
      const forgiven = this.chatOpen && this.isBackTurn() && value.indexOf(APOLOGY) >= 0;
      if (!forgiven) return { forgiven: false, mood: this.getMood(), line: null };

      this.typing = false;
      if (typeof this.sm.setAutoForgivePaused === 'function') {
        this.sm.setAutoForgivePaused(false);
      }
      const ok = this.sm.dispatch({ type: 'forgive' });
      if (!ok) return { forgiven: false, mood: this.getMood(), line: null };

      const out = { forgiven: true, mood: this.getMood(), line: FORGIVE_LINE };
      this.onForgive(out);
      return out;
    }
  }

  MoodController.LINES = Object.freeze({
    curious: CURIOUS_LINE,
    impatient: IMPATIENT_LINES.slice(),
    backTurn: BACK_TURN_LINE,
    forgive: FORGIVE_LINE,
    apology: APOLOGY,
  });

  LKS.MoodController = MoodController;
})(window);
