/* PointerController —— 拖动 / 点击的判定
 * 规则：位移 <= 5px 算点击，> 5px 算拖拽；一次交互只会产生其中一个结果。
 * 窗口移动交给主进程（按光标位置跟随，跟手且不产生 IPC 洪水）；
 * 这里只负责「什么时候开始/结束拖」以及拖拽时的视觉反馈。
 */
(function (global) {
  'use strict';

  const LKS = (global.LKS = global.LKS || {});

  const DEFAULT_THRESHOLD = 5;

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  class PointerController {
    constructor(options) {
      this.target = options.target;
      this.stage = options.stage;
      this.onTap = options.onTap || function () {};
      this.onDragStart = options.onDragStart || function () {};
      this.onDragEnd = options.onDragEnd || function () {};
      this.threshold = typeof options.threshold === 'number' ? options.threshold : DEFAULT_THRESHOLD;
      this.bridge = options.bridge || {};
      /* 背对（back-turn）时由上层返回 false：连 pointerdown 都不接，
       * 单击 / 双击 / 拖拽全部无效，也不会触发 beginDrag。默认恒 true，
       * smoke-test 的指针判定用例行为不变。 */
      this.canInteract = options.canInteract || function () { return true; };

      this.pointerId = null;
      this.startX = 0;
      this.startY = 0;
      this.dragging = false;
      this.pending = false;

      this.handleDown = this.handleDown.bind(this);
      this.handleMove = this.handleMove.bind(this);
      this.handleUp = this.handleUp.bind(this);
      this.handleBlur = this.handleBlur.bind(this);
    }

    bind() {
      this.target.addEventListener('pointerdown', this.handleDown);
      window.addEventListener('pointermove', this.handleMove, { passive: true });
      window.addEventListener('pointerup', this.handleUp);
      window.addEventListener('pointercancel', this.handleUp);
      window.addEventListener('blur', this.handleBlur);
      return this;
    }

    destroy() {
      this.target.removeEventListener('pointerdown', this.handleDown);
      window.removeEventListener('pointermove', this.handleMove);
      window.removeEventListener('pointerup', this.handleUp);
      window.removeEventListener('pointercancel', this.handleUp);
      window.removeEventListener('blur', this.handleBlur);
    }

    handleDown(event) {
      if (event.button !== 0) return;
      if (this.pending || this.dragging) return;
      // 背对时不接任何指针交互：不 preventDefault、不 pending、不计数、不拖窗口
      if (typeof this.canInteract === 'function' && !this.canInteract()) return;

      // 像素级命中：点在透明区域就什么都不做（不 preventDefault、不 pending、不计数）
      if (typeof this.stage.hitTest === 'function' && !this.stage.hitTest(event.clientX, event.clientY)) {
        return;
      }

      event.preventDefault();

      this.pointerId = event.pointerId;
      this.startX = event.screenX;
      this.startY = event.screenY;
      this.pending = true;

      try {
        this.target.setPointerCapture(event.pointerId);
      } catch (error) {
        /* 某些环境下捕获会失败，靠 window 监听兜底 */
      }
    }

    handleMove(event) {
      if (!this.pending && !this.dragging) return;
      if (this.pointerId !== null && event.pointerId !== this.pointerId) return;

      const dx = event.screenX - this.startX;
      const dy = event.screenY - this.startY;

      if (!this.dragging) {
        if (Math.sqrt(dx * dx + dy * dy) <= this.threshold) return;

        this.dragging = true;
        this.stage.setGrabbed(true, 0);

        if (typeof this.bridge.beginDrag === 'function') {
          try {
            this.bridge.beginDrag();
          } catch (error) {
            console.warn('[pointer] beginDrag failed', error);
          }
        }
        this.onDragStart();
      }

      // 轻微跟随倾斜，越拖越「被拎着」
      this.stage.setGrabbed(true, clamp(dx / 70, -3.5, 3.5));
    }

    handleUp(event) {
      if (this.pointerId === null) return;
      if (event && event.pointerId !== undefined && event.pointerId !== this.pointerId) return;

      const wasDragging = this.dragging;
      const pointerId = this.pointerId;

      this.pending = false;
      this.dragging = false;
      this.pointerId = null;

      try {
        this.target.releasePointerCapture(pointerId);
      } catch (error) {
        /* ignore */
      }

      if (wasDragging) {
        if (typeof this.bridge.endDrag === 'function') {
          try {
            this.bridge.endDrag();
          } catch (error) {
            console.warn('[pointer] endDrag failed', error);
          }
        }
        this.stage.playDrop();
        this.onDragEnd();
        return;
      }

      this.onTap();
    }

    handleBlur() {
      if (this.dragging) {
        this.dragging = false;
        this.pending = false;
        this.pointerId = null;
        if (typeof this.bridge.endDrag === 'function') {
          try {
            this.bridge.endDrag();
          } catch (error) {
            /* ignore */
          }
        }
        this.stage.playDrop();
        this.onDragEnd();
      } else {
        this.pending = false;
        this.pointerId = null;
      }
    }
  }

  LKS.PointerController = PointerController;
})(window);
