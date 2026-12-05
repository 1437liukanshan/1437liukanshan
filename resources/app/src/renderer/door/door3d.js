/* door3d —— 门窗口里的 3D 门
 *
 * 只用本地资源：assets/door/door_final_colored.glb + ./vendor 里的 Three.js r160。
 * 不用 CDN，Electron 离线可用。
 *
 * 分层（两层各是一个独立的透明 BrowserWindow，画面用同一相机严格对齐）：
 *   - frame 层（door.html）：只画门框 / 门板 / 合页 / 门槛（GLB 模型）+ 开关门动画。
 *     这一层永远压在角色窗口上面，门板关上时的实体像素就是「门板挡住角色」。
 *   - scene 层（door-scene.html）：只画门后暖色房间（拱形后墙/地板/侧壁/拱顶 +
 *     门洞柔光 + stencil 拱形裁切）。这一层永远垫在角色窗口下面，角色走近门口
 *     时房间不会盖住角色 —— 遮挡关系由窗口层级天然保证，不再需要「后墙让位」。
 *   层由页面里的 layer-flag.js（data-layer）设置：window.__DOOR_LAYER__。
 *
 * 约定：
 *   - 透明 WebGL canvas（alpha=0 清屏），窗口本身是 transparent BrowserWindow
 *   - 正交相机，正面略 3/4；GLB 自带的关门位置就是最终位置，不做缩放/贴合
 *   - 只有 PanelPivot 绕自身 Y 轴转；DoorFrame / Hinge1 / Hinge2 / Threshold 都不动
 *   - WebGL 创建失败、GLB 加载失败、超时 —— 都 resolve(null)，
 *     frame 层由 DoorController 回退旧 CSS 门；scene 层则门洞保持透明（不挡流程）
 *
 * 对外只有一个入口：window.__door3d.ready → Promise<api | null>
 */
import * as THREE from './vendor/three.module.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';

const LAYER = window.__DOOR_LAYER__ === 'scene' ? 'scene' : 'frame';

const MODEL_URL = new URL('../../../assets/door/door_final_colored.glb', import.meta.url).href;

/* 桌宠缩放：窗口尺寸 / 门槛 gap 由 loadFile 的 query 驱动，100% 时等于原版 420 / 30。 */
const DOOR_PARAMS = new URLSearchParams(location.search);
function doorNum(key, fallback) {
  const raw = DOOR_PARAMS.get(key);
  if (raw === null || raw === '') return fallback;
  const v = Number(raw);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

const CONFIG = {
  // 相机：正视图（正对门，不做 3/4 侧偏）
  azimuthDeg: 0,
  elevationDeg: 2.5,
  distance: 8,
  // 画面留白：门在 420 窗口里占的高度比例。
  // 角色站姿可见高度 ≈ 179px（idle.gif 260/320 × 220），门做 1.5 倍 ≈ 268px → 268/420 ≈ 0.64
  fill: 0.64,
  // 门槛底边要落在窗口底部上方多少像素 —— 必须与 DoorWindow.BOTTOM_GAP 一致，
  // 否则角色站到门口时脚底会和门槛差几像素
  bottomGapPx: doorNum('bottom', 30),
  size: doorNum('size', 420),
  // 开门角度：+120°（A 方案不变：右铰链、门板朝观众一侧旋出）
  // 90° 时门板几乎侧对镜头看不到面，120° 才能露出门板背面与背面把手
  openAngle: (Math.PI * 2) / 3,
  // 门板背面要看得见：GLB 材质本身是 doubleSided，这里只做兜底
  forceDoubleSidePanel: true,
  // GLB 加载超时：超时就回退旧门，别把开门流程吊死
  loadTimeoutMs: 8000,
};

const state = {
  ok: false,
  reason: '',
  error: null,
  layer: LAYER,
  nodes: {},
};

function fail(reason, error) {
  state.ok = false;
  state.reason = reason;
  state.error = error || null;
  console.warn('[door3d] ' + LAYER + ' 层不可用：' + reason, error || '');
  const canvas = document.getElementById('door-canvas');
  if (canvas) canvas.classList.add('is-off');
  return null;
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/* ---------------- 场景搭建 ---------------- */

function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
  });

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(canvas.clientWidth || 420, canvas.clientHeight || 420, false);
  // 关键：清屏 alpha = 0，窗口透明才有意义
  renderer.setClearColor(0x000000, 0);
  renderer.setClearAlpha(0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  return renderer;
}

function addLights(scene) {
  // 不加阴影、不加 Bloom，只要把 PBR 材质照亮
  const hemi = new THREE.HemisphereLight(0xfff8ee, 0x3a332c, 1.15);
  scene.add(hemi);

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

/* ---------------- 门内空间（只在门洞拱形内出现） ----------------
 *
 * 门洞轮廓取自 DoorPanel 的世界包围盒：宽 ±0.570、底 -0.945、拱脚 0.230、
 * 半圆拱顶 0.800。门内所有东西都满足两条硬约束：
 *   1) 几何本身是「拱形 Shape / 限宽平面」，不是 Box，没有外表面会露到框外；
 *   2) 再套一层 stencil：先写拱形模板 = 1，门内物体只在模板内出像素。
 *      stencil 轮廓比门洞略放大一圈，边缘伸到门框立柱下面被门框盖住，
 *      又远小于门框外缘（x 0.73 / y 0.95），所以门框外永远零像素。
 *
 * 接缝修复（scene 层）：后墙/地板画布的底边从 footY 向下延伸到 floorExtendY，
 * 让门内地板与门槛顶面在屏幕上重叠（门槛在 frame 层，实体像素盖住延伸带），
 * 消掉门槛上缘那条透明缝；延伸带止于门槛底面/门框底缘之上，门框外仍零像素。
 * 墙/地板颜色分界的世界 y 保持原位（floorLine 按延伸后的包围盒换算）。
 */
const INTERIOR = {
  halfWidth: 0.570,
  footY: -0.945,
  springY: 0.230,
  maskScale: 1.028,
  depth: -0.55, // 后墙/画布（门板后面）
  glowDepth: -0.02, // 门洞柔光片（画布前、门板后）
  // 地板底边向下延伸到的世界 y：墙底边投影 ≈ 388.5px，落在门槛顶面（≈382.8）
  // 与门槛底面（≈389.7）之间，被门槛实体完全盖住 —— 地板与门槛重叠、无透明缝
  floorExtendY: -1.01,
  // 纯色渐变，不用贴图
  wallNear: 0xc9a276,
  wallFar: 0xb98a5e,
  floorNear: 0xd8b58a,
  floorFar: 0xa97b52,
  side: 0xb08a62,
  ceil: 0xc7a37a,
  warm: 0xffb070, // 门内暖光（frame 层点光 + scene 层门洞柔光），颜色不改
  floorLine: 0.23, // 地板占门洞下部比例
  sideMix: 0.55, // 左右侧壁比后墙略暗
  ceilMix: 0.45, // 拱顶轻微暖色
  lightIntensity: 1.0,
  glowStrength: 0.18,
};

function srgbVec(hex) {
  // ShaderMaterial 不走 Three 的 colorspace_fragment，直接给最终 sRGB 屏幕值，
  // 避免 Color(hex) 被转成 linear 后整体偏暗。
  return new THREE.Vector3(
    ((hex >> 16) & 255) / 255,
    ((hex >> 8) & 255) / 255,
    (hex & 255) / 255,
  );
}

/** 门洞拱形：矩形直墙 + 半圆顶（圆心在 springY，半径 hw） */
function archShape(hw, footY, springY) {
  const s = new THREE.Shape();
  s.moveTo(-hw, footY);
  s.lineTo(hw, footY);
  s.lineTo(hw, springY);
  s.absarc(0, springY, hw, 0, Math.PI, false);
  s.lineTo(-hw, footY);
  return s;
}

/** ShapeGeometry 的 uv 默认是局部 x/y，归一化到 0..1 给 shader 用 */
function normalizeUv(geometry) {
  geometry.computeBoundingBox();
  const bb = geometry.boundingBox;
  const uv = geometry.attributes.uv;
  const w = bb.max.x - bb.min.x;
  const h = bb.max.y - bb.min.y;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (uv.getX(i) - bb.min.x) / w, (uv.getY(i) - bb.min.y) / h);
  }
  uv.needsUpdate = true;
  return geometry;
}

const INTERIOR_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/** 后墙 + 地板（+ 侧壁/拱顶）：全部是渐变，无贴图、无盒子 */
const INTERIOR_FRAG = `
  precision mediump float;
  uniform vec3 uWallNear, uWallFar, uFloorNear, uFloorFar, uSide, uCeil;
  uniform float uFloorLine, uSideMix, uCeilMix;
  varying vec2 vUv;
  void main() {
    float y = vUv.y;
    // 后墙：靠近门口（下）更亮，往里（上）逐渐压暗
    vec3 wall = mix(uWallNear, uWallFar,
      smoothstep(0.0, 1.0, (y - uFloorLine) / (1.0 - uFloorLine)));
    // 门内暖光源：后墙中下部一团柔和提亮（不只是靠灯）
    float glow = exp(-pow((vUv.x - 0.5) / 0.34, 2.0)
                     -pow((y - 0.36) / 0.30, 2.0));
    wall += vec3(0.045, 0.030, 0.014) * glow;
    // 地板：从门口（下，亮）向里（上，暗）渐变
    vec3 floorCol = mix(uFloorNear, uFloorFar, smoothstep(0.0, uFloorLine, y));
    vec3 col = mix(floorCol, wall,
      smoothstep(uFloorLine - 0.016, uFloorLine + 0.016, y));
    // 左右侧壁比后墙略暗
    float side = smoothstep(0.40, 0.5, abs(vUv.x - 0.5));
    col = mix(col, uSide, side * uSideMix);
    // 拱顶轻微暖色
    float top = smoothstep(0.80, 1.0, y);
    col = mix(col, uCeil, top * uCeilMix);
    gl_FragColor = vec4(col, 1.0);
  }
`;

/** 门洞柔光片：拱形、中心暖亮、边缘透明、Additive */
const GLOW_FRAG = `
  precision mediump float;
  uniform float uOpen, uStrength;
  uniform vec3 uWarm;
  varying vec2 vUv;
  void main() {
    float d = length((vUv - vec2(0.5, 0.40)) / vec2(0.60, 0.70));
    float a = pow(smoothstep(1.0, 0.0, d), 1.35) * uStrength * uOpen;
    gl_FragColor = vec4(uWarm * a, a); // 预乘：Additive + premultipliedAlpha
  }
`;

/* 门口地面光斑由 DOM 层 #door-spot 承担（见 door.css）：
 * 椭圆径向渐变 + 亮暖色低透明度，浅色/深色壁纸下都能稳定地洒出一小片暖光。
 * scene 层窗口只在开门流程可见，光斑常亮即可（关门时窗口已隐藏）。 */

/**
 * 门内空间（scene 层专用）：stencil 拱形掩膜 + 后墙/地板画布 + 门洞柔光。
 * opts.extendFloor=true 时墙底边延伸到 INTERIOR.floorExtendY（接缝修复），
 * 墙/地板颜色分界的世界 y 保持原位。
 */
function buildInterior(scene, opts) {
  const options = opts || {};
  const hw = INTERIOR.halfWidth * INTERIOR.maskScale;
  const glowFootY = INTERIOR.footY - 0.012;
  const wallFootY = options.extendFloor ? INTERIOR.floorExtendY : glowFootY;
  const springY = INTERIOR.springY;
  const bboxTop = springY + hw;

  // 墙/地板分界的世界 y（按原 footY 与 floorLine 定义）；延伸后换算新 floorLine，
  // 保证颜色分界在屏幕上的位置一格不动
  const splitY = glowFootY + INTERIOR.floorLine * (bboxTop - glowFootY);
  const wallFloorLine = (splitY - wallFootY) / (bboxTop - wallFootY);

  // 1) stencil 模板：拱形，只写模板，不写颜色也不写深度
  const maskMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilZPass: THREE.ReplaceStencilOp,
  });
  const mask = new THREE.Mesh(new THREE.ShapeGeometry(archShape(hw, wallFootY, springY), 48), maskMat);
  mask.position.z = 0.02;
  mask.renderOrder = -100;
  scene.add(mask);

  // 门内物体：开启 stencil 测试，但一律 Keep，不改模板值
  const stencil = {
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: THREE.EqualStencilFunc,
    stencilFail: THREE.KeepStencilOp,
    stencilZFail: THREE.KeepStencilOp,
    stencilZPass: THREE.KeepStencilOp,
  };

  // 2) 拱形后墙 + 地板：一张渐变画布，不是 Box，无贴图
  const wallGeo = normalizeUv(new THREE.ShapeGeometry(archShape(hw, wallFootY, springY), 48));
  const wallMat = new THREE.ShaderMaterial({
    vertexShader: INTERIOR_VERT,
    fragmentShader: INTERIOR_FRAG,
    uniforms: {
      uWallNear: { value: srgbVec(INTERIOR.wallNear) },
      uWallFar: { value: srgbVec(INTERIOR.wallFar) },
      uFloorNear: { value: srgbVec(INTERIOR.floorNear) },
      uFloorFar: { value: srgbVec(INTERIOR.floorFar) },
      uSide: { value: srgbVec(INTERIOR.side) },
      uCeil: { value: srgbVec(INTERIOR.ceil) },
      uFloorLine: { value: wallFloorLine },
      uSideMix: { value: INTERIOR.sideMix },
      uCeilMix: { value: INTERIOR.ceilMix },
    },
    ...stencil,
    depthTest: true,
    depthWrite: true,
    side: THREE.DoubleSide,
  });
  const wall = new THREE.Mesh(wallGeo, wallMat);
  wall.position.z = INTERIOR.depth;
  wall.renderOrder = -20;
  scene.add(wall);

  // 3) 门洞柔光片（也被模板裁成拱形）；位置/形状保持原样，不随地板延伸
  const glowGeo = normalizeUv(new THREE.ShapeGeometry(archShape(hw * 0.985, glowFootY, springY), 48));
  const glowMat = new THREE.ShaderMaterial({
    vertexShader: INTERIOR_VERT,
    fragmentShader: GLOW_FRAG,
    uniforms: {
      uOpen: { value: 1 },
      uStrength: { value: INTERIOR.glowStrength },
      uWarm: { value: srgbVec(INTERIOR.warm) },
    },
    ...stencil,
    transparent: true,
    blending: THREE.AdditiveBlending,
    // 让 Additive 输出「预乘 rgb + alpha = a」：gl.blendFunc(ONE, ONE)，
    // 避免非预乘 Additive 把 alpha 写成 a²、柔光被稀释。
    premultipliedAlpha: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const glow = new THREE.Mesh(glowGeo, glowMat);
  glow.position.z = INTERIOR.glowDepth;
  glow.renderOrder = -10;
  scene.add(glow);

  // 4) 门口地面光斑：DOM 层，scene 层窗口只在开门流程可见，常亮
  const spotEl = document.getElementById('door-spot');
  if (spotEl) spotEl.style.opacity = '1';

  return { wall, glow, mask };
}

function frameCamera(camera, box) {
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());

  // 正交视口：正方形，按门的高度留白
  const view = Math.max(size.y, size.x) / CONFIG.fill;

  // 门槛底边对齐到「窗口底部上方 bottomGapPx」，和旧 CSS 门 / 角色脚底基线一致。
  // 按包围盒中心算一次底边的屏幕坐标，再把视图整体平移过去（不改模型）。
  const screenY = ((center.y + view / 2 - box.min.y) / view) * CONFIG.size;
  const targetY = CONFIG.size - CONFIG.bottomGapPx;
  center.y += ((targetY - screenY) / CONFIG.size) * view;

  const az = THREE.MathUtils.degToRad(CONFIG.azimuthDeg);
  const el = THREE.MathUtils.degToRad(CONFIG.elevationDeg);
  const d = CONFIG.distance;

  camera.position.set(
    center.x + Math.sin(az) * Math.cos(el) * d,
    center.y + Math.sin(el) * d,
    center.z + Math.cos(az) * Math.cos(el) * d,
  );
  camera.lookAt(center);

  camera.left = -view / 2;
  camera.right = view / 2;
  camera.top = view / 2;
  camera.bottom = -view / 2;
  camera.near = 0.05;
  camera.far = d + 20;
  camera.updateProjectionMatrix();

  return { center, size, view };
}

function loadModel(loader) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('GLB 加载超时')), CONFIG.loadTimeoutMs);

    loader.load(
      MODEL_URL,
      (gltf) => {
        clearTimeout(timer);
        resolve(gltf.scene);
      },
      undefined,
      (error) => {
        clearTimeout(timer);
        reject(error || new Error('GLB 加载失败'));
      },
    );
  });
}

/* ---------------- 对外 ---------------- */

async function start() {
  const canvas = document.getElementById('door-canvas');
  if (!canvas) return fail('缺少 #door-canvas');

  let renderer;
  try {
    renderer = createRenderer(canvas);
  } catch (error) {
    return fail('WebGL 创建失败', error);
  }

  const scene = new THREE.Scene();
  scene.background = null;
  addLights(scene);

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, 30);

  let model;
  try {
    model = await loadModel(new GLTFLoader());
  } catch (error) {
    renderer.dispose();
    return fail('GLB 加载失败', error);
  }

  /* scene 层只借 GLB 的包围盒对齐相机，模型本身绝不加入场景（无第二扇门）；
   * frame 层把模型加入场景，只画门框/门板/合页/门槛，不画门内空间。 */
  const box = new THREE.Box3().setFromObject(model);
  if (LAYER === 'frame') scene.add(model);
  frameCamera(camera, box);

  if (LAYER === 'scene') {
    buildInterior(scene, { extendFloor: true });
    canvas.classList.remove('is-off');

    // 静态暖色房间：窗口从隐藏变可见时补一帧（WebGL 后备缓冲可能已被丢弃）
    const renderScene = () => renderer.render(scene, camera);
    renderScene();
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) renderScene();
    });

    state.ok = true;
    console.info('[door3d] scene 层就绪（门后暖色房间，墙底边已延伸过门槛）');
    return {
      layer: LAYER,
      render: renderScene,
      open: () => Promise.resolve(),
      close: () => Promise.resolve(),
      getScene: () => scene,
      getCamera: () => camera,
      getRenderer: () => renderer,
      getAngles: () => ({ closed: 0, open: 0, current: 0 }),
      getConfig: () => CONFIG,
      getState: () => state,
    };
  }

  /* ---------------- frame 层：门框 / 门板 / 合页 / 门槛 + 开关门动画 ---------------- */

  const pivot = model.getObjectByName('PanelPivot');
  if (!pivot) {
    renderer.dispose();
    return fail('GLB 里没有 PanelPivot 节点');
  }

  // GLB 自带的关门位置就是最终位置：只把它记下来，不缩放、不重排
  const closedAngle = pivot.rotation.y;
  const openAngle = closedAngle + CONFIG.openAngle;

  state.nodes = {
    frame: model.getObjectByName('DoorFrame'),
    panel: model.getObjectByName('DoorPanel'),
    pivot,
    hinge1: model.getObjectByName('Hinge1'),
    hinge2: model.getObjectByName('Hinge2'),
    threshold: model.getObjectByName('Threshold'),
  };

  // 门内一盏点光：只照门板/门框（frame 层没有别的可照），随开门度渐亮
  const lamp = new THREE.PointLight(INTERIOR.warm, 0, 3.0, 2);
  lamp.position.set(0, 0.36, -0.42);
  lamp.castShadow = false;
  scene.add(lamp);

  /** 开门度 0..1 → 门内暖光强度曲线（刚开一条缝时不立刻全亮） */
  function doorOpenEase(angle) {
    const span = openAngle - closedAngle;
    const raw = span === 0 ? 0 : Math.min(1, Math.max(0, (angle - closedAngle) / span));
    return raw * raw * (3 - 2 * raw);
  }

  // 门板「自由边」（关门时离铰链最远的那条竖边）在 pivot 局部坐标里的位置。
  let edgeLocal = null;
  if (state.nodes.panel) {
    model.updateMatrixWorld(true);
    const panelBox = new THREE.Box3().setFromObject(state.nodes.panel);
    if (!panelBox.isEmpty()) {
      edgeLocal = pivot.worldToLocal(new THREE.Vector3(
        panelBox.min.x,
        (panelBox.min.y + panelBox.max.y) / 2,
        (panelBox.min.z + panelBox.max.z) / 2,
      ));
    }
  }

  const edgeWorld = new THREE.Vector3();
  function edgeScreenX() {
    if (!edgeLocal) return null;
    edgeWorld.copy(edgeLocal);
    pivot.localToWorld(edgeWorld);
    edgeWorld.project(camera);
    const width = canvas.clientWidth || CONFIG.size;
    return (edgeWorld.x * 0.5 + 0.5) * width;
  }

  /** 逐帧上报门板自由边（主进程在旧裁剪流程里才用，无人监听时是无害的上报） */
  function publishEdge() {
    if (!edgeLocal) return;
    const api = typeof window !== 'undefined' ? window.doorApi : null;
    if (!api || typeof api.edge !== 'function') return;
    const x = edgeScreenX();
    if (typeof x === 'number' && Number.isFinite(x)) api.edge(x);
  }

  /**
   * 门槛几何测量（只读，不改渲染）：
   * 门槛顶面 / 底面在门窗口内的 CSS y。
   */
  function measureThreshold() {
    const threshold = state.nodes.threshold;
    if (!threshold) return null;
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(threshold);
    if (box.isEmpty()) return null;

    const cx = (box.min.x + box.max.x) / 2;
    const cz = (box.min.z + box.max.z) / 2;
    const width = canvas.clientWidth || CONFIG.size;
    const screenY = (y) => {
      const p = new THREE.Vector3(cx, y, cz).project(camera);
      return +((1 - (p.y * 0.5 + 0.5)) * width).toFixed(2);
    };

    const topY = screenY(box.max.y);
    const bottomY = screenY(box.min.y);
    return {
      topY,
      bottomY,
      // 屏幕 y 向下：顶面数值更小，差值就是需要抬升的像素
      liftPx: +(bottomY - topY).toFixed(2),
      windowSize: width,
      bottomGapPx: CONFIG.bottomGapPx,
    };
  }

  // 门转到 120° 时看到的是门板背面。GLB 里 DoorPanel 的材质已经是 doubleSided，
  // 这里只在检测到单面时才补 DoubleSide —— 只碰 DoorPanel，不动模型、不动其它部件。
  if (CONFIG.forceDoubleSidePanel && state.nodes.panel) {
    state.nodes.panel.traverse((node) => {
      if (!node.isMesh) return;
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      mats.forEach((mat) => {
        if (!mat) return;
        if (mat.side !== THREE.DoubleSide) {
          mat.side = THREE.DoubleSide;
          mat.needsUpdate = true;
          console.info('[door3d] DoorPanel 材质改为 DoubleSide：' + mat.name);
        }
      });
    });
  }

  canvas.classList.remove('is-off');

  /* ---- 动画：rAF 驱动，另配一个兜底定时器保证一定收尾 ---- */
  let rafId = 0;
  let fallbackTimer = 0;
  let animToken = 0;

  function render() {
    // 门内光随门板角度渐亮/渐暗：不额外开定时器，也不改开门时序
    lamp.intensity = INTERIOR.lightIntensity * doorOpenEase(pivot.rotation.y);
    renderer.render(scene, camera);
    publishEdge();
  }
  render();

  function clearAnim() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (fallbackTimer) {
      clearTimeout(fallbackTimer);
      fallbackTimer = 0;
    }
  }

  function animateTo(target, durationMs) {
    clearAnim();
    animToken += 1;
    const token = animToken;

    const from = pivot.rotation.y;
    const duration = Math.max(0, Number(durationMs) || 0);

    if (duration === 0 || Math.abs(target - from) < 1e-4) {
      pivot.rotation.y = target;
      render();
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      const startedAt = performance.now();

      const finish = () => {
        if (token !== animToken) return;
        clearAnim();
        pivot.rotation.y = target;
        render();
        resolve();
      };

      const tick = () => {
        rafId = 0;
        if (token !== animToken) {
          resolve();
          return;
        }
        const t = Math.min(1, (performance.now() - startedAt) / duration);
        pivot.rotation.y = from + (target - from) * easeInOutCubic(t);
        render();
        if (t < 1) rafId = requestAnimationFrame(tick);
        else finish();
      };

      rafId = requestAnimationFrame(tick);

      // 透明窗口 / 被遮挡时 rAF 可能停摆：到点直接落位，别把开门流程吊死
      fallbackTimer = setTimeout(() => {
        fallbackTimer = 0;
        if (token !== animToken) return;
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        pivot.rotation.y = target;
        render();
        resolve();
      }, duration + 400);
    });
  }

  function open(options) {
    const opts = options || {};
    return animateTo(openAngle, typeof opts.duration === 'number' ? opts.duration : 1200);
  }

  function close(options) {
    const opts = options || {};
    return animateTo(closedAngle, typeof opts.duration === 'number' ? opts.duration : 700);
  }

  // 窗口从隐藏变可见时补一帧：WebGL 的后缓冲可能已被丢弃，避免出现空白
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) render();
  });

  state.ok = true;
  console.info('[door3d] frame 层就绪（' + MODEL_URL.split('/').pop() + '）');

  return {
    layer: LAYER,
    open,
    close,
    render,
    getScene: () => scene,
    getCamera: () => camera,
    getRenderer: () => renderer,
    getPivot: () => pivot,
    getAngles: () => ({ closed: closedAngle, open: openAngle, current: pivot.rotation.y }),
    getConfig: () => CONFIG,
    getState: () => state,
    getThreshold: measureThreshold,
  };
}

/* 模块一执行就挂好 Promise，页面脚本据此等待/回退 */
window.__door3d = {
  ready: start().catch((error) => fail('初始化异常', error)),
  state,
};
