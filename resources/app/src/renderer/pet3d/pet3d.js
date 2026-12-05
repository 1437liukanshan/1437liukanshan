/* pet3d —— 桌宠的 3D 角色窗口（Walk 驱动的入场/退场）
 *
 * 只负责「把角色画在该画的位置、朝着该朝的方向、按给定速度播放 Walk」，
 * 位移（窗口移动）全部由主进程 src/main/CharacterFlow.js 决定。
 *
 * 关键约定：
 *   - 脚底锚点固定在窗口底边上方 FOOT_INSET(30) px 的水平中线上，
 *     和门窗口的门槛锚点同一套定义，主进程只要把两个锚点对齐即可
 *   - 朝向用 yaw 表达任意角度：yaw = atan2(-dy, dx) + modelYawOffset
 *     （屏幕 dx/dy，y 向下；模型的正面轴实测不是 -Z，用 modelYawOffset 校准）
 *   - 步速匹配：timeScale = 速度(px/s) × 周期(s) ÷ 每周期位移(px)，避免滑步
 *
 * 指令（来自主进程，见 pet3d-preload.js）：
 *   { type:'place', yaw }             只摆姿势不动
 *   { type:'walk', dx, dy, speed }    朝 (dx,dy) 走，按 speed(px/s) 匹配动画
 *   { type:'idle', yaw }              停在原地待机
 */
import * as THREE from '../door/vendor/three.module.js';
import { GLTFLoader } from '../door/vendor/GLTFLoader.js';

// 合体情绪模型：body_normal / body_happy / body_annoyed 三个 mesh 共享
// 同一套 24 骨骼 Armature、同一 skin、同一 Walking 动画；运行时只切 visible，
// 不重新绑骨、不生成第二个角色。body_normal 的几何与旧 liukanshan_retry.glb 的
// char1 完全一致（90198 顶点），所以取景 / 脚底锚点 / 2D 对位 / 跳跃 pose 零回归。
const MODEL_URL = new URL('../../../assets/pet/pet_mood.glb', import.meta.url).href;
const BODY_KEYS = ['body_normal', 'body_happy', 'body_annoyed'];
const PARAMS = new URLSearchParams(location.search);

function num(key, fallback) {
  const raw = PARAMS.get(key);
  if (raw === null || raw === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

const SIZE = Math.max(120, Math.round(num('size', 420)));
// 420 窗口下角色可见高度 180px；小窗口按比例缩，保证锚点关系不变
// 420 窗口下角色可见高度 180px；小窗口按比例缩，保证锚点关系不变。
// 取景用的是「所有 Walk 采样帧的联合包围盒」，比单帧站立高一点；
// 所以基准取 181，让 Idle 站姿实测落在 178–180px（分辨率 420 时）。
const CHAR_HEIGHT_PX = num('height', Math.round((181 * SIZE) / 420));
// 桌宠缩放系数：气泡 / 聊天 / 专注 GIF 的锚点偏移按同一比例缩放，100% 时 = 1。
const UI_SCALE = num('scale', 1);

const CONFIG = {
  size: SIZE,
  charHeightPx: CHAR_HEIGHT_PX,
  footInset: num('foot', 30),
  azimuthDeg: num('az', 0),
  // 仰角必须为 0：有仰角时「深度」会换算成屏幕 Y，转身时脚底会在基线上下来回漂 5–8px
  elevationDeg: num('el', 0),
  distance: 10,
  fps: num('fps', 30) || 30,
  // 模型正面轴校准：正面是 +Z 时 ≈ +90°；若实测是 +X 则填 0
  modelYawOffset: (num('yawOffset', 90) * Math.PI) / 180,
  speed: num('speed', 180),
  // 待机呼吸：只做竖直缩放，绕脚底原点 => 脚不动
  breath: PARAMS.get('breath') !== '0',
  breathPeriod: num('breathPeriod', 3.4),
  breathAmp: num('breathAmp', 0.01),
  // 角色暖边：只从后侧来的弱轮廓光，不再当正面主光把身体染黄
  warmLight: PARAMS.get('warm') !== '0',
  warmIntensity: num('warmIntensity', 0.55),
  // 贴地接触阴影：两层（深影 + 极淡亮边），任何壁纸都读得出来
  shadow: PARAMS.get('shadow') !== '0',
  shadowDark: num('shadowDark', 0.26),
  // 深色壁纸下深影会消失，靠这层极淡亮边把轮廓托住；浅色壁纸下几乎不可见
  shadowLight: num('shadowLight', 0.18),
  // 转身缓动：越大越快（14 ≈ 200ms 内到位）
  yawEase: num('yawEase', 14),
  // 3D Idle 站位：左前 3/4（右前 3/4 的镜像 —— 鼻子朝画面左、身体仍略正对镜头）。
  // 这是最终 rotation.y（度），setYawRad 内部会再减 modelYawOffset 换算。
  idleYawDeg: num('idleYaw', -45),
  // 待机小动作：只动脊柱以上（腿和脚是 Hips 的子节点，脊柱以上与腿无关 => 脚绝对不动）
  sway: PARAMS.get('sway') !== '0',
  swayDeg: num('swayDeg', 1.1),
  swayPeriod: num('swayPeriod', 7.6),
  headDeg: num('headDeg', 3.2),
  headPeriod: num('headPeriod', 9.8),
  headTiltDeg: num('headTiltDeg', 1.0),
  // 逐像素命中：读最后一帧的 alpha（角色不透明 = 255，接触阴影最亮也才 ~66）
  hitAlpha: num('hitAlpha', 90),
  // ?interactive=1 才绑鼠标/右键/拖拽：入场走位用的窗口不需要交互
  interactive: PARAMS.get('interactive') === '1',
  vertexBudget: 4000,
  sampleFrames: 12,
  loadTimeoutMs: 15000,
};

const state = {
  ok: false,
  reason: '',
  mode: 'idle',
  yaw: 0,
  speed: 0,
  timeScale: 1,
  clip: '',
  stride: 0,
  stridePerCyclePx: 0,
};

function deg(value) {
  return (value * Math.PI) / 180;
}

function fail(reason, error) {
  state.ok = false;
  state.reason = reason;
  document.body.dataset.fallback = '1';
  const canvas = document.getElementById('pet3d-canvas');
  if (canvas) canvas.classList.add('is-off');
  console.warn('[pet3d] 不可用：' + reason, error || '');
  return null;
}

/* ---------------- 渲染器 / 灯光 ---------------- */

function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    // 逐像素命中要读「最后一帧」的 alpha：不保留 drawingBuffer 的话，
    // 合成之后 buffer 会被清掉，readPixels 永远读到 0。
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(CONFIG.size, CONFIG.size, false);
  renderer.setClearColor(0x000000, 0);
  renderer.setClearAlpha(0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  return renderer;
}

function addLights(scene) {
  // 角色色温：主光 / 补光改中性微冷，让 3D 身体接近 2D idle 的冷白。
  // 暖光（0xffb070）只从后侧做一圈很弱的轮廓，不再当左前方的正面主光。
  // 门内暖光由门窗口自己那盏负责，不投到角色身上。
  const hemi = new THREE.HemisphereLight(0xf4f7ff, 0x303844, 1.15);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xfff6ee, 2.1);
  key.position.set(2.6, 3.4, 4.2);
  scene.add(key);

  const fill = new THREE.DirectionalLight(0xdfe9ff, 1.0);
  fill.position.set(-3.2, 1.4, 3);
  scene.add(fill);

  const rim = new THREE.DirectionalLight(0xffffff, 0.35);
  rim.position.set(-0.5, 2, -4);
  scene.add(rim);

  if (CONFIG.warmLight) {
    const warm = new THREE.PointLight(0xffb070, CONFIG.warmIntensity, 3.5, 2);
    // 侧后方：相机在 +Z，模型正面 +Z，z 取负才只勾到轮廓
    warm.position.set(-0.6, 1.4, -1.8);
    scene.add(warm);
  }
}

/** 径向渐变贴图（白色 + alpha 衰减），给贴地阴影用 */
function makeBlobTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const g = canvas.getContext('2d');
  const gradient = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.35, 'rgba(255,255,255,0.88)');
  gradient.addColorStop(0.7, 'rgba(255,255,255,0.3)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gradient;
  g.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * 贴地接触阴影：相机是正交且仰角 0，地面平面会看成一条线，
 * 所以用「正对相机的椭圆」贴在脚底后方，看起来就是一坨落在桌面上的软影。
 * 两层：深影（浅色壁纸靠它贴地）+ 极淡亮边（深色壁纸靠它托轮廓）。
 */
function addContactShadow(parent, worldBox) {
  if (!CONFIG.shadow) return null;

  const texture = makeBlobTexture();
  const width = (worldBox.max.x - worldBox.min.x) * 0.86;
  const height = width * 0.26;
  const z = worldBox.min.z - 0.15;

  const make = (color, opacity, scaleMul, order) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: texture,
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        depthTest: false,
      }),
    );
    mesh.scale.set(width * scaleMul, height * scaleMul, 1);
    mesh.position.set(0, -0.02, z);
    mesh.renderOrder = order;
    parent.add(mesh);
    return mesh;
  };

  make(0x000000, CONFIG.shadowDark, 1, -2);
  make(0xffffff, CONFIG.shadowLight, 1.35, -3);
  return texture;
}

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

/**
 * 找到三个 body mesh（按 glTF node 名），并确认它们共享同一套 skeleton。
 * GLTFLoader 会把 node.name 挂到对象上；三个 body node 都指向同一个 skin(0)，
 * 因此加载后三者 .skeleton 是同一个 Skeleton 实例 —— 这是「只切 visible、
 * 不重新绑骨」的前提。任缺其一 / 骨架不一致都返回 null，由 start() 报错停止。
 */
function findBodies(root) {
  const byName = {};
  root.traverse((node) => {
    if (!node.isSkinnedMesh) return;
    // GLTFLoader 会 sanitize / 去重名字（body_normal_1 之类），三种口径都认。
    const label = node.name || '';
    const raw = (node.userData && node.userData.name) || '';
    for (const key of BODY_KEYS) {
      if (byName[key]) continue;
      if (label === key || raw === key || label.indexOf(key + '_') === 0) {
        byName[key] = node;
      }
    }
  });
  for (const key of BODY_KEYS) {
    if (!byName[key]) return null;
  }
  // 三个 body node 都指向同一个 skin(0)，getDependency 缓存保证拿到同一个 Skeleton 实例。
  const base = byName.body_normal.skeleton;
  if (!base) return null;
  for (const key of BODY_KEYS) {
    const mesh = byName[key];
    if (mesh.skeleton !== base) return null;
    if (!mesh.geometry.getAttribute('position')) return null;
  }
  // 记录三个 mesh 的原始变换，供验收断言「只切 visible，不动 position/scale/rotation」。
  const transformOf = (mesh) => ({
    position: mesh.position.toArray().map((v) => +v.toFixed(6)),
    rotation: mesh.rotation.toArray().slice(0, 3).map((v) => +v.toFixed(6)),
    scale: mesh.scale.toArray().map((v) => +v.toFixed(6)),
  });
  return {
    byName,
    normal: byName.body_normal,
    happy: byName.body_happy,
    annoyed: byName.body_annoyed,
    skeleton: base,
    bones: base.bones ? base.bones.length : 0,
    sameSkeleton: true,
    transforms: {
      body_normal: transformOf(byName.body_normal),
      body_happy: transformOf(byName.body_happy),
      body_annoyed: transformOf(byName.body_annoyed),
    },
  };
}

function eachSampleVertex(model, skinned, mixer, frames, visit) {
  const position = skinned.geometry.getAttribute('position');
  const step = Math.max(1, Math.floor(position.count / CONFIG.vertexBudget));
  const v = new THREE.Vector3();

  for (const frame of frames) {
    mixer.setTime(frame / CONFIG.fps);
    model.updateMatrixWorld(true);
    if (skinned.skeleton) skinned.skeleton.update();
    for (let i = 0; i < position.count; i += step) {
      skinned.getVertexPosition(i, v);
      v.applyMatrix4(skinned.matrixWorld);
      visit(v, frame);
    }
  }
}

function frameList(frameCount, wanted) {
  const step = Math.max(1, Math.round(frameCount / wanted));
  const frames = [];
  for (let f = 1; f <= frameCount; f += step) frames.push(f);
  if (frames[frames.length - 1] !== frameCount) frames.push(frameCount);
  return frames;
}

/* ---------------- 主轴：加载 + 取景 + 步幅标定 ---------------- */

async function start() {
  const canvas = document.getElementById('pet3d-canvas');
  if (!canvas) return fail('缺少 #pet3d-canvas');
  const focusWork = document.getElementById('focus-work');
  const focusTimerEl = document.getElementById('focus-timer');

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
  const bodies = findBodies(model);
  if (!bodies) {
    // 硬失败：找不到三个同骨架 body 就报错停下，不用 2D 兜底、不继续
    console.error('[pet3d] pet_mood.glb 缺少 body_normal / body_happy / body_annoyed 或骨架不共享');
    renderer.dispose();
    return fail('合体模型缺少三个同骨架 body mesh');
  }
  // 默认只显示 body_normal，另外两个 visible=false；三个 mesh 的 position/scale/rotation 一律不动
  bodies.normal.visible = true;
  bodies.happy.visible = false;
  bodies.annoyed.visible = false;
  // skinned 仍指向 body_normal：取景 / 逐像素命中 / measureBody 都基于它，
  // 与旧 char1 几何完全一致，脚底锚点、2D 对位、拖拽边界不受影响。
  const skinned = bodies.normal;

  const clips = gltf.animations || [];
  const clip = clips.find((item) => /walk/i.test(item.name)) || clips[0];
  if (!clip) {
    renderer.dispose();
    return fail('GLB 里没有动画片段');
  }

  // 三层 group：
  //   scaleGroup   —— 出/进门时整体缩放（绕脚底原点，锚点不动），影子也跟着缩
  //   yawGroup     —— 只负责朝向；待机呼吸的竖直缩放还挂在它身上
  //   moodYawGroup —— 情绪「背对」专用：只在 back-turn 时转到 180°，其余时刻恒等。
  //                   独立于 yawGroup，绝不干扰入场转身 / walk 朝向 / 拖拽。
  const scaleGroup = new THREE.Group();
  const yawGroup = new THREE.Group();
  const moodYawGroup = new THREE.Group();
  scene.remove(model);
  moodYawGroup.add(model);
  yawGroup.add(moodYawGroup);
  scaleGroup.add(yawGroup);
  scene.add(scaleGroup);

  const mixer = new THREE.AnimationMixer(model);
  const action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopRepeat, Infinity);
  action.clampWhenFinished = false;
  action.play();

  /* ---- 保存骨骼 bind / rest pose ----
   * 这段必须在任何 mixer.setTime 之前：Walk 只有一张循环动画，
   * 任何一帧都是迈步姿态（身体歪、一条腿在前），不能拿来当 Idle。
   * 进入 Idle 时把骨骼整体恢复到这里的 rest pose，才是真正的「站立」。 */
  const restPose = [];
  model.updateMatrixWorld(true);
  model.traverse((obj) => {
    if (obj.isBone) {
      restPose.push({
        bone: obj,
        position: obj.position.clone(),
        quaternion: obj.quaternion.clone(),
        scale: obj.scale.clone(),
      });
    }
  });

  /* ---- 待机小动作：脊柱 / 脖子 / 头 ----
   * 这三个骨骼都在 Hips 之上，和腿（LeftUpLeg/RightUpLeg）是兄弟分支，
   * 所以动它们永远不会带动脚；权重、绑定姿态、模型文件都不动。 */
  const idleBones = {
    spine: model.getObjectByName('Spine'),
    neck: model.getObjectByName('neck'),
    head: model.getObjectByName('Head'),
  };
  const idleBase = {
    spine: new THREE.Quaternion(),
    neck: new THREE.Quaternion(),
    head: new THREE.Quaternion(),
  };
  const hasIdleBones = Boolean(idleBones.spine || idleBones.neck || idleBones.head);

  /** 记下 Idle 的骨骼基准姿态，之后每帧都是 base × 小角度偏移。
   *  情绪抱胸的四根手臂骨骼基准也在这里一并记下：所有 relaxArms() 之后都会走到这里，
   *  保证 applyMoodArms(false) 永远恢复到「松臂」而不是 bind 姿态或残留的抱胸。 */
  function captureIdleBase() {
    ['spine', 'neck', 'head'].forEach((key) => {
      const bone = idleBones[key];
      if (bone) idleBase[key].copy(bone.quaternion);
    });
    captureMoodArmBase();
  }

  /** 把所有骨骼恢复成 bind / rest pose（Idle 的中性站姿：腿对称、双脚并排） */
  function restoreRestPose() {
    for (const item of restPose) {
      item.bone.position.copy(item.position);
      item.bone.quaternion.copy(item.quaternion);
      item.bone.scale.copy(item.scale);
    }
    model.updateMatrixWorld(true);
    if (skinned.skeleton) skinned.skeleton.update();
  }

  /* ---- 手臂自然下垂 ----
   * bind pose 是 Meshy 的绑定姿态：两只上臂略微外展、左右不完全对称，
   * 站直后看起来像「一只手臂抬着」。这里只把**上臂**对齐到
   * 「重力向下 + 沿角色左右轴轻微外展」，前臂/手跟随；腿和脊柱不碰。 */
  const ARM_SIDES = [
    { arm: 'LeftArm', hand: 'LeftHand', side: 1 },
    { arm: 'RightArm', hand: 'RightHand', side: -1 },
  ];
  const ARM_OUT_DEG = 11; // 手臂离身体的外展角（太贴会穿模，太大像夹着）

  function relaxArms() {
    const armPos = new THREE.Vector3();
    const out = new THREE.Vector3();
    const target = new THREE.Vector3();
    const boneAxis = new THREE.Vector3();
    const armWorldQ = new THREE.Quaternion();
    const worldQ = new THREE.Quaternion();
    const parentQ = new THREE.Quaternion();
    const modelQ = new THREE.Quaternion();
    model.getWorldQuaternion(modelQ);

    for (const item of ARM_SIDES) {
      const arm = model.getObjectByName(item.arm);
      if (!arm) continue;

      // 上臂骨骼沿自身 +Y 生长：用「骨骼 +Y 的世界方向」对齐到向下，
      // 这样前臂的 bind 弯曲会原样保留（自然微弯），不会把肘部拧直。
      arm.getWorldQuaternion(armWorldQ);
      boneAxis.set(0, 1, 0).applyQuaternion(armWorldQ).normalize();

      // 目标：向下 + 沿角色自身左右轴轻微外展
      out.set(item.side, 0, 0).applyQuaternion(modelQ).normalize();
      target
        .set(0, -1, 0)
        .multiplyScalar(Math.cos(deg(ARM_OUT_DEG)))
        .addScaledVector(out, Math.sin(deg(ARM_OUT_DEG)))
        .normalize();

      // 世界空间「上臂 → 目标方向」的旋转，换算回骨骼父空间
      worldQ.setFromUnitVectors(boneAxis, target);
      arm.parent.getWorldQuaternion(parentQ);
      arm.quaternion.premultiply(parentQ.clone().invert().multiply(worldQ).multiply(parentQ));
      arm.updateMatrixWorld(true);
    }
    model.updateMatrixWorld(true);
    if (skinned.skeleton) skinned.skeleton.update();
  }

  const _euler = new THREE.Euler();
  const _deltaQ = new THREE.Quaternion();

  function poseBone(key, xDeg, yDeg, zDeg) {
    const bone = idleBones[key];
    if (!bone) return false;
    _euler.set(deg(xDeg), deg(yDeg), deg(zDeg), 'XYZ');
    _deltaQ.setFromEuler(_euler);
    bone.quaternion.copy(idleBase[key]).multiply(_deltaQ);
    return true;
  }

  /* ---------------- 情绪姿态（curious / impatient / back-turn） ----------------
   * 只借现有骨骼叠加角度，不新增骨骼、不换模型、不生成第二个角色：
   *   Head        —— 歪头（z 轴 8~10°）/ 摇头（y 轴 ±12~15°）
   *   双臂 / 双前臂 —— 背对时抱胸（其余时刻恢复松臂基准）
   *   moodYawGroup —— 独立的 180° 背对旋转，不碰 yawGroup（入场 / walk / 拖拽朝向）
   * spine / 腿 / 脚在 mood 期间一律不动；窗口不移动、不触发 walk / 退场。
   */
  const moodArmBones = {
    leftArm: model.getObjectByName('LeftArm'),
    leftFore: model.getObjectByName('LeftForeArm'),
    rightArm: model.getObjectByName('RightArm'),
    rightFore: model.getObjectByName('RightForeArm'),
  };
  const moodArmBase = {};
  Object.keys(moodArmBones).forEach((k) => { moodArmBase[k] = new THREE.Quaternion(); });

  function captureMoodArmBase() {
    Object.keys(moodArmBones).forEach((k) => {
      const b = moodArmBones[k];
      if (b) moodArmBase[k].copy(b.quaternion);
    });
  }
  function restoreMoodArms() {
    Object.keys(moodArmBones).forEach((k) => {
      const b = moodArmBones[k];
      if (b) b.quaternion.copy(moodArmBase[k]);
    });
  }

  /* 抱胸用「模型空间定方向 + 世界空间对准」（和 relaxArms / 右键动作同一套换算），
   * 不用局部欧拉角硬拧：这个骨架的上臂局部轴和身体轴不对齐，硬拧会把手臂拧进身体里。
   * 模型空间轴向实测：+X = 角色左、+Y = 上、+Z = 正面（idle 的 -45° 3/4 由此推得）。
   * 这副骨架的手臂很短（肩到指尖 ≈0.30，而躯干正面深 ≈0.28、半宽 ≈0.50），
   * 手伸不到身体正前方之外，所以「抱胸」落在肚子表面：上臂前送、双前臂向内交叉收在腹前，
   * 从正面看是双臂叠在肚子上的抱胸形，从背后看是肘部收在体侧。 */
  const _moodQ = new THREE.Quaternion();
  const _moodDir = new THREE.Vector3();

  function aimMoodArm(key, x, y, z) {
    const bone = moodArmBones[key];
    if (!bone) return;
    model.getWorldQuaternion(_moodQ);
    _moodDir.set(x, y, z).applyQuaternion(_moodQ).normalize();
    aimBone(bone, _moodDir);
  }

  /** 抱胸：上臂前送贴住身体，双前臂向内收到腹前相互叠住（只动这四根骨骼） */
  function applyMoodArms(crossed) {
    if (!crossed) { restoreMoodArms(); return; }
    aimMoodArm('leftArm', 0.10, -0.40, 0.90);
    aimMoodArm('rightArm', -0.10, -0.40, 0.90);
    model.updateMatrixWorld(true);
    aimMoodArm('leftFore', -0.80, 0.15, 0.58);
    aimMoodArm('rightFore', 0.80, 0.15, 0.58);
    model.updateMatrixWorld(true);
    if (skinned.skeleton) skinned.skeleton.update();
  }

  /** 只切 visible：任意时刻恰好一个 body 可见，绝不出现两个角色 */
  function setMoodBody(name) {
    const want = name || 'body_normal';
    bodies.normal.visible = want === 'body_normal';
    bodies.happy.visible = want === 'body_happy';
    bodies.annoyed.visible = want === 'body_annoyed';
  }

  let moodYaw = 0; // moodYawGroup.rotation.y 当前值（0=正对，π=背对）
  function stepMoodYaw(dt, backTurn) {
    const target = backTurn ? Math.PI : 0;
    if (Math.abs(moodYaw - target) < 0.004) {
      if (moodYaw !== target) {
        moodYaw = target;
        moodYawGroup.rotation.y = target;
        moodYawGroup.updateMatrixWorld(true);
      }
      return false;
    }
    moodYaw += (target - moodYaw) * Math.min(1, dt * 10);
    moodYawGroup.rotation.y = moodYaw;
    moodYawGroup.updateMatrixWorld(true);
    return true;
  }

  /* ---------------- 3D 点击情绪：状态机 + 同窗口 DOM 呈现层 ----------------
   * Mood3D / createMoodUI 由 pet3d.html 里两个普通 <script> 先挂到 window.LKS。
   * 这里只接线：hooks 切 mesh 可见性 / 气泡 / 聊天 / 💢，tick 每帧驱动
   * Head 歪头摇头 / 双臂抱胸 / moodYawGroup 背对 180°。
   * 全程不切 2D 层、不生成第二个角色、不重新绑骨、不动窗口。
   */
  const Mood3DClass = window.LKS && window.LKS.Mood3D;
  const createMoodUI = window.LKS && window.LKS.createMoodUI;
  if (!Mood3DClass || !createMoodUI) {
    renderer.dispose();
    return fail('3D 情绪模块未加载（Mood3D / mood3d-ui）');
  }

  let bubbleHideAt = 0;
  let moodArmsCrossed = false;
  // 点击 Q 弹：Mood3D.onState 只把目标 body 记在这里，真正切 mesh 发生在
  // 弹簧压扁最大的那一帧（stepDragSpring 里 applySpringBodySwitch）。
  // moodVisualReady=false 时压扁阶段不提前歪头/摇头/背对，等换完脸再表演。
  let pendingMoodBody = null;
  let moodVisualReady = true;

  /* ---- 情绪 UI 的锚点状态（气泡 / 聊天 / 💢 都挂在角色头部，不挂窗口角） ----
   * moodViewport 由主进程在窗口移动 / 点击前下发：窗口在屏幕上的位置 + 所在 workArea。
   * 420 窗口里角色只占下面 ~180px，上方 210px 是留白；角色拖到屏幕顶部时窗口顶部
   * 会跑到屏幕外，所以「可见区」必须按屏幕位置算，不能按窗口坐标猜。 */
  let moodViewport = null;
  let anchorBodyBox = null; // measureBody() 缓存：头部上沿 = 身体包围盒上沿（耳尖）
  let lastLayoutAt = 0;
  const BUBBLE_GAP = 10 * UI_SCALE;    // 气泡与头部间距 8~12px
  const CHAT_GAP = 6 * UI_SCALE;
  const _anchorV = new THREE.Vector3();

  // 「提醒我」前缀只做路由：完整的时间解析 / 落盘 / 提醒调度都在主进程
  // todo-feature + parseReminderText，渲染层不猜时间、不复制规则。
  const isTodoCommand = (s) => String(s == null ? '' : s).trim().indexOf('提醒我') === 0;
  const isFocusCommand = (s) => String(s == null ? '' : s).trim().indexOf('陪我专注') === 0;

  const moodUI = createMoodUI(document, {
    onSubmit: (text) => {
      const value = String(text == null ? '' : text);
      // 先上行主进程解析；非提醒命令保持原有聊天状态机（stub / 8s / 道歉）不变
      if (window.pet3d && typeof window.pet3d.chatSubmit === 'function') {
        window.pet3d.chatSubmit(value);
      }
      if (!isTodoCommand(value) && !isFocusCommand(value) && mood) mood.submitChat(value);
    },
    onTyping: (on) => {
      if (mood) mood.setTyping(on);
      if (window.pet3d && typeof window.pet3d.uiState === 'function') {
        window.pet3d.uiState({ typing: Boolean(on), chatOpen: mood ? Boolean(mood.chatOpen) : false });
      }
    },
    onReminderAck: () => {
      console.info('[todo] 提醒已确认');
    },
    onReminderSnooze: (text, minutes) => {
      if (window.pet3d && typeof window.pet3d.todoSnooze === 'function') {
        window.pet3d.todoSnooze(text, minutes || 10);
      }
      console.info('[todo] 提醒延后 ' + (minutes || 10) + ' 分钟');
    },
  });

  const mood = new Mood3DClass({
    hooks: {
      onState(prev, next, snap) {
        // 只记目标 body，不立刻切：点击 Q 弹会在压扁最大帧真正换 mesh。
        // 复位类（reset / interrupt）由 onReset 立刻落回 body_normal；
        // 道歉 forgiven 不走 onReset（不能立刻 normal），由 onForgive 立刻落 body_happy。
        pendingMoodBody = snap.body;
        invalidateAnchor(); // 气泡 / 💢 锚点按新状态重测（切 mesh 那帧还会再重测一次）
        console.info('[mood] ' + prev + ' -> ' + next + ' count=' + snap.count + ' body=' + snap.body);
        if (window.pet3d && typeof window.pet3d.debug === 'function') {
          window.pet3d.debug({ type: 'mood-log', state: next, count: snap.count,
            chatOpen: snap.chatOpen, body: snap.body });
        }
        layoutMoodUI(true);
      },
      onReset() {
        // 复位 / 中断：立刻回 body_normal（这不是「点击换 body」，不受压扁帧约束），
        // 同时清掉还在跑的点击 Q 弹，免得拖拽松手时 springOn 把 Q 弹挡掉。
        cancelClickSpring();
        pendingMoodBody = null;
        moodVisualReady = true;
        setMoodBody('body_normal');
        moodUI.setBubble('');
        moodUI.setAnger(false);
        bubbleHideAt = 0;
        invalidateAnchor();
        if (window.pet3d && typeof window.pet3d.uiState === 'function') {
          window.pet3d.uiState({ typing: false, chatOpen: false });
        }
      },
      onBubble(text, meta) {
        moodUI.setBubble(text);
        // persist=true 的是背对道歉提示：常驻，不按 2s 收起
        bubbleHideAt = meta && meta.persist
          ? 0
          : Date.now() + (meta && meta.mood === 'impatient' ? 2500 : 2000);
        layoutMoodUI(true);
      },
      onChatOpen() {
        moodUI.openChat();
        layoutMoodUI(true);
        if (window.pet3d && typeof window.pet3d.uiState === 'function') {
          window.pet3d.uiState({ typing: false, chatOpen: true });
        }
      },
      onChatClose() {
        moodUI.hideChat();
        if (window.pet3d && typeof window.pet3d.uiState === 'function') {
          window.pet3d.uiState({ typing: false, chatOpen: false });
        }
      },
      onAnger(on) { moodUI.setAnger(on); if (on) layoutMoodUI(true); },
      onForgive(text) {
        // 道歉回正：立刻落 body_happy（^ ^ 来自 mesh 自带烘焙眼，不用贴图眼睛、不碰 eyeRig）。
        // 道歉不是点击，不会有 Q 弹峰值帧来切 body，不能走 pendingMoodBody 延迟切换；
        // Mood3D 这次也不调 onReset（那会立刻 body_normal），所以这里负责切 happy。
        cancelClickSpring();
        pendingMoodBody = null;
        moodVisualReady = true;
        setMoodBody('body_happy');
        moodUI.setAnger(false);
        moodUI.setBubble(text);
        bubbleHideAt = Date.now() + 1800; // 与 Mood3D.RULES.forgivenMs 同步
        invalidateAnchor();
        layoutMoodUI(true);
      },
      onRejected() { /* 背对点击 / 新开聊天被拒：状态一动不动，也不弹 Q 弹 */ },
      onCount() {},
      onTapAccepted() {
        // 每次有效点击都重开一次 Q 弹（不叠加）；状态机内 onState 已记好目标 body，
        // startClickSpring 会把它留到压扁最大帧再切。
        startClickSpring();
      },
    },
  });

  /* ---------------- 情绪 UI 锚点：头部投影 + 屏幕可见区 ----------------
   * 气泡 / 聊天 / 💢 的位置每帧（节流 100ms）由角色头部算出来：
   *   · 气泡：头上方 10px，居中于头部；上方放不下（窗口顶部跑到屏幕外）就翻到头部下方
   *   · 聊天面板：气泡上方；更挤时翻到气泡下方；最后再 clamp 进屏幕可见区，
   *     保证输入框永远点得到（必要时允许压到身体上，但不遮住气泡）
   *   · 💢：头部右上侧，clamp 进窗口，绝不再固定回窗口右上角
   * 纯 DOM 摆位，不改模型 / 不动窗口 / 不影响逐像素命中（气泡与 💢 都是 pointer-events:none）。
   */
  function invalidateAnchor() { anchorBodyBox = null; }

  /** 骨骼世界坐标 → 窗口 client 坐标（正交相机，canvas 铺满窗口） */
  function projectBone(name) {
    const bone = model.getObjectByName(name);
    if (!bone) return null;
    const v = _anchorV.copy(bone.position);
    bone.getWorldPosition(v);
    v.project(camera);
    return { x: (v.x * 0.5 + 0.5) * CONFIG.size, y: (-v.y * 0.5 + 0.5) * CONFIG.size };
  }

  /** 窗口里当前「在屏幕工作区内」的纵向范围（窗口坐标） */
  function visibleBand() {
    const H = CONFIG.size;
    if (!moodViewport || !moodViewport.screen || !moodViewport.workArea) return { top: 0, bottom: H };
    const top = Math.max(0, moodViewport.workArea.y - moodViewport.screen.y);
    const bottom = Math.min(
      H,
      moodViewport.workArea.y + moodViewport.workArea.height - moodViewport.screen.y,
    );
    if (bottom - top < 120 * UI_SCALE) return { top: 0, bottom: H }; // 数据异常时退回整窗
    return { top, bottom };
  }

  /** 头部锚框：上沿取身体包围盒（耳尖），左右与下沿按 Head 骨骼投影推 */
  function headBox() {
    if (!anchorBodyBox) anchorBodyBox = measureBody();
    const b = anchorBodyBox;
    const ok = Boolean(b && b.ok);
    const p = projectBone('Head');
    const cx = p ? p.x : ok ? b.centerX : CONFIG.size / 2;
    const top = ok ? b.top : p ? p.y - 46 * UI_SCALE : CONFIG.size * 0.55;
    const bottom = p ? Math.max(p.y + 34 * UI_SCALE, top + 54 * UI_SCALE) : top + 90 * UI_SCALE;
    return {
      x: cx,
      top: ok ? Math.min(top, p ? p.y - 30 * UI_SCALE : top) : top,
      bottom: ok ? Math.min(b.bottom, bottom) : bottom,
      left: ok ? Math.max(b.left, cx - 46 * UI_SCALE) : cx - 46 * UI_SCALE,
      right: ok ? Math.min(b.right, cx + 46 * UI_SCALE) : cx + 46 * UI_SCALE,
    };
  }

  function sizeOf(el, fallbackW, fallbackH) {
    if (!el) return { w: fallbackW, h: fallbackH };
    const w = el.offsetWidth || fallbackW;
    const h = el.offsetHeight || fallbackH;
    return { w, h };
  }

  function layoutMoodUI(force) {
    const now = performance.now();
    if (!force && now - lastLayoutAt < 100) return;
    lastLayoutAt = now;

    const bubbleOn = moodUI.isBubbleVisible();    const chatOn = moodUI.isChatVisible();
    const angerOn = moodUI.isAngerVisible();
    const reminderOn = moodUI.isReminderVisible();
    if (!bubbleOn && !chatOn && !angerOn && !reminderOn) return;

    const H = CONFIG.size;
    const band = visibleBand();
    const hb = headBox();
    let bubbleRect = null;
    let bubbleBelow = false;
    let reminderRect = null;

    if (reminderOn) {
      const s = sizeOf(moodUI.reminder, 258 * UI_SCALE, 128 * UI_SCALE);
      let top = hb.top - 12 - s.h;
      let below = false;
      if (top < band.top + 2) {
        top = hb.bottom + 12;
        below = true;
      }
      top = Math.max(band.top + 2, Math.min(band.bottom - s.h - 2, top));
      const left = Math.max(6 + s.w / 2, Math.min(H - 6 - s.w / 2, hb.x));
      moodUI.placeReminder(left, top, below);
      reminderRect = { top, bottom: top + s.h, left: left - s.w / 2, right: left + s.w / 2 };
    }

    if (bubbleOn) {
      const s = sizeOf(moodUI.bubble, 130 * UI_SCALE, 34 * UI_SCALE);
      let top = hb.top - BUBBLE_GAP - s.h;      // 默认：头部上方
      let below = false;
      if (top < band.top + 2) {                  // 上方出屏 → 翻到头部下方
        top = hb.bottom + BUBBLE_GAP;
        below = true;
      }
      top = Math.max(band.top + 2, Math.min(band.bottom - s.h - 2, top));
      const left = Math.max(6 + s.w / 2, Math.min(H - 6 - s.w / 2, hb.x));
      moodUI.placeBubble(left, top, below);
      bubbleBelow = below;
      bubbleRect = { top, bottom: top + s.h, left: left - s.w / 2, right: left + s.w / 2 };
    }

    if (chatOn) {
      const s = sizeOf(moodUI.chat, 200 * UI_SCALE, 38 * UI_SCALE);
      let top;
      if (reminderRect) {
        top = reminderRect.top - CHAT_GAP - s.h;
        if (top < band.top + 2) top = reminderRect.bottom + CHAT_GAP;
      } else if (bubbleRect && !bubbleBelow) {
        top = bubbleRect.top - CHAT_GAP - s.h;       // 气泡在头上方：聊天压在气泡上方
        if (top < band.top + 2) top = bubbleRect.bottom + CHAT_GAP;
      } else if (bubbleRect) {
        // 气泡已翻到头部下方：聊天接着放到气泡下方，别盖住脸
        top = bubbleRect.bottom + CHAT_GAP;
        if (top + s.h > band.bottom - 2) top = bubbleRect.top - CHAT_GAP - s.h;
      } else {
        top = hb.top - BUBBLE_GAP - s.h;             // 没有气泡时直接放头上方
        if (top < band.top + 2) top = hb.bottom + BUBBLE_GAP;
      }
      // 输入框必须留在可见工作区内：最后一步 clamp
      top = Math.max(band.top + 2, Math.min(band.bottom - s.h - 2, top));
      const left = Math.max(6 + s.w / 2, Math.min(H - 6 - s.w / 2, hb.x));
      moodUI.placeChat(left, top);
    }

    if (angerOn) {
      const s = sizeOf(moodUI.anger, 30 * UI_SCALE, 34 * UI_SCALE);
      const left = Math.max(4, Math.min(H - 4 - s.w, hb.right + 2));
      // 竖直方向既要贴头部右上侧，也不能跑出屏幕可见区（角色贴屏幕顶时窗口顶部在屏外）
      const top = Math.max(band.top + 1, Math.min(band.bottom - 4 - s.h, hb.top - 6));
      moodUI.placeAnger(left, top);
    }
  }

  /** 专注倒计时：贴着电脑 GIF 上沿，但不钉在窗口顶部。
   *  角色拖到屏幕顶部时跟随 visibleBand 下移，不会被窗口上沿裁掉。 */
  function layoutFocusTimer() {
    if (!focusTimerEl || focusTimerEl.hidden) return;
    const H = CONFIG.size;
    const band = visibleBand();
    const s = sizeOf(focusTimerEl, 96 * UI_SCALE, 30 * UI_SCALE);
    const focusPx = 220 * UI_SCALE;
    const gifTop = H - 20 * UI_SCALE - focusPx;
    // 320 原图占满下半窗口：倒计时放到图内底部，避免又跑回窗口顶部
    let top = Math.max(band.top + 8 * UI_SCALE, gifTop + focusPx - s.h - 6 * UI_SCALE);
    top = Math.min(band.bottom - s.h - 8 * UI_SCALE, top);
    focusTimerEl.style.top = Math.round(top) + 'px';
  }

  /** Q 弹 + 压扁最大帧换 body 的验收读数（getMoodInfo / getInfo 复用） */
  function springReadout() {
    const mats = [];
    [bodies.normal, bodies.happy, bodies.annoyed].forEach((mesh) => {
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      list.forEach((m) => mats.push(m && m.opacity === 1 && m.transparent === false));
    });
    return {
      on: springOn,
      visualReady: moodVisualReady, // 峰值帧换完 body 才允许歪头/摇头/背对
      materialsOpaque: mats.length > 0 && mats.every(Boolean),
      kind: springKind,
      ms: SPRING_MS,
      t: springOn ? Math.round(performance.now() - springAt) : -1,
      min: +springMin.toFixed(4),
      max: +springMax.toFixed(4),
      peakT: SPRING_PEAK_T,
      peakS: SPRING_PEAK_S,
      bodyAt: springBodyAt,
      bodySquash: +springBodySquash.toFixed(4),
      bodyFrom: springBodyFrom,
      bodyTo: springBodyTo,
      bodyApplied: springBodyApplied,
      visibleBody: visibleBodyName(),
      visibleBodyCount: [bodies.normal, bodies.happy, bodies.annoyed].filter((m) => m.visible).length,
      switches: bodySwitches.slice(-12),
      canvasOpacity: canvas.style.opacity || '1',
    };
  }

  /** 验收用结构化快照：三 mesh 可见性 / 同一骨架 / 变换未改 / 只有一个角色 */
  function getMoodInfo() {
    const snap = mood.getSnapshot();
    const pose = mood.poseAt();
    const transformOf = (mesh) => ({
      position: mesh.position.toArray().map((v) => +v.toFixed(6)),
      rotation: mesh.rotation.toArray().slice(0, 3).map((v) => +v.toFixed(6)),
      scale: mesh.scale.toArray().map((v) => +v.toFixed(6)),
    });
    const visible = {
      body_normal: bodies.normal.visible,
      body_happy: bodies.happy.visible,
      body_annoyed: bodies.annoyed.visible,
    };
    const skinnedMeshes = [];
    model.traverse((o) => { if (o.isSkinnedMesh) skinnedMeshes.push(o.name); });
    return {
      state: snap.state,
      mood: snap.mood,
      count: snap.count,
      chatOpen: snap.chatOpen,
      canInteract: snap.canInteract,
      backTurn: snap.backTurn,
      body: snap.body,
      visible,
      visibleBodyCount: [bodies.normal, bodies.happy, bodies.annoyed].filter((m) => m.visible).length,
      sameSkeleton: bodies.sameSkeleton && bodies.happy.skeleton === bodies.normal.skeleton &&
        bodies.annoyed.skeleton === bodies.normal.skeleton,
      bones: bodies.bones,
      skinnedMeshes,
      skinnedIsNormal: skinned === bodies.normal,
      transformsUnchanged: JSON.stringify({
        body_normal: transformOf(bodies.normal),
        body_happy: transformOf(bodies.happy),
        body_annoyed: transformOf(bodies.annoyed),
      }) === JSON.stringify(bodies.transforms),
      pose: { tiltDeg: +pose.tiltDeg.toFixed(2), shakeDeg: +pose.shakeDeg.toFixed(2),
        nodDeg: +(pose.nodDeg || 0).toFixed(2),
        armsCrossed: pose.armsCrossed, backTurn: pose.backTurn },
      moodYawDeg: +((moodYaw * 180) / Math.PI).toFixed(1),
      armsCrossedApplied: moodArmsCrossed,
      bubbleText: moodUI.getBubbleText(),
      chatVisible: moodUI.isChatVisible(),
      angerVisible: moodUI.isAngerVisible(),
      // 情绪 UI 的实际位置 + 锚点（验收读「气泡贴头、💢 在头部右上、翻下方」）
      rects: moodUI.getRects(),
      headBox: (() => {
        const hb = headBox();
        return { x: +hb.x.toFixed(1), top: +hb.top.toFixed(1), bottom: +hb.bottom.toFixed(1),
          left: +hb.left.toFixed(1), right: +hb.right.toFixed(1) };
      })(),
      visibleBand: (() => {
        const b = visibleBand();
        return { top: +b.top.toFixed(1), bottom: +b.bottom.toFixed(1) };
      })(),
      viewport: moodViewport,
      spring: springReadout(),
      eyes: eyeState,
      modelUrl: 'assets/pet/pet_mood.glb',
    };
  }

  // 主进程 backTurnBlocksChat() 与验收脚本通过 executeJavaScript 同步读这里。
  window.__pet3dMood = {
    snapshot: () => mood.getSnapshot(),
    pose: () => mood.poseAt(),
    info: () => getMoodInfo(),
    tap: () => mood.tap(),
    submit: (text) => mood.submitChat(text),
    openChat: () => mood.openChat(),
    closeChat: () => mood.closeChat(),
    reset: () => mood.interrupt('e2e-reset'),
    ui: moodUI,
  };

  /** 命中 = 角色像素 ∪ 聊天输入框所在的那块空白区。
   *  透明窗口默认整窗穿透、按逐像素 alpha 判定，输入框挂在角色上方空白处，
   *  alpha=0；不把这一小块算成 hit，用户根本点不进输入框。
   *  只加「聊天面板矩形」，角色像素上不叠任何遮挡层。 */
  function hitAt(x, y) {
    return hitTest(x, y) || moodUI.hitChat(x, y) || moodUI.hitReminder(x, y);
  }

  /** 专注模式：收起 3D canvas，按「掏出电脑 → 打字循环 → 收电脑」播 GIF。
   *  3D 的跳跃转场由主进程在 on/off 前后各发一次。 */
  let focusWorkOn = false;
  let focusEnterTimer = 0;
  let focusExitTimer = 0;
  let focusCountdownTimer = 0;

  function stopFocusTimers() {
    if (focusEnterTimer) clearTimeout(focusEnterTimer);
    if (focusExitTimer) clearTimeout(focusExitTimer);
    if (focusCountdownTimer) clearInterval(focusCountdownTimer);
    focusEnterTimer = 0;
    focusExitTimer = 0;
    focusCountdownTimer = 0;
  }

  function startFocusCountdown(remainingMs) {
    if (focusCountdownTimer) clearInterval(focusCountdownTimer);
    let left = Math.max(0, Number(remainingMs) || 0);
    const paint = () => {
      if (!focusTimerEl) return;
      const total = Math.max(0, Math.ceil(left / 1000));
      const mm = String(Math.floor(total / 60)).padStart(2, '0');
      const ss = String(total % 60).padStart(2, '0');
      focusTimerEl.textContent = mm + ':' + ss;
    };
    paint();
    if (focusTimerEl) focusTimerEl.hidden = false;
    layoutFocusTimer();
    focusCountdownTimer = setInterval(() => {
      left -= 250;
      paint();
      if (left <= 0) {
        clearInterval(focusCountdownTimer);
        focusCountdownTimer = 0;
        if (focusTimerEl) focusTimerEl.hidden = true;
      }
    }, 250);
  }

  function applyFocusFacing(facing) {
    if (!focusWork) return;
    // 原图朝右；facing=left 时镜像
    focusWork.classList.toggle('is-flipped', facing === 'left');
  }

  function setFocusWork(payload) {
    const on = Boolean(payload && payload.on);
    if (on) {
      stopFocusTimers();
      if (mood && mood.chatOpen) mood.closeChat();
      focusWorkOn = true;
      if (canvas) canvas.style.opacity = '0';
      if (focusWork) {
        // 电脑 GIF 原图朝右；角色在右半边时应朝左，镜像一次
        applyFocusFacing(payload.facing);
        focusWork.hidden = false;
        focusWork.src = './assets/pet/focus_enter.webp';
      }
      const enterMs = Number(payload.enterMs) || 1400;
      focusEnterTimer = setTimeout(() => {
        focusEnterTimer = 0;
        if (!focusWorkOn || !focusWork) return;
        focusWork.src = './assets/pet/focus_work.webp';
        startFocusCountdown(Number(payload.remainingMs) || 0);
      }, enterMs);
      return;
    }

    // off：先播收电脑/灯泡/站起，再交还 3D
    stopFocusTimers();
    if (focusTimerEl) focusTimerEl.hidden = true;
    if (!focusWorkOn || !focusWork) {
      if (canvas) canvas.style.opacity = '1';
      return;
    }
    focusWork.src = './assets/pet/focus_exit.webp';
    const exitMs = Number(payload && payload.exitMs) || 2600;
    focusExitTimer = setTimeout(() => {
      focusExitTimer = 0;
      focusWorkOn = false;
      if (focusWork) focusWork.hidden = true;
      if (canvas) canvas.style.opacity = '1';
      if (window.pet3d && typeof window.pet3d.focusExitDone === 'function') {
        window.pet3d.focusExitDone();
      }
    }, exitMs);
  }

  /** 背对守卫：单击 / 双击 / 拖拽 / 右键 / 新开聊天全部无效（第一层，主进程还有一层） */
  function moodLocked() {
    return mood.isBackTurn();
  }

  const frameCount = Math.max(1, Math.round(clip.duration * CONFIG.fps));
  const frames = frameList(frameCount, CONFIG.sampleFrames);

  /* ---- 取景：真实蒙皮轮廓，脚底对齐 footInset 基线，水平居中 ---- */
  const worldBox = new THREE.Box3();
  eachSampleVertex(model, skinned, mixer, frames, (v) => worldBox.expandByPoint(v));

  // 贴地阴影：尺寸按角色实际宽度算，贴在脚底后方（不会挡到身体）
  addContactShadow(scaleGroup, worldBox);

  const size = CONFIG.size;
  const center = worldBox.getCenter(new THREE.Vector3());
  const az = deg(CONFIG.azimuthDeg);
  const el = deg(CONFIG.elevationDeg);
  camera.position.copy(center).add(
    new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(CONFIG.distance),
  );
  camera.lookAt(center);
  camera.updateMatrixWorld(true);

  const inv = camera.matrixWorldInverse;
  const extent = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  eachSampleVertex(model, skinned, mixer, frames, (v) => {
    const p = v.clone().applyMatrix4(inv);
    if (p.x < extent.minX) extent.minX = p.x;
    if (p.x > extent.maxX) extent.maxX = p.x;
    if (p.y < extent.minY) extent.minY = p.y;
    if (p.y > extent.maxY) extent.maxY = p.y;
  });

  const camH = extent.maxY - extent.minY;
  let view = (camH * size) / CONFIG.charHeightPx;
  const camCX = (extent.minX + extent.maxX) / 2;
  const wantCX = 0; // 水平居中
  const wantMinY = (CONFIG.footInset / size) * view - view / 2;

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

  const pxPerUnit = size / view;

  /* ---- 步幅标定：脚尖在模型空间的前后摆动幅度 = 一个步长 ---- */
  const toes = ['LeftToeBase', 'RightToeBase'].map((name) => model.getObjectByName(name)).filter(Boolean);
  let stride = 0;
  let strideAxis = '-';

  if (toes.length) {
    const perToe = toes.map(() => ({
      min: { x: Infinity, z: Infinity },
      max: { x: -Infinity, z: -Infinity },
    }));
    const world = new THREE.Vector3();

    for (let frame = 1; frame <= frameCount; frame += 1) {
      mixer.setTime(frame / CONFIG.fps);
      model.updateMatrixWorld(true);
      if (skinned.skeleton) skinned.skeleton.update();

      const local = toes.map((toe, index) => {
        toe.getWorldPosition(world);
        const p = model.worldToLocal(world.clone());
        const acc = perToe[index];
        if (p.x < acc.min.x) acc.min.x = p.x;
        if (p.x > acc.max.x) acc.max.x = p.x;
        if (p.z < acc.min.z) acc.min.z = p.z;
        if (p.z > acc.max.z) acc.max.z = p.z;
        return p;
      });
      void local;
    }

    const ranges = perToe.map((acc) => ({
      x: acc.max.x - acc.min.x,
      z: acc.max.z - acc.min.z,
    }));
    const avgX = ranges.reduce((sum, item) => sum + item.x, 0) / ranges.length;
    const avgZ = ranges.reduce((sum, item) => sum + item.z, 0) / ranges.length;
    stride = Math.max(avgX, avgZ);
    strideAxis = avgX >= avgZ ? 'x' : 'z';
  }

  // 每周期（两步）前进的距离 ≈ 2 × 单脚摆动幅度
  const stridePerCyclePx = stride * 2 * pxPerUnit;

  const render = () => renderer.render(scene, camera);
  let lastRenderAt = 0;
  function draw() {
    renderer.render(scene, camera);
    lastRenderAt = performance.now();
  }

  /* ---- 逐像素命中：直接读最后一帧的 alpha ----
   * 角色是不透明的（alpha 255），接触阴影两层最亮也只有 ~66，
   * 所以「alpha >= 90」能干净地把角色和影子分开：影子区域点击照样穿透。
   * 取 3×3 的最大值 = 边缘放宽 1–2px，点在轮廓边上也算点中。 */
  const HIT_PATCH = 3;
  const hitPixels = new Uint8Array(HIT_PATCH * HIT_PATCH * 4);
  const hitProbe = { ok: true, warned: false };

  function alphaAt(clientX, clientY) {
    const gl = renderer.getContext();
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    if (!size.x || !size.y) return 0;

    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return 0;
    const scale = size.x / rect.width;

    const px = Math.round((clientX - rect.left) * scale);
    const py = Math.round((rect.height - (clientY - rect.top)) * scale);
    if (px < 0 || py < 0 || px >= size.x || py >= size.y) return 0;

    // 上一帧太旧（rAF 被系统降频）就先补一帧，避免读到被清空的 buffer
    if (performance.now() - lastRenderAt > 90) draw();

    const half = (HIT_PATCH - 1) / 2;
    const x0 = Math.max(0, Math.min(size.x - HIT_PATCH, px - half));
    const y0 = Math.max(0, Math.min(size.y - HIT_PATCH, py - half));

    try {
      gl.readPixels(x0, y0, HIT_PATCH, HIT_PATCH, gl.RGBA, gl.UNSIGNED_BYTE, hitPixels);
    } catch (error) {
      if (!hitProbe.warned) {
        hitProbe.warned = true;
        console.warn('[pet3d] 读像素失败，命中测试按「透明」处理：', error);
      }
      hitProbe.ok = false;
      return 0;
    }

    let max = 0;
    for (let i = 3; i < hitPixels.length; i += 4) {
      if (hitPixels[i] > max) max = hitPixels[i];
    }
    return max;
  }

  function hitTest(clientX, clientY) {
    return alphaAt(clientX, clientY) >= CONFIG.hitAlpha;
  }

  /* ---- 角色身体包围盒：整块 readPixels 扫一次 alpha ----
   * 只用来做 3D→2D 的对位（脚底 / 身体中心），不参与命中、不改画面。
   * 阈值故意比命中（90）高很多：接触阴影是渐变软影，alpha 能到 ~145，
   * 用 90 会把影子算进身体，脚底线就比真实脚底低 7.5px（实测），
   * 和 2D 平涂素材对不上。>=180 之后包围盒在 150~250 之间完全稳定。 */
  const BODY_ALPHA = 180;

  function measureBody() {
    const gl = renderer.getContext();
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    if (!size.x || !size.y) return { ok: false, reason: 'no-buffer' };
    if (!canvas) return { ok: false, reason: 'no-canvas' };
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { ok: false, reason: 'no-rect' };

    draw();
    const w = size.x;
    const h = size.y;
    const buf = new Uint8Array(w * h * 4);
    try {
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    } catch (error) {
      return { ok: false, reason: 'read-failed' };
    }

    let minX = w;
    let maxX = -1;
    let minY = h;
    let maxY = -1;
    const th = BODY_ALPHA;
    for (let y = 0; y < h; y += 1) {
      const row = y * w * 4;
      for (let x = 0; x < w; x += 1) {
        if (buf[row + x * 4 + 3] >= th) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return { ok: false, reason: 'empty' };

    // readPixels 原点在左下，翻成上下的 client 坐标
    const sx = rect.width / w;
    const sy = rect.height / h;
    const left = rect.left + minX * sx;
    const right = rect.left + (maxX + 1) * sx;
    const top = rect.top + (h - (maxY + 1)) * sy;
    const bottom = rect.top + (h - minY) * sy;
    return {
      ok: true,
      left: +left.toFixed(2),
      top: +top.toFixed(2),
      right: +right.toFixed(2),
      bottom: +bottom.toFixed(2),
      width: +(right - left).toFixed(2),
      height: +(bottom - top).toFixed(2),
      centerX: +((left + right) / 2).toFixed(2),
      centerY: +((top + bottom) / 2).toFixed(2),
      buffer: { w, h },
    };
  }

  /* ---- 播放控制 ---- */
  let mode = 'idle';
  let yaw = CONFIG.modelYawOffset;
  let yawTarget = yaw;
  // 入场结束的原地转身：非空时 stepYaw 按固定时长插值，期间不呼吸、不摆动
  let turn = null;
  // 呼吸开关：转身期间关掉，转完再开
  let breathOn = true;
  let speed = 0;
  let timeScale = 0;
  let rafId = 0;
  let lastAt = performance.now();

  // 出/进门缩放：从 scaleFrom 缓到 scaleTo，时长跟走位对齐
  let scale = 1;
  let scaleFrom = 1;
  let scaleTo = 1;
  let scaleAt = 0;
  let scaleDur = 0;

  function applyScale(value) {
    scale = value;
    scaleGroup.scale.setScalar(value);
    scaleGroup.updateMatrixWorld(true);
  }

  /** 设一段缩放曲线（durationMs=0 表示立刻到） */
  function animateScale(from, to, durationMs) {
    scaleFrom = typeof from === 'number' ? from : scale;
    scaleTo = typeof to === 'number' ? to : 1;
    if (!durationMs || durationMs < 16) {
      scaleDur = 0;
      applyScale(scaleTo);
      return scaleTo;
    }
    scaleAt = performance.now();
    scaleDur = durationMs;
    applyScale(scaleFrom);
    return scaleFrom;
  }

  function stepScale(now) {
    if (!scaleDur) return false;
    const t = Math.min(1, (now - scaleAt) / scaleDur);
    // easeOut：起步快、贴门时慢下来，看起来像真的在往观众方向走
    const eased = t * (2 - t);
    applyScale(scaleFrom + (scaleTo - scaleFrom) * eased);
    if (t >= 1) {
      scaleDur = 0;
      applyScale(scaleTo);
    }
    return true;
  }

  /* ---------------- Q 弹：拖拽松手 / 每次点击共用的短弹簧 ----------------
   * 只动 yawGroup.scale（原点在脚底）+ Head 的小角度跟随：
   *   1.00 → 0.92 → 1.05 → 0.98 → 1.00，约 320ms；X 轴反向补偿保持体积感。
   * 脚底锚点不动、窗口位置不动、不走位、不播动作；跳跃 / 动作 / 落地 / 转身期间
   * 一律不启动，避免和它们抢 yawGroup 的 transform。拖拽中不抖，只在松手后弹。
   *
   * 点击 Q 弹附带「压扁最大帧换 body」：
   *   · Mood3D.onState 只把目标 body 记进 pendingMoodBody，不立刻切 mesh；
   *   · stepDragSpring 跑过 SPRING_PEAK_T（0.22 × 320 ≈ 70ms、squash=0.92）那一帧，
   *     才调 applySpringBodySwitch 真正切 visible，切完继续把过冲/稳定段弹完；
   *   · 不是点完就换、也不是等弹簧结束才换；
   *   · setMoodBody 是同帧三赋值，旧 body 一直可见到切换帧，不用 opacity 淡入淡出，
   *     所以既不会有两个身体，也不会有透明度闪烁。
   * 拖拽与点击共用同一组 springOn / springAt / min / max，新点击直接重开不叠加。
   */
  const SPRING_MS = 320;
  const SPRING_KEYS = [
    { t: 0, s: 1 },
    { t: 0.22, s: 0.92 },  // 压扁最大帧：换 body 就发生在这一帧
    { t: 0.42, s: 1.05 },
    { t: 0.68, s: 0.98 },
    { t: 1, s: 1 },
  ];
  const SPRING_X_RATIO = 0.6; // 压扁时横向反向补偿，保持体积感
  const SPRING_PEAK_T = 0.22; // 与 SPRING_KEYS[1].t 一致
  const SPRING_PEAK_S = 0.92;

  let springOn = false;
  let springAt = 0;
  let springMin = 1;
  let springMax = 1;
  let springKind = null;         // 'drag' | 'click'
  let springBodyPending = null;  // 点击弹簧待切的目标 body
  let springBodyApplied = false;
  let springBodyAt = -1;         // 切 body 时弹簧已跑的 ms
  let springBodySquash = 1;      // 切 body 那一帧的 squash
  let springBodyFrom = null;
  let springBodyTo = null;
  const bodySwitches = [];       // 最近的切换记录（验收读：峰值帧切、无双身体）

  function springScaleAt(p) {
    const k = Math.max(0, Math.min(1, p));
    for (let i = 1; i < SPRING_KEYS.length; i += 1) {
      const a = SPRING_KEYS[i - 1];
      const b = SPRING_KEYS[i];
      if (k <= b.t) {
        const u = (k - a.t) / (b.t - a.t || 1);
        const e = u * u * (3 - 2 * u); // 关键帧之间平滑
        return a.s + (b.s - a.s) * e;
      }
    }
    return 1;
  }

  function visibleBodyName() {
    if (bodies.happy.visible) return 'body_happy';
    if (bodies.annoyed.visible) return 'body_annoyed';
    return 'body_normal';
  }

  /** 压扁最大帧换 body：旧 body 一直可见到这一帧，同帧三赋值，不淡入淡出 */
  function applySpringBodySwitch() {
    if (springBodyApplied) return false;
    springBodyApplied = true;
    moodVisualReady = true;      // 换完脸，才开始歪头 / 摇头 / 背对 / 抱胸
    const want = springBodyPending;
    springBodyPending = null;
    if (!want) return false;
    const from = visibleBodyName();
    const squash = +yawGroup.scale.y.toFixed(4);
    const at = Math.round(performance.now() - springAt);
    setMoodBody(want);
    springBodyAt = at;
    springBodySquash = squash;
    springBodyFrom = from;
    springBodyTo = want;
    // at 是绝对 performance.now()：验收按点击时刻对齐「第几下的峰值帧」
    bodySwitches.push({ from, to: want, kind: 'spring', squash, springT: at,
      at: Math.round(performance.now()) });
    if (bodySwitches.length > 40) bodySwitches.shift();
    // 不重测锚点：headBox 基于骨骼与 skinned（body_normal），切 visible 不改几何，
    // 峰值帧不做 measureBody（9 万顶点）以免拖慢弹簧；气泡/💢 位置本就不该变。
    return true;
  }

  /** 拖拽 / 点击共用：重置这一次的弹簧状态，绝不叠加第二条弹簧 */
  function beginSpring(kind, pending) {
    springOn = true;
    springAt = performance.now();
    springMin = 1;
    springMax = 1;
    springKind = kind;
    springBodyPending = kind === 'click' ? (pending || null) : null;
    springBodyApplied = false;
    springBodyAt = -1;
    springBodySquash = 1;
    springBodyFrom = null;
    springBodyTo = null;
    return true;
  }

  /** 松手启动：只有「站在 Idle、没转身、没跳没动作」才弹；拖拽不叠加 */
  function startDragSpring() {
    if (mode !== 'idle' || turn || springOn || !breathOn) return false;
    return beginSpring('drag', null);
  }

  /** 每次有效点击启动：新点击直接重开弹簧，不叠加。
   *  跳跃 / 动作 / 转圈期间不弹，此时 body 直接落位（不延迟、不留 pending）。 */
  function startClickSpring() {
    if (mode !== 'idle' || turn || !breathOn) {
      if (pendingMoodBody) {
        setMoodBody(pendingMoodBody);
        pendingMoodBody = null;
      }
      moodVisualReady = true;
      return false;
    }
    // 背对时 Mood3D.tap() 提前拒绝，根本不会走到这里；第 5 下进 back-turn 的
    // 这一下仍然照常弹（tap 被接受），弹完才跟着 180° 背对。
    beginSpring('click', pendingMoodBody || mood.getSnapshot().body);
    moodVisualReady = false;  // 压扁阶段先不表演，等换完脸
    return true;
  }

  /** 中断复位：把还在跑的点击弹簧让出来，别挡住随后拖拽松手的 Q 弹 */
  function cancelClickSpring() {
    if (!springOn || springKind !== 'click') return false;
    springOn = false;
    springKind = null;
    springBodyPending = null;
    springBodyApplied = true;
    moodVisualReady = true;
    yawGroup.scale.set(1, 1, 1);
    yawGroup.updateMatrixWorld(true);
    poseBone('head', 0, 0, 0);
    return true;
  }

  function stepDragSpring(now) {
    if (!springOn) return false;
    // 中途被走位 / 跳跃 / 动作 / 转圈接管：立刻让出 transform（它们会自己写 scale）
    if (mode !== 'idle' || turn) {
      springOn = false;
      springKind = null;
      springBodyPending = null;
      springBodyApplied = true;
      moodVisualReady = true;
      yawGroup.scale.set(1, 1, 1);
      yawGroup.updateMatrixWorld(true);
      poseBone('head', 0, 0, 0);
      return false;
    }
    const p = Math.min(1, (now - springAt) / SPRING_MS);
    const sy = springScaleAt(p);
    const sx = 1 + (1 - sy) * SPRING_X_RATIO;
    yawGroup.scale.set(sx, sy, sx);
    yawGroup.updateMatrixWorld(true);
    // 头轻微跟随：压扁时点一下头，回弹/过冲时反向轻仰，幅度很小
    poseBone('head', (1 - sy) * 55, 0, 0);
    if (sy < springMin) springMin = sy;
    if (sy > springMax) springMax = sy;
    // 压扁最大那一帧才换 body；切完继续把剩下的过冲 / 稳定段弹完。
    // rAF 偶尔跳帧会让 p 一下跨过 0.22（此时 sy 已回升到 ~0.95），
    // 所以切换帧先把 scale 精确钉回 0.92 再换脸：换 body 时确实是最扁的一帧，
    // 下一帧仍按 p 继续过冲，曲线不变、也不会出现两个身体或淡入淡出。
    if (springKind === 'click' && !springBodyApplied && p >= SPRING_PEAK_T) {
      const peakSx = 1 + (1 - SPRING_PEAK_S) * SPRING_X_RATIO;
      yawGroup.scale.set(peakSx, SPRING_PEAK_S, peakSx);
      yawGroup.updateMatrixWorld(true);
      if (SPRING_PEAK_S < springMin) springMin = SPRING_PEAK_S;
      applySpringBodySwitch();
    }
    if (p >= 1) {
      springOn = false;
      springKind = null;
      springBodyPending = null;
      springBodyApplied = true;
      moodVisualReady = true;
      yawGroup.scale.set(1, 1, 1);
      yawGroup.updateMatrixWorld(true);
      poseBone('head', 0, 0, 0);
    }
    return true;
  }

  /** 朝向立刻落位（place / 静态调试用） */  function setYawRad(rad) {
    turn = null; // 立刻落位取消进行中的定时转身
    yaw = rad + CONFIG.modelYawOffset;
    yawTarget = yaw;
    yawGroup.rotation.y = yaw;
    yawGroup.updateMatrixWorld(true);
    return yaw;
  }

  /** 朝向缓动到目标（走路 / 到位待机用），返回是否还在转 */
  function stepYaw(dt) {
    // 入场结束的原地转身：固定时长 + easeInOutCubic + 最短弧，一帧一帧转过去
    if (turn) {
      const t = Math.min(1, (performance.now() - turn.startAt) / turn.duration);
      const k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      yaw = turn.from + turn.delta * k;
      yawGroup.rotation.y = yaw;
      yawGroup.updateMatrixWorld(true);
      if (t >= 1) {
        yaw = turn.from + turn.delta;
        yawTarget = yaw;
        yawGroup.rotation.y = yaw;
        yawGroup.updateMatrixWorld(true);
        turn = null;
        if (mode === 'idle') breathOn = true; // 转完再开始呼吸
        return false;
      }
      return true;
    }

    let delta = yawTarget - yaw;
    // 取最短弧，避免 ±180° 附近绕远路
    delta = Math.atan2(Math.sin(delta), Math.cos(delta));
    if (Math.abs(delta) < 0.004) {
      if (yaw !== yawTarget) {
        yaw = yawTarget;
        yawGroup.rotation.y = yaw;
        yawGroup.updateMatrixWorld(true);
      }
      return false;
    }
    yaw += delta * Math.min(1, dt * CONFIG.yawEase);
    yawGroup.rotation.y = yaw;
    yawGroup.updateMatrixWorld(true);
    return true;
  }

  function easeYawToRad(rad) {
    yawTarget = rad + CONFIG.modelYawOffset;
    return yawTarget;
  }

  /** 定时转身：从当前 yaw 沿最短弧在 durationMs 内缓动到目标（入场结束用） */
  function easeYawToRadWithDuration(rad, durationMs) {
    const target = rad + CONFIG.modelYawOffset;
    let delta = target - yaw;
    delta = Math.atan2(Math.sin(delta), Math.cos(delta)); // 最短弧
    turn = {
      from: yaw,
      delta,
      startAt: performance.now(),
      duration: Math.max(120, durationMs),
    };
    yawTarget = yaw + delta;
    return yawTarget;
  }

  function setYawFromVector(dx, dy, options) {
    // 屏幕坐标（y 向下）→ 模型 yaw：正面向 +Z 时，向右走 = +90°
    const rad = Math.atan2(-dy, dx);
    if (options && options.ease) return easeYawToRad(rad);
    return setYawRad(rad);
  }

  /* ---------------- 眼睛贴片（GLB 里的眼睛是烘焙的，没有骨骼） ----------------
   * 两个平面贴在眼睛位置，挂在 Head 骨骼下：头一转贴片跟着转，不会飘到脸外。
   * 位置是实测出来的：把渲染帧里的黑眼珠像素反投影到蒙皮网格上，取头局部坐标。
   * 三种状态只换贴图，不做眨眼：
   *   open    —— 隐藏贴片（原眼睛就是睁眼）
   *   closed  —— 白色眼皮 + 黑色眼线，比原眼珠大一圈，完全盖住下面的黑点
   *   wide    —— 放大黑瞳 + 白圈，同样盖住原黑点
   */
  const EYE_RIG = {
    // 头局部单位下的眼珠中心（实测）、贴片尺寸、朝外的法线
    x: 0.304,
    y: 0.155,
    z: 0.276,
    size: [0.17, 0.18],
    normal: [0.46, 0.2, 0.86],
    offset: 0.014, // 沿法线离开脸面，避免深度打架
  };

  const headBone = model.getObjectByName('Head');
  const eyeRig = new THREE.Group();
  const eyeMeshes = [];
  const eyeMats = { closed: [], wide: [] };
  let eyeState = 'open';

  function eyeTexture(draw) {
    const el = document.createElement('canvas');
    el.width = 128;
    el.height = 128;
    const g = el.getContext('2d');
    g.clearRect(0, 0, 128, 128);
    draw(g);
    const texture = new THREE.CanvasTexture(el);
    texture.colorSpace = THREE.SRGBColorSpace;
    // 贴片在 420 窗口里只有 ~25px：关掉 mipmap，黑色眼线才不会被糊没
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = 8;
    return texture;
  }

  const eyeTexClosed = eyeTexture((g) => {
    // 眼皮：椭圆白片，比烘焙眼珠大一圈，完全不透
    g.fillStyle = '#f8f6f3';
    g.beginPath();
    g.ellipse(64, 58, 53, 45, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(198,193,186,0.6)';
    g.lineWidth = 3;
    g.stroke();
    // 眼线：闭眼的下缘弧
    g.strokeStyle = '#161616';
    g.lineWidth = 16;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(16, 64);
    g.quadraticCurveTo(64, 86, 112, 64);
    g.stroke();
  });

  const eyeTexWide = eyeTexture((g) => {
    // 白圈：把眼白撑开的感觉，同时把原黑点整块压住
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.ellipse(64, 62, 46, 46, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(168,176,192,0.95)';
    g.lineWidth = 5;
    g.stroke();
    // 放大的黑瞳（比烘焙眼珠大一圈，完全盖住原黑点）
    g.fillStyle = '#111111';
    g.beginPath();
    g.ellipse(64, 62, 35, 37, 0, 0, Math.PI * 2);
    g.fill();
    // 高光
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.beginPath();
    g.arc(80, 46, 10, 0, Math.PI * 2);
    g.fill();
  });

  if (headBone) {
    headBone.updateWorldMatrix(true, false);
    const hs = new THREE.Vector3();
    const hq = new THREE.Quaternion();
    const hp = new THREE.Vector3();
    headBone.matrixWorld.decompose(hp, hq, hs);
    // 骨架父级带 ~0.01 缩放：这里挂一个 1/scale 的组，贴片就能直接按世界单位写尺寸
    eyeRig.scale.set(1 / hs.x, 1 / hs.y, 1 / hs.z);
    headBone.add(eyeRig);

    const geo = new THREE.PlaneGeometry(EYE_RIG.size[0], EYE_RIG.size[1]);
    for (const side of [-1, 1]) {
      const normal = new THREE.Vector3(
        side * EYE_RIG.normal[0],
        EYE_RIG.normal[1],
        EYE_RIG.normal[2],
      ).normalize();
      const makeMat = (map) =>
        new THREE.MeshBasicMaterial({
          map,
          transparent: true,
          depthWrite: false,
          side: THREE.FrontSide,
        });
      eyeMats.closed.push(makeMat(eyeTexClosed));
      eyeMats.wide.push(makeMat(eyeTexWide));

      const mesh = new THREE.Mesh(
        geo,
        eyeMats.closed[eyeMats.closed.length - 1],
      );
      mesh.position.set(
        side * EYE_RIG.x + normal.x * EYE_RIG.offset,
        EYE_RIG.y + normal.y * EYE_RIG.offset,
        EYE_RIG.z + normal.z * EYE_RIG.offset,
      );
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
      mesh.renderOrder = 6;
      mesh.visible = false;
      eyeRig.add(mesh);
      eyeMeshes.push({ mesh, side });
    }
  }

  /** 只换状态，不眨眼；open = 直接露出原来的眼睛 */
  function setEyeState(state) {
    const next = state === 'closed' || state === 'wide' ? state : 'open';
    if (next === eyeState) return;
    eyeState = next;
    eyeMeshes.forEach((item, index) => {
      const visible = next !== 'open';
      item.mesh.visible = visible;
      if (visible) item.mesh.material = eyeMats[next][index];
    });
  }

  function eyeStateOfAction(name) {
    if (name === 'sleepy') return 'closed';
    if (name === 'wander') return 'wide';
    return 'open';
  }

  /* ---------------- 右键动作：纯骨骼 3D 动作 ----------------
   * GLB 只有一条 Walk，所以动作不播片段，而是逐帧摆骨骼：
   *   手臂：世界空间把上臂 +Y 对准目标方向（和 relaxArms 同一套换算）
   *   脊柱/颈/头：idleBase 上的局部小角度增量
   * 动作期间呼吸关掉、yaw 不动、窗口不动；结束恢复 rest pose + 松臂，
   * 和 idle() 走完全一样的收尾路径，所以「回到原 Idle 姿势」是同一份姿态。
   */
  const ACTION_MS = { greeting: 1600, sleepy: 2200, wander: 1800 };
  const actBones = {
    leftArm: model.getObjectByName('LeftArm'),
    leftFore: model.getObjectByName('LeftForeArm'),
  };

  let actName = '';
  let actStartAt = 0;
  let actDuration = 0;
  const actSnap = [];
  const actBase = { armDir: new THREE.Vector3(0, -1, 0) };

  function smooth01(t) {
    const k = Math.max(0, Math.min(1, t));
    return k * k * (3 - 2 * k);
  }

  function armDirOf(bone) {
    if (!bone) return new THREE.Vector3(0, -1, 0);
    const q = new THREE.Quaternion();
    bone.getWorldQuaternion(q);
    return new THREE.Vector3(0, 1, 0).applyQuaternion(q).normalize();
  }

  /** 世界空间把骨骼 +Y（骨骼生长方向）转到 dir；父空间左乘等效于世界空间旋转 */
  function aimBone(bone, dir) {
    if (!bone) return;
    const wq = new THREE.Quaternion();
    bone.getWorldQuaternion(wq);
    const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(wq).normalize();
    const align = new THREE.Quaternion().setFromUnitVectors(axis, dir.clone().normalize());
    const pq = new THREE.Quaternion();
    bone.parent.getWorldQuaternion(pq);
    bone.quaternion.premultiply(pq.clone().invert().multiply(align).multiply(pq));
    bone.updateMatrixWorld(true);
  }

  /** 两个单位向量沿大圆插值（直接 lerp 会在半程缩成 0 长度，抬臂会抖） */
  function slerpDir(from, to, t) {
    const k = Math.max(0, Math.min(1, t));
    if (k <= 0) return from.clone();
    if (k >= 1) return to.clone();
    const dot = Math.max(-1, Math.min(1, from.dot(to)));
    const axis = new THREE.Vector3().crossVectors(from, to);
    if (axis.lengthSq() < 1e-8) return to.clone();
    return from.clone().applyAxisAngle(axis.normalize(), Math.acos(dot) * k);
  }

  function snapshotPose() {
    actSnap.length = 0;
    model.traverse((obj) => {
      if (obj.isBone) {
        actSnap.push({ bone: obj, q: obj.quaternion.clone(), p: obj.position.clone() });
      }
    });
  }

  function restoreSnapshot() {
    for (const item of actSnap) {
      item.bone.quaternion.copy(item.q);
      item.bone.position.copy(item.p);
    }
    model.updateMatrixWorld(true);
    if (skinned.skeleton) skinned.skeleton.update();
  }

  /* Zzz：canvas 文字贴图 + Sprite（3D 贴片，跟随模型空间），不用 2D GIF */
  const zzzTexture = (() => {
    const canvasEl = document.createElement('canvas');
    canvasEl.width = 128;
    canvasEl.height = 128;
    const g = canvasEl.getContext('2d');
    g.clearRect(0, 0, 128, 128);
    g.font = 'bold 92px "Segoe UI", system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = 'rgba(255,255,255,0.95)';
    g.shadowBlur = 14;
    g.fillStyle = 'rgba(88,122,196,1)';
    g.fillText('Z', 64, 68);
    const texture = new THREE.CanvasTexture(canvasEl);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  })();

  const zzz = new THREE.Group();
  const zzzItems = [];
  const zzzUnit = Math.max(0.12, (worldBox.max.y - worldBox.min.y) * 0.24);
  for (let i = 0; i < 3; i += 1) {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: zzzTexture,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        depthTest: false,
      }),
    );
    sprite.renderOrder = 10;
    sprite.visible = false;
    zzz.add(sprite);
    zzzItems.push(sprite);
  }
  zzz.visible = false;
  scaleGroup.add(zzz);

  function hideZzz() {
    zzz.visible = false;
    for (const sprite of zzzItems) {
      sprite.visible = false;
      sprite.material.opacity = 0;
    }
  }

  /** 把 Zzz 挂在头顶侧上方：换算到 scaleGroup 的局部坐标，跟着角色朝向走 */
  function placeZzz() {
    const head = model.getObjectByName('Head');
    const world = new THREE.Vector3();
    if (head) head.getWorldPosition(world);
    else world.set(0, worldBox.max.y * 0.86, 0);
    zzz.position.copy(scaleGroup.worldToLocal(world.clone()));
    zzz.position.x += zzzUnit * 0.5;
    zzz.position.y += zzzUnit * 0.8;
    zzz.visible = true;
  }

  /** 三颗 Z 依次上浮、放大、淡出（进度 p ∈ [0,1]） */
  function stepZzz(p) {
    const LIFE = 0.62;
    for (let i = 0; i < zzzItems.length; i += 1) {
      const sprite = zzzItems[i];
      const t = (p - 0.14 - i * 0.15) / LIFE;
      if (t <= 0 || t >= 1) {
        sprite.visible = false;
        continue;
      }
      sprite.visible = true;
      sprite.material.opacity = 0.9 * Math.sin(Math.PI * t);
      sprite.position.set(zzzUnit * (0.04 + 0.42 * t), zzzUnit * (0.06 + 0.82 * t), 0);
      const k = 0.6 + 0.5 * t;
      sprite.scale.set(zzzUnit * k, zzzUnit * k, 1);
    }
  }

  /** greeting：抬靠近镜头的左臂，向外上方抬起挥手，头轻微跟随 */
  function poseGreeting(p) {
    // 用近侧（左）臂：-45° 待机下它本来就在镜头前面，抬起来直接能看见，
    // 不用靠扭身把远侧肩膀转出来。整条手臂都在屏幕平面里摆，不往镜头深处拐。
    const up = new THREE.Vector3(0, 1, 0);
    const out = new THREE.Vector3(1, 0, 0); // 角色左侧 = 屏幕右边（近镜头）
    const camFwd = new THREE.Vector3(0, 0, 1);

    const raise = smooth01(p / 0.22) * (1 - smooth01((p - 0.84) / 0.16));
    const waveEnv = smooth01((p - 0.22) / 0.1) * (1 - smooth01((p - 0.8) / 0.1));
    const wave = Math.sin((p - 0.22) * Math.PI * 2 * 2.4) * waveEnv;

    // 头 / 颈 / 脊柱先摆好，再对准手臂（手臂是世界空间对准，父级先动过才准）。
    // 脊柱只带 6° 微转：让近侧肩膀再朝镜头一点点，够用就行，不做大扭身。
    poseBone('head', 2 * raise, 7 * raise, 3 * raise + wave * 1.5);
    poseBone('neck', 0, 2.5 * raise, 1.2 * raise);
    poseBone('spine', 0.8 * raise, -6 * raise, 1 * raise);
    model.updateMatrixWorld(true);

    // 上臂向外上方抬 ~42°（离水平面），挥手只靠上臂小幅摆动（±11°）
    const target = up
      .clone()
      .multiplyScalar(0.56)
      .addScaledVector(out, 0.82)
      .addScaledVector(camFwd, 0.08)
      .normalize();
    const dir = slerpDir(actBase.armDir, target, raise);
    // 挥手只往「外侧 / 更水平」摆（0…11°），不会往里折到头上
    if (waveEnv > 0) dir.applyAxisAngle(camFwd, -(0.5 + 0.5 * wave) * 0.2).normalize();
    aimBone(actBones.leftArm, dir);
    model.updateMatrixWorld(true);

    // 前臂只顺着上臂再弯 18°（同向，不反折）：手腕跟着上臂一起摆
    if (actBones.leftFore) {
      const fore = dir.clone().applyAxisAngle(camFwd, 0.22).normalize();
      aimBone(actBones.leftFore, fore);
      model.updateMatrixWorld(true);
    }
  }

  /** sleepy：低头 + 身体轻微下沉 + 3D Zzz */
  function poseSleepy(p) {
    const env = smooth01(p / 0.2) * (1 - smooth01((p - 0.86) / 0.14));
    poseBone('spine', 4.5 * env, 0, 0);
    poseBone('neck', 7 * env, 0, 0);
    poseBone('head', 13 * env, 0, 1.5 * env);
    // 下沉只压 yawGroup 的 Y（原点在脚底），脚底不动、不悬浮
    yawGroup.scale.y = 1 - 0.032 * env;
    if (env > 0.02) {
      if (!zzz.visible) placeZzz();
      stepZzz(p);
    } else {
      hideZzz();
    }
  }

  /** wander：原地左右看 + 身体轻微晃，不走路、不移动窗口 */
  function poseWander(p) {
    const env = smooth01(p / 0.12) * (1 - smooth01((p - 0.88) / 0.12));
    let look;
    if (p < 0.1) look = smooth01(p / 0.1);
    else if (p < 0.34) look = 1;
    else if (p < 0.55) look = 1 - 2 * smooth01((p - 0.34) / 0.21);
    else if (p < 0.73) look = -1;
    else look = -1 + smooth01((p - 0.73) / 0.22);

    poseBone('head', 1.5 * env, 32 * look * env, 2.8 * look * env);
    poseBone('neck', 0, 12 * look * env, 1.4 * look * env);
    poseBone('spine', 0.6 * env, 1.8 * look * env, 1.8 * look * env);
  }

  function playAction(name) {
    const ms = ACTION_MS[name];
    if (!ms) return false;
    if (mode === 'walk') return false; // 走位由主进程调度，走位中不接动作
    turn = null;
    mode = 'action';
    state.mode = 'action';
    speed = 0;
    timeScale = 0;
    breathOn = false;
    yawGroup.scale.set(1, 1, 1);
    yawGroup.updateMatrixWorld(true);
    // 永远从 Idle 中性姿态起跑：动作不叠在上一个动作上
    restoreRestPose();
    relaxArms();
    captureIdleBase();
    snapshotPose();
    actBase.armDir = armDirOf(actBones.leftArm);
    actName = name;
    actStartAt = performance.now();
    actDuration = ms;
    if (name === 'sleepy') placeZzz();
    else hideZzz();
    setEyeState(eyeStateOfAction(name));
    model.updateMatrixWorld(true);
    if (skinned.skeleton) skinned.skeleton.update();
    render();
    return true;
  }

  /** 结束动作：走和 idle() 同一条路径回到原 Idle 姿势，yaw / 位置 / 缩放都不动 */
  function finishAction(reason) {
    if (mode !== 'action') return;
    const name = actName;
    actName = '';
    actDuration = 0;
    hideZzz();
    setEyeState('open');
    yawGroup.scale.set(1, 1, 1);
    mode = 'idle';
    state.mode = 'idle';
    restoreRestPose();
    relaxArms();
    captureIdleBase();
    model.updateMatrixWorld(true);
    if (skinned.skeleton) skinned.skeleton.update();
    breathOn = true;
    render();
    if (bridge && typeof bridge.actionDone === 'function') bridge.actionDone({ name, reason });
  }

  /* ---------------- 跳跃：3D 待机 → 2D 动作 / 回程的硬切过渡 ----------------
   * 北极狐原地跳一下、空中绕 Y 轴转满 360°、落地压扁。去程落地帧硬切 2D；
   * 回程从 2D 下蹲底部硬切回 3D 的 crouch-hold 静态帧，再起跳转满 360° 落地回 Idle。
   *   · 去程 startJump：下蹲 200ms → 底停 40ms → 空中 500ms → 落地帧报 jump-done
   *     （下蹲 / 底停 / 落地都是 scale.y=0.95，压扁 5%，原点在脚底，脚底不动，不横移）
   *   · 回程 startReturnJump：从 crouch-hold(0.95) 直接起跳，空中 500ms 转满 360°
   *     → 落地帧报 jump-done → landing-recover 回弹 Idle
   *   · 空中：Y 位移 25px 抛物线（正交相机 pxPerUnit 换算成世界单位），
   *     yawGroup.rotation.y 从待机 yaw 转满 360° 再回到同一个 yaw
   *   · 落地帧：位置归零、转满一圈、squash=0.95（压扁 5%），主进程停 80ms 再切 / 回弹
   * 跳的是角色不是窗口：只动 yawGroup.position.y / rotation.y / scale.y，
   * 窗口 bounds、脚底锚点、待机 yaw、整体缩放都不变；影子挂在 scaleGroup 留在地面。
   */
  const CROUCH_MS = 200;          // 下蹲蓄力 200ms（≥180ms，明显不是抖动）
  const CROUCH_HOLD_MS = 40;      // 下蹲底部停 40ms（30~50ms）
  const AIR_MS = 500;             // 空中 500ms 转满 360°
  const JUMP_MS = CROUCH_MS + CROUCH_HOLD_MS + AIR_MS; // 740ms：到落地帧报 jump-done
  const RETURN_JUMP_MS = AIR_MS;  // 回程从下蹲底部直接起跳：只有空中 500ms
  const JUMP_HEIGHT_PX = 25;      // 20~30px
  const CROUCH_SQUASH = 0.95;     // 下蹲压扁 5%（5~7%），与 2D 落地姿态 0.95 同大小同脚底
  const LAND_SQUASH = 0.95;       // 落地压扁 5%（4~6%）
  const LAND_RECOVER_MS = 160;
  let jumpDuration = JUMP_MS;
  let jumpCrouchMs = CROUCH_MS;
  let jumpHoldMs = CROUCH_HOLD_MS;
  let jumpAirMs = AIR_MS;
  let jumpPhase = 'land';         // 'land' 去程落地切 2D / 'return-land' 回程落地回 Idle
  let jumpStage = 'idle';         // crouch / hold / air / land / crouch-hold / idle，供验收挑帧
  let jumpStartAt = 0;
  let jumpDoneSent = false;
  let jumpPeakPx = 0;
  let jumpSpinDeg = 0;
  let jumpSpinPeakDeg = 0;
  let jumpCrouchMin = 1;
  let landingRecoverAt = 0;
  let landingRecoverMs = LAND_RECOVER_MS;

  /* ---- 跳跃弯膝：只借现有 6 根腿骨叠局部角度，不动模型 / transform / 时序 ----
   * 实测（腿骨轴向探针，用后已删）：这副骨架腿骨的局部 X 轴就是矢状面摆腿轴，
   * 左右腿符号一致。标准深蹲几何：大腿前抬 -k/2、膝盖弯 +k、脚掌反向 -k/2，
   * 三者叠加后脚趾几乎不动（叠加 scale.y=0.95 后最低点仍 >0，仅比 rest 低约 1px），
   * 脚掌贴地、脚底锚点（yawGroup 原点）不动、窗口不动、不穿地、不脚滑。
   *   · 下蹲 crouch/hold  k: 0→32°（膝盖弯 25~35°）
   *   · 起跳 air 前段     k: 32→0（膝盖快速伸直、脚掌离地）
   *   · 空中 air 中段     k=12°（膝盖微收，脚不完全绷直，不干扰 360° 转圈）
   *   · 落地前 air 末段   k: 12→0（腿伸向地面）
   *   · 回程落地 land     k=27°（接触瞬间膝盖弯 25~30°）
   *   · landing-recover   k: 27→0（160ms 缓冲，膝盖回正，回 Idle）
   * 2D 动作层在前台 / 去程切 2D 的落地帧（jumpPhase='land'）不硬加 3D 膝盖；
   * 回程 3D 落地帧才给接触弯膝 + 后续缓冲（观众看得见）。
   * 只写 bone.quaternion，yawGroup 的 position/scale/rotation 与窗口 bounds 一律不碰，
   * 也不和点击 Q 弹抢 transform（Q 弹在 idle 写 yawGroup.scale，这里只在 jump/landing/
   * landing-recover/crouch-hold 阶段写骨骼）。restoreSnapshot() 每帧先把腿恢复成 rest
   * 直腿，再叠一层，绝不累积。 */
  const CROUCH_KNEE_DEG = 32;
  const AIR_KNEE_DEG = 12;
  const LAND_KNEE_DEG = 27;
  const JUMP_LEAN_DEG = 4;          // 下蹲时身体略前倾（spine，与腿兄弟分支，不带动脚）
  const AIR_STRAIGHT_END = 0.15;    // 起跳：32→0
  const AIR_TUCK_IN = 0.28;         // 空中：0→12
  const AIR_REACH_START = 0.82;     // 落地前：12→0（腿伸向地面）
  // 只借现有骨骼，缓存引用不新增骨骼、不重绑（restoreRestPose 只改 quaternion/position，引用不变）
  const jumpLegBones = {
    LUp: model.getObjectByName('LeftUpLeg'), RUp: model.getObjectByName('RightUpLeg'),
    LLeg: model.getObjectByName('LeftLeg'), RLeg: model.getObjectByName('RightLeg'),
    LFoot: model.getObjectByName('LeftFoot'), RFoot: model.getObjectByName('RightFoot'),
    LToe: model.getObjectByName('LeftToeBase'), RToe: model.getObjectByName('RightToeBase'),
    spine: idleBones.spine,
  };
  let lastLegPose = { k: 0, up: 0, leg: 0, foot: 0, lean: 0 };
  const _legToeV = new THREE.Vector3();

  /** 在 restoreSnapshot()（rest 直腿）之后叠一层跳跃弯膝；k=0 等价于不动，只清读数。 */
  function applyJumpKnees(kDeg, leanFrac) {
    const k = Math.max(0, Number(kDeg) || 0);
    const up = -k / 2;
    const leg = k;
    const foot = -k / 2;
    const lean = JUMP_LEAN_DEG * (leanFrac == null ? Math.min(1, k / CROUCH_KNEE_DEG) : leanFrac);
    const d = Math.PI / 180;
    // 6 根腿骨：局部 X 轴旋转，左右同号（实测 RUp_X30 与 LUp_X30 的脚趾位移几乎一致）
    const groups = [
      ['LUp', 'RUp', up],
      ['LLeg', 'RLeg', leg],
      ['LFoot', 'RFoot', foot],
    ];
    for (const [a, b, angle] of groups) {
      if (angle === 0) continue;
      const ba = jumpLegBones[a];
      const bb = jumpLegBones[b];
      if (ba) ba.rotateX(angle * d);
      if (bb) bb.rotateX(angle * d);
    }
    if (lean > 0) poseBone('spine', lean, 0, 0);
    lastLegPose = { k: +k.toFixed(2), up: +up.toFixed(2), leg: +leg.toFixed(2),
      foot: +foot.toFixed(2), lean: +lean.toFixed(2) };
  }

  /** 空中膝角曲线：起跳伸直 → 微收（不绷直）→ 落地前伸向地面。a ∈ [0,1]。 */
  function airKneeDeg(a) {
    const t = Math.max(0, Math.min(1, a));
    if (t < AIR_STRAIGHT_END) {
      return CROUCH_KNEE_DEG * (1 - smooth01(t / AIR_STRAIGHT_END));
    }
    if (t < AIR_TUCK_IN) {
      return AIR_KNEE_DEG * smooth01((t - AIR_STRAIGHT_END) / (AIR_TUCK_IN - AIR_STRAIGHT_END));
    }
    if (t < AIR_REACH_START) return AIR_KNEE_DEG;
    return AIR_KNEE_DEG * (1 - smooth01((t - AIR_REACH_START) / (1 - AIR_REACH_START)));
  }

  /** 验收读数：当前膝角 + 两只脚趾的世界 y（不穿地）/ 模型空间坐标（不脚滑）。
   *  模型空间坐标由 worldToLocal 逆掉 yawGroup 的 360° 旋转与 scale，漂移稳定可测。 */
  function jumpLegsReadout() {
    const read = (bone) => {
      if (!bone) return null;
      bone.getWorldPosition(_legToeV);
      const worldY = +_legToeV.y.toFixed(4);
      const local = model.worldToLocal(_legToeV.clone());
      return { worldY, modelX: +local.x.toFixed(4), modelY: +local.y.toFixed(4),
        modelZ: +local.z.toFixed(4) };
    };
    return Object.assign({ bones: 6, phase: jumpStage }, lastLegPose, {
      toeL: read(jumpLegBones.LToe), toeR: read(jumpLegBones.RToe),
    });
  }

  /* ---- 跳跃弯膝：产品内部按帧单调累积的验收读数 ----
   * 与 jumpSpinPeakDeg 同一思路：每个姿态函数摆完、矩阵已更新之后自己记一笔，
   * 与 CDP / rAF 的采样时机无关（冷启动直调 api.jump 会被 Chromium 节流，逐帧曲线不可靠）。
   * 验收只读一次 jumpLegPeaks 就能还原「下蹲 → 起跳伸直 → 空中微收 → 落地 → 缓冲回正」，
   * 并顺带证明脚趾全程不穿地、脚掌不滑、身体前倾幅度。 */
  let jumpLegPeaks = null;

  function _toeModelPos(bone) {
    if (!bone) return null;
    bone.getWorldPosition(_legToeV);
    const m = model.worldToLocal(_legToeV.clone());
    return { x: m.x, y: m.y, z: m.z };
  }

  /** 起跳时调用：此刻骨骼是 rest 直腿，取脚趾模型空间基线（后续量漂移用）。
   *  model.worldToLocal 会逆掉 yawGroup 的 360° 旋转与 scale，漂移读数不受转圈干扰。 */
  function resetJumpLegPeaks() {
    model.updateMatrixWorld(true);
    jumpLegPeaks = {
      crouchMax: 0, airMin: Infinity, airMax: 0, landMax: 0,
      recoverMin: Infinity, leanMax: 0,
      airStraightMin: Infinity, airTuckMax: 0, airReachMin: Infinity,
      toeMinWorldY: Infinity, toeMaxDriftPx: 0,
      stages: [], samples: 0,
      toeRestL: _toeModelPos(jumpLegBones.LToe),
      toeRestR: _toeModelPos(jumpLegBones.RToe),
    };
  }

  /** 每次 poseJump / landJump / prepareCrouch / prepareLanding / poseLandingRecover /
   *  finishLandingRecover 摆完并 updateMatrixWorld 之后调用，stage 为显式阶段名。 */
  function sampleJumpLegs(stage) {
    const p = jumpLegPeaks;
    if (!p) return;
    const k = lastLegPose.k;
    p.samples += 1;
    if (!p.stages.length || p.stages[p.stages.length - 1] !== stage) p.stages.push(stage);
    if (stage === 'crouch' || stage === 'hold' || stage === 'crouch-hold') {
      p.crouchMax = Math.max(p.crouchMax, k);
    } else if (stage === 'air') {
      p.airMin = Math.min(p.airMin, k);
      p.airMax = Math.max(p.airMax, k);
      // poseJump 的 air 分支里 jumpSpinDeg === 360*a，用它划分子阶段：
      // 起跳伸直（k→0）→ 空中微收（k=12）→ 落地前腿伸向地面（k→0）
      const a = jumpSpinDeg / 360;
      if (a < AIR_STRAIGHT_END + 0.02) p.airStraightMin = Math.min(p.airStraightMin, k);
      else if (a >= AIR_TUCK_IN && a < AIR_REACH_START) p.airTuckMax = Math.max(p.airTuckMax, k);
      else if (a >= AIR_REACH_START) p.airReachMin = Math.min(p.airReachMin, k);
    } else if (stage === 'land') {
      p.landMax = Math.max(p.landMax, k);
    } else if (stage === 'recover') {
      p.recoverMin = Math.min(p.recoverMin, k);
    }
    p.leanMax = Math.max(p.leanMax, lastLegPose.lean);
    for (const [bone, rest] of [[jumpLegBones.LToe, p.toeRestL],
      [jumpLegBones.RToe, p.toeRestR]]) {
      if (!bone || !rest) continue;
      bone.getWorldPosition(_legToeV);
      p.toeMinWorldY = Math.min(p.toeMinWorldY, _legToeV.y);
      const m = model.worldToLocal(_legToeV.clone());
      const drift = Math.hypot(m.x - rest.x, m.z - rest.z) * pxPerUnit;
      p.toeMaxDriftPx = Math.max(p.toeMaxDriftPx, drift);
    }
  }

  const _finite = (v) => (Number.isFinite(v) ? +v.toFixed(4) : null);
  function jumpLegPeaksReadout() {
    const p = jumpLegPeaks;
    if (!p) return null;
    return {
      crouchMax: _finite(p.crouchMax), airMin: _finite(p.airMin), airMax: _finite(p.airMax),
      landMax: _finite(p.landMax), recoverMin: _finite(p.recoverMin), leanMax: _finite(p.leanMax),
      airStraightMin: _finite(p.airStraightMin), airTuckMax: _finite(p.airTuckMax),
      airReachMin: _finite(p.airReachMin),
      toeMinWorldY: _finite(p.toeMinWorldY), toeMaxDriftPx: _finite(p.toeMaxDriftPx),
      stages: p.stages.join('>'), samples: p.samples, kNow: lastLegPose.k,
    };
  }

  /** 把「角色跳起多少屏幕像素」换算成 3D 世界单位（正交相机线性比例） */
  function jumpPxToWorld(px) {
    return px / pxPerUnit;
  }

  /** 从 Idle 中性姿态起跳：下蹲 200ms → 底部停 40ms → 空中 500ms 转满 360° → 落地帧报 jump-done。
   *  关呼吸、清转身、复位 scale / position / rotation；jumpPhase='land' 表示这一跳落地后要切 2D。 */
  function startJump(ms) {
    if (mode === 'walk' || mode === 'action') return false;
    turn = null;
    yawTarget = yaw; // 消除待机缓动，避免 stepYaw 覆盖空中的 360°
    jumpPhase = 'land';
    jumpDuration = Math.max(200, Math.min(6000, typeof ms === 'number' ? ms : JUMP_MS));
    // 慢速录制（0.25 倍速）时保持 200:40:500 的下蹲 / 底停 / 空中比例
    jumpCrouchMs = jumpDuration * (CROUCH_MS / JUMP_MS);
    jumpHoldMs = jumpDuration * (CROUCH_HOLD_MS / JUMP_MS);
    jumpAirMs = jumpDuration * (AIR_MS / JUMP_MS);
    initJump('jump');
    jumpStage = 'crouch';
    return true;
  }

  /** 回程：切点已经落在「2D 下蹲底部」，3D 从这里直接起跳（不再下蹲），
   *  空中 500ms 转满 360° → 落地压扁 → 回 Idle。起点 scale.y 保持 0.95，
   *  与 2D 的下蹲姿态同大小同脚底，切完立刻弹起不会跳变。 */
  function startReturnJump(ms) {
    if (mode !== 'crouch-hold') return false;
    turn = null;
    yawTarget = yaw;
    jumpPhase = 'return-land';
    jumpDuration = Math.max(200, Math.min(6000, typeof ms === 'number' ? ms : RETURN_JUMP_MS));
    jumpCrouchMs = 0;
    jumpHoldMs = 0;
    jumpAirMs = jumpDuration;
    initJump('jump', true);
    jumpCrouchMin = LAND_SQUASH; // 回程没有下蹲段，最低点就是切点那一帧
    jumpStage = 'air';
    return true;
  }

  /** 起跳公共初始化。keepCrouch=true 时保留 yawGroup 的下蹲底部压扁（回程专用），
   *  不重新拍 rest 快照，避免把切点姿态冲掉。 */
  function initJump(nextMode, keepCrouch) {
    mode = nextMode;
    state.mode = nextMode;
    speed = 0;
    timeScale = 0;
    breathOn = false;
    jumpDoneSent = false;
    jumpPeakPx = 0;
    jumpSpinDeg = 0;
    jumpSpinPeakDeg = 0;
    jumpCrouchMin = keepCrouch ? LAND_SQUASH : 1;
    if (!keepCrouch) {
      yawGroup.scale.set(1, 1, 1);
      yawGroup.position.y = 0;
      yawGroup.rotation.y = yaw;
      restoreRestPose();
      relaxArms();
      captureIdleBase();
      snapshotPose();
    }
    jumpStartAt = performance.now();
    model.updateMatrixWorld(true);
    if (skinned.skeleton) skinned.skeleton.update();
    // 起跳（去程）从 rest 直腿开始：重置本跳的单调读数并取脚趾基线。
    // 回程 keepCrouch=true 时不清，保留 prepareCrouch 那一帧的「下蹲底部」读数。
    if (!keepCrouch) resetJumpLegPeaks();
    render();
  }

  function poseJump(p) {
    const k = Math.max(0, Math.min(1, p));
    const elapsed = k * jumpDuration;
    restoreSnapshot();
    yawGroup.position.y = 0;
    yawGroup.rotation.y = yaw;
    yawGroup.scale.set(1, 1, 1);
    const holdEnd = jumpCrouchMs + jumpHoldMs;

    if (elapsed < jumpCrouchMs) {
      // ① 下蹲蓄力 200ms：smoothstep 从站直压到 0.95，脚底不动；
      //    同时膝盖从 0 弯到 32°（大腿前抬 + 小腿回收 + 脚掌反向补偿贴地）
      const c = smooth01(elapsed / jumpCrouchMs);
      yawGroup.scale.y = 1 - (1 - CROUCH_SQUASH) * c;
      jumpCrouchMin = Math.min(jumpCrouchMin, yawGroup.scale.y);
      jumpStage = 'crouch';
      jumpSpinDeg = 0;
      applyJumpKnees(CROUCH_KNEE_DEG * c);
    } else if (elapsed < holdEnd) {
      // ② 下蹲底部停 40ms：保持压扁、脚底原位、不转圈（明显的「蓄住」而不是抖动）
      yawGroup.scale.y = CROUCH_SQUASH;
      jumpCrouchMin = Math.min(jumpCrouchMin, yawGroup.scale.y);
      jumpStage = 'hold';
      jumpSpinDeg = 0;
      applyJumpKnees(CROUCH_KNEE_DEG); // 底部保持最大弯膝
    } else {
      // ③ 空中 500ms：抛物线 0→25px→0，同时匀速转满 360°
      const a = Math.min(1, (elapsed - holdEnd) / jumpAirMs);
      const h = 4 * a * (1 - a);
      yawGroup.position.y = jumpPxToWorld(JUMP_HEIGHT_PX * h);
      yawGroup.rotation.y = yaw + Math.PI * 2 * a;
      // 从下蹲底部(0.95)弹起到 1.02 再回 0.95：起跳不跳变、落地压扁连续
      const base = jumpCrouchMs > 0 ? CROUCH_SQUASH : LAND_SQUASH;
      yawGroup.scale.y = base + (1.02 - base) * Math.sin(Math.PI * a) + (LAND_SQUASH - base) * a;
      jumpStage = 'air';
      jumpPeakPx = Math.max(jumpPeakPx, JUMP_HEIGHT_PX * h);
      jumpSpinDeg = 360 * a;
      // 膝盖：起跳快速伸直 → 空中微收（不绷直、不干扰转圈）→ 落地前伸向地面
      applyJumpKnees(airKneeDeg(a), 0);
      // 落地那一瞬 mode 立刻变 idle（主进程收到 jump-done 就 cut 2d + reset），
      // 采样常抓不到 360 的最后一帧。留一个单调峰值，供验收稳定读到「转满一圈」。
      jumpSpinPeakDeg = Math.max(jumpSpinPeakDeg, jumpSpinDeg);
    }
    yawGroup.updateMatrixWorld(true);
    model.updateMatrixWorld(true);
    if (skinned.skeleton) skinned.skeleton.update();
    sampleJumpLegs(jumpStage); // 本帧姿态已落位，记一笔单调读数（不依赖外部采样时机）
  }

  /** 落地那一帧：位置 / 转角归位，压扁 5%，停在 landing 静态帧。
   *  主进程收到 jump-done 后再等 80ms（观众能看清落地压扁）才切 2D / 回弹 Idle。 */
  function landJump() {
    mode = 'landing';
    state.mode = 'landing';
    jumpStage = 'land';
    restoreSnapshot();
    yawGroup.position.y = 0;
    yawGroup.rotation.y = yaw;
    yawGroup.scale.set(1, LAND_SQUASH, 1);
    // 接触瞬间：膝盖弯 27° + 身体下沉（scale.y=0.95）+ 脚掌贴地。
    // 去程 / 回程的落地帧都是 3D 前台可见帧（去程随后 80ms 切 2D 落地半蹲、回程随后
    // landing-recover 缓冲回正），都该看到弯膝；「2D 接管期」指 2D 窗口在前台播放的
    // 那一段，此时 3D 已隐藏、tick 只 render 不重摆骨骼，本函数不会在那时硬加膝盖。
    applyJumpKnees(LAND_KNEE_DEG, 0.4);
    jumpSpinDeg = 360;
    jumpSpinPeakDeg = 360;
    jumpPeakPx = JUMP_HEIGHT_PX;
    yawGroup.updateMatrixWorld(true);
    model.updateMatrixWorld(true);
    if (skinned.skeleton) skinned.skeleton.update();
    sampleJumpLegs('land');
    render();
    if (!jumpDoneSent) {
      jumpDoneSent = true;
      if (bridge && typeof bridge.jumpDone === 'function') {
        bridge.jumpDone({
          phase: jumpPhase,
          crouchMs: Math.round(jumpCrouchMs),
          holdMs: Math.round(jumpHoldMs),
          airMs: Math.round(jumpAirMs),
          peakPx: +JUMP_HEIGHT_PX.toFixed(1),
          spinDeg: 360,
          squash: +LAND_SQUASH.toFixed(4),
        });
      }
    }
  }

  /** 回程切点用：把 3D 预置成「下蹲底部」静态帧（scale.y=0.95、脚底原位、不转圈），
   *  等主进程在 2D 下蹲底部硬切过来，再由 return-jump 从这里弹起转 360°。
   *  观众在切点看到的不是站直 Idle，和 2D 的下蹲姿态同大小同脚底。 */
  function prepareCrouch() {
    turn = null;
    yawTarget = yaw;
    mode = 'crouch-hold';
    state.mode = 'crouch-hold';
    speed = 0;
    timeScale = 0;
    breathOn = false;
    jumpDoneSent = true; // 静态帧不报 land
    jumpPhase = 'return-land';
    jumpStage = 'crouch-hold';
    restoreRestPose();
    relaxArms();
    captureIdleBase();
    snapshotPose();
    yawGroup.position.y = 0;
    yawGroup.rotation.y = yaw;
    yawGroup.scale.set(1, LAND_SQUASH, 1);
    // 回程切点就是「2D 下蹲底部」硬切过来的 3D 静态帧：保持下蹲弯膝，
    // 与 2D 半蹲姿态对位（这一帧是 3D 前台，属于跳跃的一部分，不是 2D 接管期）。
    resetJumpLegPeaks(); // rest 直腿时取脚趾基线，随后这一帧记下「下蹲底部 k=32」
    applyJumpKnees(CROUCH_KNEE_DEG);
    jumpSpinDeg = 0;
    jumpSpinPeakDeg = 0;
    jumpPeakPx = 0;
    jumpCrouchMin = LAND_SQUASH;
    model.updateMatrixWorld(true);
    if (skinned.skeleton) skinned.skeleton.update();
    sampleJumpLegs('crouch-hold');
    render();
    return true;
  }

  /** 回程用（异常恢复兜底）：把 3D 预置成「落地压扁」静态帧 */
  function prepareLanding() {
    turn = null;
    yawTarget = yaw;
    mode = 'landing';
    state.mode = 'landing';
    jumpStage = 'land';       // 静态落地帧：读数阶段标成 land，与 landJump() 一致
    speed = 0;
    timeScale = 0;
    breathOn = false;
    jumpDoneSent = true; // 回程不再报 land
    restoreRestPose();
    relaxArms();
    captureIdleBase();
    snapshotPose();
    yawGroup.position.y = 0;
    yawGroup.rotation.y = yaw;
    yawGroup.scale.set(1, LAND_SQUASH, 1);
    // 回程异常兜底：与 landJump 同一套「接触瞬间弯膝」静态帧
    resetJumpLegPeaks();
    applyJumpKnees(LAND_KNEE_DEG, 0.4);
    jumpSpinDeg = 360;
    jumpSpinPeakDeg = 360;
    jumpPeakPx = 0;
    model.updateMatrixWorld(true);
    if (skinned.skeleton) skinned.skeleton.update();
    sampleJumpLegs('land');
    render();
    return true;
  }

  /** 回 Idle：读数清零（骨骼本身由 restoreRestPose 恢复成 rest 直腿） */
  function clearJumpLegs() {
    lastLegPose = { k: 0, up: 0, leg: 0, foot: 0, lean: 0 };
  }

  /** 3D 切走（已透明）后复位成站直 Idle，保证对位量到的仍是中性站姿 */
  function resetFromLanding() {
    if (mode !== 'landing' && mode !== 'landing-recover' && mode !== 'crouch-hold') return false;
    yawGroup.position.y = 0;
    yawGroup.rotation.y = yaw;
    yawGroup.scale.set(1, 1, 1);
    mode = 'idle';
    state.mode = 'idle';
    jumpStage = 'idle';
    restoreRestPose();
    relaxArms();
    captureIdleBase();
    clearJumpLegs();
    model.updateMatrixWorld(true);
    if (skinned.skeleton) skinned.skeleton.update();
    breathOn = true;
    jumpSpinDeg = 0;
    jumpPeakPx = 0;
    render();
    return true;
  }

  /** 回程：从落地压扁帧回弹到 3D Idle（不是硬切，是落地后的自然起身） */
  function startLandingRecover(ms) {
    if (mode !== 'landing') return false;
    landingRecoverMs = Math.max(80, Math.min(600, typeof ms === 'number' ? ms : LAND_RECOVER_MS));
    landingRecoverAt = performance.now();
    mode = 'landing-recover';
    state.mode = 'landing-recover';
    return true;
  }

  function poseLandingRecover(p) {
    const k = Math.max(0, Math.min(1, p));
    restoreSnapshot();
    yawGroup.position.y = 0;
    yawGroup.rotation.y = yaw;
    yawGroup.scale.set(1, LAND_SQUASH + (1 - LAND_SQUASH) * smooth01(k), 1);
    // 缓冲 120~180ms：膝盖从接触瞬间的 27° 逐渐回正到 0，身体同步回弹站直
    applyJumpKnees(LAND_KNEE_DEG * (1 - smooth01(k)), 0.4 * (1 - smooth01(k)));
    yawGroup.updateMatrixWorld(true);
    model.updateMatrixWorld(true);
    if (skinned.skeleton) skinned.skeleton.update();
    sampleJumpLegs('recover');
  }

  function finishLandingRecover() {
    yawGroup.scale.set(1, 1, 1);
    yawGroup.position.y = 0;
    yawGroup.rotation.y = yaw;
    mode = 'idle';
    state.mode = 'idle';
    jumpStage = 'idle';
    restoreRestPose();
    relaxArms();
    captureIdleBase();
    clearJumpLegs(); // 回 Idle：膝盖读数清零，骨骼已是 rest 直腿
    model.updateMatrixWorld(true);
    if (skinned.skeleton) skinned.skeleton.update();
    sampleJumpLegs('recover'); // 记下缓冲末帧 k=0：证明膝盖真的回正
    breathOn = true;
    jumpSpinDeg = 0;
    jumpPeakPx = 0;
    render();
  }

  function applySpeed(pxPerSecond) {
    speed = Math.max(0, pxPerSecond);
    if (!stridePerCyclePx || !clip.duration) {
      timeScale = 1;
    } else {
      // 每周期前进 stridePerCyclePx，按当前速度换算「一秒要播几个周期」
      const cyclesPerSecond = speed / stridePerCyclePx;
      timeScale = cyclesPerSecond * clip.duration;
    }
    timeScale = Math.max(0.15, Math.min(4, timeScale));
    action.setEffectiveTimeScale(timeScale);
    return timeScale;
  }

  function walk(dx, dy, pxPerSecond, options) {
    const opts = options || {};
    mode = 'walk';
    turn = null; // 走路打断任何进行中的原地转身
    breathOn = true;
    if (canvas) {
      canvas.style.transition = 'none';
      canvas.style.opacity = '1';
    }
    state.mode = 'walk';
    // 转身用缓动：从门里出来那一下是「转着走」，不是瞬间镜像。
    // keepYaw：走进门洞那一步已经背对镜头，不能按屏幕位移方向再转一次。
    if (opts.keepYaw) yawTarget = yaw;
    else setYawFromVector(dx, dy, { ease: true });
    applySpeed(typeof pxPerSecond === 'number' ? pxPerSecond : CONFIG.speed);
    action.paused = false;
    action.enabled = true;
    action.play();
    yawGroup.scale.set(1, 1, 1);
    // 走出去放大 / 走回来缩小，时长和走位对齐
    if (typeof opts.scaleTo === 'number') {
      animateScale(
        typeof opts.scaleFrom === 'number' ? opts.scaleFrom : scale,
        opts.scaleTo,
        typeof opts.durationMs === 'number' ? opts.durationMs : 0,
      );
    }
    return {
      yaw: +((yawTarget * 180) / Math.PI).toFixed(1),
      timeScale: +timeScale.toFixed(3),
      scale: +scale.toFixed(3),
    };
  }

  function idle(rad, scaleOption, options) {
    const opts = options || {};
    mode = 'idle';
    state.mode = 'idle';
    // 待机不走 Walk：把速度相关的状态也归零（诊断信息要如实反映「没在走」）
    speed = 0;
    timeScale = 0;
    // 到位后的换向：入场结束用固定时长原地转身（不平移、不播走路），
    // 其它场景仍走原来的短缓动。
    if (typeof rad === 'number') {
      if (opts.turnMs) {
        easeYawToRadWithDuration(rad, opts.turnMs);
        breathOn = false; // 转身期间不呼吸，转完由 stepYaw 打开
      } else {
        easeYawToRad(rad);
        breathOn = true;
      }
    } else {
      breathOn = true;
    }
    if (typeof scaleOption === 'number') {
      scaleDur = 0;
      applyScale(scaleOption);
    }
    // 只有一张 Walk：任何一帧都是迈步姿态（身体歪、前后脚），不能当 Idle。
    // 停掉动画（enabled=false 之后 mixer 不再写骨骼）并恢复 bind/rest pose，
    // 腿对称、双脚并排，才是真正的中性站姿。
    action.paused = true;
    action.enabled = false;
    restoreRestPose();
    relaxArms();
    clearJumpLegs(); // 回到中性站姿：膝盖读数归零（腿已是 rest 直腿）
    setEyeState('open');
    yawGroup.scale.set(1, 1, 1);
    yawGroup.updateMatrixWorld(true);
    model.updateMatrixWorld(true);
    if (skinned.skeleton) skinned.skeleton.update();
    // rest pose 的骨骼姿态就是待机小动作的基准，双脚在这一姿态下是踩实的
    captureIdleBase();
    render();
    return 'rest';
  }

  let breathPhase = 0;
  let motionPhase = 0;

  function tick(now) {
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - lastAt) / 1000);
    lastAt = now;

    const turning = stepYaw(dt);
    const scaling = stepScale(now);
    const springing = stepDragSpring(now);

    if (mode === 'walk') {
      mixer.update(dt);
      render();
      return;
    }

    // 跳跃：下蹲 200ms → 底部停 40ms → 空中 500ms 360° → 落地压扁；落地帧报 jump-done 后停在 landing
    if (mode === 'jump') {
      const p = Math.min(1, (now - jumpStartAt) / jumpDuration);
      poseJump(p);
      render();
      if (p >= 1) landJump();
      return;
    }

    // 回程切点前的下蹲底部静态帧：等主进程硬切到 3D，再由 return-jump 弹起
    if (mode === 'crouch-hold') {
      render();
      return;
    }

    // 落地压扁静态帧：等主进程硬切（去程切走 / 回程接住），不自动回弹
    if (mode === 'landing') {
      render();
      return;
    }

    // 回程：从落地压扁帧回弹到 3D Idle
    if (mode === 'landing-recover') {
      const p = Math.min(1, (now - landingRecoverAt) / landingRecoverMs);
      poseLandingRecover(p);
      render();
      if (p >= 1) finishLandingRecover();
      return;
    }

    // 3D 动作：每帧都从「动作开始时的姿态快照」重摆，末帧自动回 Idle。
    // 呼吸在这段时间是关着的（breathOn=false），结束时由 finishAction 打开。
    if (mode === 'action' && actDuration > 0) {
      const p = Math.min(1, (now - actStartAt) / actDuration);
      restoreSnapshot();
      if (actName === 'greeting') poseGreeting(p);
      else if (actName === 'sleepy') poseSleepy(p);
      else if (actName === 'wander') poseWander(p);
      yawGroup.updateMatrixWorld(true);
      model.updateMatrixWorld(true);
      if (skinned.skeleton) skinned.skeleton.update();
      render();
      if (p >= 1) finishAction('done');
      return;
    }

    // 待机：脚绝对不能动，只让身体做 1% 的竖直呼吸。
    // yawGroup 的原点就在脚底（模型 bind 姿态 y≈0），所以绕原点缩放 Y 不会抬脚。
    let breathing = false;
    if (mode === 'idle' && CONFIG.breath && breathOn && !turn && !springOn) {
      breathPhase += dt;
      const breathScale = 1 + CONFIG.breathAmp * Math.sin((breathPhase / CONFIG.breathPeriod) * Math.PI * 2);
      if (Math.abs(yawGroup.scale.y - breathScale) > 0.0008) {
        yawGroup.scale.y = breathScale;
        yawGroup.updateMatrixWorld(true);
        breathing = true;
      }
    }

    /* 3D 点击情绪：Mood3D.poseAt() 每帧给 Head 角度 / 抱胸 / 背对标志。
     * 注意用 Date.now() 系（不传 now），与 Mood3D 内部 stateAt 同一时钟基准。
     * 只在 idle 应用：walk / jump / action / landing 一律不叠情绪姿态。 */
    const moodPose = mood.poseAt();
    const moodActive = mood.getSnapshot().state !== 'idle';
    let moodDirty = false;
    if (mode === 'idle') {
      // 点击 Q 弹的压扁阶段（moodVisualReady=false）先只让弹簧的 Head 跟随生效，
      // 歪头 / 摇头 / 背对 / 抱胸等状态动作等「压扁最大帧换完 body」之后再开始。
      if (moodActive && moodVisualReady) {
        // Head 点头(x=nod，道歉回正用) / 摇头(y=shake) / 歪头(z=tilt)；身体、肩、脚一律不动（spine/neck 归零）
        poseBone('head', moodPose.nodDeg || 0, moodPose.shakeDeg, moodPose.tiltDeg);
        poseBone('neck', 0, 0, 0);
        poseBone('spine', 0, 0, 0);
        if (moodPose.armsCrossed !== moodArmsCrossed) {
          applyMoodArms(moodPose.armsCrossed);
          moodArmsCrossed = moodPose.armsCrossed;
        }
        if (stepMoodYaw(dt, moodPose.backTurn)) moodDirty = true;
        moodDirty = true; // 每帧都要重算骨骼矩阵（摇头是时间的函数）
      } else if (moodArmsCrossed) {
        applyMoodArms(false);
        moodArmsCrossed = false;
        moodDirty = true;
      }
      if (!moodActive && stepMoodYaw(dt, false)) moodDirty = true;
    }

    // 气泡到点自动收起（不切状态、不动计数）
    if (bubbleHideAt && Date.now() >= bubbleHideAt) {
      moodUI.setBubble('');
      bubbleHideAt = 0;
    }

    if (focusTimerEl && !focusTimerEl.hidden) layoutFocusTimer();

    // 情绪 UI（气泡 / 聊天 / 💢）跟着头部走：只在有东西可见时节流重排
    if (moodUI.isBubbleVisible() || moodUI.isChatVisible() || moodUI.isAngerVisible()) {
      layoutMoodUI(false);
    }

    // 待机小动作：重心（脊柱）+ 头。情绪激活 / 松手 Q 弹时上面已接管，这里跳过避免覆盖。
    let swaying = false;
    if (mode === 'idle' && CONFIG.sway && hasIdleBones && breathOn && !turn &&
        !moodActive && !springOn) {
      motionPhase += dt;
      const sway = Math.sin((motionPhase / CONFIG.swayPeriod) * Math.PI * 2);
      const look = Math.sin((motionPhase / CONFIG.headPeriod) * Math.PI * 2 + 0.7);
      // 单击的即时反馈由 Mood3D 接管（歪头 / 摇头 / 抱胸），这里只保留待机小动作
      poseBone('neck', 0, CONFIG.headDeg * look, 0.4 * look);
      poseBone('head', 0, CONFIG.headTiltDeg * look, CONFIG.headTiltDeg * 0.6 * look);
      poseBone('spine', 0.3 * sway, 0, CONFIG.swayDeg * sway);
      swaying = true;
    }

    if (turning || scaling || breathing || swaying || moodDirty || springing) {
      if (swaying || moodDirty || springing) {
        // 骨骼动过之后要重算世界矩阵 + 骨骼矩阵，否则蒙皮还是旧姿态
        yawGroup.updateMatrixWorld(true);
        model.updateMatrixWorld(true);
        if (skinned.skeleton) skinned.skeleton.update();
      }
      render();
    }
  }

  /* ---- 初始状态：桌面待机默认「左前 3/4」（鼻子朝画面左，右前 3/4 的镜像） ---- */
  const idleRad = (CONFIG.idleYawDeg * Math.PI) / 180 - CONFIG.modelYawOffset;
  setYawRad(idleRad);
  idle(idleRad);

  if (PARAMS.get('guide') === '1') document.body.dataset.guide = '1';

  canvas.classList.remove('is-off');
  document.body.dataset.fallback = '0';
  rafId = requestAnimationFrame(tick);

  // 静态调试：?yaw=<deg>&mode=walk 直接摆好（校准四方向截图用）
  if (PARAMS.get('yaw') !== null) {
    const rad = deg(num('yaw', 0));
    if (PARAMS.get('mode') === 'walk') {
      setYawRad(rad);
      applySpeed(num('speed', CONFIG.speed));
      mixer.update(0.001);
    } else {
      setYawRad(rad);
    }
    render();
  }

  state.ok = true;
  state.clip = clip.name;
  state.stride = +stride.toFixed(4);
  state.stridePerCyclePx = +stridePerCyclePx.toFixed(1);
  console.info(
    '[pet3d] 就绪 ' +
      SIZE +
      'px：' +
      clip.name +
      ' / ' +
      frameCount +
      '帧 / 步幅 ' +
      strideAxis +
      '=' +
      stride.toFixed(3) +
      ' → ' +
      stridePerCyclePx.toFixed(0) +
      'px/周期 / 待机姿势 rest(bind)',
  );

  const api = {
    walk,
    idle,
    playAction,
    cancelAction: () => finishAction('cancelled'),
    jump: (ms) => startJump(ms),
    returnJump: (ms) => startReturnJump(ms),
    prepareCrouch,
    prepareLanding,
    recoverLanding: (ms) => startLandingRecover(ms),
    resetFromLanding,
    measureBody,
    setEyeState,
    setYawRad,
    setYawFromVector,
    applySpeed,
    render: draw,
    hitTest,
    alphaAt,
    getHitInfo: () => ({
      interactive,
      // 主进程下发过 interactive=on 才会逐像素上报；2D 动作层期间是 false
      interactionOn,
      probeOk: hitProbe.ok,
      pointerHit,
      dragging,
      hitAlpha: CONFIG.hitAlpha,
      sway: CONFIG.sway,
      bones: Object.keys(idleBones).filter((key) => Boolean(idleBones[key])),
    }),
    getInfo: () => ({
      size: SIZE,
      charHeightPx: CONFIG.charHeightPx,
      footInset: CONFIG.footInset,
      clip: clip.name,
      frames: frameCount,
      duration: +clip.duration.toFixed(4),
      stride: +stride.toFixed(4),
      strideAxis,
      stridePerCyclePx: +stridePerCyclePx.toFixed(1),
      pxPerUnit: +pxPerUnit.toFixed(2),
      pose: 'rest',
      eyes: eyeState,
      // 3D 情绪：idle / curious / impatient / back-turn，body 是当前可见的那一份
      mood: mood.getSnapshot(),
      // 拖拽 / 点击共用 Q 弹：on / min / max 是这一次的实测极值（验收读）
      dragSpring: { on: springOn, min: +springMin.toFixed(4), max: +springMax.toFixed(4) },
      spring: springReadout(),
      modelYawOffset: +((CONFIG.modelYawOffset * 180) / Math.PI).toFixed(1),
    // 跳跃 / 落地 / 呼吸都会动 yawGroup：给验收一组可读的数值
    squash: +yawGroup.scale.y.toFixed(4),
    jumpYPx: +(yawGroup.position.y * pxPerUnit).toFixed(2),
    spinDeg: +jumpSpinDeg.toFixed(1),
    spinPeakDeg: +jumpSpinPeakDeg.toFixed(1),
    crouchMin: +jumpCrouchMin.toFixed(4),
    jumpPeakPx: +jumpPeakPx.toFixed(1),
    jumpPhase,
    jumpStage,
    // 跳跃弯膝：当前膝角 + 六根腿骨角度 + 脚趾贴地/漂移读数（验收用）
    jumpLegs: jumpLegsReadout(),
    // 本跳各阶段单调峰值（内部按帧累积，不受 CDP / rAF 节流影响）
    jumpLegPeaks: jumpLegPeaksReadout(),
    mode,
    action: actName || null,
      yawDeg: +((yaw * 180) / Math.PI).toFixed(1),
      yawTargetDeg: +((yawTarget * 180) / Math.PI).toFixed(1),
      turning: Boolean(turn),
      breathOn,
      timeScale: +timeScale.toFixed(3),
      speed,
      scale: +scale.toFixed(4),
      shadow: CONFIG.shadow,
      warmLight: CONFIG.warmLight,
    }),
    scene,
    camera,
    renderer,
    model,
    mixer,
    action,
  };

  /* ---------------- 交互层（只在 ?interactive=1 时启用） ----------------
   * 透明窗口的关键点：默认让整个窗口「穿透」，窗口收不到真实点击；
   * 主进程用 setIgnoreMouseEvents(true, {forward:true}) 让 Chromium 仍然把
   * mousemove 转发进来，这里逐像素判定，一旦压到角色身上就通知主进程
   * 取消穿透 —— 于是只有角色轮廓吃鼠标，其余像素照样点到桌面。
   */
  const DRAG_THRESHOLD_PX = 5;
  const bridge = window.pet3d || null;

  let pointerHit = null;
  let movePending = false;
  let lastMove = { x: 0, y: 0 };
  let press = null;
  let dragging = false;
  let interactionOn = CONFIG.interactive;

  function reportHit(hit, x, y) {
    if (!bridge || !interactionOn || typeof bridge.pointer !== 'function') return;
    if (hit === pointerHit) return;
    pointerHit = hit;
    bridge.pointer({ hit, x: Math.round(x), y: Math.round(y) });
  }

  function scheduleMove(event) {
    lastMove = { x: event.clientX, y: event.clientY };
    if (movePending) return;
    movePending = true;
    // 一帧最多算一次：readPixels 是同步的，不能每个 mousemove 都读
    requestAnimationFrame(() => {
      movePending = false;
      if (dragging) return;
      reportHit(hitAt(lastMove.x, lastMove.y), lastMove.x, lastMove.y);
    });
  }

  function onPointerDown(event) {
    if (event.button !== 0) return;
    // 背对：窗口不吃这一次按下 —— 不计点击、不进 curious、也不起拖拽
    if (moodLocked()) return;
    if (!hitTest(event.clientX, event.clientY)) return;
    event.preventDefault();
    press = { x: event.screenX, y: event.screenY, moved: false };
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch (error) {
      /* 捕获失败靠 window 监听兜底 */
    }
  }

  function onPointerMove(event) {
    if (!press) return;
    const dx = event.screenX - press.x;
    const dy = event.screenY - press.y;
    if (!press.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
      press.moved = true;
      dragging = true;
      pointerHit = null; // 拖动期间不参与穿透判定
      // 拖拽中断计数与情绪：回 body_normal、收起气泡 / 💢 / 聊天
      mood.interrupt('drag');
      if (bridge && typeof bridge.dragBegin === 'function') bridge.dragBegin({ tilt: 0 });
    }
  }

  function finishPress(cancelled) {
    if (!press) return;
    const wasDrag = press.moved;
    press = null;
    if (wasDrag) {
      dragging = false;
      if (bridge && typeof bridge.dragEnd === 'function') bridge.dragEnd();
      // 松手 Q 弹：脚底锚点 / 窗口位置都不动，只压一下再回弹
      startDragSpring();
      // 松手后立刻按当前指针重算一次命中，别停在「不穿透」的旧状态
      reportHit(hitTest(lastMove.x, lastMove.y), lastMove.x, lastMove.y);
      return;
    }
    if (!cancelled && !focusWorkOn && !moodLocked() && bridge && typeof bridge.tap === 'function') {
      // 单击交给主进程记一条 [3d] tap，再由 pet3d:tap 回来驱动 mood.tap()
      // （1/3/5 计数、body 切换、气泡、聊天都在 Mood3D 里，不再只是点一下头）
      bridge.tap({ x: Math.round(lastMove.x), y: Math.round(lastMove.y) });
    }
  }

  function onPointerUp(event) {
    if (!press) return;
    try {
      canvas.releasePointerCapture(event.pointerId);
    } catch (error) {
      /* ignore */
    }
    finishPress(false);
  }

  function bindInteraction() {
    if (!bridge) return false;

    window.addEventListener('mousemove', scheduleMove, { passive: true });
    document.addEventListener('mouseleave', () => {
      if (!dragging) reportHit(false, lastMove.x, lastMove.y);
    });
    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', () => finishPress(true));
    window.addEventListener('blur', () => finishPress(true));

    document.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      // 背对时右键也不响应（不弹菜单、不中断 8s 计时）
      if (moodLocked()) return;
      if (!hitTest(event.clientX, event.clientY)) return;
      mood.interrupt('context-menu');
      if (typeof bridge.contextMenu === 'function') bridge.contextMenu();
    });

    return true;
  }

  const interactive = CONFIG.interactive ? bindInteraction() : false;
  if (document.body) document.body.dataset.interactive = interactive ? '1' : '0';

  // 主进程指令
  if (window.pet3d && typeof window.pet3d.onCommand === 'function') {
    // 这些指令都意味着「离开 3D 待机」（走位 / 2D 动作 / 跳跃转场 / 退场）：
    // 先收情绪，别让歪头、抱胸、背对、气泡、窗口内聊天跟着切到下一层。
    const LEAVE_IDLE = new Set(['walk', 'action', 'jump', 'return-jump', 'prepare-crouch', 'landing']);
    window.pet3d.onCommand((payload) => {
      if (!payload || typeof payload.type !== 'string') return;
      if (LEAVE_IDLE.has(payload.type)) mood.interrupt(payload.type);
      if (payload.type === 'walk') {
        walk(payload.dx, payload.dy, payload.speed, {
          scaleFrom: payload.scaleFrom,
          scaleTo: payload.scaleTo,
          durationMs: payload.durationMs,
          keepYaw: payload.keepYaw === true,
        });
        mixer.update(0.001);
        render();
      } else if (payload.type === 'idle') {
        idle(
          typeof payload.yaw === 'number' ? payload.yaw : undefined,
          payload.scale,
          { turnMs: payload.turnMs },
        );
        // idle() 会把骨骼重摆成 rest + 松臂；如果正背对，下一帧必须重新抱上，
        // 否则「换朝向的 idle」会把抱胸冲掉（背对表现不能丢）
        if (mood.isBackTurn()) moodArmsCrossed = false;
      } else if (payload.type === 'fade') {
        // 2D/3D 交棒用：只改 canvas 的 opacity，不动模型
        const ms = typeof payload.ms === 'number' ? payload.ms : 260;
        canvas.style.transition = 'opacity ' + ms + 'ms linear';
        canvas.style.opacity = payload.to === 0 ? '0' : '1';
      } else if (payload.type === 'clip') {
        // 退场关门：门板从右侧扫过来，把自由边右边的像素裁掉。
        // 门窗口在角色下面（否则角色会被门内后墙挡住），靠这一刀做出「门板挡在前面」。
        const x = Number(payload.x);
        if (!Number.isFinite(x)) return;
        const w = canvas.clientWidth || CONFIG.size;
        const keep = Math.max(0, Math.min(w, x));
        canvas.style.clipPath = 'inset(0 ' + Math.round(w - keep) + 'px 0 0)';
      } else if (payload.type === 'clip-reset') {
        canvas.style.clipPath = '';
      } else if (payload.type === 'action') {
        // 右键点播的 3D 动作：不切 2D、不动窗口、不改 yaw
        const started = playAction(String(payload.name || ''));
        if (!started) console.warn('[pet3d] 动作未播放（未知名字或正在走位）：' + payload.name);
      } else if (payload.type === 'action-cancel') {
        finishAction('cancelled');
      } else if (payload.type === 'jump') {
        // 3D 待机 → 2D 动作的过渡：下蹲 200ms → 底停 40ms → 空中 500ms 转 360° → 落地帧报 jump-done
        startJump(payload.ms);
      } else if (payload.type === 'return-jump') {
        // 回程：从下蹲底部（crouch-hold）起跳，空中 500ms 转 360° → 落地帧报 jump-done
        startReturnJump(payload.ms);
      } else if (payload.type === 'prepare-crouch') {
        // 回程切点前：3D 预置成下蹲底部静态帧，2D→3D 硬切时两边同压扁同脚底
        prepareCrouch();
      } else if (payload.type === 'landing') {
        // 异常恢复兜底：把 3D 预置成落地压扁帧
        prepareLanding();
      } else if (payload.type === 'landing-recover') {
        startLandingRecover(payload.ms);
      } else if (payload.type === 'landing-reset') {
        // 3D 已透明后复位站姿，保证对位量到的仍是中性站姿
        resetFromLanding();
      } else if (payload.type === 'place') {
        setYawRad(typeof payload.yaw === 'number' ? payload.yaw : 0);
        if (typeof payload.scale === 'number') {
          scaleDur = 0;
          applyScale(payload.scale);
        }
        render();
      } else if (payload.type === 'viewport') {
        // 主进程在窗口移动 / 点击前下发：气泡与聊天框据此判断「屏幕上还剩多少可见区」
        if (payload.screen && payload.workArea) {
          moodViewport = {
            screen: {
              x: Number(payload.screen.x), y: Number(payload.screen.y),
              width: Number(payload.screen.width), height: Number(payload.screen.height),
            },
            workArea: {
              x: Number(payload.workArea.x), y: Number(payload.workArea.y),
              width: Number(payload.workArea.width), height: Number(payload.workArea.height),
            },
          };
          invalidateAnchor();
          layoutMoodUI(true);
          layoutFocusTimer();
        }
      } else if (payload.type === 'open-chat') {
        // 右键「聊天」/ pet:open-chat IPC / pet3d:debug chat 的统一落点：
        // 只在 3D 窗口内开聊天面板，不切 2D、不出现第二只角色。
        // 先走状态机入口：背对拒绝（返回 false 就不弹面板）、幂等、chatOpen 标志、
        // 8s 自动转回与「对不起」道歉逻辑全部照旧；它不换 body、不改 Head 姿态、
        // 不进 1/3/5 点击计数。onChatOpen hook 会调 moodUI.openChat() 显示面板 +
        // layoutMoodUI(true) 按头部锚点摆位；这里再幂等调一次，确保面板可见。
        if (mood.openChat()) moodUI.openChat();
      } else if (payload.type === 'tap') {
        // 单击角色（轮廓内 / 聊天框外）：交给 Mood3D 做 1/3/5 计数与情绪表现。
        // 背对时 mood.tap() 自己拒绝（handled=false），状态一动不动。
        mood.tap();
      } else if (payload.type === 'recheck') {
        // 拖拽结束 / 窗口重新显示：主进程把光标换算成窗口内坐标，立刻重判一次
        if (typeof payload.x === 'number' && typeof payload.y === 'number') {
          lastMove = { x: payload.x, y: payload.y };
          reportHit(hitAt(payload.x, payload.y), payload.x, payload.y);
        }
      } else if (payload.type === 'interactive') {
        // 层切走（2D 动作 / 退场走位）时关掉指针上报，窗口重新显示时复位
        interactionOn = Boolean(payload.on) && interactive;
        pointerHit = null;
        press = null;
        dragging = false;
        // 3D 层不再是当前视觉层：情绪一并收尾（隐藏💢、关掉窗口内聊天、回 body_normal）
        if (!interactionOn) mood.interrupt('layer-off');
        if (document.body) document.body.dataset.interactive = interactionOn ? '1' : '0';
        reportHit(false, lastMove.x, lastMove.y);
      } else if (payload.type === 'todo-bubble') {
        // 待办 / 提醒气泡：复用现有 mood UI 气泡（pointer-events:none、头顶锚点），
        // 不切层、不改 body / Head、不进点击计数、不响铃、不发系统通知。
        const text = String(payload.text || '');
        if (text) {
          if (payload.persistent) {
            // 正式提醒：大卡片 + 「知道了」按钮，不自动消失
            // 专注结束卡片只有「知道了」，不显示「10分钟后再提醒」
            moodUI.showReminder(text, { snooze: payload.kind !== 'focus-end' });
            bubbleHideAt = 0;
          } else {
            moodUI.setBubble(text);
            bubbleHideAt = Date.now() + (Number(payload.durationMs) || 3200);
          }
          layoutMoodUI(true);
        }
      } else if (payload.type === 'focus-work') {
        setFocusWork(payload);
      } else if (payload.type === 'focus-facing') {
        applyFocusFacing(payload.facing);
      }
      if (window.pet3d.ack) window.pet3d.ack({ type: payload.type, at: Date.now() });
    });
  }

  return api;
}

window.__pet3d = {
  ready: start().catch((error) => fail('初始化异常', error)),
  state,
};

window.__pet3d.ready.then((api) => {
  if (api && window.pet3d && typeof window.pet3d.ready === 'function') {
    window.pet3d.ready(CONFIG.size);
  }
});
