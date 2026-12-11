/* Mood3D —— 3D 桌宠「点击情绪」状态机（纯逻辑，无 DOM / 无 THREE 依赖，可 Node 单测）
 *
 * 与 2D 的 MoodController 分开：本模块的时间常量按 3D 需求独立定义，
 * 全程只驱动 3D 窗口内的 mesh 可见性 / 骨骼 pose / DOM 气泡，不切 2D 层、不出现第二个角色。
 *
 * 状态：
 *   idle       -> body_normal，正对，可点
 *   curious    -> body_happy  + Head 歪头 9°      + 气泡「干啥呀？」+ 同时开聊天，约 2s 回 normal
 *   impatient  -> body_annoyed+ Head 摇 ±13° 2~3 次 + 随机气泡，约 2.5s 回 normal（身体/肩/脚不动）
 *   back-turn  -> body_annoyed + root yaw 180° + 双臂抱胸 + 💢 + 道歉提示，保持，8s 自动回 / 道歉回
 *                 （body_annoyed 自带的 >< 眼睛就是「背对也仍在生气」的表情，不回 body_normal）
 *   forgiven   -> body_happy（^ ^ 烘焙笑眼）+「原谅你啦~」+ Head 轻微点头，保持 1.8s 回 normal。
 *                 只有道歉（含「对不起」）会进：不是转回正面立刻 body_normal。
 *                 8s 自动转回不走这态：直接 idle / body_normal，不弹气泡、不用 ^ ^。
 *                 不用贴图眼睛：^ ^ 来自 body_happy mesh 自带的烘焙眼睛，不碰 eyeRig 贴片。
 *
 * 优先级（高 → 低）：
 *   拖拽 / 退场中断(interrupt) > 聊天打开 + 输入「对不起」(forgive→forgiven) > 8s 自动回 > 普通点击计数 > 待机
 *
 * 规则：
 *   - 1.2s 内累计：1→curious / 3→impatient / 5→back-turn；超过 1.2s 从 1 重数
 *   - 状态结束（curious/impatient 到点、back-turn 转回）计数清零
 *   - 聊天打开不阻止继续点击计数
 *   - back-turn 时 tap / openChat 一律拒绝，不计数、不隐藏 💢
 *   - 唯一交互退出：chatOpen && 输入含「对不起」
 *
 * 呈现层通过 hooks 订阅，poseAt(now) 每帧查询当前骨骼角度。
 * onTapAccepted 只在「这一次点击真的被接受」时触发（背对拒绝、新开聊天被拒都不触发），
 * 呈现层用它启动点击 Q 弹：纯逻辑状态机不碰 transform、不依赖 THREE / DOM。
 */
(function (global) {
  'use strict';

  const LKS = (global.LKS = global.LKS || {});

  const RULES = Object.freeze({
    countWindowMs: 1200, // 1.2s 内累计
    curiousMs: 2000,     // 约 2s 回 body_normal
    impatientMs: 2500,   // 约 2.5s 回 body_normal
    backTurnMs: 8000,    // 8s 自动转回
    forgivenMs: 1800,    // 道歉回正后 body_happy（^ ^）+「原谅你啦~」保持 1.5~2s，取 1.8s
    forgivenNodMs: 600,  // 转回正面后的一次轻微点头时长（Head 回正由 moodYaw 归零完成）
    forgivenNodDeg: 6,   // 点头幅度（x 轴，轻微）
    tiltDeg: 9,          // curious 歪头 8~10°
    shakeDeg: 13,        // impatient 摇头 ±12~15°
    shakeCycles: 3,      // 摇 2~3 次
  });

  const LINES = Object.freeze({
    curious: '干啥呀？',
    // 不耐烦台词池（≥10 条）：3 下时随机抽一条，且不连续重复上一句。
    // 长句由气泡 CSS 的 pre-wrap + word-break 自动换行，布局按实际高度摆位。
    impatient: [
      '别戳啦！', '再戳咬你哦！', '住手住手！', '烦不烦啊你！',
      '不许戳我！', '我生气咯！', '有点边界感！', '再戳就真生气了！',
      '你手欠是不是！', '够了啊！', '别戳了，痒！', '再戳不理你了！',
    ],
    forgive: '原谅你啦~',
    apology: '对不起',
    // 背对时的常驻提示：告诉用户唯一出口是道歉（气泡层，pointer-events:none，不挡点击）
    backTurn: '刘看山现在生气了，你要跟他道歉否则他不会理你',
  });

  class Mood3D {
    constructor(options) {
      const opts = options || {};
      this.now = opts.now || function () { return Date.now(); };
      this.setTimer = opts.setTimer || function (fn, ms) { return setTimeout(fn, ms); };
      this.clearTimer = opts.clearTimer || function (id) { clearTimeout(id); };
      this.random = opts.random || Math.random;
      const h = opts.hooks || {};
      this.hooks = {
        onState: h.onState || function () {},
        onReset: h.onReset || function () {},
        onBubble: h.onBubble || function () {},
        onChatOpen: h.onChatOpen || function () {},
        onChatClose: h.onChatClose || function () {},
        onAnger: h.onAnger || function () {},
        onForgive: h.onForgive || function () {},
        onRejected: h.onRejected || function () {},
        onCount: h.onCount || function () {},
        // 每次有效点击（1/2/3/4/5 下都算）通知呈现层开一次 Q 弹；背对时不会走到这里
        onTapAccepted: h.onTapAccepted || function () {},
      };

      this.state = 'idle';
      this.count = 0;
      this.lastTapAt = -Infinity;
      this.chatOpen = false;
      this.typing = false;
      this.timer = 0;
      this.stateAt = 0;
      this.autoPaused = false;
      this.pendingAuto = false;
      // 上一次抽到的不耐烦台词：保证连续两轮 3 下不重复同一句。
      // 只记「上一句」，跨 reset / interrupt / 自动转回都保留，纯展示记忆不参与状态判定。
      this.lastImpatient = null;
    }

    /* ---------------- 查询 ---------------- */

    canInteract() { return this.state !== 'back-turn'; }
    isBackTurn() { return this.state === 'back-turn'; }

    getSnapshot() {
      return {
        state: this.state,
        mood: this.state,
        count: this.count,
        chatOpen: this.chatOpen,
        typing: this.typing,
        canInteract: this.canInteract(),
        backTurn: this.isBackTurn(),
        autoPaused: this.autoPaused,
        pendingAuto: this.pendingAuto,
        // body_happy 只在 curious 和「原谅你啦~」(forgiven) 期间出现；
        // body_annoyed 只在 impatient / back-turn；body_normal 是默认和 8s 自动回。
        body: this.state === 'curious' || this.state === 'forgiven' ? 'body_happy'
          : this.state === 'impatient' || this.state === 'back-turn' ? 'body_annoyed'
            : 'body_normal',
      };
    }

    /** 呈现层每帧调用：返回当前骨骼角度（度）与背对/抱胸标志 */
    poseAt(now) {
      const t = Math.max(0, (now == null ? this.now() : now) - this.stateAt);
      if (this.state === 'curious') {
        return { tiltDeg: RULES.tiltDeg, shakeDeg: 0, armsCrossed: false, backTurn: false };
      }
      if (this.state === 'impatient') {
        const p = Math.min(1, t / RULES.impatientMs);
        // 末端收力：开头/结尾幅度趋 0，中间摇满，约 3 个来回
        const env = Math.sin(Math.PI * Math.min(1, p * 1.12));
        const shake = Math.sin(p * Math.PI * 2 * RULES.shakeCycles) * RULES.shakeDeg * env;
        return { tiltDeg: 0, shakeDeg: shake, armsCrossed: false, backTurn: false };
      }
      if (this.state === 'back-turn') {
        return { tiltDeg: 0, shakeDeg: 0, armsCrossed: true, backTurn: true };
      }
      if (this.state === 'forgiven') {
        // 转回正面（backTurn=false 让 moodYaw 归零）+ 一次轻微点头（前 600ms 内 0→6°→0）
        const p = Math.min(1, t / RULES.forgivenNodMs);
        const nod = RULES.forgivenNodDeg * Math.sin(Math.PI * p);
        return { tiltDeg: 0, shakeDeg: 0, nodDeg: nod, armsCrossed: false, backTurn: false };
      }
      return { tiltDeg: 0, shakeDeg: 0, armsCrossed: false, backTurn: false };
    }

    /* ---------------- 计时 ---------------- */

    _clearTimer() {
      if (this.timer) { this.clearTimer(this.timer); this.timer = 0; }
    }
    _after(ms, fn) {
      this._clearTimer();
      this.timer = this.setTimer(() => { this.timer = 0; fn(); }, ms);
    }
    _setState(next) {
      const prev = this.state;
      this.state = next;
      this.stateAt = this.now();
      this.hooks.onState(prev, next, this.getSnapshot());
    }
    _pick(list) {
      const r = Math.max(0, Math.min(0.999999, this.random()));
      return list[Math.floor(r * list.length)];
    }

    /** 不耐烦台词：从「排除上一句」的候选池里随机，保证连续两次不重复。
     *  不是换个固定顺序轮播 —— 除上一句外每条都等概率，仍是真随机。 */
    _pickNoRepeat(list) {
      const pool = this.lastImpatient == null
        ? list
        : list.filter((line) => line !== this.lastImpatient);
      const picked = this._pick(pool.length ? pool : list);
      this.lastImpatient = picked;
      return picked;
    }

    /* ---------------- 点击计数 ---------------- */

    tap() {
      if (this.isBackTurn()) {
        this.hooks.onRejected('back-turn-ignored');
        return { handled: false, reason: 'back-turn', snapshot: this.getSnapshot() };
      }

      const now = this.now();
      const within = now - this.lastTapAt <= RULES.countWindowMs;
      this.count = within ? this.count + 1 : 1;
      this.lastTapAt = now;
      this.hooks.onCount(this.count);

      if (this.count >= 5) {
        this._enterBackTurn();
      } else if (this.count >= 3) {
        this._enter('impatient', RULES.impatientMs, () => this.reset('impatient-timeout'));
        this.hooks.onBubble(this._pickNoRepeat(LINES.impatient), { mood: 'impatient' });
      } else if (this.count === 1) {
        this._enter('curious', RULES.curiousMs, () => this.reset('curious-timeout'));
        this.hooks.onBubble(LINES.curious, { mood: 'curious' });
        this.openChat(); // 第 1 下同时打开聊天，聊天打开不锁点击
      } else {
        // 第 2 / 4 下：保持当前状态，只刷新该状态计时
        this._refreshStateTimer();
      }
      const snapshot = this.getSnapshot();
      // 呈现层据此重开点击 Q 弹（同一次点击只发一次，背对拒绝的路径走不到这里）
      this.hooks.onTapAccepted(this.count, snapshot);
      return { handled: true, snapshot };
    }

    _enter(name, ms, onTimeout) {
      this._clearTimer();
      this._setState(name);
      this._after(ms, onTimeout);
    }
    _refreshStateTimer() {
      if (this.state === 'curious') {
        this._after(RULES.curiousMs, () => this.reset('curious-timeout'));
      } else if (this.state === 'impatient') {
        this._after(RULES.impatientMs, () => this.reset('impatient-timeout'));
      }
    }

    _enterBackTurn() {
      this._clearTimer();
      this.count = 0; // 进入背对即清零
      this.hooks.onCount(0);
      this._setState('back-turn');
      this.hooks.onAnger(true);
      // 常驻道歉提示：不自动收起，直到道歉 / 8s 自动转回（onReset 会清掉）
      this.hooks.onBubble(LINES.backTurn, { mood: 'back-turn', persist: true });
      this.autoPaused = false;
      this.pendingAuto = false;
      this._after(RULES.backTurnMs, () => this._onAutoTimeout());
    }

    /* ---------------- 状态结束 / 复位 ---------------- */

    /** curious / impatient 到点：回 body_normal，计数清零，聊天保持打开 */
    reset(reason) {
      this._clearTimer();
      this.count = 0;
      this.lastTapAt = -Infinity;
      if (this.state !== 'idle') this._setState('idle');
      this.hooks.onReset(reason);
      return { reset: true, snapshot: this.getSnapshot() };
    }

    /** 拖拽 / 退场：最高优先，一切复位（含关聊天、隐藏 💢） */
    interrupt(reason) {
      this._clearTimer();
      this.count = 0;
      this.lastTapAt = -Infinity;
      this.typing = false;
      this.autoPaused = false;
      this.pendingAuto = false;
      if (this.chatOpen) this.closeChat();
      if (this.state !== 'idle') this._setState('idle');
      this.hooks.onAnger(false);
      this.hooks.onReset(reason || 'interrupt');
      return { interrupted: true, snapshot: this.getSnapshot() };
    }

    /* ---------------- 聊天 ---------------- */

    openChat() {
      if (this.isBackTurn() && !this.chatOpen) {
        this.hooks.onRejected('back-turn-no-new-chat');
        return false;
      }
      if (this.chatOpen) return true; // 幂等，不重复弹面板
      this.chatOpen = true;
      this.hooks.onChatOpen();
      return true;
    }

    closeChat() {
      if (!this.chatOpen) return false;
      this.chatOpen = false;
      this.typing = false;
      this.hooks.onChatClose();
      this._flushPendingAuto();
      return true;
    }

    setTyping(on) {
      this.typing = Boolean(on);
      if (!this.typing) this._flushPendingAuto();
    }

    /** 聊天已开 + 背对 + 输入含「对不起」→ 转回 + 隐藏💢 + 原谅气泡 + 清计数 */
    submitChat(text) {
      const value = String(text == null ? '' : text);
      const forgiven = this.chatOpen && this.isBackTurn() && value.indexOf(LINES.apology) >= 0;
      if (!forgiven) return { forgiven: false, snapshot: this.getSnapshot() };
      this.forgive('apology');
      return { forgiven: true, snapshot: this.getSnapshot() };
    }

    /** 转回正面（道歉 / 8s 自动）。
     *  apology：取消 8s 计时、转回正面后进 forgiven 态 —— body_happy（^ ^）+「原谅你啦~」+
     *           Head 轻微点头，保持 RULES.forgivenMs 再回 body_normal；不调 onReset
     *           （那是「立刻 body_normal + 清气泡」，道歉恰恰不能立刻 normal）。
     *  timeout（8s 自动）：直接回 idle / body_normal，不弹气泡、不用 ^ ^，计数清零。 */
    forgive(reason) {
      if (!this.isBackTurn()) return false;
      this._clearTimer(); // 取消 8s 自动计时（道歉这条必须先掐掉它）
      this.typing = false;
      this.autoPaused = false;
      this.pendingAuto = false;
      this.count = 0;
      this.lastTapAt = -Infinity;
      this.hooks.onAnger(false); // 💢 收起（两条路径都要）
      this.closeChat();
      if (reason === 'apology') {
        this._enter('forgiven', RULES.forgivenMs, () => this.reset('forgiven-timeout'));
        this.hooks.onForgive(LINES.forgive);
      } else {
        this._setState('idle');
        this.hooks.onReset(reason);
      }
      return true;
    }

    _onAutoTimeout() {
      // 聊天已开且用户正在输入：挂起，等失焦/提交后再转回（优先级：道歉 > 8s）
      if (this.chatOpen && this.typing && this.isBackTurn()) {
        this.autoPaused = true;
        this.pendingAuto = true;
        return;
      }
      this.forgive('timeout');
    }
    _flushPendingAuto() {
      if (this.pendingAuto && this.isBackTurn() && !this.typing) {
        this.pendingAuto = false;
        this.autoPaused = false;
        this.forgive('timeout');
      }
    }
  }

  Mood3D.RULES = RULES;
  Mood3D.LINES = LINES;
  LKS.Mood3D = Mood3D;
  if (typeof module !== 'undefined' && module.exports) module.exports = Mood3D;
})(typeof window !== 'undefined' ? window : globalThis);
