/* petGeometry —— 宠物「可见区域」与窗口坐标的换算
 *
 * 窗口是 300×400，但角色只占中间一段：上方是给气泡留的空区，下方 24px 是脚底留白。
 * 所以判定「在不在屏幕上」不该看整个窗口，而要看角色本身：
 *
 *   窗口 (300×400)                屏幕
 *   ┌──────────────┐  y+0
 *   │              │
 *   │   （气泡区）  │
 *   ├──────────────┤  y+156  ← 角色顶边 PET_TOP
 *   │              │
 *   │   角色 220   │
 *   │              │
 *   ├──────────────┤  y+376  ← 角色脚底 PET_BOTTOM
 *   │  24px 留白    │
 *   └──────────────┘  y+400
 *
 * 于是允许窗口部分出屏：
 *   y 最小 = workArea.top - PET_TOP        （角色头顶贴屏幕上边）
 *   y 最大 = workArea.bottom - PET_BOTTOM  （角色脚底贴屏幕下边，窗口底部 24px 出屏）
 *
 * 水平方向维持原样：整个窗口都要在屏幕内。
 * 多屏不处理，一律按主屏 workArea。
 *
 * ⚠ PET_TOP / PET_BOTTOM 必须和 pet.css 对齐：
 *   window.height 400 / --pet-h 220 / --stage-pad-bottom 24
 *   → 376 = 400 - 24，156 = 376 - 220
 */
'use strict';

let PET_TOP = 156;
let PET_BOTTOM = 376;
let PET_HEIGHT = PET_BOTTOM - PET_TOP;

/** 角色可见区域（屏幕坐标） */
function petRect(bounds) {
  if (!bounds) return null;
  return {
    x: bounds.x,
    y: bounds.y + PET_TOP,
    width: bounds.width,
    height: PET_HEIGHT,
  };
}

/**
 * 把窗口左上角夹到「角色可见区域不超出 workArea」的范围。
 * @param {{x:number,y:number,width:number,height:number}} bounds
 * @param {{x:number,y:number,width:number,height:number}} workArea
 * @returns {{x:number,y:number}} 合法窗口坐标（整数）
 */
function clampToWorkArea(bounds, workArea) {
  if (!bounds || !workArea) return { x: bounds ? bounds.x : 0, y: bounds ? bounds.y : 0 };

  const minX = workArea.x;
  const maxX = workArea.x + Math.max(0, workArea.width - bounds.width);

  // 上下按角色算：窗口可以露出屏幕
  const minY = workArea.y - PET_TOP;
  const maxY = workArea.y + workArea.height - PET_BOTTOM;

  const x = Math.min(Math.max(Math.round(bounds.x), minX), maxX);
  const y =
    maxY < minY
      ? minY // 屏幕比角色还矮（异常环境）：至少别把头顶切掉
      : Math.min(Math.max(Math.round(bounds.y), minY), maxY);

  return { x, y };
}

/**
 * 角色是否（至少有一部分）落在 workArea 里。
 * 用来判断「存档的位置还要不要恢复」。
 */
function overlapsWorkArea(bounds, workArea) {
  if (!bounds || !workArea) return false;
  const rect = petRect(bounds);
  return (
    rect.x + rect.width > workArea.x &&
    rect.x < workArea.x + workArea.width &&
    rect.y + rect.height > workArea.y &&
    rect.y < workArea.y + workArea.height
  );
}

/* ---------------- 3D 角色窗口（420×420）的可见框与拖拽 clamp ----------------
 *
 * 3D 窗口是 420×420 的透明窗，角色只占中间一块。按需求规格：
 *
 *   窗口 420
 *   ┌───────────────────────────┐ y+0
 *   │        顶部留白 210       │
 *   │  ┌───────────────────┐   │ y+210 ← 角色头顶 PET3D_TOP
 *   │  │  左右留白 120      │   │
 *   │  │   角色可见 180×180 │   │
 *   │  └───────────────────┘   │ y+390 ← 角色脚底 PET3D_BOTTOM
 *   │        脚底距底 30       │
 *   └───────────────────────────┘ y+420
 *
 * 拖拽 clamp 的目标是「角色真实身体盒完全落在 workArea 内」，而不是整窗：
 *   左右 —— 改用 measureBody() 量到的「当前朝向」身体盒（窗口内 DIP），不再写死 180：
 *     minX = workArea.x - bodyBox.left
 *     maxX = workArea.x + workArea.width - bodyBox.right
 *     没有测量结果时回退固定 PET3D_LEFT / PET3D_RIGHT 兜底。
 *   上下 —— 始终不动，仍按固定角色可见高 180：
 *     minY = workArea.y - 210          （窗口顶可出屏 210，角色头顶贴屏幕上边）
 *     maxY = workArea.y + height - 390 （窗口底可出屏 30，角色脚底贴屏幕下边）
 * PET3D_LEFT / PET3D_RIGHT / PET3D_VISIBLE_W 仍保留给「朝向判定」pet3dRect 与兜底，
 * 不参与 clamp。窗口可部分出屏，但角色不被裁切、不会整只跑出工作区。
 */
let PET3D_SIZE = 420;
let PET3D_TOP = 210;
let PET3D_BOTTOM = 390;
let PET3D_LEFT = 120;
let PET3D_RIGHT = 300;
let PET3D_VISIBLE_W = PET3D_RIGHT - PET3D_LEFT; // 180
let PET3D_VISIBLE_H = PET3D_BOTTOM - PET3D_TOP; // 180

/** 2D 舞台：窗口 / 角色 / 脚底留白全部按同一系数缩放，100% 时逐一等于原值。 */
function setPet2dGeometryScale(s) {
  PET_TOP = Math.round(156 * s);
  PET_BOTTOM = Math.round(376 * s);
  PET_HEIGHT = PET_BOTTOM - PET_TOP;
}
/** 3D 可见框 / 拖拽 clamp 兜底：随桌宠大小同步，100% 时逐一等于原值。 */
function setPet3dGeometryScale(s) {
  PET3D_SIZE = Math.round(420 * s);
  PET3D_TOP = Math.round(210 * s);
  PET3D_BOTTOM = Math.round(390 * s);
  PET3D_LEFT = Math.round(120 * s);
  PET3D_RIGHT = Math.round(300 * s);
  PET3D_VISIBLE_W = PET3D_RIGHT - PET3D_LEFT;
  PET3D_VISIBLE_H = PET3D_BOTTOM - PET3D_TOP;
}

/** 3D 角色可见包围盒（屏幕 DIP）—— 朝向判定 / clamp 都按这个，不按窗口 bounds */
function pet3dRect(bounds) {
  if (!bounds) return null;
  return {
    x: bounds.x + PET3D_LEFT,
    y: bounds.y + PET3D_TOP,
    width: PET3D_VISIBLE_W,
    height: PET3D_VISIBLE_H,
  };
}

/** 3D 角色中心 X（屏幕 DIP）：来自可见框中心，不是窗口左上角 + width/2 的口径 */
function pet3dCenterX(bounds) {
  const rect = pet3dRect(bounds);
  return rect ? rect.x + rect.width / 2 : null;
}

/** 左右 clamp 用哪个内缩值：真实身体盒优先，量不到就回退固定值兜底 */
function clamp3dSideInsets(bodyBox) {
  const hasBox = Boolean(bodyBox) &&
    Number.isFinite(bodyBox.left) && Number.isFinite(bodyBox.right) &&
    bodyBox.left >= 0 && bodyBox.right > bodyBox.left && bodyBox.right <= PET3D_SIZE;
  return {
    left: hasBox ? bodyBox.left : PET3D_LEFT,
    right: hasBox ? bodyBox.right : PET3D_RIGHT,
    source: hasBox ? 'body' : 'fixed',
  };
}

/** 当前 workArea + 身体盒下的左右边界（供日志 / 验收核对，产品 clamp 也走它） */
function clamp3dXBounds(workArea, bodyBox) {
  if (!workArea) return null;
  const inset = clamp3dSideInsets(bodyBox);
  // 边界取整且方向保守：minX 向上、maxX 向下。身体盒内缩是小数（实测 151.4），
  // 这样即使 bodyRect 带小数也完全落在 workArea 内（不裁切）；同时 bounds.x 一定是
  // 整数，setBounds 不会因小数坐标在 DPI 缩放下把窗口宽度舍成 421。
  return {
    minX: Math.ceil(workArea.x - inset.left),
    maxX: Math.floor(workArea.x + workArea.width - inset.right),
    bodyLeft: inset.left,
    bodyRight: inset.right,
    source: inset.source,
  };
}

/**
 * 把 3D 窗口左上角夹到「角色完全落在 workArea 内」的范围。
 * 左右按「当前朝向的真实身体盒」（bodyBox.left / bodyBox.right），量不到才用固定值兜底；
 * 上下始终用 PET3D_TOP / PET3D_BOTTOM，与 bodyBox 无关 —— 上下边界一字未改。
 * 与 2D 的 clampToWorkArea 相互独立，2D 行为一字不改。
 * @param {{x:number,y:number,width:number,height:number}} bounds
 * @param {{x:number,y:number,width:number,height:number}} workArea
 * @param {{left:number,right:number}|null} [bodyBox] measureBody() 量到的当前朝向身体盒
 * @returns {{x:number,y:number}} 合法窗口坐标（整数）
 */
function clamp3dToWorkArea(bounds, workArea, bodyBox) {
  if (!bounds || !workArea) return { x: bounds ? bounds.x : 0, y: bounds ? bounds.y : 0 };

  const xb = clamp3dXBounds(workArea, bodyBox);
  const minX = xb.minX;
  const maxX = xb.maxX;
  const minY = workArea.y - PET3D_TOP;
  const maxY = workArea.y + workArea.height - PET3D_BOTTOM;

  const x =
    maxX < minX
      ? minX // workArea 比角色还窄（异常环境）：至少别让角色整只跑出去
      : Math.min(Math.max(Math.round(bounds.x), minX), maxX);
  const y =
    maxY < minY
      ? minY
      : Math.min(Math.max(Math.round(bounds.y), minY), maxY);

  return { x, y };
}

/** 真实身体盒换算到屏幕坐标（日志 / 验收用）；朝向判定仍用固定 pet3dRect，不受影响 */
function pet3dBodyRect(bounds, bodyBox) {
  if (!bounds || !bodyBox ||
    !Number.isFinite(bodyBox.left) || !Number.isFinite(bodyBox.right) ||
    !Number.isFinite(bodyBox.top) || !Number.isFinite(bodyBox.bottom)) return null;
  return {
    x: bounds.x + bodyBox.left,
    y: bounds.y + bodyBox.top,
    width: bodyBox.right - bodyBox.left,
    height: bodyBox.bottom - bodyBox.top,
  };
}

module.exports = {
  PET_TOP,
  PET_BOTTOM,
  PET_HEIGHT,
  petRect,
  clampToWorkArea,
  overlapsWorkArea,
  PET3D_SIZE,
  PET3D_TOP,
  PET3D_BOTTOM,
  PET3D_LEFT,
  PET3D_RIGHT,
  PET3D_VISIBLE_W,
  PET3D_VISIBLE_H,
  pet3dRect,
  pet3dCenterX,
  pet3dBodyRect,
  clamp3dSideInsets,
  clamp3dXBounds,
  clamp3dToWorkArea,
  setPet2dGeometryScale,
  setPet3dGeometryScale,
};
