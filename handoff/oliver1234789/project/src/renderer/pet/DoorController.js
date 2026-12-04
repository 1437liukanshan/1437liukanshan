/* DoorController —— 门
 * 优先用 3D 门（door3d.js 渲染 GLB）；3D 不可用时回退到旧的纯 CSS 门。
 * 约定：
 *   - 对外只有 open / close，调用方（door-app）不用关心用的是哪一套
 *   - 开门 2.4s，可点击跳过（仅 CSS 门）
 *   - 关门最多 1.1s（< 1.2s 上限），且永远不阻塞 quit
 *   - 所有等待都有超时兜底，动画结束一定 resolve
 */
(function (global) {
  'use strict';

  const LKS = (global.LKS = global.LKS || {});

  const OPEN_MS = 2400;
  const CLOSE_MS = 1100;

  // 等 3D 模块挂上来的上限（模块本身只有几十 KB + 一个 10MB GLB，本地读很快）
  const SCENE_WAIT_MS = 900;

  class DoorController {
    constructor(root) {
      this.root = root;
      this.busy = false;
      this.skippable = false;
      this.skipResolve = null;
      // 每段动画一个编号：新动画开始后，旧动画走到一半就该自己退出，
      // 否则入场开门撞上 enterWorld 会把门的状态写乱
      this.runId = 0;
      // undefined = 还没问过；null = 3D 不可用；对象 = 用 3D 门
      this.scene3d = undefined;
      this.build();
    }

    build() {
      const door = document.createElement('div');
      door.className = 'door';
      door.setAttribute('aria-hidden', 'true');

      const frame = document.createElement('div');
      frame.className = 'door-frame';

      const glow = document.createElement('div');
      glow.className = 'door-glow';

      // 拱形裁切容器 + 两扇门板
      const leaves = document.createElement('div');
      leaves.className = 'door-leaves';

      const left = document.createElement('div');
      left.className = 'door-panel door-panel--left';

      const right = document.createElement('div');
      right.className = 'door-panel door-panel--right';

      leaves.append(left, right);

      const seam = document.createElement('div');
      seam.className = 'door-seam';

      const skip = document.createElement('div');
      skip.className = 'door-skip';
      skip.textContent = '点击跳过';

      door.append(frame, glow, leaves, seam, skip);
      this.root.appendChild(door);

      this.el = door;
      this.skipEl = skip;

      // 点击任意处跳过（只在可跳过时生效）
      door.addEventListener('pointerdown', (event) => {
        if (!this.skippable) return;
        event.stopPropagation();
        event.preventDefault();
        this.requestSkip();
      });
    }

    requestSkip() {
      if (this.skipResolve) {
        const done = this.skipResolve;
        this.skipResolve = null;
        done();
      }
    }

    wait(ms) {
      return new Promise((resolve) => window.setTimeout(resolve, ms));
    }

    /* 可被点击提前打断的等待 */
    waitSkippable(ms) {
      return new Promise((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          this.skipResolve = null;
          resolve();
        };
        const timer = window.setTimeout(finish, ms);
        this.skipResolve = finish;
      });
    }

    /* ---------------- 3D 门 ---------------- */

    /**
     * 用哪套门：能拿到 3D 场景就用 3D，否则（WebGL 失败 / GLB 失败 / 没加载）
     * 返回 null，调用方走回旧 CSS 门。
     */
    async resolveScene3d() {
      if (this.scene3d !== undefined) return this.scene3d;

      // 模块是 type="module"，可能比 classic 脚本晚一点点才开始执行
      const deadline = Date.now() + SCENE_WAIT_MS;
      while (!global.__door3d && Date.now() < deadline) {
        await this.wait(50);
      }

      const bridge = global.__door3d;
      if (!bridge || !bridge.ready) {
        console.info('[door] 没有 3D 模块，使用旧 CSS 门');
        this.scene3d = null;
        return null;
      }

      try {
        this.scene3d = (await bridge.ready) || null;
      } catch (error) {
        console.warn('[door] 3D 门初始化失败，回退旧 CSS 门：', error);
        this.scene3d = null;
      }

      if (this.scene3d) {
        // 两层门不能同时出现
        this.el.classList.add('is-3d');
      }
      return this.scene3d;
    }

    /**
     * 开门。门从「关着」转到打开，露出角色。
     */
    async open(options) {
      const opts = options || {};
      const duration = typeof opts.duration === 'number' ? opts.duration : OPEN_MS;
      const scene = await this.resolveScene3d();
      const runId = ++this.runId;

      this.busy = true;

      if (scene) {
        this.skippable = false;
        this.skipEl.textContent = '';
        this.el.classList.remove('is-gone', 'is-opening');
        this.el.classList.add('is-on', 'is-closed');
        await scene.open({ duration });
        if (runId === this.runId) this.busy = false;
        return;
      }

      this.skippable = opts.skippable !== false;

      this.el.classList.remove('is-gone', 'is-opening');
      this.el.classList.add('is-on', 'is-closed');
      this.skipEl.textContent = this.skippable ? '点击跳过' : '';

      // 先让「关闭态」渲染一帧，再触发过渡，否则动画会被合并掉
      void this.el.offsetWidth;

      const introMs = Math.min(320, Math.max(120, duration * 0.15));
      await this.wait(introMs);
      if (runId !== this.runId) return;

      this.el.classList.add('is-opening');

      const holdMs = Math.max(0, duration - introMs);
      if (this.skippable) await this.waitSkippable(holdMs);
      else await this.wait(holdMs);
      if (runId !== this.runId) return;

      // 门打开后保持「开着」的状态，不要淡出：
      // 角色要真的从这个门洞里走出来，门必须先站在那儿。
      // 消失交给 close()（门板合上 → 主进程隐藏窗口）。
      this.busy = false;
      this.skippable = false;

      return Promise.resolve();
    }

    /**
     * 关门。最多 1.1s。
     */
    async close(options) {
      const opts = options || {};
      const duration = typeof opts.duration === 'number' ? opts.duration : CLOSE_MS;
      const scene = await this.resolveScene3d();
      const runId = ++this.runId;

      this.busy = true;
      this.skippable = false;

      if (scene) {
        this.el.classList.remove('is-gone', 'is-opening');
        this.el.classList.add('is-on', 'is-closed');
        await scene.close({ duration });
        if (runId === this.runId) this.busy = false;
        return;
      }

      this.el.classList.remove('is-gone', 'is-opening');
      this.el.classList.add('is-on', 'is-closed');

      await this.wait(duration);
      if (runId !== this.runId) return;

      // 保持「关着的门」可见：什么时候隐藏窗口交给主进程
      // （进情景模式要留 600~800ms 让观众看到门确实关上了）
      this.busy = false;
      return Promise.resolve();
    }

    /* enterWorld：推门进去（关门→开门，一次连贯动作） */
    async enterWorld() {
      const runId = ++this.runId;
      // 打断还在跑的入场开门（它自己会检测到 runId 变化后退出）
      if (this.skipResolve) this.requestSkip();

      this.el.classList.remove('is-gone', 'is-opening');
      this.el.classList.add('is-on', 'is-closed');
      void this.el.offsetWidth;

      await this.wait(160);
      if (runId !== this.runId) return;

      this.el.classList.add('is-opening');
      await this.wait(700);
      if (runId !== this.runId) return;

      this.el.classList.remove('is-on', 'is-opening');
      this.el.classList.add('is-gone');
      this.requestSkip();
      this.busy = false;
      return Promise.resolve();
    }

    /* exitWorld：走出去顺手带上门，最多 1.1s */
    async exitWorld() {
      return this.close({ duration: CLOSE_MS });
    }
  }

  DoorController.OPEN_MS = OPEN_MS;
  DoorController.CLOSE_MS = CLOSE_MS;

  LKS.DoorController = DoorController;
})(window);
