/* facing —— 朝向的纯几何判断（不依赖 electron，方便单测）
 *
 * 约定：朝向指「角色脸朝哪边」。
 *   - 窗口在主屏左半边 → 'right'（脸朝右，看着屏幕中间）
 *   - 窗口在主屏右半边 → 'left'
 *   - 走向某个目标：目标在右 → 'right'，在左 → 'left'
 *
 * 多屏暂不处理：一律以主屏 workArea 的中线为分界。
 */
'use strict';

/**
 * 按窗口位置判断静止时的朝向。
 * @param {{x:number,y:number,width:number,height:number}} bounds 宠物窗口的屏幕坐标
 * @param {{x:number,y:number,width:number,height:number}} workArea 主屏可用区域
 * @returns {'right'|'left'}
 */
function facingForBounds(bounds, workArea) {
  if (!bounds || !workArea) return 'right';

  const centerX = bounds.x + bounds.width / 2;
  const middle = workArea.x + workArea.width / 2;

  return centerX < middle ? 'right' : 'left';
}

/**
 * 带滞回的朝向判定（3D 拖拽落点用）：**复用 facingForBounds 的左右规则**，
 * 但在中线 ±hystPx 带内保持当前朝向，避免「中心附近来回拖」时朝向反复翻。
 *
 * 传入的 bounds 应是「角色可见包围盒」而不是整个窗口 —— 判定按角色中心，
 * 不按窗口 bounds。workArea 用角色所在 display 的 workArea（多屏各自算）。
 *
 * @param {{x:number,y:number,width:number,height:number}} bounds 角色可见框
 * @param {{x:number,y:number,width:number,height:number}} workArea 所在 display 的可用区
 * @param {'right'|'left'|null} current 当前朝向；null/首次直接取无滞回结果
 * @param {number} hystPx 滞回半宽（默认 40，即中心 ±40px）
 * @returns {'right'|'left'}
 */
function facingForBoundsHyst(bounds, workArea, current, hystPx) {
  const raw = facingForBounds(bounds, workArea);
  const h = Number(hystPx) || 0;
  const hasCurrent = current === 'left' || current === 'right';
  if (h <= 0 || !hasCurrent || !bounds || !workArea || raw === current) return raw;

  // raw 想翻转：只有角色中心真的越过「中线 + 滞回半宽」才允许翻过去
  const centerX = bounds.x + (Number(bounds.width) || 0) / 2;
  const middle = workArea.x + workArea.width / 2;
  if (raw === 'left') return centerX > middle + h ? 'left' : current;
  return centerX < middle - h ? 'right' : current;
}

/**
 * 从 from 走向 to 时该朝哪边。
 * @returns {'right'|'left'|null} 原地不动时返回 null（保持当前朝向）
 */
function facingToWalk(from, to) {
  if (!from || !to) return null;

  const fromX = Number(from.x);
  const toX = Number(to.x);
  if (!Number.isFinite(fromX) || !Number.isFinite(toX)) return null;

  if (toX > fromX) return 'right';
  if (toX < fromX) return 'left';
  return null;
}

/** 'left' / 'right' 之外的一律当 'right' */
function normalizeFacing(value) {
  return value === 'left' ? 'left' : 'right';
}

function oppositeFacing(value) {
  return normalizeFacing(value) === 'left' ? 'right' : 'left';
}

module.exports = {
  facingForBounds,
  facingForBoundsHyst,
  facingToWalk,
  normalizeFacing,
  oppositeFacing,
};
