/* TodoReminderService —— 提醒调度（纯逻辑、依赖注入、可单测）
 *
 * 运行条件（全部由注入的回调判定，服务自身不碰 Electron / 系统通知）：
 *   - 只有桌宠进程在跑才有这个对象；进程退出即销毁，不后台常驻
 *   - 只有角色窗口可见才弹气泡（isPetVisible 为 false 时 tick 直接返回）
 *   - 角色隐藏时不弹；重新显示时按「错过」规则重新判断
 *
 * 判定核心：activeSince = 本次「角色可见」的起点（启动时刻或重新可见时刻）。
 *   remindAt >= activeSince → 运行中正点到点，按正常话术提醒
 *   remindAt <  activeSince → 到点时桌宠不在场 / 角色不可见，按「错过」处理
 *
 * 错过规则：
 *   now >= dueAt                     → 自动完成，不提醒、不补气泡
 *   absolute 且 remindAt<=now<dueAt → 第一句话「X分钟后要…啦！」，X=ceil 剩余分钟
 *   relative（remindAt===dueAt）    → 不补「剩余分钟」，过了就自动完成
 *
 * 防重复：alerted 落盘 + done 落盘，且 tick 幂等。
 */
'use strict';

const { ABSOLUTE_LEAD_MS } = require('./parseReminderText');

class TodoReminderService {
  constructor(options) {
    const opts = options || {};
    this.store = opts.store;
    if (!this.store) throw new Error('TodoReminderService needs a store');

    this.now = opts.now || (() => Date.now());
    this.isPetVisible = opts.isPetVisible || (() => true);
    this.showBubble = opts.showBubble || (() => {});
    this.onChanged = opts.onChanged || (() => {});
    this.log = opts.log || (() => {});
    this.intervalMs = typeof opts.intervalMs === 'number' ? opts.intervalMs : 15000;
    this.setInterval = opts.setInterval || setInterval;
    this.clearInterval = opts.clearInterval || clearInterval;
    this.setTimeout = opts.setTimeout || setTimeout;
    this.clearTimeout = opts.clearTimeout || clearTimeout;

    this.timer = null;
    this.todoTimers = new Map();
    this.wasVisible = false;
    this.activeSince = this.now();
    /** 启动时已经过了 remindAt、但还没到 dueAt 的绝对时间待办 */
    this.pendingCatchUp = [];
    /** 弹过的气泡（含时刻），供单测 / 实机验收读取 */
    this.bubbles = [];
  }

  start() {
    const now = this.now();
    this.activeSince = now;
    // 故意从「不可见」起步：第一次 tick 若角色已可见，就走一次「刚可见」边沿，
    // 把 pendingCatchUp 的第一句话补上；若还没入场，等真正可见时再补。
    this.wasVisible = false;
    this.bootstrap(now);
    this.timer = this.setInterval(() => this.tick(), this.intervalMs);
    this.tick();
    return this;
  }

  stop() {
    if (this.timer) this.clearInterval(this.timer);
    this.timer = null;
    this.clearTodoTimers();
  }

  /** 验收通道：注入时钟，不必真等 10 分钟 */
  setNow(fn) {
    if (typeof fn === 'function') this.now = fn;
  }

  /* ---------------- 启动分类 ---------------- */

  bootstrap(now) {
    let changed = false;
    for (const t of this.store.list()) {
      if (t.done) continue;
      const due = Date.parse(t.dueAt);
      const remind = Date.parse(t.remindAt);
      if (now >= due) {
        this.store.markDone(t.id);
        changed = true;
        this.log('bootstrap: 事件时间后打开 → 自动完成「' + t.text + '」');
      } else if (t.reminderKind === 'absolute' && now >= remind) {
        this.pendingCatchUp.push(t.id);
        this.log('bootstrap: pendingCatchUp「' + t.text + '」');
      }
      // 其余（remindAt 在未来）由 reschedule() 排 timer
    }
    if (changed) this.onChanged();
  }

  /* ---------------- 每 15s（或 remindAt 精确 timer）检查 ---------------- */

  tick() {
    const now = this.now();
    const visible = Boolean(this.isPetVisible());
    if (!visible) {
      this.wasVisible = false;
      this.clearTodoTimers();
      return { visible: false, bubbles: [] };
    }
    if (!this.wasVisible) {
      this.wasVisible = true;
      this.activeSince = now;
      this.flushCatchUp(now);
    }

    const fired = [];
    let changed = false;
    for (const t of this.store.list()) {
      if (t.done || t.alerted) continue;
      const due = Date.parse(t.dueAt);
      const remind = Date.parse(t.remindAt);
      const missed = remind < this.activeSince;

      if (now >= due) {
        // 到点：只有「相对时间且运行中正点到点」才说「时间到啦」；
        // absolute 的提醒在 dueAt-10min，过了 dueAt 一律静默完成。
        if (!missed && t.reminderKind === 'relative') {
          const text = '时间到啦，' + t.text + '！';
          this.emit(text, now);
          fired.push(text);
          this.store.update(t.id, { alerted: true });
        }
        this.store.markDone(t.id);
        changed = true;
        this.log('tick: 到点自动完成「' + t.text + '」');
        continue;
      }
      if (now < remind) continue;
      if (t.reminderKind !== 'absolute') continue; // relative 的 remind===due，不会走到这里

      const text = missed
        ? Math.max(1, Math.ceil((due - now) / 60000)) + '分钟后要' + t.text + '啦！'
        : '10分钟后要' + t.text + '啦！';
      this.emit(text, now);
      fired.push(text);
      this.store.update(t.id, { alerted: true });
      changed = true;
    }

    this.reschedule(now);
    if (changed) this.onChanged();
    return { visible: true, bubbles: fired };
  }

  /** 角色入场完成 / 重新显示：把启动时记下的第一句话补上 */
  flushCatchUp(now) {
    if (!this.pendingCatchUp.length) return;
    const ids = this.pendingCatchUp.slice();
    this.pendingCatchUp = [];
    let changed = false;
    for (const id of ids) {
      const t = this.store.find(id);
      if (!t || t.done || t.alerted) continue;
      const due = Date.parse(t.dueAt);
      if (now >= due) {
        this.store.markDone(id);
        changed = true;
        continue;
      }
      if (t.reminderKind !== 'absolute') continue;
      const text = Math.max(1, Math.ceil((due - now) / 60000)) + '分钟后要' + t.text + '啦！';
      this.emit(text, now);
      this.store.update(id, { alerted: true });
      changed = true;
    }
    if (changed) this.onChanged();
  }

  /** 按 remindAt 排精确 timer；15s interval 是兜底，两者都只调 tick（幂等）。 */
  reschedule(now) {
    this.clearTodoTimers();
    for (const t of this.store.list()) {
      if (t.done || t.alerted) continue;
      const delay = Date.parse(t.remindAt) - now;
      if (delay <= 0) continue;
      const handle = this.setTimeout(() => this.tick(), Math.min(delay, 2147483000));
      this.todoTimers.set(t.id, handle);
    }
  }

  clearTodoTimers() {
    for (const h of this.todoTimers.values()) this.clearTimeout(h);
    this.todoTimers.clear();
  }

  emit(text, at) {
    const stamp = typeof at === 'number' ? at : this.now();
    this.bubbles.push({ at: stamp, text });
    this.log('bubble: ' + text);
    this.showBubble(text, { persistent: true, kind: 'reminder' });
  }

  /** 只读状态，供实机验收 / debug 通道打印 */
  snapshot() {
    return {
      activeSince: this.activeSince,
      wasVisible: this.wasVisible,
      pendingCatchUp: this.pendingCatchUp.slice(),
      bubbleCount: this.bubbles.length,
      lastBubble: this.bubbles.length ? this.bubbles[this.bubbles.length - 1].text : '',
      todos: this.store.list(),
    };
  }
}

module.exports = TodoReminderService;
module.exports.ABSOLUTE_LEAD_MS = ABSOLUTE_LEAD_MS;
