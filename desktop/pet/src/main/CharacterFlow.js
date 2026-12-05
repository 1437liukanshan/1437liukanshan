/* CharacterFlow —— 3D 刘看山的入场(出场) / 退场编排
 *
 * 只做「窗口位移 + 朝向 + 开门关门时机 + 方向相关层级」，不碰模型、不碰门几何、不碰状态机。
 *
 * 坐标约定：
 *   - 全部用 Electron screen API 的 DIP 坐标（和 setBounds 同一套）
 *   - 角色脚底锚点 = 窗口水平中线 × 窗口底边上方 footInset(30) px
 *   - 门锚点 = DoorWindow.getAnchor() 的 { centerX, doorBottomY }
 *     （doorBottomY 也是「窗口底边上方 30px」，两边天然对齐）
 *
 * 窗口层级（方向相关，全部经唯一的 DoorStack 控制器）：
 *   门后场景（DoorSceneWindow）永远最底；刘看山（角色窗口）与门框/门板（DoorWindow）
 *   谁在上按方向切换一次：
 *     出场(enter)：开始 doorFrame 在 pet 上（角色从门后出来）→ 走出 26px 后
 *                  pet 切到 doorFrame 上（角色完整走出，门框只遮背景）；
 *     退场(exit)：开始 pet 在 doorFrame 上（角色在门外，门不挡角色）→ 到门槛前
 *                  doorFrame 切到 pet 上（进门由门板挡住角色），关门。
 *   scene 与 doorFrame 的 show/hide 由 DoorStack.showAll()/hideAll() 在同一 tick 成对完成，
 *   CharacterFlow 不再各自 show/hide 两个窗口。
 *
 * 位移策略：恒定速度直线（默认 180 px/s），每 16ms 更新一次窗口位置。
 * 不用缓动，避免「起步/收尾忽快忽慢」看起来像滑步。
 */
'use strict';

const { screen } = require('electron');
const DoorStack = require('./DoorStack');

const STEP_MS = 16;
/** 入场终点距工作区右下角的边距 */
const EDGE_MARGIN = 24;
/** 离开门口多远后关门 */
const DOOR_CLOSE_AFTER_PX = 120;
/**
 * 出场：角色从门槛往外走出这么远后，pet 切到 doorFrame 上面（只切一次）。
 * 与 2D 老流程的 DOOR_EXIT_PX=26 对齐：从门洞里「走出来」的那一瞬翻层。
 */
const PET_ABOVE_AFTER_PX = 26;
/**
 * 退场：距门口还剩这么远（到门槛前）时，doorFrame 切到 pet 上面（只切一次），
 * 之后角色进门 / 关门全程由门板实体遮住，不再动层级。
 */
const DOOR_ABOVE_BEFORE_PX = 40;
/**
 * 门槛顶面比门框底面高多少（px，实测）。
 *
 * 来源：scripts/threshold-probe.js（真实 app、只读测量）
 *   门窗口 screenY = 166
 *   门槛顶面在窗口内 y = 382.79 → 屏幕 Y = 548.79
 *   门框底面在窗口内 y = 390.00 → 屏幕 Y = 556.00（= 脚底锚点）
 *   穿模量 = 556.00 - 548.79 = 7.21px
 *
 * 角色脚底锚点原本对齐门框底面；门槛有厚度、顶面更高，所以跨门槛时必须
 * 抬 THRESHOLD_LIFT_PX，脚才落在门槛顶面上，不会踩进门槛里。
 */
const THRESHOLD_LIFT_PX = 7.21;
/** 抬升 / 回落随走位插值的过渡距离（屏幕位移 px）：不能瞬跳 */
const THRESHOLD_RAMP_PX = 24;
/** 入场时站在门槛 / 刚出门的角色缩放（离观众远一点），走出去再回到 1.0 */
const NEAR_DOOR_SCALE = 0.88;
/**
 * 退场站定后「背对镜头」的朝向（屏幕方向弧度，页面会再加 modelYawOffset 90°）。
 * atan2(-dy, dx) = atan2(1, 0) = 90°，最终 rotation.y = 180°：正面朝屏幕里、背对观众。
 */
const EXIT_FACE_AWAY_YAW = Math.PI / 2;
/** 到门口后原地转身的时长（不平移、不缩放） */
const EXIT_TURN_MS = 500;
const ENTER_DOOR_SCALE = 0.42;
const DOOR_ALIGN_MS = 360;
const DOOR_SHRINK_MS = 600;

/** 0..1 平滑过渡（smoothstep），门槛抬升 / 回落曲线用 */
function smoothstep01(x) {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class CharacterFlow {
  constructor(options) {
    const opts = options || {};

    this.petWindow = opts.petWindow;
    this.doorWindow = opts.doorWindow;
    /** 门后场景窗口（永远垫底；3D 流程专用，2D 路径不创建） */
    this.sceneWindow = opts.sceneWindow || null;
    /**
     * 三层窗口的唯一控制器。main.js 传入共享单例；flow-preview 等独立进程
     * 没传时自建一个，保证「显隐 + 层级」永远只走 DoorStack 这一条路。
     */
    this.doorStack = opts.doorStack || new DoorStack({
      petWindow: this.petWindow,
      doorWindow: this.doorWindow,
      sceneWindow: this.sceneWindow,
      log: opts.log || (() => {}),
    });
    this.size = opts.size || 420;
    this.footInset = typeof opts.footInset === 'number' ? opts.footInset : 30;
    this.speed = typeof opts.speed === 'number' ? opts.speed : 180;
    this.log = opts.log || (() => {});
    this.busy = false;

    /** 脚本动画期间锁住拖拽 / 点击；结束后恢复 */
    this.locked = false;
    /** 角色窗是否已经摆到该在的位置（hidden 窗口 capturePage 仍有内容，合成时要用这个判断） */
    this.petPlaced = false;
  }

  /* ---------------- 几何 ---------------- */

  isAlive() {
    return Boolean(this.petWindow && !this.petWindow.isDestroyed());
  }

  petBounds() {
    return this.petWindow.getBounds();
  }

  /** 角色脚底锚点（屏幕 DIP） */
  anchorOf(bounds) {
    const b = bounds || this.petBounds();
    return {
      x: b.x + b.width / 2,
      y: b.y + b.height - this.footInset,
    };
  }

  /** 由锚点反算窗口 bounds（保证脚底点在锚点上） */
  boundsForAnchor(anchor) {
    return {
      x: Math.round(anchor.x - this.size / 2),
      y: Math.round(anchor.y - (this.size - this.footInset)),
      width: this.size,
      height: this.size,
    };
  }

  doorBounds() {
    const win = this.doorWindow && this.doorWindow.win;
    if (win && !win.isDestroyed()) return win.getBounds();
    const point = this.doorWindow.centerBounds();
    return { x: point.x, y: point.y, width: this.doorWindow.size, height: this.doorWindow.size };
  }

  /** 多屏：以门所在 display 的 workArea 为准 */
  doorWorkArea() {
    return screen.getDisplayMatching(this.doorBounds()).workArea;
  }

  primaryWorkArea() {
    return screen.getPrimaryDisplay().workArea;
  }

  /** 入场固定终点：主屏工作区右下角 − 窗口尺寸 − 24px */
  arrivalBounds() {
    const area = this.primaryWorkArea();
    return {
      x: Math.round(area.x + area.width - this.size - EDGE_MARGIN),
      y: Math.round(area.y + area.height - this.size - EDGE_MARGIN),
      width: this.size,
      height: this.size,
    };
  }

  /** 退场终点：脚底落在门槛上、水平对齐门中线 */
  doorSpotBounds() {
    const anchor = this.doorWindow.getAnchor();
    return this.boundsForAnchor({ x: anchor.centerX, y: anchor.doorBottomY });
  }

  /** 只做简单 clamp：整窗留在门所在 display 的工作区内 */
  clampBounds(bounds) {
    const area = this.doorWorkArea();
    const maxX = area.x + Math.max(0, area.width - bounds.width);
    const maxY = area.y + Math.max(0, area.height - bounds.height);
    return {
      x: Math.min(Math.max(Math.round(bounds.x), area.x), maxX),
      y: Math.min(Math.max(Math.round(bounds.y), area.y), maxY),
      width: bounds.width,
      height: bounds.height,
    };
  }

  /* ---------------- 层级 / 显隐（全部委托 DoorStack） ---------------- */

  /** 当前动态层相对层级（只读，调试 / 验收用） */
  stackMode() {
    return this.doorStack.getMode();
  }

  /**
   * 关门时把角色「被门板挡住」的部分裁掉（旧流程遗留能力，当前退场只靠
   * 门板实体遮挡，回调保持为空；接口保留给将来可能的细粒度裁剪）。
   * @param {number} doorLocalX 门板自由边在门窗口内的 CSS px
   */
  clipPetByDoorEdge(doorLocalX) {
    if (!this.isAlive()) return;
    const door = this.doorBounds();
    const pet = this.petBounds();
    const localX = door.x + doorLocalX - pet.x;
    this.send({ type: 'clip', x: Math.round(localX) });
  }

  lock() {
    if (!this.isAlive() || this.locked) return;
    this.locked = true;
    // 脚本走位期间不接收点击/拖拽，避免和位移抢坐标
    this.petWindow.setIgnoreMouseEvents(true, { forward: true });
  }

  unlock() {
    if (!this.isAlive() || !this.locked) return;
    this.locked = false;
    // 不在这里改鼠标策略：lock() 设的「窗口穿透」保持原样，
    // 3D 桌面待机由主进程的逐像素命中接管，别把它覆盖成整个矩形吃鼠标。
  }

  send(payload) {
    if (!this.isAlive()) return;
    try {
      this.petWindow.webContents.send('pet3d:command', payload);
    } catch (error) {
      console.error('[flow] 指令发送失败：', error);
    }
  }

  /* ---------------- 走位 ---------------- */

  /**
   * 恒定速度直线走到目标 bounds。
   * @returns {Promise<{distance:number, durationMs:number, yawDeg:number}>}
   */
  walkToBounds(target, options) {
    const opts = options || {};
    const speed = typeof opts.speed === 'number' ? opts.speed : this.speed;

    return new Promise((resolve) => {
      if (!this.isAlive()) {
        resolve({ distance: 0, durationMs: 0, yawDeg: 0 });
        return;
      }

      // 门槛抬升：liftFrom = 起点已含的抬升；liftAt(t, traveled, remaining) = 该帧抬升量。
      // from 是当前实际位置（可能已经抬起），target 传「未抬升」的 bounds，
      // 于是基准路径是 from.y + liftFrom → target.y，每帧再减掉该帧抬升 ——
      // 脚底正好贴着门槛顶面走，既不会踩进去，也不会被整体抬到悬空。
      const liftFrom = typeof opts.liftFrom === 'number' ? opts.liftFrom : 0;
      const liftAt = typeof opts.liftAt === 'function' ? opts.liftAt : null;

      const from = this.petBounds();
      const baseFromY = from.y + liftFrom;
      const dx = target.x - from.x;
      const dy = target.y - baseFromY;
      const distance = Math.hypot(dx, dy);
      // 终点抬升要按真实行程算：回落曲线依赖 traveled，传 0 会算出满抬升（角色吊在门口高度）
      const liftEnd = liftAt ? liftAt(1, distance, 0) : 0;

      if (distance < 1) {
        // 没位移就保持当前抬升，别按终点曲线重新算
        this.petWindow.setBounds({ ...target, y: Math.round(target.y - liftFrom) });
        resolve({ distance: 0, durationMs: 0, yawDeg: 0 });
        return;
      }

      // 朝向 = 位移方向（屏幕坐标，y 向下）；渲染层再叠加模型正面轴校准
      const yawDeg = +((Math.atan2(-dy, dx) * 180) / Math.PI).toFixed(1);
      const durationMs = Math.max(1, (distance / speed) * 1000);
      // 出/进门时的「走近感」：靠近门槛略小、离开门槛回到 1.0（纯渲染层缩放，绕脚底）
      const scaleFrom = typeof opts.scaleFrom === 'number' ? opts.scaleFrom : null;
      const scaleTo = typeof opts.scaleTo === 'number' ? opts.scaleTo : null;
      // keepYaw：走进门洞时朝向已经固定成「背对镜头」，不能按屏幕位移方向再转一次
      const keepYaw = Boolean(opts.keepYaw);
      this.send({ type: 'walk', dx, dy, speed, scaleFrom, scaleTo, durationMs, keepYaw });

      const startedAt = Date.now();
      this.log('walk.start', { from, to: target, distance: +distance.toFixed(1), speed, yawDeg });

      const timer = setInterval(() => {
        if (!this.isAlive()) {
          clearInterval(timer);
          resolve({ distance, durationMs, yawDeg });
          return;
        }

        const t = Math.min(1, (Date.now() - startedAt) / durationMs);
        const traveled = distance * t;
        // 抬升按走位插值：不会有一帧跳起
        const lift = liftAt ? liftAt(t, traveled, distance - traveled) : 0;
        const pos = { x: Math.round(from.x + dx * t), y: Math.round(baseFromY + dy * t - lift) };
        if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y)) {
          // 极端情况下窗口/屏幕数据可能返回 NaN；不要让 setPosition 抛异常闪退
          clearInterval(timer);
          console.error('[flow] walk 坐标无效，停止走位', { from, target, pos });
          resolve({ distance: 0, durationMs: 0, yawDeg: 0 });
          return;
        }
        try {
          this.petWindow.setBounds({ ...pos, width: target.width, height: target.height });
        } catch (error) {
          clearInterval(timer);
          console.error('[flow] setPosition 失败，停止走位：', error);
          resolve({ distance: 0, durationMs: 0, yawDeg: 0 });
          return;
        }

        if (typeof opts.onTick === 'function') {
          try {
            opts.onTick({ t, traveled, remaining: distance - traveled, pos });
          } catch (error) {
            console.error('[flow] onTick 失败：', error);
          }
        }

        if (t >= 1) {
          clearInterval(timer);
          const endX = Math.round(target.x);
          const endY = Math.round(target.y - liftEnd);
          if (Number.isFinite(endX) && Number.isFinite(endY)) {
            this.petWindow.setBounds({ x: endX, y: endY, width: target.width, height: target.height });
          }
          this.log('walk.done', { at: target, distance: +distance.toFixed(1), durationMs: Math.round(Date.now() - startedAt) });
          resolve({ distance, durationMs, yawDeg });
        }
      }, STEP_MS);
    });
  }

  /* ---------------- 门 ---------------- */

  /**
   * 开门：先 await ensure() 把两层窗口准备好（不做显隐），随后 showAll(mode)
   * 让 scene + doorFrame 在**同一 tick** 一起出现并按 mode 排定三层，
   * 最后发纯动画指令把门开到 120°。
   * 显隐一律经 DoorStack，绝不单独 show 场景 / 单独 hide 门框。
   */
  async openDoor(durationMs, options) {
    const door = this.doorWindow;
    if (!door) return false;
    const opts = options || {};

    await this.doorStack.ensure();
    this.doorStack.showAll(opts.mode);
    return door
      .command('open', typeof durationMs === 'number' ? durationMs : 1200)
      .catch((error) => {
        console.error('[flow] 开门失败：', error);
        return false;
      });
  }

  /**
   * 关门：一律 keepVisible:true —— 门合上后不许 DoorWindow 自己 hide，
   * 由 DoorStack.hideAll() 在收尾处与场景同一 tick 一起隐藏。
   */
  closeDoor(durationMs) {
    const door = this.doorWindow;
    if (!door) return Promise.resolve(false);
    return door
      .close({ durationMs: typeof durationMs === 'number' ? durationMs : 700, keepVisible: true })
      .catch((error) => {
        console.error('[flow] 关门失败：', error);
        return false;
      });
  }

  /* ---------------- 入场(出场) / 退场 ---------------- */

  /**
   * 出场：门+场景一起出现（doorFrame 在 pet 上）→ 开门 → 角色从门后出现 →
   * 走出 26px 时 pet 切到 doorFrame 上（只切一次）→ 完整走到右下角 →
   * 离开门口后关门 → 门完全关好后 scene+doorFrame 同一 tick 一起隐藏。
   */
  async enter(options) {
    const opts = options || {};
    if (this.busy) return { ok: false, reason: 'busy' };
    this.busy = true;
    this.lock();

    try {
      if (!this.isAlive()) return { ok: false, reason: 'no-window' };

      // 1) 门+场景一起出现：doorFrame 在 pet 上面（角色稍后从门后出来）。
      //    showAll 内两个 show 同一 tick；开门 1200ms 期间门/场景窗口充分映射。
      await this.openDoor(1200, { mode: DoorStack.DOOR_ABOVE });
      if (!this.isAlive()) return { ok: false, reason: 'window-gone' };

      // 2) 角色出现在门槛位置：脚底落在门槛「顶面」而不是门框底面
      //    （门槛有厚度，顶面比门框底面高 THRESHOLD_LIFT_PX），否则第一帧就穿模。
      const spot = this.clampBounds(this.doorSpotBounds());
      this.petWindow.setBounds({ ...spot, y: Math.round(spot.y - THRESHOLD_LIFT_PX) });
      this.petWindow.showInactive();
      this.petPlaced = true;
      // 上一次退场若中途失败，画布可能还留着「开门裁切」；出场先清掉
      this.send({ type: 'clip-reset' });
      this.send({ type: 'scale-pivot', center: false });
      this.send({ type: 'fade', to: 1, ms: 0 });
      this.send({ type: 'shadow', visible: true });
      this.send({ type: 'idle', yaw: -Math.PI / 2, scale: NEAR_DOOR_SCALE });
      // 角色 showInactive() 会抢层：同步强化一次，把门层压回角色上面
      // （不用 setTimeout；此刻门窗口已显示并映射很久，raise 立即生效）
      this.doorStack.enforce();
      await sleep(140);
      this.log('enter.atDoor', { spot, mode: this.stackMode() });

      // 3) 走：固定右下角，不受当前位置影响
      const target = this.clampBounds(this.arrivalBounds());
      let closed = false;
      let closePromise = null;
      let swapped = false;

      const walked = await this.walkToBounds(target, {
        scaleFrom: NEAR_DOOR_SCALE,
        scaleTo: 1,
        liftFrom: THRESHOLD_LIFT_PX,
        // 走出门槛：抬升在离开门口 THRESHOLD_RAMP_PX 内平滑回落，
        // 走开后脚底就回到原本的 30px 基线（不悬空）
        liftAt: (t, traveled) =>
          THRESHOLD_LIFT_PX * (1 - smoothstep01(traveled / THRESHOLD_RAMP_PX)),
        onTick: ({ traveled }) => {
          // 走出 26px：pet 切到 doorFrame 上面，只切一次（restack 幂等双保险）
          if (!swapped && traveled >= PET_ABOVE_AFTER_PX) {
            swapped = true;
            this.doorStack.restackPetAboveDoor();
          }
          if (!closed && traveled >= DOOR_CLOSE_AFTER_PX) {
            closed = true;
            closePromise = this.closeDoor(700);
          }
        },
      });
      // 行程很短（没到 26px）也要保证切过一次，别让角色永远压在门后
      if (!swapped) this.doorStack.restackPetAboveDoor();
      this.log('enter.stackSwapped', { mode: this.stackMode() });

      // 4) 到达后：
      //    - 给了 onArrived（接 2D 待机）就交给它交棒；
      //    - 否则停 Walk → 朝向左侧 → 切 idle，不再继续走路，也不回门口。
      //      yaw 的传法和 walk 一致（屏幕方向 → atan2(-dy, dx)），这里就是朝屏幕左。
      if (typeof opts.onArrived === 'function') {
        await opts.onArrived({ anchor: this.anchorOf(), bounds: this.petBounds() });
      } else {
        this.send({ type: 'idle', yaw: Math.atan2(0, -1) });
      }

      // 5) 等门真的关完（closeDoor 有 700ms 动画）：门完全关闭后，
      //    scene + doorFrame 才由 hideAll() 在同一 tick 一起隐藏
      if (closePromise) await closePromise;
      else await this.closeDoor(700);
      this.doorStack.hideAll();

      this.log('enter.done', { target, mode: this.stackMode(), ...walked });
      return { ok: true, target, ...walked };
    } finally {
      this.busy = false;
      this.unlock();
    }
  }

  /**
   * 退场：门+场景一起出现（pet 在 doorFrame 上，门不挡门外的角色）→ 开门 →
   * 角色走向门 → 到门槛前 doorFrame 切到 pet 上（只切一次）→ 进门被门板挡住 →
   * 关门 → 先隐藏角色 → 最后 scene+doorFrame 同一 tick 一起隐藏。
   */
  async exit() {
    if (this.busy) return { ok: false, reason: 'busy' };
    this.busy = true;
    this.lock();

    try {
      if (!this.isAlive()) return { ok: false, reason: 'no-window' };

      // 1) 门+场景一起出现并开到 120°（等开门完成，角色才开始走）。
      //    初始 pet 在 doorFrame 上面：角色还在门外，门不能挡住它。
      const doorOpened = await this.openDoor(700, { mode: DoorStack.PET_ABOVE });
      this.log('exit.doorReady', { opened: doorOpened !== false, mode: this.stackMode() });
      if (!this.isAlive()) return { ok: false, reason: 'window-gone' };

      const start = this.anchorOf();
      const doorAnchor = this.doorWindow.getAnchor();
      const dx = doorAnchor.centerX - start.x;
      const dy = doorAnchor.doorBottomY - start.y;
      const distance = Math.hypot(dx, dy);
      const angleDeg = +((Math.atan2(dy, dx) * 180) / Math.PI).toFixed(1);

      this.log('exit.begin', {
        start,
        door: { x: doorAnchor.centerX, y: doorAnchor.doorBottomY },
        dx: +dx.toFixed(1),
        dy: +dy.toFixed(1),
        distance: +distance.toFixed(1),
        angleDeg,
      });

      const target = this.doorSpotBounds();

      // 2) 角色走向门：全程 scale 1.0（不缩小、不淡出）。
      //    到门槛前（remaining ≤ DOOR_ABOVE_BEFORE_PX）doorFrame 切到 pet 上面，
      //    只切一次；之后进门、转身、关门全程由门板实体遮挡，不再动层级。
      let swapped = false;
      const walked = await this.walkToBounds(target, {
        scaleFrom: 1,
        scaleTo: 1,
        // 走到门槛：最后 THRESHOLD_RAMP_PX 距离内平滑抬到门槛顶面，不瞬跳；
        // 到门口时脚底正好落在门槛顶面上
        liftAt: (t, traveled, remaining) =>
          THRESHOLD_LIFT_PX * smoothstep01((THRESHOLD_RAMP_PX - remaining) / THRESHOLD_RAMP_PX),
        onTick: ({ remaining }) => {
          if (!swapped && remaining <= DOOR_ABOVE_BEFORE_PX) {
            swapped = true;
            this.doorStack.restackDoorAbovePet();
          }
        },
      });
      // 行程很短（起点就在门口）也要保证切过一次，否则关门时门板挡不住角色
      if (!swapped) this.doorStack.restackDoorAbovePet();
      this.log('exit.stackSwapped', { mode: this.stackMode() });

      // 3) 到门口停 Walk → 原地转成「背对镜头」（不平移、不缩放、不淡出）
      this.send({ type: 'idle', yaw: EXIT_FACE_AWAY_YAW, turnMs: EXIT_TURN_MS });
      await sleep(EXIT_TURN_MS + 60);
      // 转身后脚边接触阴影会落在门下沿外面，进门这段先收起
      this.send({ type: 'shadow', visible: false });
      this.log('exit.faceAway', { turnMs: EXIT_TURN_MS });

      // The window origins are in desktop DIP. Renderer measurements are in CSS pixels.
      const door = this.doorWindow.win;
      const [opening, body] = await Promise.all([
        door.webContents.executeJavaScript(`(async () => {
          const api = await window.__door3d?.ready;
          const center = api?.getOpeningCenter?.();
          if (center) return center;
          const leaves = document.querySelector('.door-leaves');
          if (!leaves) throw Error('Door aperture is unavailable');
          const r = leaves.getBoundingClientRect();
          return {x:r.left+r.width/2, y:r.top+r.height/2};
        })()`),
        this.petWindow.webContents.executeJavaScript('window.__pet3d.ready.then(api => api.prepareDoorEntry())'),
      ]);
      const frame = door.getContentBounds();
      const from = this.petWindow.getBounds();
      const content = this.petWindow.getContentBounds();
      const doorZoom = door.webContents.getZoomFactor();
      const petZoom = this.petWindow.webContents.getZoomFactor();
      const inside = {
        x: Math.round(from.x + frame.x + opening.x * doorZoom - content.x - body.x * petZoom),
        y: Math.round(from.y + frame.y + opening.y * doorZoom - content.y - body.y * petZoom),
      };
      // Move the full-size, still character into the opening before changing scale.
      const started = Date.now();
      for (;;) {
        if (!this.isAlive()) return { ok:false, reason:'window-gone' };
        const t = Math.min(1, (Date.now() - started) / DOOR_ALIGN_MS);
        const blend = smoothstep01(t);
        this.petWindow.setBounds({ x: Math.round(from.x + (inside.x-from.x)*blend),
          y: Math.round(from.y + (inside.y-from.y)*blend), width: this.size, height: this.size });
        if (t === 1) break;
        await sleep(STEP_MS);
      }
      this.log('exit.aligned', { inside });
      await this.petWindow.webContents.executeJavaScript(
        'window.__pet3d.ready.then(api => api.shrinkAtDoor(' + ENTER_DOOR_SCALE + ',' + DOOR_SHRINK_MS + '))'
      );
      this.log('exit.inside', { bounds: inside, scale: ENTER_DOOR_SCALE });

      // 5) 先关门再淡出：门合拢的过程里人还在门内，关到一半才开始消失，
      //    不会出现「人还站在门外，门已经关了」。
      if (this.doorWindow && typeof this.doorWindow.setEdgeHandler === 'function') {
        this.doorWindow.setEdgeHandler(null);
      }
      if (this.doorWindow && typeof this.doorWindow.raise === 'function') this.doorWindow.raise();
      const closing = this.closeDoor(700);
      await sleep(160);
      this.send({ type: 'fade', to: 0, ms: 420 });
      await closing;
      this.log('exit.doorClosed', { at: inside });

      // 6) 门关好了才收：先隐藏角色，再由 DoorStack.hideAll() 让 scene + doorFrame
      //    在**同一 tick** 一起隐藏（场景不先走、门不后走）。
      this.petWindow.hide();
      this.send({ type: 'scale-pivot', center: false });
      this.petPlaced = false;
      this.send({ type: 'clip-reset' });
      this.log('exit.hidden', { at: inside });

      this.doorStack.hideAll();
      this.log('exit.done', { ...walked, distance: +distance.toFixed(1), angleDeg });
      return { ok: true, distance: +distance.toFixed(1), angleDeg, ...walked };
    } finally {
      this.busy = false;
      this.unlock();
    }
  }
}

CharacterFlow.EDGE_MARGIN = EDGE_MARGIN;
CharacterFlow.DOOR_CLOSE_AFTER_PX = DOOR_CLOSE_AFTER_PX;
CharacterFlow.PET_ABOVE_AFTER_PX = PET_ABOVE_AFTER_PX;
CharacterFlow.DOOR_ABOVE_BEFORE_PX = DOOR_ABOVE_BEFORE_PX;
CharacterFlow.THRESHOLD_LIFT_PX = THRESHOLD_LIFT_PX;
CharacterFlow.THRESHOLD_RAMP_PX = THRESHOLD_RAMP_PX;

module.exports = CharacterFlow;
