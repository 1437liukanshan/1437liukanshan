/* PetStateMachine —— 桌宠状态机（动画的唯一权威）
 * 外部（点击 / 拖拽 / 菜单 / 以后的 AI 层）只能 dispatch 事件，不能直接改图。
 *
 * 戳戳链路（2 秒窗口内累计，cold 后清零）：
 *   第 1~2 次  -> curious  (1.5s)
 *   第 3 次    -> annoyed  (2.6s，继续点会续命而不是跳出状态)
 *   第 4 次    -> 仍是 annoyed
 *   第 5 次    -> cold     (8s 或「对不起」)
 *   cold -> forgive (0.9s) -> idle，并进入 10s 冷却
 *
 * 另一类是一次性动作（右键「动作」、20 秒发呆触发）：
 *   playAction('happy' | 'thinking' | 'sleepy' | 'wander' | 'greeting')
 *   播完自动回 idle，不参与戳戳计数，也不会和 annoyed / cold 抢状态。
 */
(function (global) {
  'use strict';

  const LKS = (global.LKS = global.LKS || {});

  const RULES = Object.freeze({
    curiousMs: 1500,
    annoyedMs: 2600,
    dodgeMs: 1800,
    coldMs: 8000,
    forgiveMs: 900,
    cooldownMs: 10000,
    // 同一次「戳戳会话」:相邻两次点击超过这个间隔就重新计数
    burstWindowMs: 2000,
    annoyedAt: 3,
    coldAt: 5,
  });

  // 一次性动作状态：播完回 idle，被交互打断
  const TEMP_STATES = ['wander', 'sleepy', 'happy', 'thinking', 'greeting'];

  /* 对外语义名（用户侧叫法）→ 内部状态名保持不动，smoke-test 33/33 原样通过。
   * curious = 好奇 / annoyed = 不耐烦 impatient / cold = 背对 back-turn。 */
  const MOOD_ALIASES = Object.freeze({
    idle: 'idle',
    curious: 'curious',
    annoyed: 'impatient',
    cold: 'back-turn',
    forgive: 'forgive',
    dodge: 'dodge',
  });

  // 一次性动作结束前多久开始切回 idle：
  // 让动作 GIF 的最后一小段和 idle 交叉淡出（淡入时长由 manifest 的 idle.transitionMs 决定），
  // 而不是「到点硬切」。
  const ACTION_TAIL_MS = 300;

  class PetStateMachine {
    constructor(options) {
      this.stage = options.stage;
      this.manifest = options.manifest;
      this.eyeOverlay = options.eyeOverlay;
      this.onStateChange = options.onStateChange || function () {};
      this.onActivity = options.onActivity || function () {};

      this.state = this.manifest.defaultState;
      this.timer = 0;
      this.token = 0;
      this.cooldownUntil = 0;
      this.quiet = false;
      this.locked = false;
      this.enteredWorld = false;

      // 戳戳计数（这里是权威，控制器只负责把点击递进来）
      this.pokeCount = 0;
      this.lastPokeAt = 0;

      /* 8 秒自动回转的暂停：聊天已开且用户正在输入时由上层暂停，
       * 到期只记一个 pending，恢复后立刻转回；默认 false，旧流程零改动。 */
      this.autoForgivePaused = false;
      this.pendingAutoForgive = false;

      this.apply(this.state);
    }

    /* ---------------- 内部工具 ---------------- */

    clearTimer() {
      if (this.timer) {
        window.clearTimeout(this.timer);
        this.timer = 0;
      }
      this.token += 1;
    }

    schedule(ms, callback) {
      this.clearTimer();
      const token = this.token;
      this.timer = window.setTimeout(() => {
        if (token !== this.token) return;
        this.timer = 0;
        callback();
      }, ms);
    }

    isCoolingDown() {
      return Date.now() < this.cooldownUntil;
    }

    isTempState(name) {
      return TEMP_STATES.indexOf(name || this.state) >= 0;
    }

    /** 当前处于「可以被戳」的状态（cold 之外都算） */
    isPokeable() {
      return this.state !== 'cold';
    }

    /** 对外语义名：内部状态名不变，供验收 / 上层按 curious / impatient / back-turn 断言 */
    getMood() {
      return MOOD_ALIASES[this.state] || this.state;
    }

    /**
     * 暂停 / 恢复「cold 8 秒自动转回」。聊天已开且用户正在输入时暂停，
     * 避免打到一半角色自己转回来；恢复时若 8 秒已过则立刻转回。
     * 默认 false，smoke-test 的 advance(8000) 行为一字不变。
     */
    setAutoForgivePaused(paused) {
      this.autoForgivePaused = Boolean(paused);
      if (!this.autoForgivePaused && this.pendingAutoForgive) {
        this.pendingAutoForgive = false;
        if (this.state === 'cold') this.goForgive();
      }
      return this.autoForgivePaused;
    }

    apply(stateName, options) {
      const def = this.manifest.get(stateName);
      if (!def) return;

      this.state = stateName;
      // instant：硬切（不淡入）。3D 跳跃落地 → 2D 动作必须是硬切，不能有淡入
      this.stage.render(def, options && options.instant ? { fadeMs: 0 } : undefined);

      const eyesConfig = def.eyes || { overlay: false };
      this.eyeOverlay.sync(eyesConfig, { hiding: stateName === 'cold' });

      this.onStateChange(stateName, def, {
        coolingDown: this.isCoolingDown(),
        quiet: this.quiet,
      });
    }

    emit(activityName, payload) {
      this.onActivity(activityName, {
        state: this.state,
        at: Date.now(),
        payload: payload || null,
      });
    }

    goIdle(options) {
      const opts = options || {};
      this.clearTimer();
      if (opts.startCooldown) this.cooldownUntil = Date.now() + RULES.cooldownMs;
      this.apply('idle', { instant: opts.instant === true });
    }

    /* ---------------- 对外事件入口 ---------------- */

    /**
     * 统一事件入口。外部模块只能发这些事件。
     * type: tap | forgive | action | interrupt | enterWorld | exitWorld | setQuiet | dragStart | dragEnd
     */
    dispatch(event) {
      if (!event || typeof event.type !== 'string') return false;

      switch (event.type) {
        case 'tap':
          return this.handleTap(event);
        case 'forgive':
          return this.handleForgive();
        case 'action':
          return this.handleAction(event.name, { instant: event.instant === true });
        case 'interrupt':
          return this.interrupt();
        case 'enterWorld':
          return this.enterWorld(event);
        case 'exitWorld':
          return this.exitWorld();
        case 'setQuiet':
          return this.setQuiet(Boolean(event.enabled));
        case 'dragStart':
          this.locked = true;
          return true;
        case 'dragEnd':
          this.locked = false;
          return true;
        default:
          return false;
      }
    }

    handleTap(event) {
      if (this.quiet) return { handled: false, reason: 'quiet' };
      if (this.locked) return { handled: false, reason: 'locked' };
      // 冷战中点击不推进状态：要么等 8 秒，要么点「对不起」
      if (!this.isPokeable()) return { handled: false, reason: 'cold' };

      const now = Date.now();
      if (now - this.lastPokeAt > RULES.burstWindowMs) this.pokeCount = 0;
      this.lastPokeAt = now;
      this.pokeCount += 1;

      // 冷却期内不重复生气：只给好奇，并把计数压回 1，别让它攒到 5
      if (this.isCoolingDown() && this.state !== 'annoyed') {
        this.pokeCount = 1;
        this.goCurious();
        return { handled: true, state: this.state, count: 1 };
      }

      if (this.pokeCount >= RULES.coldAt) {
        this.goCold();
        return { handled: true, state: this.state, count: this.pokeCount };
      }

      if (this.pokeCount >= RULES.annoyedAt) {
        this.goAnnoyed();
        return { handled: true, state: this.state, count: this.pokeCount };
      }

      this.goCurious();
      return { handled: true, state: this.state, count: this.pokeCount };
    }

    handleForgive() {
      if (this.state !== 'cold') return false;
      this.goForgive();
      return true;
    }

    /* ---------------- 一次性动作 ---------------- */

    handleAction(name, options) {
      return this.playAction(name, undefined, options);
    }

    /**
     * 播放一次性动作，播完回 idle。
     * 与 annoyed / cold 冲突时直接拒绝，保证情绪状态不被覆盖。
     */
    playAction(name, durationMs, options) {
      if (!name || !this.manifest.has(name)) return false;
      if (this.state === 'cold' || this.state === 'annoyed') return false;
      if (this.locked) return false;

      if (name === this.manifest.defaultState) {
        this.goIdle();
        return true;
      }

      const def = this.manifest.get(name);
      const ms =
        typeof durationMs === 'number'
          ? durationMs
          : typeof def.durationMs === 'number'
            ? def.durationMs
            : 3000;

      // walk 的时长由主进程的走路流程掌握（走完发 interrupt），
      // 这里不给它加提前量，免得多一条和走路抢时间的路径
      const leadMs = name === 'walk' ? 0 : ACTION_TAIL_MS;

      this.clearTimer();
      this.apply(name, { instant: Boolean(options && options.instant) });
      // 提前 leadMs 切回 idle：动作尾段与 idle 交叉淡出（最短 0）
      this.schedule(Math.max(0, ms - leadMs), () => this.goIdle());
      return true;
    }

    /** 用户一交互就把发呆动作收掉，回到 idle */
    interrupt() {
      if (this.isTempState()) {
        this.goIdle();
        return true;
      }
      return false;
    }

    /* ---------------- 状态转移 ---------------- */

    goCurious() {
      // 已经是 curious 时只续时间，不重复上报，避免上层收到事件风暴
      const alreadyCurious = this.state === 'curious';
      this.clearTimer();
      this.apply('curious');
      if (!alreadyCurious) this.emit('poked_curious', { count: this.pokeCount });
      this.schedule(RULES.curiousMs, () => this.goIdle());
    }

    goAnnoyed() {
      // 第 3 次进入 annoyed，第 4 次只是续命，不重复上报
      const alreadyAnnoyed = this.state === 'annoyed';
      this.clearTimer();
      this.apply('annoyed');
      if (!alreadyAnnoyed) this.emit('poked_angry', { count: this.pokeCount });
      this.schedule(RULES.annoyedMs, () => this.goIdle({ startCooldown: true }));
    }

    goCold() {
      this.clearTimer();
      // 戳戳计数只在进入冷战时清零
      this.pokeCount = 0;
      this.lastPokeAt = 0;
      this.pendingAutoForgive = false;
      this.apply('cold');
      this.emit('poked_cold');
      this.schedule(RULES.coldMs, () => {
        // 聊天已开且用户正在输入：到期不打断打字，记一个 pending，
        // 等输入框失焦 / 提交后由 setAutoForgivePaused(false) 立刻转回。
        if (this.autoForgivePaused) {
          this.pendingAutoForgive = true;
          return;
        }
        this.goForgive();
      });
    }

    goForgive() {
      this.clearTimer();
      // 和好时把戳戳计数彻底清零（用户要求「清空计数」）
      this.pokeCount = 0;
      this.lastPokeAt = 0;
      this.pendingAutoForgive = false;
      this.autoForgivePaused = false;
      this.apply('forgive');
      this.schedule(RULES.forgiveMs, () => this.goIdle({ startCooldown: true }));
    }

    /* ---------------- 世界 / 安静模式 ---------------- */

    async enterWorld(event) {
      this.clearTimer();
      this.locked = true;
      this.enteredWorld = true;
      this.apply('idle');
      this.onWorldChange({ action: 'enter', worldId: (event && event.worldId) || 'default' });
      return true;
    }

    unlock() {
      this.locked = false;
    }

    async exitWorld() {
      this.clearTimer();
      this.locked = true;
      this.enteredWorld = false;
      this.onWorldChange({ action: 'exit' });
      return true;
    }

    onWorldChange() {}

    setQuiet(enabled) {
      this.quiet = Boolean(enabled);
      this.clearTimer();
      // 安静模式只保留 idle：任何进行中的情绪状态立刻收掉
      this.apply('idle');
      return true;
    }

    /* ---------------- 查询 ---------------- */

    getState() {
      return this.state;
    }

    isIdle() {
      return this.state === this.manifest.defaultState;
    }

    getSnapshot() {
      return {
        state: this.state,
        quiet: this.quiet,
        coolingDown: this.isCoolingDown(),
        cooldownRemaining: Math.max(0, this.cooldownUntil - Date.now()),
        locked: this.locked,
        pokeCount: this.pokeCount,
        tempAction: this.isTempState(),
        mood: this.getMood(),
        autoForgivePaused: this.autoForgivePaused,
        pendingAutoForgive: this.pendingAutoForgive,
      };
    }

    destroy() {
      this.clearTimer();
    }
  }

  PetStateMachine.RULES = RULES;
  PetStateMachine.TEMP_STATES = TEMP_STATES;
  PetStateMachine.MOOD_ALIASES = MOOD_ALIASES;
  LKS.PetStateMachine = PetStateMachine;
})(window);
