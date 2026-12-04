/* focus.js —— 只负责收集分钟数，开始/取消交给主进程 */
(function () {
  'use strict';
  const input = document.getElementById('minutes');
  const hint = document.getElementById('hint');
  const presets = document.getElementById('presets');

  function setMinutes(n) {
    const value = Math.max(1, Math.min(180, Math.round(Number(n) || 25)));
    input.value = String(value);
    hint.textContent = '';
    for (const btn of presets.querySelectorAll('button')) {
      btn.classList.toggle('on', Number(btn.dataset.min) === value);
    }
  }

  presets.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-min]');
    if (btn) setMinutes(btn.dataset.min);
  });
  input.addEventListener('input', () => {
    for (const btn of presets.querySelectorAll('button')) btn.classList.remove('on');
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') start();
  });

  function start() {
    const minutes = Number(input.value);
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 180) {
      hint.textContent = '请输入 1–180 分钟';
      return;
    }
    window.focusBridge.start(Math.round(minutes));
  }

  document.getElementById('start').addEventListener('click', start);
  document.getElementById('cancel').addEventListener('click', () => window.focusBridge.cancel());
  window.focusBridge.onPrefill((n) => setMinutes(n));
  setMinutes(25);
})();
