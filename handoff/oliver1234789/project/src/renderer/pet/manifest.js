/* 素材清单加载器
 * 唯一数据源：assets/pet/manifest.json（业务代码里不出现任何素材路径）。
 * 职责：
 *   1. 读 manifest
 *   2. 探测每个候选素材是否真的存在
 *   3. 为每个 state 选第一条可用的候选（缺素材时自动降级，不崩）
 */
(function (global) {
  'use strict';

  const LKS = (global.LKS = global.LKS || {});

  const PROBE_TIMEOUT_MS = 6000;

  function xhrText(url) {
    return new Promise((resolve, reject) => {
      try {
        const xhr = new XMLHttpRequest();
        xhr.open('GET', url, true);
        xhr.overrideMimeType('application/json');
        xhr.onload = () => {
          // file:// 下 status 常常是 0，只要有内容就算成功
          if (xhr.status === 0 || (xhr.status >= 200 && xhr.status < 300)) {
            resolve(xhr.responseText);
          } else {
            reject(new Error('HTTP ' + xhr.status));
          }
        };
        xhr.onerror = () => reject(new Error('XHR failed'));
        xhr.send();
      } catch (error) {
        reject(error);
      }
    });
  }

  async function readJson(url) {
    let lastError = null;

    if (typeof fetch === 'function') {
      try {
        const response = await fetch(url, { cache: 'no-cache' });
        if (response.ok) return await response.json();
        lastError = new Error('fetch HTTP ' + response.status);
      } catch (error) {
        lastError = error;
      }
    }

    try {
      const text = await xhrText(url);
      return JSON.parse(text);
    } catch (error) {
      lastError = error || lastError;
    }

    throw new Error(
      '素材清单读取失败：' + url + (lastError ? '（' + lastError.message + '）' : ''),
    );
  }

  function probeImage(url) {
    return new Promise((resolve) => {
      const image = new Image();
      let settled = false;

      const finish = (ok) => {
        if (settled) return;
        settled = true;
        image.onload = null;
        image.onerror = null;
        resolve(ok);
      };

      const timer = setTimeout(() => finish(false), PROBE_TIMEOUT_MS);
      image.onload = () => {
        clearTimeout(timer);
        // 有些环境解码失败也会触发 onload，用 naturalWidth 再确认一次
        finish(image.naturalWidth > 0);
      };
      image.onerror = () => {
        clearTimeout(timer);
        finish(false);
      };
      image.src = url;
    });
  }

  function absolute(src, base) {
    try {
      return new URL(src, base).href;
    } catch (error) {
      return src;
    }
  }

  /**
   * 按朝向往候选链里取第一条存在的素材。
   *
   * 朝左不再读 *_left 素材：一律取右向原图，由渲染层 CSS `scaleX(-1)` 镜像。
   * 这样左右两边的清晰度、帧率、颜色完全一致（同一份文件），也不需要重新编码 GIF。
   * 候选上没写 left 的状态（例如只有背面图的 cold）属于「无方向」素材，两个方向都不镜像。
   */
  function resolveChain(chain, facing, availability, base) {
    for (let i = 0; i < chain.length; i += 1) {
      const item = chain[i];
      if (!item || !item.src) continue;

      const src = item.src;
      if (!availability[src]) continue;

      return {
        src: absolute(src, base),
        assetName: src,
        type: item.type || 'png',
        loop: item.loop !== false,
        // 眼睛层归属「实际用上的那张素材」：自带眼睛的 GIF/PNG 不叠，
        // 只有没画眼睛的占位 SVG 才叠，避免出现双层眼睛
        eyes: item.eyes || { overlay: false },
        // 朝左 = 右向原图横向翻转（manifest 里声明了 left 的才是有方向的素材）
        mirrored: facing === 'left' && Boolean(item.left),
      };
    }
    return null;
  }

  async function load(manifestUrl) {
    const url = absolute(manifestUrl, global.location.href);
    const base = new URL('.', url).href;

    // 首选：manifest.json 预编译成的 manifest.data.js（file:// 下唯一可靠的读法）
    // 兜底：真正的 fetch / XHR（将来若改成 http 或自定义协议仍然可用）
    const embedded = global.__PET_MANIFEST__;
    let raw;

    if (embedded && typeof embedded === 'object' && embedded.states) {
      raw = embedded;
    } else {
      console.warn('[manifest] 没找到 manifest.data.js，尝试直接读取 JSON');
      raw = await readJson(url);
    }

    if (!raw || typeof raw.states !== 'object' || !raw.states) {
      throw new Error('manifest 结构不合法：缺少 states');
    }

    const names = Object.keys(raw.states);
    const candidates = new Set();
    names.forEach((name) => {
      const def = raw.states[name] || {};
      (def.candidates || []).forEach((item) => {
        if (!item) return;
        if (item.src) candidates.add(item.src);
        // 注意：item.left 里的 *_left 素材已经废弃（改用镜像右向），不再探测
      });
    });

    const availability = {};
    await Promise.all(
      Array.from(candidates).map(async (src) => {
        availability[src] = await probeImage(absolute(src, base));
      }),
    );

    const states = {};
    const missing = [];
    const degraded = [];

    names.forEach((name) => {
      const def = raw.states[name] || {};
      const chain = Array.isArray(def.candidates) ? def.candidates : [];
      const right = resolveChain(chain, 'right', availability, base);

      if (!right) {
        missing.push({ state: name, tried: chain.map((item) => item.src) });
        states[name] = null;
        return;
      }

      const missingInChain = chain
        .filter((item) => item && item.src && !availability[item.src])
        .map((item) => item.src);

      if (missingInChain.length) {
        degraded.push({ state: name, used: right.assetName, skipped: missingInChain });
      }

      // 朝左用同一张右向素材 + mirrored 标记（渲染层做 scaleX(-1)）
      const left = resolveChain(chain, 'left', availability, base) || right;

      states[name] = {
        name,
        label: def.label || name,
        // 顶层字段保持「朝右」的结果：外部不传 facing 时行为与以前完全一致
        ...right,
        // 切到这个状态时图片淡入的时长，缺省 140ms
        transitionMs: typeof def.transitionMs === 'number' ? def.transitionMs : 140,
        // 一次性动作的自然时长；缺省时由状态机兜底
        durationMs: typeof def.durationMs === 'number' ? def.durationMs : undefined,
        // 左右两套素材，渲染层按当前 facing 取
        facing: { right, left },
      };
    });

    const defaultState = raw.defaultState && states[raw.defaultState] ? raw.defaultState : names.find((name) => states[name]) || null;

    if (!defaultState) {
      throw new Error('manifest 里没有任何可用素材');
    }

    // 彻底缺素材的状态，统一降级到 defaultState，保证任何状态都能渲染
    names.forEach((name) => {
      if (!states[name]) states[name] = states[defaultState];
    });

    const api = {
      raw,
      base,
      canvas: raw.canvas || { width: 320, height: 320 },
      // display 只是 CSS 显示尺寸，素材本身的 canvas 不变
      display: raw.display || raw.canvas || { width: 320, height: 320 },
      anchor: raw.anchor || { x: 0.5, y: 1 },
      window: raw.window || { width: 360, height: 460 },
      defaultState,
      names,
      states,
      missing,
      degraded,
      has(name) {
        return Boolean(name && this.states[name]);
      },
      /**
       * 取状态定义。
       * @param {string} name
       * @param {'right'|'left'} [facing] 不传时返回朝右（与旧行为一致）
       */
      get(name, facing) {
        const def = (name && this.states[name]) || this.states[this.defaultState];
        if (!def || !facing || !def.facing) return def;
        const variant = def.facing[facing];
        return variant ? Object.assign({}, def, variant) : def;
      },
    };

    if (missing.length) {
      console.warn('[manifest] 以下状态没有任何可用素材：', missing.map((item) => item.state).join(', '));
    }
    if (degraded.length) {
      degraded.forEach((item) => {
        console.info('[manifest] 状态 ' + item.state + ' 缺 ' + item.skipped.join('/') + '，已降级为 ' + item.used);
      });
    }

    return api;
  }

  LKS.manifestLoader = { load, readJson, probeImage };
})(window);
