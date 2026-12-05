/* todo-unit.js —— 待办/提醒纯逻辑单测（零依赖、假时钟）
 *
 * 用法：node scripts/todo-unit.js
 * 覆盖：TodoStore CRUD + 重启持久化、parseReminderText 全部示例、
 *       TodoReminderService 的相对/绝对/补话/过期/隐藏/防重复场景。
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');

const ROOT = path.resolve(__dirname, '..');
const TodoStore = require(path.join(ROOT, 'src/main/TodoStore'));
const { parseReminderText, isReminderCommand, UNCLEAR_MESSAGE } =
  require(path.join(ROOT, 'src/main/parseReminderText'));
const TodoReminderService = require(path.join(ROOT, 'src/main/TodoReminderService'));

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lks-todo-unit-'));
const FILE = path.join(DIR, 'todos.json');
const MIN = 60 * 1000;

let pass = 0;
let fail = 0;
function check(name, fn) {
  try {
    fn();
    pass += 1;
    console.log('PASS  ' + name);
  } catch (error) {
    fail += 1;
    console.log('FAIL  ' + name + ' → ' + (error && error.message));
  }
}
const line = (s) => console.log(s);
const at = (y, m, d, h, mi) => new Date(y, m - 1, d, h, mi || 0, 0, 0).getTime();

/** 无真实 timer 的服务：所有检查都手动 tick */
function makeService(store, opts) {
  const o = opts || {};
  let clock = o.now || Date.now();
  let visible = o.visible === undefined ? true : o.visible;
  const bubbles = [];
  const svc = new TodoReminderService({
    store,
    now: () => clock,
    isPetVisible: () => visible,
    showBubble: (text) => bubbles.push(text),
    onChanged: () => {},
    log: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    setTimeout: () => 1,
    clearTimeout: () => {},
  });
  return {
    svc,
    bubbles,
    setNow: (t) => { clock = t; },
    setVisible: (v) => { visible = v; },
    tick: () => svc.tick(),
  };
}

/* ==================== TodoStore ==================== */
line('=== A) TodoStore：字段 / CRUD / 持久化 ===');

check('A1) add 落齐 8 个字段，时间统一 ISO，relative 不提前', () => {
  const s = new TodoStore({ filePath: FILE, now: () => 1000 });
  const t = s.add({ text: '喝水', dueAt: at(2026, 12, 3, 9, 0),
    remindAt: at(2026, 12, 3, 9, 0), reminderKind: 'relative' });
  assert.deepStrictEqual(Object.keys(t).sort(),
    ['alerted', 'createdAt', 'done', 'dueAt', 'id', 'remindAt', 'reminderKind', 'text'].sort());
  assert.strictEqual(t.done, false);
  assert.strictEqual(t.alerted, false);
  assert.strictEqual(t.reminderKind, 'relative');
  assert.strictEqual(t.dueAt, t.remindAt);
  assert.ok(t.dueAt.endsWith('Z') && t.createdAt.endsWith('Z'));
});

const CRUD_FILE = path.join(DIR, 'crud.json');
check('A2) toggle / update / markDone / remove / list', () => {
  const s = new TodoStore({ filePath: CRUD_FILE });
  const a = s.add({ text: 'A', dueAt: at(2026, 12, 3, 9, 0) });
  assert.strictEqual(s.toggle(a.id).done, true);
  assert.strictEqual(s.toggle(a.id).done, false);
  assert.strictEqual(s.update(a.id, { text: 'A2', alerted: true }).text, 'A2');
  assert.strictEqual(s.find(a.id).alerted, true);
  assert.strictEqual(s.markDone(a.id).done, true);
  const b = s.add({ text: 'B', dueAt: at(2026, 12, 4, 9, 0) });
  assert.strictEqual(s.list().length, 2);
  assert.strictEqual(s.remove(b.id), true);
  assert.strictEqual(s.list().length, 1);
  assert.strictEqual(s.remove('nope'), false);
  assert.strictEqual(s.find('nope'), null);
});

check('A3) 重启不丢：新 TodoStore 读同一文件，字段完整', () => {
  const s2 = new TodoStore({ filePath: CRUD_FILE });
  const list = s2.list();
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].text, 'A2');
  assert.strictEqual(list[0].done, true);
  assert.strictEqual(list[0].alerted, true);
  assert.ok(fs.existsSync(FILE));
});

check('A4) dueReminders(now) 只返回到点、未完成、未提醒过的项', () => {
  const s = new TodoStore({ filePath: path.join(DIR, 'due.json') });
  const now = at(2026, 12, 3, 8, 55);
  const due = s.add({ text: '到点', dueAt: at(2026, 12, 3, 9, 0),
    remindAt: at(2026, 12, 3, 8, 50), reminderKind: 'absolute' });
  s.add({ text: '未来', dueAt: at(2026, 12, 3, 12, 0),
    remindAt: at(2026, 12, 3, 11, 50), reminderKind: 'absolute' });
  s.add({ text: '已完成', dueAt: at(2026, 12, 3, 9, 0), done: true });
  assert.deepStrictEqual(s.dueReminders(now).map((t) => t.id), [due.id]);
  s.update(due.id, { alerted: true });
  assert.strictEqual(s.dueReminders(now).length, 0);
});

check('A5) 损坏文件安全降级为空列表', () => {
  const bad = path.join(DIR, 'bad.json');
  fs.writeFileSync(bad, '{ not json');
  assert.deepStrictEqual(new TodoStore({ filePath: bad }).list(), []);
});

/* ==================== parseReminderText ==================== */
line('');
line('=== B) parseReminderText：6 个示例 + 失败 + 非命令 ===');

const NOW = at(2026, 12, 2, 8, 0); // 2026-12-02 08:00 本地

check('B1) 提醒我 10分钟后 喝水 → relative，dueAt=now+10min，remindAt=dueAt', () => {
  const r = parseReminderText('提醒我 10分钟后 喝水', NOW);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.text, '喝水');
  assert.strictEqual(r.reminderKind, 'relative');
  assert.strictEqual(Date.parse(r.dueAt), NOW + 10 * MIN);
  assert.strictEqual(r.remindAt, r.dueAt);
});

check('B2) 无空格「提醒我10分钟后喝水」同样解析', () => {
  const r = parseReminderText('提醒我10分钟后喝水', NOW);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.text, '喝水');
  assert.strictEqual(Date.parse(r.dueAt), NOW + 10 * MIN);
});

check('B3) 提醒我 1小时后 开会 → relative，+60min', () => {
  const r = parseReminderText('提醒我 1小时后 开会', NOW);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.text, '开会');
  assert.strictEqual(Date.parse(r.dueAt), NOW + 60 * MIN);
  assert.strictEqual(r.remindAt, r.dueAt);
});

check('B4) 提醒我 明天9点 开会 → absolute，remindAt = 08:50', () => {
  const r = parseReminderText('提醒我 明天9点 开会', NOW);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.reminderKind, 'absolute');
  assert.strictEqual(r.text, '开会');
  assert.strictEqual(Date.parse(r.dueAt), at(2026, 12, 3, 9, 0));
  assert.strictEqual(Date.parse(r.remindAt), at(2026, 12, 3, 8, 50));
});

check('B5) 提醒我 12月3日9:00 交周报 → absolute，提前 10 分钟', () => {
  const r = parseReminderText('提醒我 12月3日9:00 交周报', NOW);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.text, '交周报');
  assert.strictEqual(Date.parse(r.dueAt), at(2026, 12, 3, 9, 0));
  assert.strictEqual(Date.parse(r.remindAt), at(2026, 12, 3, 8, 50));
});

check('B6) 提醒我 2026-12-03 09:00 交周报 → absolute', () => {
  const r = parseReminderText('提醒我 2026-12-03 09:00 交周报', NOW);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.text, '交周报');
  assert.strictEqual(Date.parse(r.dueAt), at(2026, 12, 3, 9, 0));
  assert.strictEqual(Date.parse(r.remindAt), at(2026, 12, 3, 8, 50));
});

check('B7) 提醒我 下午3点 交材料 → absolute，15:00', () => {
  const r = parseReminderText('提醒我 下午3点 交材料', NOW);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.text, '交材料');
  assert.strictEqual(Date.parse(r.dueAt), at(2026, 12, 2, 15, 0));
  assert.strictEqual(Date.parse(r.remindAt), at(2026, 12, 2, 14, 50));
});

check('B8) 解析失败：是命令但时间听不懂 → 弹固定提示文案', () => {
  const r = parseReminderText('提醒我 随便找个时间 喝水', NOW);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.isCommand, true);
  assert.strictEqual(UNCLEAR_MESSAGE, '没听懂时间，换种说法，比如：提醒我10分钟后喝水');
});

check('B9) 非「提醒我」开头 → 不是命令，聊天保持原行为', () => {
  const r = parseReminderText('今天天气不错', NOW);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.isCommand, false);
  assert.strictEqual(isReminderCommand(' 提醒我10分钟后喝水'), true);
  assert.strictEqual(isReminderCommand('帮我记一下'), false);
});

check('B10) 只有「提醒我」没有时间/事情 → 解析失败', () => {
  assert.strictEqual(parseReminderText('提醒我', NOW).ok, false);
  assert.strictEqual(parseReminderText('提醒我 10分钟后', NOW).ok, false);
});

/* ==================== TodoReminderService ==================== */
line('');
line('=== C) TodoReminderService：提醒规则 / 运行条件 / 防重复 ===');

function absStore(dir, text, dueMs) {
  const s = new TodoStore({ filePath: path.join(DIR, dir), now: () => NOW });
  s.add({ text, dueAt: dueMs, remindAt: dueMs - 10 * MIN, reminderKind: 'absolute' });
  return s;
}
function relStore(dir, text, dueMs) {
  const s = new TodoStore({ filePath: path.join(DIR, dir), now: () => NOW });
  s.add({ text, dueAt: dueMs, remindAt: dueMs, reminderKind: 'relative' });
  return s;
}

check('C1) 验收2：relative 到 dueAt → 「时间到啦，喝水！」', () => {
  const due = NOW + 10 * MIN;
  const s = relStore('c1.json', '喝水', due);
  const h = makeService(s, { now: NOW });
  h.svc.start();
  h.setNow(due - MIN); h.tick();
  assert.deepStrictEqual(h.bubbles, [], '提前 1 分钟不弹');
  h.setNow(due); h.tick();
  assert.deepStrictEqual(h.bubbles, ['时间到啦，喝水！']);
  assert.strictEqual(s.list()[0].done, true);
  assert.strictEqual(s.list()[0].alerted, true);
});

check('C2) 验收8：relative 不提前 10 分钟（提醒时刻前多个 tick 都静默）', () => {
  const due = NOW + 10 * MIN;
  const s = relStore('c2.json', '喝水', due);
  const h = makeService(s, { now: NOW });
  h.svc.start();
  for (let i = 1; i <= 9; i += 1) { h.setNow(NOW + i * MIN); h.tick(); }
  assert.deepStrictEqual(h.bubbles, []);
});

check('C3) 验收4：absolute 08:50 桌宠开着 → 「10分钟后要开会啦！」', () => {
  const due = at(2026, 12, 3, 9, 0);
  const s = absStore('c3.json', '开会', due);
  const h = makeService(s, { now: at(2026, 12, 3, 8, 40) });
  h.svc.start();
  h.setNow(at(2026, 12, 3, 8, 50)); h.tick();
  assert.deepStrictEqual(h.bubbles, ['10分钟后要开会啦！']);
});

check('C4) 验收5：08:54 才打开 → 第一句话「6分钟后要开会啦！」', () => {
  const due = at(2026, 12, 3, 9, 0);
  const s = absStore('c4.json', '开会', due);
  const h = makeService(s, { now: at(2026, 12, 3, 8, 54) });
  h.svc.start(); // bootstrap 记 pendingCatchUp，第一次 tick 走「刚可见」边沿补话
  assert.deepStrictEqual(h.bubbles, ['6分钟后要开会啦！']);
  assert.strictEqual(s.list()[0].alerted, true);
  assert.strictEqual(s.list()[0].done, false);
});

check('C5) 验收6：09:01 才打开 → 自动完成，不弹、不补', () => {
  const due = at(2026, 12, 3, 9, 0);
  const s = absStore('c5.json', '开会', due);
  const h = makeService(s, { now: at(2026, 12, 3, 9, 1) });
  h.svc.start();
  assert.deepStrictEqual(h.bubbles, []);
  assert.strictEqual(s.list()[0].done, true);
  assert.strictEqual(s.list()[0].alerted, false);
});

check('C6) 验收7：退出桌宠到 09:01 再打开 → 不提醒（重启读同一文件）', () => {
  const file = path.join(DIR, 'c6.json');
  const due = at(2026, 12, 3, 9, 0);
  const s1 = new TodoStore({ filePath: file, now: () => NOW });
  s1.add({ text: '交周报', dueAt: due, remindAt: due - 10 * MIN, reminderKind: 'absolute' });
  const h1 = makeService(s1, { now: at(2026, 12, 3, 8, 40) });
  h1.svc.start(); // 08:40 还早，没弹
  assert.deepStrictEqual(h1.bubbles, []);
  // 模拟退出进程：重新从文件加载
  const s2 = new TodoStore({ filePath: file, now: () => NOW });
  const h2 = makeService(s2, { now: at(2026, 12, 3, 9, 1) });
  h2.svc.start();
  assert.deepStrictEqual(h2.bubbles, []);
  assert.strictEqual(s2.list()[0].done, true);
});

check('C7) 运行条件：角色隐藏时不弹，显示后再判断（absolute 补第一句话）', () => {
  const due = at(2026, 12, 3, 9, 0);
  const s = absStore('c7.json', '开会', due);
  const h = makeService(s, { now: at(2026, 12, 3, 8, 40) });
  h.svc.start();
  h.setVisible(false);
  h.setNow(at(2026, 12, 3, 8, 50)); h.tick();
  assert.deepStrictEqual(h.bubbles, [], '隐藏期间不弹');
  h.setVisible(true);
  h.setNow(at(2026, 12, 3, 8, 54)); h.tick();
  assert.deepStrictEqual(h.bubbles, ['6分钟后要开会啦！']);
});

check('C8) 隐藏期间 relative 过期 → 显示后自动完成，不补「剩余分钟」', () => {
  const due = NOW + 10 * MIN;
  const s = relStore('c8.json', '喝水', due);
  const h = makeService(s, { now: NOW });
  h.svc.start();
  h.setVisible(false);
  h.setNow(due + MIN); h.tick();
  assert.deepStrictEqual(h.bubbles, []);
  h.setVisible(true); h.tick();
  assert.deepStrictEqual(h.bubbles, []);
  assert.strictEqual(s.list()[0].done, true);
});

check('C9) 防重复：连续多次 tick 只弹一次气泡（alerted 落盘）', () => {
  const due = at(2026, 12, 3, 9, 0);
  const s = absStore('c9.json', '开会', due);
  const h = makeService(s, { now: at(2026, 12, 3, 8, 40) });
  h.svc.start();
  for (let i = 0; i < 8; i += 1) { h.setNow(at(2026, 12, 3, 8, 51) + i * 1000); h.tick(); }
  assert.strictEqual(h.bubbles.length, 1);
  assert.strictEqual(s.list()[0].alerted, true);
  // 重启后仍不重复
  const s2 = new TodoStore({ filePath: path.join(DIR, 'c9.json') });
  const h2 = makeService(s2, { now: at(2026, 12, 3, 8, 55) });
  h2.svc.start();
  assert.deepStrictEqual(h2.bubbles, []);
});

check('C10) 服务不碰系统通知 / 不后台：只通过注入的 showBubble 输出', () => {
  const s = relStore('c10.json', '喝水', NOW + 10 * MIN);
  let calls = 0;
  const svc = new TodoReminderService({
    store: s, now: () => NOW, isPetVisible: () => true,
    showBubble: () => { calls += 1; }, onChanged: () => {}, log: () => {},
    setInterval: () => 1, clearInterval: () => {},
    setTimeout: () => 1, clearTimeout: () => {},
  });
  svc.start();
  assert.strictEqual(calls, 0);
  svc.stop();
  assert.strictEqual(svc.timer, null);
});

line('');
line('通过 ' + pass + ' / ' + (pass + fail));
try { fs.rmSync(DIR, { recursive: true, force: true }); } catch (_) { /* 临时目录清理失败不影响结论 */ }
process.exitCode = fail ? 1 : 0;
