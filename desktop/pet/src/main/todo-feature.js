/* todo-feature —— 「待办 + 提醒」功能的唯一主进程接线点
 *
 * 为什么集中在一个模块：main.js 里已经有未提交的 idle / 开机自启改动，
 * 这个功能必须能独立提交。于是所有 IPC、调度、窗口、菜单工厂都收在这里，
 * main.js 只需要 4 处「新增行」：require、两个菜单项、app ready 里 init()。
 *
 * 边界：
 *   - 不发 Windows 系统通知、不响铃、不后台常驻；进程退出即停
 *   - 只有角色窗口可见才弹气泡（isPetVisible 由 main.js 的 getter 提供）
 *   - 提醒气泡复用 3D mood UI 气泡（pointer-events:none / 头顶锚点）；2D 兜底用 toast
 *   - 不改模型 / 门 / 入场 / 退场 / 跳跃 / 拖拽 / 点击情绪
 */
'use strict';

const { ipcMain, app } = require('electron');
const chatRuntime = require('./ChatRuntime');
const TodoStore = require('./TodoStore');
const TodoWindow = require('./TodoWindow');
const TodoReminderService = require('./TodoReminderService');
const {
  parseReminderText,
  parseFocusCommand,
  confirmMessage,
  UNCLEAR_MESSAGE,
  FOCUS_UNCLEAR_MESSAGE,
} = require('./parseReminderText');

const ABSOLUTE_LEAD_MS = 10 * 60 * 1000;
const BUBBLE_MS = 3200;

let current = null;

class TodoFeature {
  constructor(options) {
    const opts = options || {};
    this.userDataPath = opts.userDataPath;
    this.getWindows = opts.getWindows || (() => ({}));
    this.sendToRenderer = opts.sendToRenderer || (() => {});
    this.onFocus = opts.onFocus || (() => {});
    this.log = opts.log || ((msg) => console.log('[todo] ' + msg));
    /** 验收通道可注入时钟；正常运行恒等于 Date.now() */
    this.clock = () => Date.now();
    this.store = null;
    this.service = null;
    this.window = null;
    this.debugEnabled = process.env.LKS_E2E === '1';
    /** text → timer：「10分钟后再提醒」的内存定时器；退出进程即取消 */
    this.snoozeTimers = new Map();
  }

  init() {
    this.store = new TodoStore({ userDataPath: this.userDataPath });
    this.window = new TodoWindow();
    this.service = this._makeService();
    this.registerIpc();
    this.service.start();
    app.on('will-quit', () => {
      if (this.service) this.service.stop();
      this.clearSnoozes();
      if (this.window) this.window.destroy();
    });
    this.log('ready: ' + this.store.filePath + '，共 ' + this.store.list().length + ' 项');
    return this;
  }

  _serviceOptions() {
    const self = this;
    return {
      store: this.store,
      now: () => self.clock(),
      isPetVisible: () => self.petVisible(),
      showBubble: (text, meta) => self.showBubble(text, meta),
      onChanged: () => self.broadcast(),
      log: (msg) => self.log(msg),
      intervalMs: 15000,
    };
  }

  _makeService() {
    return new TodoReminderService(this._serviceOptions());
  }

  /** 角色窗口是否可见：3D 待机看 pet3dWindow，2D 看 win */
  petVisible() {
    const w = this.getWindows();
    const target = w.is3d ? w.pet3d : w.win2d;
    return Boolean(target && !target.isDestroyed() && target.isVisible());
  }

  /** 复用现有气泡：3D 走 mood UI（不挡点击），2D 兜底走 Bubble 的 toast */
  showBubble(text, meta) {
    const value = String(text == null ? '' : text);
    if (!value) return;
    const options = meta || {};
    const w = this.getWindows();
    if (w.is3d && w.pet3d && !w.pet3d.isDestroyed() && w.pet3d.isVisible()) {
      w.pet3d.webContents.send('pet3d:command', {
        type: 'todo-bubble',
        text: value,
        durationMs: options.kind === 'chat' ? Math.min(30000, Math.max(8000,value.length*250)) : BUBBLE_MS,
        persistent: Boolean(options.persistent),
        kind: options.kind || 'info',
      });
      return;
    }
    if (w.win2d && !w.win2d.isDestroyed()) {
      // silent：不抢焦点、不抬层，只把文字送进 2D 的 Bubble
      this.sendToRenderer({ type: 'toast', title: '看山', text: value }, { silent: true });
    }
  }

  /** 提醒卡片「10分钟后再提醒」：只延后这次提醒，不修改待办本身。
   *  定时器只在内存里；退出桌宠就取消（符合“退出不提醒”）。 */
  snoozeReminder(text, minutes) {
    const value = String(text == null ? '' : text).trim();
    if (!value) return false;
    // 验收可把 10 分钟压成 1.2 秒；正常用户永远走 payload 的 10 分钟
    const e2eMin = Number(process.env.LKS_E2E_SNOOZE_MIN);
    const mins = Number.isFinite(e2eMin) && e2eMin > 0
      ? e2eMin
      : Math.max(0.01, Number(minutes) || 10);
    const key = value;
    if (this.snoozeTimers.has(key)) clearTimeout(this.snoozeTimers.get(key));
    const timer = setTimeout(() => {
      this.snoozeTimers.delete(key);
      this.showBubble(value, { persistent: true, kind: 'reminder' });
      this.log('snooze 到点，重新提醒：' + value);
    }, mins * 60 * 1000);
    this.snoozeTimers.set(key, timer);
    this.log('snooze ' + mins + ' 分钟：' + value);
    return true;
  }

  clearSnoozes() {
    for (const timer of this.snoozeTimers.values()) clearTimeout(timer);
    this.snoozeTimers.clear();
  }

  broadcast() {
    if (this.window && this.store) this.window.broadcast(this.store.list());
  }

  /* ---------------- IPC ---------------- */

  registerIpc() {
    const self = this;

    ipcMain.handle('todo:list', () => self.store.list());

    ipcMain.handle('todo:add', (_event, payload) => {
      const p = payload || {};
      const text = String(p.text == null ? '' : p.text).trim();
      if (!text) return { ok: false, error: 'text required' };
      const dueMs = new Date(p.dueAt).getTime();
      if (!Number.isFinite(dueMs)) return { ok: false, error: 'invalid dueAt' };
      const kind = p.reminderKind === 'relative' ? 'relative' : 'absolute';
      const todo = self.store.add({
        text,
        dueAt: new Date(dueMs).toISOString(),
        remindAt: new Date(kind === 'absolute' ? dueMs - ABSOLUTE_LEAD_MS : dueMs).toISOString(),
        reminderKind: kind,
      });
      self.service.reschedule(self.clock());
      self.broadcast();
      return { ok: true, todo };
    });

    ipcMain.handle('todo:toggle', (_event, id) => {
      const t = self.store.toggle(id);
      self.broadcast();
      return t;
    });

    ipcMain.handle('todo:remove', (_event, id) => {
      const ok = self.store.remove(id);
      self.broadcast();
      return ok;
    });

    ipcMain.handle('todo:update', (_event, id, patch) => {
      const t = self.store.update(id, patch);
      self.broadcast();
      return t;
    });

    /* 3D 聊天框提交：主进程先解析「提醒我」。非提醒命令保持原聊天行为。 */
    ipcMain.on('pet3d:chat-submit', (_event, payload) => {
      const text = typeof payload === 'string' ? payload : (payload && payload.text);
      const value=String(text == null ? '' : text).trim();
      if (!value || value.length>2000) return;
      if (self.onChatSubmit(value).handled) return;
      if (self.chatBusy) { self.showBubble('等我把上一句说完。'); return; }
      self.chatBusy=true;
      self.showBubble('我想想。');
      chatRuntime.reply(value).then(answer=>self.showBubble(answer,{kind:'chat'}))
        .catch(error=>self.showBubble(error.message,{kind:'chat'})).finally(()=>{self.chatBusy=false;});
    });

    /* 提醒卡片：10 分钟后再提醒（内存定时器，不改待办） */
    ipcMain.on('pet3d:todo-snooze', (_event, payload) => {
      const p = payload || {};
      self.snoozeReminder(p.text, p.minutes);
    });

    /* 验收通道：与 main.js 的 pet3d:debug 监听器并存（同 channel 多 listener），
     * 只在 LKS_E2E=1 时注册，正常运行是彻底的 no-op。 */
    if (this.debugEnabled) {
      ipcMain.on('pet3d:debug', (_event, cmd) => {
        if (!cmd || cmd.type !== 'todo') return;
        self.onDebug(cmd);
      });
    }
  }

  onChatSubmit(text) {
    // 「陪我专注25分钟」：聊天直接开番茄钟，不进入待办解析
    const focus = parseFocusCommand(text);
    if (focus.isCommand) {
      if (!focus.ok) {
        this.showBubble(FOCUS_UNCLEAR_MESSAGE);
        this.log('chat: 专注时长没听懂');
        return { handled: true, ok: false };
      }
      this.onFocus(focus.minutes);
      this.log('chat: 开始专注 ' + focus.minutes + ' 分钟');
      return { handled: true, ok: true, focusMinutes: focus.minutes };
    }

    const parsed = parseReminderText(text, this.clock());
    if (!parsed.isCommand) return { handled: false };
    if (!parsed.ok) {
      this.showBubble(UNCLEAR_MESSAGE);
      this.log('chat: 时间没听懂 → 提示气泡');
      return { handled: true, ok: false };
    }
    const todo = this.store.add({
      text: parsed.text,
      dueAt: parsed.dueAt,
      remindAt: parsed.remindAt,
      reminderKind: parsed.reminderKind,
    });
    this.showBubble(confirmMessage(parsed));
    this.service.reschedule(this.clock());
    this.broadcast();
    this.log('chat: 添加待办「' + parsed.text + '」' + parsed.reminderKind);
    return { handled: true, ok: true, todo };
  }

  /* ---------------- 只读验收通道 ---------------- */

  onDebug(cmd) {
    const action = String(cmd.action || 'state');
    if (action === 'open') {
      this.window.open();
    } else if (action === 'reset') {
      for (const t of this.store.list()) this.store.remove(t.id);
      this.broadcast();
    } else if (action === 'seed' && Array.isArray(cmd.todos)) {
      for (const t of this.store.list()) this.store.remove(t.id);
      for (const t of cmd.todos) this.store.add(t);
      this.broadcast();
    } else if (action === 'setNow' && cmd.now) {
      const ms = Date.parse(cmd.now);
      if (Number.isFinite(ms)) this.clock = () => ms;
    } else if (action === 'realNow') {
      this.clock = () => Date.now();
    } else if (action === 'restart') {
      // 模拟「重新打开桌宠」：重建服务，重新做启动分类（bootstrap）
      this.service.stop();
      this.service = this._makeService();
      this.service.start();
    } else if (action === 'tick') {
      const r = this.service.tick();
      console.log('[e2e] todo tick ' + JSON.stringify(r));
    } else if (action === 'chat' && cmd.text) {
      const r = this.onChatSubmit(String(cmd.text));
      console.log('[e2e] todo chat ' + JSON.stringify(r));
    }
    console.log('[e2e] todo state ' + JSON.stringify(this.debugState()));
  }

  debugState() {
    return {
      filePath: this.store.filePath,
      clock: new Date(this.clock()).toISOString(),
      petVisible: this.petVisible(),
      panelVisible: Boolean(this.window && this.window.win &&
        !this.window.win.isDestroyed() && this.window.win.isVisible()),
      service: this.service.snapshot(),
    };
  }
}

/* ---------------- 模块级门面：main.js 只认这四个方法 ---------------- */

function init(options) {
  if (!current) current = new TodoFeature(options || {});
  return current.init();
}

function trayItems() {
  return [{
    label: '待办与提醒',
    click: () => { if (current) current.window.open(); },
  }];
}

/** 右键菜单：用 main.js 的 g(label, fn) 包装，保持菜单日志 / 守卫一致 */
function contextItems(wrap) {
  const click = () => { if (current) current.window.open(); };
  return [{
    label: '待办与提醒',
    click: typeof wrap === 'function' ? wrap('待办与提醒', click) : click,
  }];
}

module.exports = { init, trayItems, contextItems };
