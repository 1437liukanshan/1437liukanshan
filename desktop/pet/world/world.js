/* 情景模式世界窗：黑屏中央随机一张刘看山动图，底部是绑了骨的小号刘看山随进度往前走 */
import * as THREE from '/__pet/src/renderer/door/vendor/three.module.js';
import { GLTFLoader } from '/__pet/src/renderer/door/vendor/GLTFLoader.js';

const params = new URLSearchParams(location.search);
const sceneUrl = params.get('scene') || '';
const error = params.get('error') || '';
// 教室和办公室共用这个加载壳：按场景参数显示对应文案
const sceneLabel = /scene=office/.test(sceneUrl) ? '办公室' : '教室';
document.title = `情景模式 · ${sceneLabel}`;

// 中央动图：每次加载随机挑一张（待机 / 打招呼 / 开心 / 犯困 / 思考 / 闲逛）
const MOOD_GIFS = [
  '/__pet/assets/pet/idle.gif',
  '/__pet/assets/pet/greeting.gif',
  '/__pet/assets/pet/happy.gif',
  '/__pet/assets/pet/sleepy.gif',
  '/__pet/assets/pet/thinking.gif',
  '/__pet/assets/pet/wander.gif',
];

const iframe = document.getElementById('scene');
if (iframe) iframe.title = sceneLabel + '场景';
const overlay = document.getElementById('overlay');
const mood = document.getElementById('mood');
const tip = document.getElementById('tip');
const pct = document.getElementById('pct');
const fill = document.getElementById('fill');
const walker = document.getElementById('walker');
const walker3d = document.getElementById('walker3d');
const chrome = document.getElementById('chrome');
const exitButton = document.getElementById('exit');

let loaded = false;
let stopped = false;
let ticker = 0;
let watchdog = 0;
let walker3dApi = null;

// 教室本地加载只要 1 秒多，给个最短停留让「走过去」看得清
const MIN_SHOW_MS = 3200;
const startedAt = performance.now();

function pickMood() {
  mood.src = MOOD_GIFS[Math.floor(Math.random() * MOOD_GIFS.length)];
}

/* ---------------- 3D 走路：绑骨的 GLB + 自带 walking 动画 ---------------- */

async function startWalker3D() {
  const size = 112;
  const renderer = new THREE.WebGLRenderer({ canvas: walker3d, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setSize(size, size, false);
  renderer.setClearAlpha(0);

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x3a3a3a, 2.6));
  const key = new THREE.DirectionalLight(0xffffff, 1.8);
  key.position.set(1.4, 3.0, 2.2);
  scene.add(key);

  const gltf = await new GLTFLoader().loadAsync('/__pet/assets/pet/liukanshan_retry.glb');
  const model = gltf.scene;
  model.rotation.y = Math.PI / 2; // 朝右，和前进方向一致
  scene.add(model);

  const mixer = new THREE.AnimationMixer(model);
  const clip = gltf.animations && gltf.animations[0];
  if (clip) mixer.clipAction(clip).play();

  // 走路动画的根骨骼（Hips）带前向位移：记住静止姿势的位置，每帧只保留上下起伏
  const hips = model.getObjectByName('Hips');
  const restHips = hips ? hips.position.clone() : null;

  function poseAt(seconds) {
    mixer.update(seconds);
    if (hips && restHips) {
      hips.position.x = restHips.x;
      hips.position.z = restHips.z;
    }
    model.updateMatrixWorld(true);
  }

  function measure() {
    const box = new THREE.Box3();
    const point = new THREE.Vector3();
    model.traverse((node) => {
      if (node.isBone) box.expandByPoint(node.getWorldPosition(point));
    });
    // 骨骼在身体内部，再并上网格包围盒，取景才不会被鼻子和耳朵顶出去
    return box.union(new THREE.Box3().setFromObject(model));
  }

  // 先摆出一个走路姿势再量身高，统一缩到 1
  poseAt(0.25);
  const raw = measure();
  const rawHeight = raw.max.y - raw.min.y || 1;
  model.scale.multiplyScalar(1 / rawHeight);
  poseAt(0.0001);

  const box = measure();
  const center = box.getCenter(new THREE.Vector3());
  const boxSize = box.getSize(new THREE.Vector3());
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 200);
  // SkinnedMesh 的真实轮廓比包围盒大一圈，留足边距，别让鼻子和耳朵贴边被裁
  const distance = Math.max(boxSize.y, boxSize.x) * 3.6;
  // 让他站在画布底边上方一点（脚踩进度线），而不是悬在画布中间
  const visibleH = 2 * distance * Math.tan((camera.fov * Math.PI) / 360);
  const targetY = box.min.y + visibleH * 0.42;
  camera.position.set(center.x, targetY, center.z + distance);
  camera.lookAt(center.x, targetY, center.z);

  document.body.dataset.walker = JSON.stringify({
    height: +rawHeight.toFixed(3),
    center: [center.x, center.y, center.z].map((v) => +v.toFixed(3)),
    size: [boxSize.x, boxSize.y].map((v) => +v.toFixed(3)),
    distance: +distance.toFixed(3),
  });

  const clock = new THREE.Clock();
  let alive = true;
  function tick() {
    if (!alive) return;
    mixer.update(clock.getDelta());
    if (hips && restHips) {
      hips.position.x = restHips.x;
      hips.position.z = restHips.z;
    }
    renderer.render(scene, camera);
    requestAnimationFrame(tick);
  }
  tick();

  return {
    stop() {
      alive = false;
      renderer.dispose();
    },
  };
}

/* ---------------- 进度与收尾 ---------------- */

function setProgress(value, text) {
  const clamped = Math.max(0, Math.min(100, value));
  fill.style.width = clamped + '%';
  walker.style.left = clamped + '%';
  walker3d.style.left = clamped + '%';
  pct.textContent = Math.round(clamped) + '%';
  if (typeof text === 'string') tip.textContent = text;
}

function showError(message) {
  loaded = true;
  stopped = true;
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
  clearTimeout(watchdog);
  const remaining = MIN_SHOW_MS - (performance.now() - startedAt);
  if (remaining > 0) {
    setTimeout(finish, remaining);
    return;
  }
  finish();
}

function finish() {
  if (stopped) return;
  stopped = true;
  clearInterval(ticker);
  setProgress(100, '到了。');
  setTimeout(() => {
    document.body.classList.add('ready');
    overlay.classList.add('hidden');
    chrome.hidden = false;
    setTimeout(() => { overlay.style.display = 'none'; }, 460);
    if (window.world) window.world.ready();
  }, 380);
}

function exitWorld() {
  if (window.world) window.world.exit();
}

/* ---------------- 启动 ---------------- */

if (error || !sceneUrl) {
  showError(error || `没有找到${sceneLabel}构建：请在 classroom/ 执行 npm run build，或设置 LKS_CLASSROOM_DIST。`);
} else {
  pickMood();
  if (tip) tip.textContent = `正在进入${sceneLabel}…`;
  setProgress(2, `正在进入${sceneLabel}…`);

  startWalker3D()
    .then((api) => {
      walker3dApi = api;
      walker.style.display = 'none'; // 3D 接管走路，GIF 只做兜底
    })
    .catch((err) => {
      console.warn('[world] 3D 走路加载失败，退回 GIF：', err);
    });

  ticker = setInterval(() => {
    if (stopped) return;
    const t = Math.min(1, (performance.now() - startedAt) / MIN_SHOW_MS);
    setProgress(2 + 88 * t);
  }, 120);

  iframe.addEventListener('load', () => {
    if (loaded) return;
    // 教室同源：等它真的挂出画布再撤黑屏，避免露出一段空页面
    const startedWaiting = Date.now();
    const poll = setInterval(() => {
      let painted = false;
      try {
        const doc = iframe.contentDocument;
        const canvas = doc && doc.querySelector('canvas');
        painted = Boolean(canvas && canvas.width > 0 && canvas.height > 0);
      } catch (e) {
        painted = true;
      }
      if (painted) {
        clearInterval(poll);
        reveal();
      } else if (Date.now() - startedWaiting > 20000) {
        clearInterval(poll);
        reveal();
      }
    }, 120);
  });
  iframe.addEventListener('error', () => {
    showError(`${sceneLabel}页面加载失败，请检查 classroom/dist。`);
  });

  iframe.src = sceneUrl;

  watchdog = setTimeout(() => {
    if (!loaded) showError(`${sceneLabel}加载超时（30 秒）。确认 classroom/dist 已构建，或按 Esc 回到桌面。`);
  }, 30000);
}

exitButton.addEventListener('click', exitWorld);
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    exitWorld();
  }
});
window.addEventListener('beforeunload', () => {
  if (walker3dApi) walker3dApi.stop();
});
