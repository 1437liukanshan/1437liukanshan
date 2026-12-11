/* 只给验收截图用：把桌面流按固定帧率画到 canvas，再交给主进程写盘。
 * 走 getUserMedia 的 desktop 流（不是 desktopCapturer 逐次抓图），
 * 所以不会像 desktopCapturer 那样每次卡 1.4s。
 */
(function () {
  'use strict';

  const params = new URLSearchParams(location.search);
  const sourceId = params.get('source') || '';
  const intervalMs = Math.max(60, Number(params.get('ms')) || 200);
  // 可选裁剪（DIP 坐标）+ 整数放大：验收脚底 / 门槛这种几像素的细节时用
  const crop = (params.get('crop') || '')
    .split(',')
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n));
  const scale = Math.max(1, Number(params.get('scale')) || 1);
  const hasCrop = crop.length === 4 && crop[2] > 0 && crop[3] > 0;

  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d', { alpha: false });

  navigator.mediaDevices
    .getUserMedia({
      audio: false,
      video: {
        mandatory: {
          chromeMediaSource: 'desktop',
          chromeMediaSourceId: sourceId,
          maxFrameRate: 15,
        },
      },
    })
    .then(async (stream) => {
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();

      // 裁剪参数是 DIP，按「视频宽 / 屏幕 DIP 宽」换算成视频物理像素
      const ratio = video.videoWidth / (window.screen.width || video.videoWidth);
      const sx = hasCrop ? Math.round(crop[0] * ratio) : 0;
      const sy = hasCrop ? Math.round(crop[1] * ratio) : 0;
      const sw = hasCrop ? Math.round(crop[2] * ratio) : video.videoWidth;
      const sh = hasCrop ? Math.round(crop[3] * ratio) : video.videoHeight;

      canvas.width = Math.round(sw * scale);
      canvas.height = Math.round(sh * scale);

      window.cap.ready({ width: canvas.width, height: canvas.height });

      setInterval(() => {
        ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
        window.cap.frame(canvas.toDataURL('image/png'));
      }, intervalMs);
    })
    .catch((error) => {
      window.cap.fail(String((error && error.message) || error));
    });
})();
