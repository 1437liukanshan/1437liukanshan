/* ui-scale.js —— 统一的桌宠缩放系数（100% = 1）
 * 每个窗口页面在 <head> 最先引入：读 ?scale= 写入根 --ui-scale，
 * 让 CSS 用 calc(px * var(--ui-scale)) 统一缩放聊天框/气泡/GIF/门底，
 * 并暴露 window.__LKS_UI_SCALE__ 供 JS 布局读取。
 * 只在 0.5–1.5 且属于四档之一时生效，否则回退 1（100% 与原打包版完全一致）。
 */
(function () {
  'use strict';
  var LEVELS = [0.5, 1, 1.25, 1.5];
  var s = 1;
  try {
    var raw = new URLSearchParams(location.search).get('scale');
    var v = Number(raw);
    if (Number.isFinite(v) && LEVELS.indexOf(v) >= 0) s = v;
  } catch (_) { /* file:// 下 URLSearchParams 一定可用，兜底保持 1 */ }
  try { document.documentElement.style.setProperty('--ui-scale', String(s)); } catch (_) {}
  window.__LKS_UI_SCALE__ = s;
})();
