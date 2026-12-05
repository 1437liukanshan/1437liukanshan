/* parseReminderText —— 「提醒我 + 时间 + 事情」的纯函数解析器（零依赖，可单测）
 *
 * 以「提醒我」开头才视为命令：
 *   相对：10分钟后 / 半小时后 / 1小时后 / 2天后  → dueAt = now + X，remindAt = dueAt
 *   绝对：明天9点 / 下午3点 / 12月3日9:00 / 2026-12-03 09:00
 *         → dueAt = 指定本地时间，remindAt = dueAt - 10min
 *   事情 = 时间表达式之后的文本
 *
 * 中文数字：三点 / 十二点半 / 十点一刻 / 十点三刻 / 十二月三日九点 / 两小时后
 *   数字位同时支持阿拉伯数字与中文数字；点半=30分，N刻=N*15分，半X=0.5*X
 *
 * 纯时刻 AM/PM 推断（没有日期、没有上午/下午/晚上/中午、小时 1–11）：
 *   当前小时 >= 12 → 视为 PM（+12）；当前小时 < 12 → 视为 AM（不变）
 *   显式标记优先；带日期保持 24 小时自然读法，不推断
 *   推断后的时间 <= 当前时间 → 顺延到明天
 *
 * 返回：
 *   { ok:false, isCommand:false }            非提醒命令（聊天走原有 stub）
 *   { ok:false, isCommand:true }             是提醒命令但时间没听懂（弹提示气泡）
 *   { ok:true,  isCommand:true, text, dueAt, remindAt, reminderKind, now }
 */
'use strict';

const PREFIX = '提醒我';
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ABSOLUTE_LEAD_MS = 10 * MINUTE;

/** 中文数字（含「两」「〇」）：三 / 十 / 十二 / 二十三 / 零五 → 阿拉伯数字 */
const CN_CHARS = '零〇一二两三四五六七八九十';
const CN_DIGIT = {
  零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4,
  五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
};

/** 阿拉伯小数 / 中文数字 / 半（半小时 → 0.5） */
function toNumber(s) {
  if (s == null || s === '') return NaN;
  if (s === '半') return 0.5;
  if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s);
  const ten = s.indexOf('十');
  if (ten >= 0) {
    const head = ten === 0 ? 1 : CN_DIGIT[s[0]];
    const tail = s.slice(ten + 1);
    if (head === undefined || tail.length > 1) return NaN;
    if (!tail) return head * 10;
    if (CN_DIGIT[tail] === undefined) return NaN;
    return head * 10 + CN_DIGIT[tail];
  }
  let n = 0;
  for (const ch of s) {
    if (CN_DIGIT[ch] === undefined) return NaN;
    n = n * 10 + CN_DIGIT[ch];
  }
  return n;
}

/** 数字位：阿拉伯数字或中文数字（小时 / 月 / 日） */
const NUM = '(?:\\d{1,2}|[' + CN_CHARS + ']{1,3})';
/** 相对时长：阿拉伯数字（可带小数）或「半」或中文数字 */
const AMOUNT_RE = '(?:\\d+(?:\\.\\d+)?|半|[' + CN_CHARS + ']+)';

/** 时刻尾巴：:MM / 点半 / N刻 / NN分 / 中文NN分；整个分钟部分可省略 */
const TAIL =
  '(?:[:：](?<colonMin>\\d{2})' +
  '|点(?:(?<half>半)|(?<quarter>[一二三两1-3])刻' +
  '|(?<arabicMin>\\d{1,2})分?|(?<cnMin>[' + CN_CHARS + ']{1,3})分)?)';

function isReminderCommand(text) {
  return String(text == null ? '' : text).trim().indexOf(PREFIX) === 0;
}

/* ---------------- 陪我专注（番茄钟） ---------------- */
const FOCUS_PREFIX = '陪我专注';

function isFocusCommand(text) {
  return String(text == null ? '' : text).trim().indexOf(FOCUS_PREFIX) === 0;
}

/** 「陪我专注25分钟 / 半小时 / 一个半小时 / 两小时」→ 分钟数 */
function parseFocusCommand(text) {
  const raw = String(text == null ? '' : text);
  if (!isFocusCommand(raw)) return { ok: false, isCommand: false };
  let body = raw.trim().slice(FOCUS_PREFIX.length).trim().replace(/\s+/g, '');
  body = body.replace(/个/g, '');
  if (!body) return { ok: false, isCommand: true, reason: 'empty' };

  let minutes = NaN;
  const halfHour = body.match(/^(一个半|一半|两半|半小时|半)(?:小时|钟头|时)$/);
  if (halfHour) {
    if (halfHour[1] === '一个半' || halfHour[1] === '一半') minutes = 90;
    else if (halfHour[1] === '两半') minutes = 150;
    else minutes = 30;
  } else {
    const m = body.match(/^(\d+(?:\.\d+)?|[零〇一二两三四五六七八九十]{1,3})(小时|钟头|时|分钟|分)$/);
    if (m) {
      const n = toNumber(m[1]);
      minutes = m[2].indexOf('时') >= 0 || m[2] === '钟头' ? n * 60 : n;
    }
  }
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 180) {
    return { ok: false, isCommand: true, reason: 'bad-duration' };
  }
  return { ok: true, isCommand: true, minutes: Math.round(minutes) };
}


/** 上午/下午/晚上/中午 → 24 小时制 */
function to24(hour, meridiem) {
  let h = hour;
  if ((meridiem === '下午' || meridiem === '晚上') && h < 12) h += 12;
  if (meridiem === '中午' && h < 11) h = 12;
  return h;
}

function localDate(y, m, d, h, min) {
  return new Date(y, m - 1, d, h, min, 0, 0).getTime();
}

/** 纯时刻（无日期/无标记）的 AM/PM 推断：小时 1–11 且当前 >= 12 → PM */
function inferHour(rawHour, meridiem, now) {
  if (meridiem || rawHour < 1 || rawHour > 11) return to24(rawHour, meridiem);
  if (now.getHours() >= 12) return rawHour + 12;
  return rawHour;
}

/** 从 TAIL 的命名组还原分钟；点半=30，N刻=N*15 */
function minuteFrom(m) {
  const g = m.groups || {};
  if (g.half) return 30;
  if (g.quarter !== undefined) return toNumber(g.quarter) * 15;
  if (g.colonMin !== undefined) return +g.colonMin;
  if (g.arabicMin !== undefined) return +g.arabicMin;
  if (g.cnMin !== undefined) return toNumber(g.cnMin);
  return 0;
}

/** 从 body 开头解析时间表达式；返回 { length, dueMs, kind } 或 null。
 *  length 是在 body 中消耗的字符数，剩下的一律是「事情」。 */
function parseTimeExpression(body, nowMs) {
  const now = new Date(nowMs);

  /* 1) 相对时间：10分钟后 / 半小时后 / 1小时后 / 30秒后 / 2天后 */
  let m = new RegExp('^(' + AMOUNT_RE + ')\\s*(秒钟|秒|分钟|分|小时|时|天)后').exec(body);
  if (m) {
    const n = toNumber(m[1]);
    if (!Number.isFinite(n)) return null;
    const unit = m[2];
    let ms;
    if (unit.indexOf('天') >= 0) ms = n * DAY;
    else if (unit.indexOf('小') >= 0 || unit === '时') ms = n * HOUR;
    else if (unit.indexOf('分') >= 0) ms = n * MINUTE;
    else ms = n * 1000;
    return { length: m[0].length, dueMs: nowMs + Math.round(ms), kind: 'relative' };
  }

  /* 2) ISO 日期：2026-12-03 09:00（可带秒，T 或空格分隔） */
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::\d{2})?/.exec(body);
  if (m) {
    return {
      length: m[0].length,
      dueMs: localDate(+m[1], +m[2], +m[3], +m[4], +m[5]),
      kind: 'absolute',
    };
  }

  /* 3) 中文日期 + 时刻：12月3日9:00 / 十二月三日九点 / 12月3日下午3点
   *    带日期 → 保持 24 小时自然读法，不做 AM/PM 推断 */
  m = new RegExp(
    '^(' + NUM + ')月(' + NUM + ')[日号]\\s*(?:(上午|下午|晚上|中午)\\s*)?' +
    '(?<hour>' + NUM + ')' + TAIL
  ).exec(body);
  if (m) {
    const month = toNumber(m[1]);
    const day = toNumber(m[2]);
    const hour = to24(toNumber(m.groups.hour), m[3] || '');
    const minute = minuteFrom(m);
    if (![month, day, hour, minute].every(Number.isFinite)) return null;
    const year = now.getFullYear();
    let dueMs = localDate(year, month, day, hour, minute);
    // 明显是去年的日期 → 按明年理解（跨年提醒）
    if (dueMs < nowMs - DAY) dueMs = localDate(year + 1, month, day, hour, minute);
    return { length: m[0].length, dueMs, kind: 'absolute' };
  }

  /* 4) 今天 / 明天 / 后天 + 时刻：明天9点 / 明天9:00 / 明天下午3点
   *    带日期 → 保持 24 小时自然读法，不做 AM/PM 推断 */
  m = new RegExp(
    '^(今天|明天|后天)\\s*(?:(上午|下午|晚上|中午)\\s*)?' +
    '(?<hour>' + NUM + ')' + TAIL
  ).exec(body);
  if (m) {
    const delta = m[1] === '今天' ? 0 : (m[1] === '明天' ? 1 : 2);
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + delta);
    const hour = to24(toNumber(m.groups.hour), m[2] || '');
    const minute = minuteFrom(m);
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
    return {
      length: m[0].length,
      dueMs: localDate(d.getFullYear(), d.getMonth() + 1, d.getDate(), hour, minute),
      kind: 'absolute',
    };
  }

  /* 5) 纯时刻：下午3点 / 三点 / 十二点半 / 十点一刻 / 9点 / 9:30
   *    无标记且小时 1–11 → 按当前 AM/PM 推断；显式标记优先；今天已过则顺延明天 */
  m = new RegExp(
    '^(?:(上午|下午|晚上|中午)\\s*)?(?<hour>' + NUM + ')' + TAIL
  ).exec(body);
  if (m) {
    const rawHour = toNumber(m.groups.hour);
    const hour = inferHour(rawHour, m[1] || '', now);
    const minute = minuteFrom(m);
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
    let dueMs = localDate(now.getFullYear(), now.getMonth() + 1, now.getDate(), hour, minute);
    if (dueMs <= nowMs) dueMs += DAY;
    return { length: m[0].length, dueMs, kind: 'absolute' };
  }

  return null;
}

function parseReminderText(text, nowMs) {
  const raw = String(text == null ? '' : text);
  if (!isReminderCommand(raw)) return { ok: false, isCommand: false };

  const body = raw.trim().slice(PREFIX.length).trim();
  let base = Date.now();
  if (typeof nowMs === 'number' && Number.isFinite(nowMs)) base = nowMs;
  else if (typeof nowMs === 'string') {
    const parsed = Date.parse(nowMs);
    if (Number.isFinite(parsed)) base = parsed;
  } else if (nowMs instanceof Date && Number.isFinite(nowMs.getTime())) {
    base = nowMs.getTime();
  }
  if (!body) return { ok: false, isCommand: true };

  const hit = parseTimeExpression(body, base);
  if (!hit) return { ok: false, isCommand: true };

  const thing = body.slice(hit.length).trim();
  if (!thing) return { ok: false, isCommand: true };

  const dueAt = new Date(hit.dueMs).toISOString();
  const remindAt = new Date(
    hit.kind === 'absolute' ? hit.dueMs - ABSOLUTE_LEAD_MS : hit.dueMs,
  ).toISOString();

  return {
    ok: true,
    isCommand: true,
    text: thing,
    dueAt,
    remindAt,
    reminderKind: hit.kind,
    now: new Date(base).toISOString(),
  };
}

/** 确认气泡：绝对待办带 24 小时制时刻，避免 AM/PM 歧义；相对待办保持原文案 */
function confirmMessage(parsed) {
  const prefix = '好，记下啦：';
  const p = parsed || {};
  const text = String(p.text == null ? '' : p.text);
  if (p.reminderKind !== 'absolute') return prefix + text;
  const d = new Date(p.dueAt);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return prefix + hh + ':' + mm + ' ' + text;
}

module.exports = {
  parseReminderText,
  isReminderCommand,
  isFocusCommand,
  parseFocusCommand,
  confirmMessage,
  ABSOLUTE_LEAD_MS,
  FOCUS_UNCLEAR_MESSAGE: '专注时长没听懂，试试：陪我专注25分钟',
  UNCLEAR_MESSAGE: '没听懂时间，换种说法，比如：提醒我10分钟后喝水',
};
