/* TodoStore —— 待办事项的纯逻辑存储层（零 Electron 依赖，可单测）
 *
 * 文件：app.getPath('userData')/todos.json
 * 字段：id / text / done / createdAt / dueAt / remindAt / reminderKind / alerted
 *
 * 约定：
 *   - 所有时间字段落盘为 ISO 字符串（本地时间由 parseReminderText / 面板负责换算）
 *   - 每次写操作立即持久化（tmp + rename，避免半截 JSON）
 *   - 构造时读盘，重启不丢；文件损坏/首次启动 → 空列表，绝不抛给主流程
 *   - 不弹气泡、不排 timer、不碰窗口：调度全在 TodoReminderService
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const WRITABLE = ['text', 'done', 'dueAt', 'remindAt', 'reminderKind', 'alerted'];
let seq = 0;

function toIso(value) {
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) throw new Error('invalid Date');
    return value.toISOString();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  if (typeof value === 'string' && value) {
    const d = new Date(value);
    if (!Number.isFinite(d.getTime())) throw new Error('invalid date: ' + value);
    return d.toISOString();
  }
  throw new Error('invalid date value');
}

function newId() {
  seq += 1;
  return 't_' + Date.now().toString(36) + '_' + seq.toString(36) +
    '_' + Math.random().toString(36).slice(2, 6);
}

function sanitize(raw) {
  const t = raw || {};
  return {
    id: String(t.id || newId()),
    text: String(t.text == null ? '' : t.text),
    done: Boolean(t.done),
    createdAt: toIso(t.createdAt || Date.now()),
    dueAt: toIso(t.dueAt),
    remindAt: toIso(t.remindAt || t.dueAt),
    reminderKind: t.reminderKind === 'relative' ? 'relative' : 'absolute',
    alerted: Boolean(t.alerted),
  };
}

function clone(t) {
  return {
    id: t.id, text: t.text, done: t.done, createdAt: t.createdAt,
    dueAt: t.dueAt, remindAt: t.remindAt,
    reminderKind: t.reminderKind, alerted: t.alerted,
  };
}

class TodoStore {
  constructor(options) {
    const opts = options || {};
    this.filePath = opts.filePath ||
      path.join(opts.userDataPath || process.cwd(), 'todos.json');
    this.now = opts.now || (() => Date.now());
    this.items = [];
    this._load();
  }

  _load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      this.items = Array.isArray(raw) ? raw.map(sanitize) : [];
    } catch (_) {
      this.items = []; // 首次启动 / 文件损坏：干净起步
    }
  }

  _persist() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = this.filePath + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.items, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  /** 只读快照（调用方改它不会污染内部状态） */
  list() {
    return this.items.map(clone);
  }

  find(id) {
    return this.items.find((t) => t.id === id) || null;
  }

  add(fields) {
    const f = fields || {};
    const text = String(f.text == null ? '' : f.text).trim();
    if (!text) throw new Error('todo text is required');
    if (f.dueAt == null) throw new Error('todo dueAt is required');
    const todo = sanitize({
      id: f.id || newId(),
      text,
      done: Boolean(f.done),
      createdAt: f.createdAt || this.now(),
      dueAt: f.dueAt,
      remindAt: f.remindAt == null ? f.dueAt : f.remindAt,
      reminderKind: f.reminderKind || 'absolute',
      alerted: Boolean(f.alerted),
    });
    this.items.push(todo);
    this._persist();
    return clone(todo);
  }

  toggle(id) {
    const t = this.find(id);
    if (!t) return null;
    t.done = !t.done;
    this._persist();
    return clone(t);
  }

  remove(id) {
    const i = this.items.findIndex((t) => t.id === id);
    if (i < 0) return false;
    this.items.splice(i, 1);
    this._persist();
    return true;
  }

  /** 只接受白名单字段；时间字段统一转 ISO */
  update(id, patch) {
    const t = this.find(id);
    if (!t) return null;
    const p = patch || {};
    for (const key of WRITABLE) {
      if (!Object.prototype.hasOwnProperty.call(p, key)) continue;
      const v = p[key];
      if (key === 'dueAt' || key === 'remindAt') t[key] = toIso(v);
      else if (key === 'text') t[key] = String(v == null ? '' : v);
      else if (key === 'done' || key === 'alerted') t[key] = Boolean(v);
      else if (key === 'reminderKind') t[key] = v === 'relative' ? 'relative' : 'absolute';
    }
    this._persist();
    return clone(t);
  }

  markDone(id) {
    const t = this.find(id);
    if (!t) return null;
    t.done = true;
    this._persist();
    return clone(t);
  }

  /** 到点该提醒的未完成项（未 alerted、remindAt <= now）。
   *  是否真的弹、是否算「错过」，由 TodoReminderService 按可见性决定。 */
  dueReminders(now) {
    const at = typeof now === 'number' ? now : this.now();
    return this.items
      .filter((t) => !t.done && !t.alerted && Date.parse(t.remindAt) <= at)
      .map(clone);
  }
}

module.exports = TodoStore;
module.exports.toIso = toIso;
