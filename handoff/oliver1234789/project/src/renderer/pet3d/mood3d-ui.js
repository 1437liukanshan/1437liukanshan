/* mood3d-ui —— 3D 窗口内的情绪 DOM 呈现层（气泡 / 聊天输入 / 💢）
 *
 * 这一层全是 DOM，和 3D 角色共用同一个透明窗口：
 *   - 角色始终是 pet_mood.glb 的同一套骨架，只切 mesh 可见性，不出现第二个角色
 *   - 气泡 / 💢 是纯展示（pointer-events:none），绝不挡角色点击
 *   - 聊天输入框独立在角色上方的空白区，pointer-events:auto，但不覆盖角色像素
 *   - 提交「对不起」交给 Mood3D.submitChat，由它决定唯一交互退出
 *
 * 纯 DOM、无 THREE 依赖，可被 mood3d-e2e 静态断言与最小 DOM stub 单测。
 */
(function (global) {
  'use strict';

  const LKS = (global.LKS = global.LKS || {});

  function createMoodUI(doc, options) {
    const opts = options || {};
    const onSubmit = opts.onSubmit || function () {};
    const onTyping = opts.onTyping || function () {};
    const onReminderAck = opts.onReminderAck || function () {};
    const onReminderSnooze = opts.onReminderSnooze || function () {};

    const layer = doc.getElementById('mood-layer');
    const bubble = doc.getElementById('mood-bubble');
    const reminder = doc.getElementById('mood-reminder');
    const reminderText = doc.getElementById('mood-reminder-text');
    const reminderOk = doc.getElementById('mood-reminder-ok');
    const reminderSnooze = doc.getElementById('mood-reminder-snooze');
    const chat = doc.getElementById('mood-chat');
    const input = doc.getElementById('mood-chat-input');
    const send = doc.getElementById('mood-chat-send');
    const anger = doc.getElementById('mood-anger');

    function setBubble(text) {
      if (!bubble) return;
      if (text == null || text === '') {
        bubble.hidden = true;
        bubble.textContent = '';
      } else {
        bubble.textContent = String(text);
        bubble.hidden = false;
      }
    }

    function isBubbleVisible() {
      return Boolean(bubble && !bubble.hidden);
    }

    /* ---- 正式提醒：不自动收起，必须点「知道了」 ---- */
    function showReminder(text, options) {
      const value = String(text == null ? '' : text);
      if (!reminder || !reminderText) return;
      const opts = options || {};
      setBubble(''); // 提醒卡片自己就是气泡，避免和普通气泡叠在一起
      if (reminderSnooze) reminderSnooze.hidden = opts.snooze === false;
      reminderText.textContent = value;
      reminder.hidden = false;
    }

    function hideReminder() {
      if (reminder) reminder.hidden = true;
    }

    function isReminderVisible() {
      return Boolean(reminder && !reminder.hidden);
    }

    function getReminderText() {
      return reminder && !reminder.hidden && reminderText ? reminderText.textContent : '';
    }

    /* ---- 摆位：几何全部由 pet3d.js 按「头部投影 + 屏幕可见区」算好，
     *      这里只写样式，不猜位置。三个元素都 pointer-events:none/auto 照旧。 ---- */
    function place(el, left, top, extraClass, on) {
      if (!el || !el.style) return;
      el.style.left = Math.round(left) + 'px';
      el.style.top = Math.round(top) + 'px';
      if (extraClass && el.classList) {
        if (on) el.classList.add(extraClass);
        else el.classList.remove(extraClass);
      }
    }

    /** 气泡：left 是「气泡中心」x（CSS 里 translateX(-50%)），top 是上边缘；
     *  below=true 表示翻到头部下方，小尖角朝上。 */
    function placeBubble(left, top, below) {
      place(bubble, left, top, 'is-below', Boolean(below));
    }
    function placeChat(left, top) {
      place(chat, left, top);
    }
    function placeReminder(left, top, below) {
      place(reminder, left, top, 'is-below', Boolean(below));
    }
    function placeAnger(left, top) {
      place(anger, left, top);
    }
    function rectOf(el) {
      if (!el || typeof el.getBoundingClientRect !== 'function') return null;
      const r = el.getBoundingClientRect();
      return {
        left: +r.left.toFixed(1), top: +r.top.toFixed(1),
        right: +r.right.toFixed(1), bottom: +r.bottom.toFixed(1),
        width: +r.width.toFixed(1), height: +r.height.toFixed(1),
      };
    }
    /** 验收读位：气泡 / 聊天面板 / 💢 在窗口内的 client 矩形 */
    function getRects() {
      return {
        bubble: isBubbleVisible() ? rectOf(bubble) : null,
        reminder: isReminderVisible() ? rectOf(reminder) : null,
        chat: isChatVisible() ? rectOf(chat) : null,
        anger: isAngerVisible() ? rectOf(anger) : null,
      };
    }
    function hitChat(x, y) {
      if (!isChatVisible() || !chat || typeof chat.getBoundingClientRect !== 'function') return false;
      const r = chat.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    }
    function hitBubble(x, y) {
      if (!isBubbleVisible() || !bubble || typeof bubble.getBoundingClientRect !== 'function') return false;
      const r = bubble.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    }
    function hitReminder(x, y) {
      if (!isReminderVisible() || !reminder || typeof reminder.getBoundingClientRect !== 'function') return false;
      const r = reminder.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    }

    function setAnger(on) {
      if (anger) anger.hidden = !on;
    }

    function showChat() {
      if (chat) chat.hidden = false;
    }
    /** open-chat 命令的语义入口：只负责把 3D 窗口内的聊天面板显示出来。
     *  背对拒绝 / 幂等 / 8s 自动转回 /「对不起」道歉都在 Mood3D.openChat() 状态机里，
     *  这里不碰 body / 骨骼 / 计数 / 计时，也不改焦点，保证输入框仍可点。 */
    function openChat() {
      showChat();
    }
    function hideChat() {
      if (chat) chat.hidden = true;
      if (input) input.value = '';
    }
    function isChatVisible() {
      return Boolean(chat && !chat.hidden);
    }
    function getChatText() {
      return input ? input.value : '';
    }
    function getBubbleText() {
      return bubble && !bubble.hidden ? bubble.textContent : '';
    }
    function isAngerVisible() {
      return Boolean(anger && !anger.hidden);
    }

    function submit() {
      const text = getChatText();
      if (input) input.value = '';
      onSubmit(text);
    }

    // 输入框/按钮的事件都 stopPropagation，避免冒泡到 window 的 pointerup 误判成一次角色 tap
    function stop(event) {
      if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
    }

    if (input) {
      input.addEventListener('pointerdown', stop);
      input.addEventListener('mousedown', stop);
      input.addEventListener('keydown', (event) => {
        stop(event);
        if (event.key === 'Enter') submit();
      });
      input.addEventListener('focus', () => onTyping(true));
      input.addEventListener('blur', () => onTyping(false));
      input.addEventListener('input', () => onTyping(true));
    }
    if (send) {
      send.addEventListener('pointerdown', stop);
      send.addEventListener('mousedown', stop);
      send.addEventListener('click', (event) => { stop(event); submit(); });
    }
    if (reminderOk) {
      reminderOk.addEventListener('pointerdown', stop);
      reminderOk.addEventListener('mousedown', stop);
      reminderOk.addEventListener('click', (event) => {
        stop(event);
        hideReminder();
        onReminderAck();
      });
    }
    if (reminderSnooze) {
      reminderSnooze.addEventListener('pointerdown', stop);
      reminderSnooze.addEventListener('mousedown', stop);
      reminderSnooze.addEventListener('click', (event) => {
        stop(event);
        const text = getReminderText();
        hideReminder();
        onReminderSnooze(text, 10);
      });
    }
    if (chat) {
      chat.addEventListener('pointerdown', stop);
      chat.addEventListener('mousedown', stop);
    }

    return {
      layer, bubble, chat, input, send, anger, reminder, reminderText, reminderOk, reminderSnooze,
      setBubble, setAnger, showChat, openChat, hideChat,
      showReminder, hideReminder, isReminderVisible, getReminderText, hitReminder, placeReminder,
      isChatVisible, isBubbleVisible, getChatText, getBubbleText, isAngerVisible,
      hitChat, hitBubble, placeBubble, placeChat, placeAnger, getRects, submit,
    };
  }

  LKS.createMoodUI = createMoodUI;
  if (typeof module !== 'undefined' && module.exports) module.exports = createMoodUI;
})(typeof window !== 'undefined' ? window : globalThis);
