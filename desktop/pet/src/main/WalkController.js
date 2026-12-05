/* WalkController —— 主进程里的「走路」
 * 只做一件事：按 easeInOutCubic 把 PetWindow 从当前位置缓动到目标位置。
 *
 * 约定：
 *   - 16ms 一步（约 60fps），不引入物理引擎
 *   - 目标位置按主屏 workArea 做 clamp，走不出屏幕
 *   - 同一时刻只允许一个 walk 在跑，新的 walkTo 会先取消旧的
 *   - 所有路径都返回 Promise，取消/销毁时一定能结束，不留 interval
 */
'use strict';

const { screen } = require('electron');
const { clampToWorkArea } = require('./petGeometry');

const STEP_MS = 16;

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

class WalkController {
  /**
   * @param {{ getWindow: () => Electron.BrowserWindow | null, stepMs?: number }} options
   */
  constructor(options) {
    const opts = options || {};
    this.getWindow = opts.getWindow || (() => null);
    this.stepMs = opts.stepMs || STEP_MS;

    this.timer = null;
    this.token = 0;
    this.walking = false;
    this.pendingFinish = null;
  }

  isWalking() {
    return this.walking;
  }

  /**
   * 合法左上角坐标：按「角色可见区域」夹取（和 main.js 的 clampToDisplay 同一套）。
   * 角色可以贴屏幕上下边，窗口允许部分出屏。
   */
  clampToPrimaryWorkArea(x, y, width, height) {
    const { workArea } = screen.getPrimaryDisplay();
    return clampToWorkArea({ x, y, width, height }, workArea);
  }

  /**
   * 相对当前窗口位置，目标在右边还是左边。
   * @returns {'right'|'left'|null} 原地不动时返回 null（保持当前朝向）
   */
  directionTo(target) {
    const win = this.getWindow();
    if (!win || win.isDestroyed() || !target) return null;

    const { x } = win.getBounds();
    if (target.x > x) return 'right';
    if (target.x < x) return 'left';
    return null;
  }

  /**
   * 缓动走到目标位置。
   * @returns {Promise<boolean>} true = 走到了；false = 被取消 / 窗口没了
   */
  walkTo(target, options) {
    const opts = options || {};
    const win = this.getWindow();

    if (!win || win.isDestroyed() || !target) return Promise.resolve(false);

    // 只允许一个 walk：新的开始前先取消旧的（旧 Promise 会以 false 结束）
    this.cancel();

    const bounds = win.getBounds();
    const from = { x: bounds.x, y: bounds.y };
    const to = this.clampToPrimaryWorkArea(
      Number(target.x),
      Number(target.y),
      bounds.width,
      bounds.height,
    );

    const duration = Math.max(80, Number(opts.durationMs) || 4000);
    const startedAt = Date.now();
    const token = ++this.token;

    this.walking = true;

    return new Promise((resolve) => {
      let settled = false;

      const finish = (completed) => {
        if (settled) return;
        settled = true;
        if (this.pendingFinish === finish) this.pendingFinish = null;
        if (token === this.token) {
          this.clearTimer();
          this.walking = false;
        }
        resolve(completed);
      };

      // cancel() 拿到这个引用，才能把挂着的 Promise 以 false 结束
      this.pendingFinish = finish;

      this.timer = setInterval(() => {
        if (token !== this.token) {
          finish(false);
          return;
        }

        const current = this.getWindow();
        if (!current || current.isDestroyed()) {
          finish(false);
          return;
        }

        const t = Math.min(1, (Date.now() - startedAt) / duration);
        const e = easeInOutCubic(t);

        const x = Math.round(from.x + (to.x - from.x) * e);
        const y = Math.round(from.y + (to.y - from.y) * e);
        current.setPosition(x, y);

        // 让调用方按位移做点事（例如「走出门口 N 像素后把宠物提到门上面」）
        if (typeof opts.onProgress === 'function') {
          try {
            opts.onProgress({ x, y, t });
          } catch (error) {
            console.error('[walk] onProgress 回调失败：', error);
          }
        }

        if (t >= 1) finish(true);
      }, this.stepMs);
    });
  }

  clearTimer() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** 取消进行中的 walk：清定时器，并让挂着的 Promise 以 false 结束 */
  cancel() {
    this.token += 1;
    this.clearTimer();
    this.walking = false;

    if (this.pendingFinish) {
      const finish = this.pendingFinish;
      this.pendingFinish = null;
      finish(false);
    }
  }

  dispose() {
    this.cancel();
  }
}

WalkController.easeInOutCubic = easeInOutCubic;
WalkController.STEP_MS = STEP_MS;

module.exports = WalkController;
