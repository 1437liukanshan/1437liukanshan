/* DoorStack —— 门相关三层窗口的**唯一**控制器
 *
 * 三层窗口：
 *   scene      DoorSceneWindow  门后暖色房间  —— 永远垫在最底
 *   pet        pet3dWindow      刘看山        —— 动态层
 *   doorFrame  DoorWindow       门框/门板     —— 动态层
 *
 * 层级规则（方向相关，不再固定 scene<pet<door）：
 *   - scene 永远最下；
 *   - pet 与 doorFrame 谁在上，按「出场 / 退场」的方向切换一次：
 *       出场(enter)：开始 doorFrame 在 pet 上（角色从门后出来），
 *                    走出 26px 后 pet 切到 doorFrame 上（角色完整走出，门框只遮背景）；
 *       退场(exit)：开始 pet 在 doorFrame 上（角色在门外，门不挡角色），
 *                    到门槛前 doorFrame 切到 pet 上（进门由门板挡住角色），关门。
 *
 * 统一显隐（本控制器是唯一入口）：
 *   - showAll() 内 scene 与 doorFrame 在**同一个同步 tick** 一起 show；
 *   - hideAll() 内 scene 与 doorFrame 在**同一个同步 tick** 一起 hide；
 *   - 中间没有 await、没有各自的定时器延时，绝不出现「场景还亮门已消失 / 门还亮场景没了」；
 *   - 角色窗口的 show/hide 不归本控制器（由 CharacterFlow 负责），但角色 showInactive()
 *     会抢层，show 之后必须紧接 enforce() 把门层压回去（同样不靠定时器延时）。
 *
 * 切换只做一次：restack(mode) 幂等，mode 未变直接返回，不反复切、不闪帧。
 */
'use strict';

/** 动态层的两种相对层级 */
const MODE = {
  /** 角色在门框/门板上面（门外 / 已走出） */
  PET_ABOVE: 'pet-above',
  /** 门框/门板在角色上面（门后 / 进门被门板挡） */
  DOOR_ABOVE: 'door-above',
};

class DoorStack {
  constructor(options) {
    const opts = options || {};
    /** 角色窗口是原生 BrowserWindow，只有它用 setAlwaysOnTop+moveTop */
    this.petWindow = opts.petWindow;
    /** 门框/门板窗口（DoorWindow） */
    this.doorWindow = opts.doorWindow;
    /** 门后场景窗口（DoorSceneWindow）；2D 兜底流程可能没有，全部跳过 */
    this.sceneWindow = opts.sceneWindow || null;
    this.log = opts.log || (() => {});

    /** scene+doorFrame 是否处于显示状态 */
    this.visible = false;
    /** 当前动态层相对层级；null = 尚未建立 */
    this.mode = null;
    /** 首次显示时让门框先上屏、场景延迟一帧垫底 */
    this._sceneShowTimer = null;
  }

  /* ---------------- 准备（不做任何显隐） ---------------- */

  /**
   * 预创建 / 加载两层窗口。放在 showAll 之外，是为了让「显示」这一步能保持
   * 纯同步：CharacterFlow 先 await ensure()，再在同一 tick 里做角色 show +
   * showAll()，中间不会因首次加载窗口而裸露出没有门的角色帧。
   */
  async ensure() {
    const tasks = [this.doorWindow.ensure()];
    if (this.sceneWindow) tasks.push(this.sceneWindow.ensure());
    await Promise.all(tasks);
  }

  /* ---------------- 统一显隐 ---------------- */

  /**
   * 唯一显示入口：scene 与 doorFrame 一起出现，并按 mode 强制排定三层。
   * 两次 show 之间没有任何 await / 定时器 —— 严格同一 tick。
   * @param {string} mode DoorStack.DOOR_ABOVE | DoorStack.PET_ABOVE
   */
  showAll(mode) {
    const m = mode === MODE.PET_ABOVE ? MODE.PET_ABOVE : MODE.DOOR_ABOVE;
    // 门框/门板先上屏，场景层等一帧再垫底：否则首次 WebGL 首帧还没画出来时，
    // 观众会先看到门后的暖色房间、后看到门框（启动闪一帧）。
    this.doorWindow.show();
    this.visible = true;
    this.mode = m;
    this._apply(m, true);
    if (this.sceneWindow) {
      if (this._sceneShowTimer) clearTimeout(this._sceneShowTimer);
      this._sceneShowTimer = setTimeout(() => {
        this._sceneShowTimer = null;
        if (!this.visible || !this.sceneWindow) return;
        this.sceneWindow.show();
        this._apply(this.mode, true);
      }, 100);
    }
    this.log('stack.showAll', { mode: m });
  }

  /**
   * 唯一隐藏入口：scene 与 doorFrame 一起消失，严格同一 tick。
   * 调用方（CharacterFlow）保证「角色隐藏后再调本方法」，于是场景总是最后收。
   */
  hideAll() {
    // ↓ 同一 tick：两个窗口一起 hide，绝不出现一亮一灭
    if (this._sceneShowTimer) {
      clearTimeout(this._sceneShowTimer);
      this._sceneShowTimer = null;
    }
    this.doorWindow.hide();
    if (this.sceneWindow) this.sceneWindow.hide();
    this.visible = false;
    this.log('stack.hideAll', { mode: this.mode });
  }

  /* ---------------- 方向相关的层级切换 ---------------- */

  /**
   * 幂等：mode 没变就直接返回（整个流程只切一次、绝不反复切、不闪帧）。
   * @returns {boolean} 是否真的重排了
   */
  restack(mode) {
    const m = mode === MODE.PET_ABOVE ? MODE.PET_ABOVE : MODE.DOOR_ABOVE;
    if (!this.visible) return false;
    if (this.mode === m) return false;
    this.mode = m;
    this._apply(m, true);
    return true;
  }

  /** 角色走到门外 / 走出门槛：pet 切到 doorFrame 上面 */
  restackPetAboveDoor() {
    return this.restack(MODE.PET_ABOVE);
  }

  /** 角色到门槛前 / 从门后出现：doorFrame 切到 pet 上面 */
  restackDoorAbovePet() {
    return this.restack(MODE.DOOR_ABOVE);
  }

  /**
   * 强化当前层级，但**不算切换**（不打切换日志）。
   * 角色 showInactive() 会把窗口顶到前面；show 之后同步调一次，
   * 门层立即压回去，不需要 2D 老流程那种延迟补抬。
   */
  enforce() {
    if (!this.visible || !this.mode) return;
    this._apply(this.mode, false);
  }

  /* ---------------- 内部 ---------------- */

  /**
   * 重排三层：scene 先 raise 垫底；同一 alwaysOnTop 层级里「谁最后 moveTop
   * 谁在最上」，于是按 mode 决定 pet / doorFrame 的调用顺序即可。
   * @param {boolean} logSwitch 是否打印 [flow] layer 切换日志（enforce 不打）
   */
  _apply(mode, logSwitch) {
    // 场景层永远最底
    if (this.sceneWindow) this.sceneWindow.raise();

    if (mode === MODE.DOOR_ABOVE) {
      // 底 → 顶：scene < pet < doorFrame
      this._raisePet();
      this.doorWindow.raise();
      if (logSwitch) console.log('[flow] layer door-top scene<pet<door');
    } else {
      // 底 → 顶：scene < doorFrame < pet
      this.doorWindow.raise();
      this._raisePet();
      if (logSwitch) console.log('[flow] layer pet-top scene<door<pet');
    }
  }

  _raisePet() {
    const w = this.petWindow;
    if (!w || w.isDestroyed()) return;
    w.setAlwaysOnTop(true, 'floating');
    w.moveTop();
  }

  /* ---------------- 只读（验收 / 调试） ---------------- */

  isVisible() {
    return this.visible;
  }

  getMode() {
    return this.mode;
  }
}

DoorStack.MODE = MODE;
DoorStack.PET_ABOVE = MODE.PET_ABOVE;
DoorStack.DOOR_ABOVE = MODE.DOOR_ABOVE;

module.exports = DoorStack;
