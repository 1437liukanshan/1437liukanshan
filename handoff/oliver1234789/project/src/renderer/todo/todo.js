/* todo.js —— 待办面板渲染与交互（只通过 window.todo 白名单桥读写） */
'use strict';

(function () {
  const bridge = window.todo;
  const form = document.getElementById('todo-form');
  const textInput = document.getElementById('todo-text');
  const dueInput = document.getElementById('todo-due');
  const listEl = document.getElementById('todo-list');
  const emptyEl = document.getElementById('todo-empty');
  const countEl = document.getElementById('todo-count');

  function pad(n) { return n < 10 ? '0' + n : String(n); }

  /** datetime-local 需要「本地」的 YYYY-MM-DDTHH:mm，不能用 toISOString（那是 UTC） */
  function toLocalInputValue(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
      'T' + pad(date.getHours()) + ':' + pad(date.getMinutes());
  }

  function formatDue(iso) {
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return '';
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function makeTag(label, expired) {
    const span = document.createElement('span');
    span.className = 'todo-tag' + (expired ? ' is-expired' : '');
    span.textContent = label;
    return span;
  }

  function render(list) {
    const items = Array.isArray(list) ? list : [];
    listEl.textContent = '';
    const now = Date.now();

    for (const t of items) {
      const li = document.createElement('li');
      li.className = 'todo-item' + (t.done ? ' is-done' : '');

      const check = document.createElement('input');
      check.type = 'checkbox';
      check.className = 'todo-check';
      check.checked = Boolean(t.done);
      check.setAttribute('aria-label', '完成');
      check.addEventListener('change', () => {
        bridge.toggle(t.id).then(refresh).catch(() => {});
      });

      const main = document.createElement('div');
      main.className = 'todo-main';
      const text = document.createElement('span');
      text.className = 'todo-text';
      text.textContent = t.text || '（无标题）';
      const meta = document.createElement('div');
      meta.className = 'todo-meta';
      const due = document.createElement('span');
      due.textContent = formatDue(t.dueAt);
      meta.appendChild(due);
      if (t.done) {
        meta.appendChild(makeTag('已完成'));
      } else {
        if (Date.parse(t.dueAt) <= now) meta.appendChild(makeTag('已过期', true));
        meta.appendChild(makeTag(t.reminderKind === 'absolute' ? '提前10分钟' : '到点提醒'));
      }
      main.appendChild(text);
      main.appendChild(meta);

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'todo-del';
      del.textContent = '×';
      del.setAttribute('aria-label', '删除');
      del.addEventListener('click', () => {
        bridge.remove(t.id).then(refresh).catch(() => {});
      });

      li.appendChild(check);
      li.appendChild(main);
      li.appendChild(del);
      listEl.appendChild(li);
    }

    const empty = items.length === 0;
    emptyEl.classList.toggle('is-hidden', !empty);
    const undone = items.filter((t) => !t.done).length;
    countEl.textContent = items.length + ' 项 · 未完成 ' + undone;
  }

  function refresh() {
    if (!bridge) return;
    bridge.list().then(render).catch(() => {});
  }

  // 默认时间：现在 +1 小时（用户可直接改）
  dueInput.value = toLocalInputValue(new Date(Date.now() + 60 * 60 * 1000));

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = String(textInput.value || '').trim();
    const due = String(dueInput.value || '').trim();
    if (!text || !due) return;
    bridge.add({ text: text, dueAt: due, reminderKind: 'absolute' })
      .then(() => {
        textInput.value = '';
        refresh();
      })
      .catch(() => {});
  });

  if (bridge && typeof bridge.onChanged === 'function') bridge.onChanged(render);
  refresh();
})();
