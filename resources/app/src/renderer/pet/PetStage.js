/* PetStage —— 舞台与渲染层
 * 只负责把「某个 state 对应的素材」画出来，以及拖拽/回弹这类纯视觉动作。
 * 它不认识状态机，也不做任何业务判断。
 */
(function (global) {
  'use strict';

  const LKS = (global.LKS = global.LKS || {});

  // alpha 低于这个值就算「透明」（素材是 8bit alpha，边缘抗锯齿通常在 8~40）
  const HIT_ALPHA_MIN = 24;

  class PetStage {
    constructor(root, manifest) {
      this.root = root;
      this.manifest = manifest;
      this.activeIndex = 0;
      this.currentState = null;
      this.currentSrc = null;
      // 朝向：只影响取素材，不改状态机
      this.facing = 'right';
      this.currentDef = null;

      // 命中测试用的离屏 canvas（只在 pointerdown / contextmenu 时用）
      this.hitCanvas = null;
      this.hitCtx = null;
      this.hitProbeFailed = false;

      // 假转身（0→90° 换图→ -90°→0）的状态
      this.turnTimer = 0;
      this.turning = false;

      this.build();
      this.applyCanvasMetrics();
    }

    build() {
      const stage = document.createElement('div');
      stage.className = 'stage';

      const slot = document.createElement('div');
      slot.className = 'pet-slot';

      const body = document.createElement('div');
      body.className = 'pet-body';
      body.dataset.state = this.manifest.defaultState;

      this.layerA = this.createLayer();
      this.layerB = this.createLayer();

      body.appendChild(this.layerA);
      body.appendChild(this.layerB);

      const eyeHolder = document.createElement('div');
      eyeHolder.className = 'pet-eyes';
      body.appendChild(eyeHolder);

      slot.appendChild(body);
      slot.appendChild(this.createArmsCrossed());
      slot.appendChild(this.createAngerBadge());
      stage.appendChild(slot);
      this.root.appendChild(stage);

      this.stageEl = stage;
      this.slotEl = slot;
      this.bodyEl = body;
      this.eyeHolder = eyeHolder;
      this.layers = [this.layerA, this.layerB];
    }

    /* 冷战时的生气图标：内联 SVG，不依赖 emoji 字体 */
    createAngerBadge() {
      const SVG_NS = 'http://www.w3.org/2000/svg';
      const badge = document.createElement('div');
      badge.className = 'anger-badge';
      badge.setAttribute('aria-hidden', 'true');

      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('viewBox', '0 0 32 32');
      svg.setAttribute('fill', 'none');

      const disc = document.createElementNS(SVG_NS, 'circle');
      disc.setAttribute('cx', '16');
      disc.setAttribute('cy', '16');
      disc.setAttribute('r', '15');
      disc.setAttribute('fill', '#ffffff');
      disc.setAttribute('opacity', '0.94');

      const ring = document.createElementNS(SVG_NS, 'circle');
      ring.setAttribute('cx', '16');
      ring.setAttribute('cy', '16');
      ring.setAttribute('r', '15');
      ring.setAttribute('stroke', '#e5484d');
      ring.setAttribute('stroke-width', '1.4');
      ring.setAttribute('opacity', '0.35');

      const veins = document.createElementNS(SVG_NS, 'g');
      veins.setAttribute('stroke', '#e5484d');
      veins.setAttribute('stroke-width', '2.8');
      veins.setAttribute('stroke-linecap', 'round');

      // 漫画里的「青筋」：井字形四条线，轻微内弯更像血管，比红叉好认
      [
        'M12 7 Q 13 16 12 25',
        'M20 7 Q 19 16 20 25',
        'M7 12 Q 16 13 25 12',
        'M7 20 Q 16 19 25 20',
      ].forEach((d) => {
        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', d);
        veins.appendChild(path);
      });

      svg.append(disc, ring, veins);
      badge.appendChild(svg);

      this.angerBadge = badge;
      return badge;
    }

    /** 背对抱胸：同一只角色身上的手臂交叉叠加层（不是第二个角色） */
    createArmsCrossed() {
      const SVG_NS = 'http://www.w3.org/2000/svg';
      const wrap = document.createElement('div');
      wrap.className = 'pet-arms-crossed';
      wrap.setAttribute('aria-hidden', 'true');

      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('viewBox', '0 0 120 80');
      svg.setAttribute('fill', 'none');

      // 从两侧肩部往中间下方交叉的两条手臂，圆头 + 轻微弧度
      const arms = document.createElementNS(SVG_NS, 'g');
      arms.setAttribute('stroke', '#25262d');
      arms.setAttribute('stroke-width', '11');
      arms.setAttribute('stroke-linecap', 'round');
      [
        'M8 20 Q 58 34 108 62',
        'M112 20 Q 62 34 12 62',
      ].forEach((d) => {
        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', d);
        arms.appendChild(path);
      });
      svg.appendChild(arms);
      wrap.appendChild(svg);

      this.armsCrossedEl = wrap;
      return wrap;
    }

    createLayer() {
      const image = document.createElement('img');
      image.className = 'pet-image is-fading';
      image.alt = '刘看山';
      image.draggable = false;
      image.decoding = 'async';
      return image;
    }

    applyCanvasMetrics() {
      const canvas = this.manifest.canvas;
      const display = this.manifest.display || canvas;
      // 桌宠大小：100% = 1，50/125/150 按同一系数缩放 2D 动作 GIF
      const ui = (typeof window !== 'undefined' && Number(window.__LKS_UI_SCALE__)) || 1;
      const shown = {
        width: Math.round(display.width * ui),
        height: Math.round(display.height * ui),
      };

      // 素材原始尺寸 → CSS 显示尺寸的缩放比（以高度为准，脚底对齐是垂直的）
      const scale = shown.height / canvas.height;

      const anchor = this.manifest.anchor;
      const anchorY = anchor.y > 1 ? anchor.y : anchor.y * canvas.height;
      // 图片底部在显示坐标里超出基线的距离，保证脚底落在同一条基线上
      const anchorOffset = Math.max(0, Math.round((canvas.height - anchorY) * scale));

      const rootStyle = document.documentElement.style;
      rootStyle.setProperty('--pet-w', shown.width + 'px');
      rootStyle.setProperty('--pet-h', shown.height + 'px');
      rootStyle.setProperty('--anchor-offset', anchorOffset + 'px');

      this.stageEl.style.setProperty('--pet-w', shown.width + 'px');
      this.stageEl.style.setProperty('--pet-h', shown.height + 'px');
      this.stageEl.style.setProperty('--anchor-offset', anchorOffset + 'px');
    }

    /* 当前可见的那张图（控制器绑定事件用） */
    get visibleImage() {
      return this.layers[this.activeIndex];
    }

    /**
     * 渲染一个状态。每次都切换图层，这样同一个 GIF 重入时动画也会从头播。
     * 素材按当前 facing 取：def.facing = { right, left }，缺失就用 def 本身。
     * @param {{name:string, src:string, loop:boolean, eyes:object}} def
     * @param {{fadeMs?:number}} [options] 覆盖淡入时长（待机转身用更短的 200ms）
     */
    render(def, options) {
      if (!def) return;

      const opts = options || {};
      this.currentDef = def;

      const target = def.facing
        ? Object.assign({}, def, def.facing[this.facing] || {})
        : def;

      this.currentState = def.name;
      this.bodyEl.dataset.state = def.name;

      // 朝左 = 同一张右向素材横向翻转（不再有独立的 *_left 文件），
      // scaleX(-1) 绕中心翻转，图片占位框不变，脚底锚点不受影响
      const mirrored = Boolean(target.mirrored);

      // 只有背对（cold）才显示生气图标和抱胸；转回正面立刻一起隐藏。
      // enterDoor 的背面姿态不带这两个情绪元素（沿用历史约定）。
      if (this.angerBadge) {
        this.angerBadge.classList.toggle('is-on', def.name === 'cold');
      }
      if (this.armsCrossedEl) {
        this.armsCrossedEl.classList.toggle('is-on', def.name === 'cold');
      }

      const activeLayer = this.layers[this.activeIndex];
      const sameMirror = (activeLayer.dataset.mirrored === '1') === mirrored;
      if (this.currentSrc === target.src && activeLayer.dataset.src === target.src && sameMirror) {
        return;
      }

      // 切状态的淡入时长由 manifest 决定（例如 cold 转身用 220ms，避免硬切）；
      // 调用方可以临时覆盖（待机自发转身用 200ms，比整段状态切换更轻）
      const fadeMs =
        typeof opts.fadeMs === 'number'
          ? opts.fadeMs
          : typeof target.transitionMs === 'number'
            ? target.transitionMs
            : 140;
      this.slotEl.style.setProperty('--fade-ms', fadeMs + 'ms');

      const nextIndex = this.activeIndex ^ 1;
      const next = this.layers[nextIndex];
      const prev = this.layers[this.activeIndex];

      this.currentSrc = target.src;
      next.dataset.src = target.src;
      next.dataset.mirrored = mirrored ? '1' : '';
      next.classList.toggle('is-mirrored', mirrored);
      next.classList.add('is-fading');
      next.src = target.src;

      let swapped = false;
      const swap = () => {
        if (swapped) return;
        swapped = true;
        next.classList.remove('is-fading');
        prev.classList.add('is-fading');
        this.activeIndex = nextIndex;
      };

      if (next.complete && next.naturalWidth > 0) {
        swap();
      } else {
        next.addEventListener('load', swap, { once: true });
        next.addEventListener('error', swap, { once: true });
      }
    }

    /* ---- 朝向（纯取素材，不影响状态机） ---- */

    /**
     * 切换朝向并重渲当前状态。
     * @param {'right'|'left'} next
     * @param {{fadeMs?:number}} [options] 交叉淡入时长（默认沿用当前状态的 transitionMs）
     * @returns {'right'|'left'} 实际生效的朝向
     */
    setFacing(next, options) {
      const value = next === 'left' ? 'left' : 'right';
      const opts = options || {};
      if (this.facing === value && !opts.force) return value;

      this.facing = value;
      // 同一张图（没有 _left 变体）时 render 会自动跳过早退，不会闪
      if (this.currentDef) this.render(this.currentDef, { fadeMs: opts.fadeMs });
      return value;
    }

    getFacing() {
      return this.facing;
    }

    /* ---- 假转身：转到 90° 换图，再转回来 ---- */

    /** 正在翻转（这期间不要从外部改朝向，否则会在半侧面换图） */
    isTurning() {
      return Boolean(this.turning);
    }

    /** 目标素材先解码好，保证 90° 那一瞬间换图是即时的，不会露正面 */
    ensureImage(src) {
      return new Promise((resolve) => {
        if (!src || typeof Image !== 'function') {
          resolve();
          return;
        }
        const image = new Image();
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        image.onload = finish;
        image.onerror = finish;
        image.src = src;
        // 命中缓存时不会再有 load 事件
        if (image.complete && image.naturalWidth > 0) finish();
      });
    }

    /**
     * 两段式翻转：0 → 90°（侧面，看不见）→ 回调换图 → -90° → 0。
     * 全程只动 transform，不碰状态机。
     * @param {number} halfMs 单段时长
     * @param {() => void} applyMid 侧面时的换图动作
     * @returns {Promise<boolean>}
     */
    runTurn(halfMs, applyMid) {
      const slot = this.slotEl;
      if (!slot) return Promise.resolve(false);

      const half = Math.max(40, Math.round(halfMs));
      this.cancelTurn();
      this.turning = true;
      slot.style.setProperty('--turn-half', half + 'ms');

      // 先让基础样式生效，动画才会从 0° 开始
      void slot.offsetWidth;
      slot.classList.add('is-turning');

      return new Promise((resolve) => {
        this.turnTimer = window.setTimeout(() => {
          // 侧面：元素宽度为 0，这一下换图看不见
          try {
            applyMid();
          } catch (error) {
            console.error('[stage] 转身换图失败：', error);
          }

          slot.classList.remove('is-turning');
          void slot.offsetWidth;
          slot.classList.add('is-turning-in');

          this.turnTimer = window.setTimeout(() => {
            slot.classList.remove('is-turning-in');
            this.turnTimer = 0;
            this.turning = false;
            resolve(true);
          }, half + 24);
        }, half);
      });
    }

    /** 收拾掉残留的翻转状态（被别的动画打断时用） */
    cancelTurn() {
      if (this.turnTimer) {
        window.clearTimeout(this.turnTimer);
        this.turnTimer = 0;
      }
      this.turning = false;
      if (this.slotEl) this.slotEl.classList.remove('is-turning', 'is-turning-in');
    }

    /**
     * 转个身：换成另一边脸的素材。
     * @param {'right'|'left'} nextFacing
     * @param {{duration?:number}} [options] 全程时长，默认 360ms
     * @returns {Promise<'right'|'left'>}
     */
    turnTo(nextFacing, options) {
      const opts = options || {};
      const target = nextFacing === 'left' ? 'left' : 'right';
      if (this.facing === target) return Promise.resolve(target);

      const duration = typeof opts.duration === 'number' ? opts.duration : 360;
      const def = this.currentDef;
      const variant = def && def.facing ? def.facing[target] : null;
      const src = (variant && variant.src) || (def && def.src) || '';

      return this.ensureImage(src)
        .then(() => this.runTurn(duration / 2, () => this.setFacing(target, { fadeMs: 0 })))
        .then(() => target);
    }

    /**
     * 转成一次性姿态（目前只有 'back'）：侧面时渲染 enterDoor 的背面图。
     * 不走 cold —— cold 会带生气图标。
     * @param {'back'} pose
     * @param {{duration?:number}} [options]
     * @returns {Promise<boolean>}
     */
    turnToPose(pose, options) {
      if (pose !== 'back') return Promise.resolve(false);

      const opts = options || {};
      const duration = typeof opts.duration === 'number' ? opts.duration : 360;
      const def =
        this.manifest && typeof this.manifest.get === 'function'
          ? this.manifest.get('enterDoor')
          : null;

      if (!def) return Promise.resolve(false);

      return this.ensureImage(def.src).then(() =>
        this.runTurn(duration / 2, () => this.render(def, { fadeMs: 0 })),
      );
    }

    /* ---- 素材本身的不透明包围盒（只给 3D→2D 对位用） ---- */

    /**
     * 量某个素材「首帧」的不透明包围盒（素材原始像素坐标）。
     * 用一张独立的 Image 重新取首帧：直接量正在播的 GIF 会拿到当前帧，
     * 每帧轮廓都不一样，对位就会抖。
     * @param {string} src 素材地址
     * @param {boolean} mirrored 是否横向翻转（朝左 = 同一张右向素材镜像）
     * @returns {Promise<{left:number,top:number,right:number,bottom:number,naturalWidth:number,naturalHeight:number}|null>}
     */
    measureSourceBox(src, mirrored) {
      const key = src + (mirrored ? '|m' : '|n');
      this.boxCache = this.boxCache || new Map();
      if (this.boxCache.has(key)) return Promise.resolve(this.boxCache.get(key));

      return new Promise((resolve) => {
        const image = new Image();
        let settled = false;
        const finish = (value) => {
          if (settled) return;
          settled = true;
          if (value) this.boxCache.set(key, value);
          resolve(value || null);
        };
        image.onload = () => {
          const w = image.naturalWidth;
          const h = image.naturalHeight;
          if (!w || !h) return finish(null);
          const ctx = this.acquireHitContext(w, h);
          if (!ctx) return finish(null);
          try {
            ctx.save();
            ctx.clearRect(0, 0, w, h);
            if (mirrored) {
              ctx.translate(w, 0);
              ctx.scale(-1, 1);
            }
            ctx.drawImage(image, 0, 0, w, h);
            ctx.restore();
            const data = ctx.getImageData(0, 0, w, h).data;
            let minX = w;
            let maxX = -1;
            let minY = h;
            let maxY = -1;
            for (let y = 0; y < h; y += 1) {
              const row = y * w * 4;
              for (let x = 0; x < w; x += 1) {
                if (data[row + x * 4 + 3] >= HIT_ALPHA_MIN) {
                  if (x < minX) minX = x;
                  if (x > maxX) maxX = x;
                  if (y < minY) minY = y;
                  if (y > maxY) maxY = y;
                }
              }
            }
            if (maxX < 0) return finish(null);
            finish({
              left: minX,
              top: minY,
              right: maxX + 1,
              bottom: maxY + 1,
              naturalWidth: w,
              naturalHeight: h,
            });
          } catch (error) {
            // 读不到像素（被污染 / 环境不支持）：交给调用方回退旧的锚点算法，
            // 但不要顺手关掉命中测试 —— 那是另一件事
            if (!this.boxProbeWarned) {
              this.boxProbeWarned = true;
              console.warn('[stage] 身体包围盒量不出来，回退锚点对位：', error && error.message);
            }
            finish(null);
          }
        };
        image.onerror = () => finish(null);
        image.src = src;
        if (image.complete && image.naturalWidth > 0) image.onload();
      });
    }

    /* ---- 像素级命中测试 ---- */

    /** 复用一块离屏 canvas，尺寸跟着素材走（PNG 640、GIF 320） */
    acquireHitContext(width, height) {
      if (this.hitProbeFailed) return null;

      if (!this.hitCanvas) {
        this.hitCanvas = document.createElement('canvas');
        this.hitCtx = null;
      }
      if (this.hitCanvas.width !== width || this.hitCanvas.height !== height) {
        this.hitCanvas.width = width;
        this.hitCanvas.height = height;
        this.hitCtx = null;
      }
      if (!this.hitCtx) {
        this.hitCtx = this.hitCanvas.getContext('2d', { willReadFrequently: true });
      }
      return this.hitCtx;
    }

    /** canvas 读不了像素（被 taint、或环境不支持）时只警告一次，之后一律放行 */
    disableHitProbe(error) {
      if (this.hitProbeFailed) return;
      this.hitProbeFailed = true;
      console.warn(
        '[stage] 像素命中测试不可用（canvas 被污染？），透明区域也会响应该交互：',
        error && error.message,
      );
    }

    /**
     * 判断客户端坐标是否落在「当前可见那张图」的不透明像素上。
     * 透明的交叉淡入层不参与判定。
     * @param {number} clientX
     * @param {number} clientY
     * @returns {boolean} true = 命中身体（可以点击/拖拽/右键）
     */
    hitTest(clientX, clientY) {
      const img = this.visibleImage;
      if (!img) return false;

      const naturalW = img.naturalWidth;
      const naturalH = img.naturalHeight;
      // 还没解码完：先放行，避免刚启动那一下点不动
      if (!naturalW || !naturalH) return true;

      const rect = img.getBoundingClientRect();
      if (!rect.width || !rect.height) return false;

      // 先做矩形判断：落在图片框外的一定是透明区，省掉一次读像素
      if (clientX < rect.left || clientX >= rect.right || clientY < rect.top || clientY >= rect.bottom) {
        return false;
      }

      const nx = (clientX - rect.left) / rect.width;
      const ny = (clientY - rect.top) / rect.height;
      // 镜像显示时，图片的左右被翻转，取样坐标也要跟着翻
      const sampleX = img.classList.contains('is-mirrored') ? 1 - nx : nx;
      const px = Math.min(naturalW - 1, Math.max(0, Math.floor(sampleX * naturalW)));
      const py = Math.min(naturalH - 1, Math.max(0, Math.floor(ny * naturalH)));

      const ctx = this.acquireHitContext(naturalW, naturalH);
      if (!ctx) return true;

      try {
        ctx.clearRect(0, 0, naturalW, naturalH);
        // GIF 画进去的就是当前帧
        ctx.drawImage(img, 0, 0);
        const alpha = ctx.getImageData(px, py, 1, 1).data[3];
        return alpha >= HIT_ALPHA_MIN;
      } catch (error) {
        this.disableHitProbe(error);
        return true;
      }
    }

    /* ---- 拖拽相关（纯视觉） ---- */

    setGrabbed(grabbed, rotationDeg) {
      this.slotEl.classList.toggle('is-grabbed', Boolean(grabbed));
      if (typeof rotationDeg === 'number') {
        this.slotEl.style.setProperty('--grab-rot', rotationDeg.toFixed(2) + 'deg');
      }
    }

    playDrop() {
      this.slotEl.classList.remove('is-grabbed');
      this.bodyEl.classList.remove('is-dropping');
      // 强制回流，保证重复触发时动画能重播
      void this.bodyEl.offsetWidth;
      this.bodyEl.classList.add('is-dropping');
      window.setTimeout(() => {
        this.bodyEl.classList.remove('is-dropping');
        this.slotEl.style.removeProperty('--grab-rot');
      }, 320);
    }

    /* ---- 气泡锚点 ---- */

    getAnchorPoint() {
      const rect = this.slotEl.getBoundingClientRect();
      const { width, height } = this.manifest.canvas;
      const anchor = this.manifest.anchor;
      const ax = anchor.x <= 1 ? anchor.x : anchor.x / width;
      const ay = anchor.y <= 1 ? anchor.y : anchor.y / height;
      return {
        x: rect.left + rect.width * ax,
        y: rect.top + rect.height * ay,
        slotRect: rect,
      };
    }
  }

  LKS.PetStage = PetStage;
})(window);
