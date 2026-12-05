/* EyeOverlay —— 眼睛覆盖层
 * 只在素材本身没有眼睛（manifest 里 eyes.overlay === true）时启用：
 *   - 眨眼
 *   - 生气眯眼
 *   - 冷战时把眼睛「收走」
 * 素材自带眼睛的 GIF / PNG 会自动关闭该层，不会出现双层眼睛。
 */
(function (global) {
  'use strict';

  const LKS = (global.LKS = global.LKS || {});
  const SVG_NS = 'http://www.w3.org/2000/svg';

  class EyeOverlay {
    constructor(host, canvas) {
      this.host = host;
      this.canvas = canvas || { width: 320, height: 320 };
      this.svg = null;
      this.shapes = [];
      this.blinkTimer = 0;
      this.hideTimer = 0;
      this.visible = false;
      this.hiding = false;
    }

    ensureSvg(points, radius) {
      const key = points.map((p) => p.x + ':' + p.y).join('|') + '#' + radius;

      if (this.svg && this.svg.dataset.key === key) return;

      if (this.svg) this.svg.remove();

      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('viewBox', '0 0 ' + this.canvas.width + ' ' + this.canvas.height);
      svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      svg.dataset.key = key;

      this.shapes = points.map((point) => {
        const group = document.createElementNS(SVG_NS, 'g');
        group.setAttribute('class', 'eye-shape');

        const eye = document.createElementNS(SVG_NS, 'ellipse');
        eye.setAttribute('cx', String(point.x));
        eye.setAttribute('cy', String(point.y));
        eye.setAttribute('rx', String(radius));
        eye.setAttribute('ry', String(radius * 1.12));
        eye.setAttribute('fill', '#1b1c22');

        const glint = document.createElementNS(SVG_NS, 'ellipse');
        glint.setAttribute('cx', String(point.x - radius * 0.34));
        glint.setAttribute('cy', String(point.y - radius * 0.42));
        glint.setAttribute('rx', String(radius * 0.3));
        glint.setAttribute('ry', String(radius * 0.34));
        glint.setAttribute('fill', '#ffffff');
        glint.setAttribute('opacity', '0.85');

        group.appendChild(eye);
        group.appendChild(glint);
        svg.appendChild(group);
        return group;
      });

      this.host.appendChild(svg);
      this.svg = svg;
    }

    clearBlink() {
      if (this.blinkTimer) {
        window.clearTimeout(this.blinkTimer);
        this.blinkTimer = 0;
      }
      this.host.classList.remove('is-blinking');
    }

    scheduleBlink() {
      this.clearBlink();
      const wait = 2200 + Math.random() * 2800;
      this.blinkTimer = window.setTimeout(() => {
        this.host.classList.add('is-blinking');
        window.setTimeout(() => this.host.classList.remove('is-blinking'), 130);
        this.scheduleBlink();
      }, wait);
    }

    /**
     * @param {object} eyes manifest 里的 eyes 配置
     * @param {{hiding?:boolean}} options
     */
    sync(eyes, options) {
      const opts = options || {};
      const config = eyes || { overlay: false };
      const points = Array.isArray(config.points) ? config.points : [];

      if (!config.overlay || points.length === 0) {
        this.hide(true);
        return;
      }

      this.ensureSvg(points, config.radius || 7);
      this.host.classList.toggle('is-squinting', Boolean(config.squint));

      if (opts.hiding) {
        this.hide(false);
        this.host.classList.add('is-on', 'is-hiding');
        return;
      }

      if (this.hideTimer) {
        window.clearTimeout(this.hideTimer);
        this.hideTimer = 0;
      }
      this.host.classList.remove('is-hiding');
      this.host.classList.add('is-on');

      if (!this.visible) {
        this.visible = true;
      }

      if (config.blink) this.scheduleBlink();
      else this.clearBlink();
    }

    hide(immediate) {
      this.clearBlink();
      this.host.classList.remove('is-hiding');
      this.host.classList.remove('is-squinting');

      if (immediate) {
        this.host.classList.remove('is-on');
        this.visible = false;
        return;
      }

      this.host.classList.add('is-hiding');
      this.visible = false;
      if (this.hideTimer) window.clearTimeout(this.hideTimer);
      this.hideTimer = window.setTimeout(() => {
        this.host.classList.remove('is-on');
      }, 220);
    }

    destroy() {
      this.clearBlink();
      if (this.hideTimer) window.clearTimeout(this.hideTimer);
    }
  }

  LKS.EyeOverlay = EyeOverlay;
})(window);
