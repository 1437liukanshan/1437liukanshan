/* IdleDirector —— 「很久没人理」的自发行为
 * 从最后一次交互起算，默认 20 秒后如果还停在 idle，就随机播一个一次性动作（3~6 秒），
 * 播完回 idle 并重新计时。它的职责只有「什么时候发起」，
 * 真正切图仍然走状态机的 playAction，不直接碰 DOM。
 *
 * 安静模式：只在 sleepy / wander 里挑，不会用 happy / thinking 主动卖萌。
 */
(function (global) {
  'use strict';

  const LKS = (global.LKS = global.LKS || {});

  const DEFAULTS = Object.freeze({
    idleAfterMs: 20000,
    retryMs: 3000,
    pool: ['wander', 'sleepy', 'happy', 'thinking'],
    quietPool: ['wander', 'sleepy'],
  });

  class IdleDirector {
    constructor(options) {
      const opts = options || {};

      this.sm = opts.sm;
      this.bubble = opts.bubble || null;
      this.isQuiet = opts.isQuiet || function () { return false; };
      this.isBusy = opts.isBusy || function () { return false; };
      this.onAction = opts.onAction || function () {};

      this.idleAfterMs = opts.idleAfterMs || DEFAULTS.idleAfterMs;
      this.retryMs = opts.retryMs || DEFAULTS.retryMs;
      this.pool = opts.pool || DEFAULTS.pool;
      this.quietPool = opts.quietPool || DEFAULTS.quietPool;

      this.timer = 0;
      this.retryTimer = 0;
      this.enabled = false;
      this.lastAction = null;
    }

    /* ---------------- 生命周期 ---------------- */

    start() {
      this.enabled = true;
      this.bump('start');
    }

    stop() {
      this.enabled = false;
      this.clearMainTimer();
      this.clearRetryTimer();
    }

    clearMainTimer() {
      if (this.timer) {
        window.clearTimeout(this.timer);
        this.timer = 0;
      }
    }

    clearRetryTimer() {
      if (this.retryTimer) {
        window.clearTimeout(this.retryTimer);
        this.retryTimer = 0;
      }
    }

    /* ---------------- 计时 ---------------- */

    /** 只要有人动过，就把 20 秒重新计时 */
    bump() {
      if (!this.enabled) return;
      this.clearMainTimer();
      this.clearRetryTimer();
      this.timer = window.setTimeout(() => this.fire(), this.idleAfterMs);
    }

    /** 主动交互（点击 / 拖拽 / 聊天）：打断正在播的自发动作，再重新计时 */
    notifyInteraction() {
      if (!this.enabled) return;
      this.sm.dispatch({ type: 'interrupt' });
      this.bump();
    }

    /* ---------------- 触发 ---------------- */

    canFire() {
      if (!this.enabled) return false;
      // 只有在 idle 才发呆：annoyed / cold / 正在播动作都不打扰
      if (!this.sm.isIdle()) return false;
      if (this.bubble && this.bubble.isOpen) return false;
      if (this.isBusy()) return false;
      return true;
    }

    fire() {
      if (!this.canFire()) {
        // 条件不满足就稍后再看，不重置 20 秒
        this.clearRetryTimer();
        this.retryTimer = window.setTimeout(() => this.fire(), this.retryMs);
        return;
      }

      const pool = this.isQuiet() ? this.quietPool : this.pool;
      const candidates = pool.filter((name) => this.sm.manifest.has(name));

      if (!candidates.length) {
        this.bump();
        return;
      }

      const name = candidates[Math.floor(Math.random() * candidates.length)];
      const def = this.sm.manifest.get(name);
      const duration = def && typeof def.durationMs === 'number' ? def.durationMs : 4000;

      const ok = this.sm.playAction(name, duration);
      if (ok) {
        this.lastAction = { name, duration, at: Date.now() };
        this.onAction(name, duration);
      }

      // 播完（或没播成）都重新从这一刻开始算 20 秒
      this.bump();
    }

    getSnapshot() {
      return {
        enabled: this.enabled,
        idleAfterMs: this.idleAfterMs,
        lastAction: this.lastAction,
      };
    }
  }

  IdleDirector.DEFAULTS = DEFAULTS;
  LKS.IdleDirector = IdleDirector;
})(window);
