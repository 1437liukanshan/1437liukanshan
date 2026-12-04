/* IdleTurn —— 待机时偶尔自己转个身
 *
 * 每 20~35 秒试一次：只有在
 *   - 状态机处于 idle（不是 curious / annoyed / cold，也没在播动作）
 *   - 没有气泡
 *   - 没在拖拽 / 走路
 *   - 不在情景模式
 * 时才真的转。转动只是换一张镜像素材（200ms 交叉淡入），
 * 不 dispatch 任何状态机事件 —— 不重置戳戳计数，也不打断动作。
 */
(function (global) {
  'use strict';

  const LKS = (global.LKS = global.LKS || {});

  const DEFAULTS = Object.freeze({
    minMs: 20000,
    maxMs: 35000,
    // 条件不满足时的重试间隔（比整轮随机短，等状态回到 idle 就能转）
    retryMs: 4000,
    fadeMs: 200,
    // 翻转转身全程时长（90° 换图 + 转回来）
    turnMs: 360,
  });

  function randomBetween(min, max) {
    return min + Math.random() * Math.max(0, max - min);
  }

  class IdleTurn {
    constructor(options) {
      const opts = options || {};

      this.sm = opts.sm;
      this.stage = opts.stage;
      this.bubble = opts.bubble || null;
      this.isBusy = opts.isBusy || function () { return false; };
      this.isWorld = opts.isWorld || function () { return false; };

      this.minMs = opts.minMs || DEFAULTS.minMs;
      this.maxMs = opts.maxMs || DEFAULTS.maxMs;
      this.retryMs = opts.retryMs || DEFAULTS.retryMs;
      this.fadeMs = typeof opts.fadeMs === 'number' ? opts.fadeMs : DEFAULTS.fadeMs;
      this.turnMs = typeof opts.turnMs === 'number' ? opts.turnMs : DEFAULTS.turnMs;

      this.timer = 0;
      this.enabled = false;
      /**
       * 朝向锁：3D 模式到达右下角后由主进程打开，
       * 待机期间不再自己转身（拖拽临时改朝向不受影响）。
       */
      this.locked = false;
      this.turns = 0;
      this.lastAt = 0;
      this.lastFacing = null;
      this.lastMode = null;
    }

    /* ---------------- 生命周期 ---------------- */

    start() {
      if (this.enabled) return;
      this.enabled = true;
      this.schedule();
    }

    stop() {
      this.enabled = false;
      this.clearTimer();
    }

    clearTimer() {
      if (this.timer) {
        window.clearTimeout(this.timer);
        this.timer = 0;
      }
    }

    /** 有人交互过：本轮作废，重新排下一次 */
    bump() {
      if (!this.enabled) return;
      this.schedule();
    }

    /**
     * 锁住 / 解锁自发转身。
     * 锁住时不再排定时器，也不会因为重试间隔反复醒来。
     */
    setLocked(locked) {
      const next = Boolean(locked);
      if (this.locked === next) return;
      this.locked = next;
      if (next) this.clearTimer();
      else if (this.enabled) this.schedule();
    }

    isLocked() {
      return this.locked;
    }

    schedule(delayMs) {
      this.clearTimer();
      if (!this.enabled) return;
      const delay =
        typeof delayMs === 'number' && delayMs >= 0
          ? delayMs
          : randomBetween(this.minMs, this.maxMs);
      this.timer = window.setTimeout(() => this.fire(), delay);
    }

    /* ---------------- 触发 ---------------- */

    canTurn() {
      if (!this.enabled) return false;
      // 朝向锁：3D 模式到达右下角后，待机必须一直朝左
      if (this.locked) return false;
      if (!this.sm) return false;
      // 只在 idle：cold / annoyed / curious / 一次性动作都不碰
      if (!this.sm.isIdle()) return false;
      // locked = 拖拽中 / 情景模式里，都不该转身
      const snapshot = typeof this.sm.getSnapshot === 'function' ? this.sm.getSnapshot() : null;
      if (snapshot && snapshot.locked) return false;
      if (this.bubble && this.bubble.isOpen) return false;
      if (this.isBusy()) return false;
      if (this.isWorld()) return false;
      if (!this.stage || typeof this.stage.setFacing !== 'function') return false;
      // 上一次翻转还没转完，别叠加
      if (typeof this.stage.isTurning === 'function' && this.stage.isTurning()) return false;
      return true;
    }

    fire() {
      this.timer = 0;

      // 锁朝向后连重试都不排，彻底静默
      if (this.locked) return;

      if (!this.canTurn()) {
        this.schedule(this.retryMs);
        return;
      }

      const current =
        typeof this.stage.getFacing === 'function' ? this.stage.getFacing() : 'right';
      const next = current === 'left' ? 'right' : 'left';

      // 真转身：转到侧面换图再转回来（360ms），而不是硬切一张镜像图。
      // 舞台不支持翻转时才退回直接换素材。
      if (typeof this.stage.turnTo === 'function') {
        const turning = this.stage.turnTo(next, { duration: this.turnMs });
        if (turning && typeof turning.catch === 'function') turning.catch(() => {});
        this.lastMode = 'turn';
      } else {
        this.stage.setFacing(next, { fadeMs: this.fadeMs });
        this.lastMode = 'swap';
      }

      this.turns += 1;
      this.lastAt = Date.now();
      this.lastFacing = next;

      this.schedule();
    }

    getSnapshot() {
      return {
        enabled: this.enabled,
        locked: this.locked,
        turns: this.turns,
        lastAt: this.lastAt,
        lastFacing: this.lastFacing,
        lastMode: this.lastMode,
        minMs: this.minMs,
        maxMs: this.maxMs,
        turnMs: this.turnMs,
      };
    }
  }

  IdleTurn.DEFAULTS = DEFAULTS;
  LKS.IdleTurn = IdleTurn;
})(window);
