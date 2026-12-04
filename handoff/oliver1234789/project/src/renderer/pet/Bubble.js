/* Bubble —— 气泡 / 聊天面板
 * 只负责「在宠物头顶显示一小块 UI」，不含任何对话逻辑。
 * 聊天入口、安静模式提示、道歉输入都复用它。
 *
 * 带 input 时就是「聊天已打开」：显示输入框 + 发送按钮，且不自动隐藏
 * （否则用户还没输入面板就消失了），面板只占角色头顶区域，不覆盖角色像素。
 */
(function (global) {
  'use strict';

  const LKS = (global.LKS = global.LKS || {});

  class Bubble {
    constructor(root) {
      this.root = root;
      this.hideTimer = 0;
      this.actions = [];
      this.inputEl = null;
      this.inputHandlers = null;
      this.chatOpen = false;
      this.build();
    }

    build() {
      const bubble = document.createElement('div');
      bubble.className = 'bubble';
      bubble.setAttribute('role', 'dialog');
      bubble.setAttribute('aria-live', 'polite');

      const card = document.createElement('div');
      card.className = 'bubble-card';

      const title = document.createElement('p');
      title.className = 'bubble-title';

      const dot = document.createElement('span');
      dot.className = 'bubble-dot';
      title.appendChild(dot);

      const titleText = document.createElement('span');
      title.appendChild(titleText);

      const text = document.createElement('p');
      text.className = 'bubble-text';

      const chat = document.createElement('div');
      chat.className = 'bubble-chat';
      chat.hidden = true;

      const input = document.createElement('input');
      input.className = 'bubble-input';
      input.type = 'text';
      input.autocomplete = 'off';
      input.setAttribute('aria-label', '给看山发消息');
      chat.appendChild(input);

      const send = document.createElement('button');
      send.type = 'button';
      send.className = 'bubble-btn is-primary bubble-send';
      send.textContent = '发送';
      chat.appendChild(send);

      const actions = document.createElement('div');
      actions.className = 'bubble-actions';

      card.append(title, text, chat, actions);
      bubble.appendChild(card);
      this.root.appendChild(bubble);

      this.el = bubble;
      this.titleEl = titleText;
      this.textEl = text;
      this.chatEl = chat;
      this.inputEl = input;
      this.sendEl = send;
      this.actionsEl = actions;

      // 空白区域点击不穿透到宠物（避免误触）；面板定位在角色头顶，
      // 不覆盖角色像素，所以用户继续点宠物仍会走 PointerController 累计点击。
      bubble.addEventListener('pointerdown', (event) => event.stopPropagation());
    }

    get isOpen() {
      return this.el.classList.contains('is-open');
    }

    /** 聊天面板是否处于「已打开」状态（有输入框且未隐藏） */
    get isChatOpen() {
      return this.isOpen && this.chatOpen;
    }

    /**
     * @param {object} options
     * @param {string} options.title
     * @param {string} options.text
     * @param {Array<{label:string, kind?:string, onClick?:Function, closeOnClick?:boolean}>} options.actions
     * @param {number} options.autoHideMs
     * @param {{placeholder?:string, value?:string, onSubmit?:Function, onTyping?:Function, autoFocus?:boolean}|null} options.input
     */
    show(options) {
      const opts = options || {};
      this.clearTimer();
      this.clearInputHandlers();

      this.titleEl.textContent = opts.title || '看山';
      this.textEl.textContent = opts.text || '';

      this.actionsEl.innerHTML = '';
      this.actions = [];

      (opts.actions || []).forEach((action) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'bubble-btn' + (action.kind ? ' is-' + action.kind : '');
        button.textContent = action.label;
        button.addEventListener('click', (event) => {
          event.stopPropagation();
          if (typeof action.onClick === 'function') action.onClick();
          if (action.closeOnClick !== false) this.hide();
        });
        this.actionsEl.appendChild(button);
      });

      this.actionsEl.hidden = this.actionsEl.childElementCount === 0;

      const inputOpts = opts.input || null;
      this.chatOpen = Boolean(inputOpts);
      this.chatEl.hidden = !this.chatOpen;
      this.inputEl.value = inputOpts && inputOpts.value ? String(inputOpts.value) : '';
      this.inputEl.placeholder = inputOpts && inputOpts.placeholder
        ? String(inputOpts.placeholder)
        : '说点什么…';

      if (inputOpts) {
        const onSubmit = typeof inputOpts.onSubmit === 'function' ? inputOpts.onSubmit : null;
        const onTyping = typeof inputOpts.onTyping === 'function' ? inputOpts.onTyping : null;

        const submit = () => {
          if (!onSubmit) return;
          onSubmit(this.inputEl.value);
        };
        const keydown = (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            submit();
          }
        };
        const focus = () => { if (onTyping) onTyping(true); };
        const blur = () => { if (onTyping) onTyping(false); };
        const inputEvent = () => { if (onTyping) onTyping(true); };

        const sendClick = (event) => {
          event.stopPropagation();
          submit();
        };

        this.inputEl.addEventListener('keydown', keydown);
        this.inputEl.addEventListener('focus', focus);
        this.inputEl.addEventListener('blur', blur);
        this.inputEl.addEventListener('input', inputEvent);
        this.sendEl.addEventListener('click', sendClick);
        // 每次 show 都把监听存下来，hide / 下次 show 时完整移除，
        // 否则反复开面板会累积多个 click 监听，按一次发送提交好几次。
        this.inputHandlers = { keydown, focus, blur, inputEvent, send: sendClick };
      }

      this.el.classList.add('is-open');

      // 聊天面板不自动隐藏：用户可能正在打字，8 秒后还要靠「对不起」转回来。
      // 普通提示气泡仍按 autoHideMs 收起。
      if (!inputOpts && opts.autoHideMs > 0) {
        this.hideTimer = window.setTimeout(() => this.hide(), opts.autoHideMs);
      }

      if (inputOpts && inputOpts.autoFocus) {
        try { this.inputEl.focus(); } catch (error) { /* 隐藏窗口里可能不可聚焦 */ }
      }
    }

    clearInputHandlers() {
      if (!this.inputHandlers) return;
      const h = this.inputHandlers;
      this.inputEl.removeEventListener('keydown', h.keydown);
      this.inputEl.removeEventListener('focus', h.focus);
      this.inputEl.removeEventListener('blur', h.blur);
      this.inputEl.removeEventListener('input', h.inputEvent);
      if (h.send) this.sendEl.removeEventListener('click', h.send);
      this.inputHandlers = null;
    }

    hide() {
      this.clearTimer();
      this.clearInputHandlers();
      this.chatOpen = false;
      this.chatEl.hidden = true;
      this.el.classList.remove('is-open');
    }

    clearTimer() {
      if (this.hideTimer) {
        window.clearTimeout(this.hideTimer);
        this.hideTimer = 0;
      }
    }

    destroy() {
      this.clearTimer();
      this.clearInputHandlers();
      this.el.remove();
    }
  }

  LKS.Bubble = Bubble;
})(window);
