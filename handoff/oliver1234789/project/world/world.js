/* 情景模式世界窗：黑屏 + 底部加载条，教室在 iframe 里加载完成后淡出黑屏 */
(function () {
  'use strict';

  const params = new URLSearchParams(location.search);
  const sceneUrl = params.get('scene') || '';
  const error = params.get('error') || '';

  const iframe = document.getElementById('scene');
  const overlay = document.getElementById('overlay');
  const tip = document.getElementById('tip');
  const fill = document.getElementById('fill');
  const chrome = document.getElementById('chrome');
  const exitButton = document.getElementById('exit');

  let progress = 0;
  let loaded = false;
  let ticker = 0;
  let watchdog = 0;

  function setProgress(value, text) {
    progress = Math.max(progress, Math.min(100, value));
    fill.style.width = progress + '%';
    if (typeof text === 'string') tip.textContent = text;
  }

  function showError(message) {
    loaded = true;
    clearInterval(ticker);
    clearTimeout(watchdog);
    overlay.classList.add('error');
    fill.style.width = '100%';
    tip.textContent = message;
    chrome.hidden = false;
    if (window.world) window.world.error(message);
  }

  function reveal() {
    if (loaded) return;
    loaded = true;
    clearInterval(ticker);
    clearTimeout(watchdog);
    setProgress(100, '到了。');
    setTimeout(function () {
      document.body.classList.add('ready');
      overlay.classList.add('hidden');
      chrome.hidden = false;
      setTimeout(function () { overlay.style.display = 'none'; }, 460);
      if (window.world) window.world.ready();
    }, 320);
  }

  function exitWorld() {
    if (window.world) window.world.exit();
  }

  if (error || !sceneUrl) {
    showError(error || '没有找到教室构建：请在 classroom/ 执行 npm run build，或设置 LKS_CLASSROOM_DIST。');
  } else {
    setProgress(6, '正在进入教室…');
    const started = performance.now();
    // 教室是整包资源，没有真实进度可拿：先匀速爬到 90%，iframe load 时再收尾
    ticker = setInterval(function () {
      if (loaded) return;
      const seconds = (performance.now() - started) / 1000;
      setProgress(Math.min(90, 6 + seconds * 18));
    }, 120);

    iframe.addEventListener('load', function () {
      if (loaded) return;
      // 教室是同一个源，等它真的挂出画布再撤黑屏：只等 load 会早退，露出一段空页面
      var startedWaiting = Date.now();
      var poll = setInterval(function () {
        var painted = false;
        try {
          var doc = iframe.contentDocument;
          var canvas = doc && doc.querySelector('canvas');
          painted = Boolean(canvas && canvas.width > 0 && canvas.height > 0);
        } catch (error) {
          // 万一同源策略变化，退回按 load 处理
          painted = true;
        }
        if (painted) {
          clearInterval(poll);
          setTimeout(reveal, 480);
        } else if (Date.now() - startedWaiting > 20000) {
          clearInterval(poll);
          reveal();
        }
      }, 120);
    });
    iframe.addEventListener('error', function () {
      showError('教室页面加载失败，请检查 classroom/dist。');
    });

    iframe.src = sceneUrl;

    watchdog = setTimeout(function () {
      if (!loaded) showError('教室加载超时（30 秒）。确认 classroom/dist 已构建，或按 Esc 回到桌面。');
    }, 30000);
  }

  exitButton.addEventListener('click', exitWorld);
  window.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      exitWorld();
    }
  });
})();
