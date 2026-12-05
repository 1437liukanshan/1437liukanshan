/* character3d —— 刘看山 3D 角色预览（独立调试页，不参与桌宠主流程）
 *
 * 只做一件事：加载 assets/pet/liukanshan_retry.glb，透明背景循环播放 GLB 自带的 Walk。
 * 不改骨骼 / 不改权重 / 不改动画，只做「相机取景 + 播放」。
 *
 * 取景用「蒙皮后的真实顶点」而不是 AABB —— 斜视角下包围盒会虚胖，
 * 按包围盒摆相机会让角色实际只有 163px（目标 180px）。
 *
 * 调试参数（URL query）：
 *   frame=8     冻结到第 8 帧（30fps 制，帧号从 1 开始）；不给就正常循环
 *   fps=30      帧号 → 时间的换算基准
 *   speed=1.5   循环播放的倍速
 *   anim=0      选第几个片段（数字）或片段名
 *   height=180  角色可见高度（px，420 窗口下）
 *   x=168       角色水平中心（px），默认 40% 处，右侧留空给门
 *   az=16 el=6  相机方位角 / 仰角（正面略 3/4）
 *   samples=12  取景采样多少帧
 *   guide=1     显示脚底基线
 *
 * 对外：window.__char3d.ready → Promise<api | null>；失败时 canvas 隐藏、回退 2D 待机图。
 */
import * as THREE from '../door/vendor/three.module.js';
import { GLTFLoader } from '../door/vendor/GLTFLoader.js';

const MODEL_URL = new URL('../../../assets/pet/liukanshan_retry.glb', import.meta.url).href;

const PARAMS = new URLSearchParams(location.search);

function num(key, fallback) {
  const raw = PARAMS.get(key);
  if (raw === null || raw === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

const CONFIG = {
  size: 420,
  targetHeightPx: num('height', 180),
  bottomGapPx: num('bottom', 30),
  centerXPx: num('x', 168),
  azimuthDeg: num('az', 16),
  elevationDeg: num('el', 6),
  distance: 10,
  fps: num('fps', 30) || 30,
  speed: num('speed', 1) || 1,
  freezeFrame: PARAMS.get('frame'),
  clipSelector: PARAMS.get('anim'),
  sampleFrames: Math.max(2, Math.round(num('samples', 12))),
  vertexBudget: 4000,
  loadTimeoutMs: 15000,
};

const state = {
  ok: false,
  reason: '',
  error: null,
  clip: '',
  frames: 0,
};

function deg(value) {
  return (value * Math.PI) / 180;
}

function fail(reason, error) {
  state.ok = false;
  state.reason = reason;
  state.error = error || null;
  console.warn('[char3d] 3D 角色不可用，回退 2D 待机图：' + reason, error || '');
  document.body.dataset.fallback = '1';
  const canvas = document.getElementById('character-canvas');
  if (canvas) canvas.classList.add('is-off');
  const fallback = document.getElementById('fallback-pet');
  if (fallback) fallback.classList.add('is-on');
  return null;
}

/* ---------------- 渲染器 / 灯光 ---------------- */

function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(CONFIG.size, CONFIG.size, false);
  renderer.setClearColor(0x000000, 0);
  renderer.setClearAlpha(0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  return renderer;
}

function addLights(scene) {
  // 与门用的同一套光：不加阴影、不加 Bloom
  scene.add(new THREE.HemisphereLight(0xfff8ee, 0x3a332c, 1.15));

  const key = new THREE.DirectionalLight(0xfff4e4, 2.1);
  key.position.set(2.6, 3.4, 4.2);
  scene.add(key);

  const fill = new THREE.DirectionalLight(0xe8efff, 0.85);
  fill.position.set(-3.2, 1.4, 3);
  scene.add(fill);

  const rim = new THREE.DirectionalLight(0xffffff, 0.35);
  rim.position.set(-0.5, 2, -4);
  scene.add(rim);
}

/* ---------------- 模型 ---------------- */

function loadModel(loader, scene) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('GLB 加载超时')), CONFIG.loadTimeoutMs);

    loader.load(
      MODEL_URL,
      (gltf) => {
        clearTimeout(timer);
        scene.add(gltf.scene);
        resolve(gltf);
      },
      undefined,
      (error) => {
        clearTimeout(timer);
        reject(error || new Error('GLB 加载失败'));
      },
    );
  });
}

function pickClip(clips) {
  if (!clips.length) return null;
  const selector = CONFIG.clipSelector;
  if (selector === null) {
    return clips.find((clip) => /walk/i.test(clip.name)) || clips[0];
  }
  const index = Number(selector);
  if (Number.isFinite(index) && clips[index]) return clips[index];
  return clips.find((clip) => clip.name === selector) || clips[0];
}

function findSkinned(root) {
  let found = null;
  root.traverse((node) => {
    if (!found && node.isSkinnedMesh) found = node;
  });
  return found;
}

/**
 * 逐帧遍历蒙皮后的顶点（稀疏采样，够取轮廓用）。
 * skeleton.update() 必须手动调：它只在真正 render 时被调用，
 * 不然拿到的是上一帧的骨骼矩阵。
 */
function eachSampleVertex(model, skinned, mixer, frames, visit) {
  const position = skinned.geometry.getAttribute('position');
  const step = Math.max(1, Math.floor(position.count / CONFIG.vertexBudget));
  const v = new THREE.Vector3();
  let total = 0;

  for (const frame of frames) {
    mixer.setTime(frame / CONFIG.fps);
    model.updateMatrixWorld(true);
    if (skinned.skeleton) skinned.skeleton.update();

    for (let i = 0; i < position.count; i += step) {
      skinned.getVertexPosition(i, v);
      v.applyMatrix4(skinned.matrixWorld);
      visit(v, frame);
      total += 1;
    }
  }

  return { step, total };
}

function frameList(frameCount, wanted) {
  const step = Math.max(1, Math.round(frameCount / wanted));
  const frames = [];
  for (let f = 1; f <= frameCount; f += step) frames.push(f);
  if (frames[frames.length - 1] !== frameCount) frames.push(frameCount);
  return frames;
}

/* ---------------- 对外 ---------------- */

async function start() {
  const canvas = document.getElementById('character-canvas');
  if (!canvas) return fail('缺少 #character-canvas');

  let renderer;
  try {
    renderer = createRenderer(canvas);
  } catch (error) {
    return fail('WebGL 创建失败', error);
  }

  const scene = new THREE.Scene();
  scene.background = null;
  addLights(scene);

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, 60);

  let gltf;
  try {
    gltf = await loadModel(new GLTFLoader(), scene);
  } catch (error) {
    renderer.dispose();
    return fail('GLB 加载失败', error);
  }

  const model = gltf.scene;
  const skinned = findSkinned(model);
  if (!skinned) {
    renderer.dispose();
    return fail('GLB 里没有蒙皮网格');
  }

  const clip = pickClip(gltf.animations || []);
  if (!clip) {
    renderer.dispose();
    return fail('GLB 里没有动画片段');
  }

  const mixer = new THREE.AnimationMixer(model);
  const action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopRepeat, Infinity);
  action.clampWhenFinished = false;
  action.play();

  const frameCount = Math.max(1, Math.round(clip.duration * CONFIG.fps));
  const frames = frameList(frameCount, CONFIG.sampleFrames);

  /* ---- 1) 世界空间轮廓（只用来定相机中心） ---- */
  const worldBox = new THREE.Box3();
  const sampled = eachSampleVertex(model, skinned, mixer, frames, (v) => worldBox.expandByPoint(v));

  /* ---- 2) 相机方向：正面略 3/4 ---- */
  const size = CONFIG.size;
  const center = worldBox.getCenter(new THREE.Vector3());
  const az = deg(CONFIG.azimuthDeg);
  const el = deg(CONFIG.elevationDeg);
  const dir = new THREE.Vector3(
    Math.sin(az) * Math.cos(el),
    Math.sin(el),
    Math.cos(az) * Math.cos(el),
  );
  camera.position.copy(center).addScaledVector(dir, CONFIG.distance);
  camera.lookAt(center);
  camera.updateMatrixWorld(true);

  /* ---- 3) 相机空间里的真实轮廓（不是 AABB） ---- */
  const inv = camera.matrixWorldInverse;
  const extent = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  eachSampleVertex(model, skinned, mixer, frames, (v) => {
    v.applyMatrix4(inv);
    if (v.x < extent.minX) extent.minX = v.x;
    if (v.x > extent.maxX) extent.maxX = v.x;
    if (v.y < extent.minY) extent.minY = v.y;
    if (v.y > extent.maxY) extent.maxY = v.y;
  });

  const camH = extent.maxY - extent.minY;
  const camW = extent.maxX - extent.minX;

  let view = (camH * size) / CONFIG.targetHeightPx;
  // 横向也不许裁：留 8% 余量
  if (camW > view * 0.92) view = camW / 0.92;

  const camCX = (extent.minX + extent.maxX) / 2;
  const wantCX = -view / 2 + (CONFIG.centerXPx / size) * view;
  const wantMinY = (CONFIG.bottomGapPx / size) * view - view / 2;

  camera.translateX(camCX - wantCX);
  camera.translateY(extent.minY - wantMinY);
  camera.left = -view / 2;
  camera.right = view / 2;
  camera.top = view / 2;
  camera.bottom = -view / 2;
  camera.near = 0.05;
  camera.far = CONFIG.distance + 20;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);

  const render = () => renderer.render(scene, camera);

  const status = {
    clip: clip.name,
    duration: +clip.duration.toFixed(4),
    fps: CONFIG.fps,
    frames: frameCount,
    sampledFrames: frames,
    sampledVerts: sampled.total,
    vertexStep: sampled.step,
    worldBox: {
      min: worldBox.min.toArray().map((n) => +n.toFixed(3)),
      max: worldBox.max.toArray().map((n) => +n.toFixed(3)),
    },
    framing: {
      view: +view.toFixed(4),
      camH: +camH.toFixed(4),
      camW: +camW.toFixed(4),
    },
    size,
    targetHeightPx: CONFIG.targetHeightPx,
    centerXPx: CONFIG.centerXPx,
    bottomGapPx: CONFIG.bottomGapPx,
    speed: CONFIG.speed,
  };

  /* ---- 屏幕像素测量（验收用） ---- */
  function measureFrames(list) {
    const saved = Math.max(0, mixer.time);
    const e = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
    const v = new THREE.Vector3();
    eachSampleVertex(model, skinned, mixer, list, (p) => {
      v.copy(p).applyMatrix4(inv);
      if (v.x < e.minX) e.minX = v.x;
      if (v.x > e.maxX) e.maxX = v.x;
      if (v.y < e.minY) e.minY = v.y;
      if (v.y > e.maxY) e.maxY = v.y;
    });
    // 测量会翻动 mixer 时间，测完还原，别干扰正在播的动画
    mixer.setTime(saved);
    model.updateMatrixWorld(true);
    if (skinned.skeleton) skinned.skeleton.update();
    const toPxX = (x) => (x + view / 2) / view * size;
    const toPxY = (y) => (view / 2 - y) / view * size;
    return {
      pxHeight: +((e.maxY - e.minY) / view * size).toFixed(1),
      pxTop: +toPxY(e.maxY).toFixed(1),
      pxBottom: +toPxY(e.minY).toFixed(1),
      pxLeft: +toPxX(e.minX).toFixed(1),
      pxRight: +toPxX(e.maxX).toFixed(1),
      pxCenterX: +((toPxX(e.minX) + toPxX(e.maxX)) / 2).toFixed(1),
      pxRightSpace: +(size - toPxX(e.maxX)).toFixed(1),
    };
  }

  function measure() {
    return measureFrames(frames);
  }

  function measureCurrent() {
    const current = Math.max(1, Math.min(frameCount, Math.round(mixer.time * CONFIG.fps) || 1));
    return measureFrames([current]);
  }

  /* ---- 播放控制 ---- */
  let playing = CONFIG.freezeFrame === null;
  let speed = CONFIG.speed;
  let rafId = 0;
  let lastAt = performance.now();

  function tick(now) {
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - lastAt) / 1000);
    lastAt = now;
    if (!playing) return;
    mixer.update(dt * speed);
    render();
  }

  function setFrame(frame) {
    playing = false;
    const f = Math.max(1, Math.min(frameCount, Math.round(frame)));
    mixer.setTime(f / CONFIG.fps);
    model.updateMatrixWorld(true);
    if (skinned.skeleton) skinned.skeleton.update();
    render();
    return f;
  }

  function play(nextSpeed) {
    if (typeof nextSpeed === 'number' && Number.isFinite(nextSpeed)) speed = nextSpeed;
    playing = true;
    lastAt = performance.now();
    return speed;
  }

  function pause() {
    playing = false;
    return action.time;
  }

  // 调试参数：?guide=1 画脚底基线
  if (PARAMS.get('guide') === '1') document.body.dataset.guide = '1';

  canvas.classList.remove('is-off');
  document.body.dataset.fallback = '0';

  if (CONFIG.freezeFrame !== null) {
    setFrame(Number(CONFIG.freezeFrame) || 1);
  } else {
    mixer.setTime(1 / CONFIG.fps);
    model.updateMatrixWorld(true);
    if (skinned.skeleton) skinned.skeleton.update();
    render();
  }

  rafId = requestAnimationFrame(tick);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) render();
  });

  state.ok = true;
  state.clip = clip.name;
  state.frames = frameCount;
  console.info(
    '[char3d] 就绪：' + clip.name + ' / ' + frameCount + ' 帧 / ' + clip.duration.toFixed(3) + 's',
  );

  return {
    setFrame,
    play,
    pause,
    render,
    measure,
    measureCurrent,
    status,
    frames,
    scene,
    camera,
    renderer,
    model,
    mixer,
    action,
  };
}

window.__char3d = {
  ready: start().catch((error) => fail('初始化异常', error)),
  state,
};
