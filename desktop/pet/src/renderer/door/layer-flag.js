/* layer-flag —— 标记本页面渲染门的哪一层
 * door.html（门框/门板层）不带 data-layer → 'frame'；
 * door-scene.html（门后暖色房间层）带 data-layer="scene" → 'scene'。
 * door3d.js 读取 window.__DOOR_LAYER__ 决定画什么。
 */
(function () {
  'use strict';
  var el = document.currentScript;
  var layer = el && el.getAttribute('data-layer') === 'scene' ? 'scene' : 'frame';
  window.__DOOR_LAYER__ = layer;
})();
