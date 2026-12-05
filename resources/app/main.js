/* 刘看山桌宠 · 主进程
 * 只负责：透明置顶窗 / 托盘 / 显示隐藏 / 退出 / 拖动窗口 / 转发消息。
 * 桌宠的状态与动画全在 src/renderer/pet 里，这里不写业务逻辑。
 */
const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  nativeImage,
  screen,
  ipcMain,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');

/* 打包后/从快捷方式启动时没有控制台，stdout/stderr 可能是坏管道。
 * console.* 写坏管道会抛 EPIPE，Electron 会反复弹主进程错误框。
 * 这里只吞掉流的写错误，不改变任何业务日志内容。 */
for (const stream of [process.stdout, process.stderr]) {
  if (stream && typeof stream.on === 'function') stream.on('error', () => {});
}

/* 像素级命中测试要用 canvas 读本地素材的 alpha。
 * 默认 file:// 图片会污染 canvas（getImageData 抛 SecurityError），
 * 这个开关让 file:// 页面能读同源 file:// 图片 —— 这是 Chromium 官方的同名开关，
 * 只放宽「本地文件之间互相读」，不放开网络访问，也不影响 contextIsolation / sandbox。
 * 必须在 app ready 之前设置。 */
app.commandLine.appendSwitch('allow-file-access-from-files');

const DoorWindow = require('./src/main/DoorWindow');
const DoorSceneWindow = require('./src/main/DoorSceneWindow');
const DoorStack = require('./src/main/DoorStack');
const WalkController = require('./src/main/WalkController');
const CharacterFlow = require('./src/main/CharacterFlow');
const todoFeature = require('./src/main/todo-feature');
const FocusWindow = require('./src/main/FocusWindow');
const {
  facingForBounds,
  facingForBoundsHyst,
  facingToWalk,
} = require('./src/main/facing');
const {
  clampToWorkArea,
  overlapsWorkArea,
  pet3dRect,
  pet3dBodyRect,
  clamp3dXBounds,
  clamp3dToWorkArea,
  setPet3dGeometryScale,
  setPet2dGeometryScale,
} = require('./src/main/petGeometry');

/* ---------------- 桌宠缩放（50 / 100 / 125 / 150，默认 100） ----------------
 * 设置固定落在 userData/ui-scale.json；启动与菜单读写同一处，读取时 strip BOM。
 * 100% 时所有尺寸常量逐一等于原打包版原值，保证基线截图一致。 */
const UI_SCALE_LEVELS = [0.5, 1, 1.25, 1.5];
const UI_SCALE_FILE = path.join(app.getPath('userData'), 'ui-scale.json');
let uiScale = 1;
let scaleReloadPending = false;   // 换档后页面重载：等待 pet3d:ready 重测身体盒
// 以下派生量在 100% 时逐一等于原版常量
let PET3D_LEFT = 120;
let PET3D_RIGHT = 300;
let DOOR_BOTTOM_GAP = 30;
let FOOT_INSET_3D = 30;
let CHAR_HEIGHT = 181;
let DISPLAY_2D = 220;
let FOCUS_GIF = 220;

function readUiScale() {
  try {
    const raw = fs.readFileSync(UI_SCALE_FILE, 'utf8').replace(/^\uFEFF/, '');
    const v = Number(JSON.parse(raw).scale);
    return UI_SCALE_LEVELS.indexOf(v) >= 0 ? v : 1;
  } catch (error) {
    return 1;
  }
}
function writeUiScale(v) {
  try {
    fs.mkdirSync(path.dirname(UI_SCALE_FILE), { recursive: true });
    fs.writeFileSync(UI_SCALE_FILE, JSON.stringify({ scale: v }), 'utf8');
  } catch (error) {
    console.warn('[scale] 写入失败：', error.message);
  }
}
function logScaleState(tag) {
  let probe = 'OK';
  try {
    const p = path.join(app.getPath('userData'), '__scale_probe.tmp');
    fs.writeFileSync(p, '1', 'utf8');
    fs.unlinkSync(p);
  } catch (error) { probe = 'FAIL:' + error.message; }
  console.log('[settings] ' + tag + ' userData=' + app.getPath('userData') +
    ' settingsDirWrite=' + probe);
  console.log('[scale] ui=' + uiScale + ' file=' + UI_SCALE_FILE);
}
function pet3dSearch() {
  return '?size=' + PET3D_SIZE + '&height=' + CHAR_HEIGHT +
    '&foot=' + FOOT_INSET_3D + '&scale=' + uiScale + '&interactive=1';
}
/** 按当前档位把所有可缩放常量重算一遍（100% 时逐一等于原值）。 */
function applyScaleConstants() {
  const s = uiScale;
  WINDOW_WIDTH = Math.round(300 * s);
  WINDOW_HEIGHT = Math.round(400 * s);
  PET_FEET_INSET = Math.round(24 * s);
  PET3D_SIZE = Math.round(420 * s);
  PET2D_FEET_INSET = Math.round(22 * s);
  PET2D_CENTER_OFFSET = Math.round(3 * s);
  DOOR_EXIT_PX = Math.round(26 * s);
  PET3D_LEFT = Math.round(120 * s);
  PET3D_RIGHT = Math.round(300 * s);
  DOOR_BOTTOM_GAP = Math.round(30 * s);
  FOOT_INSET_3D = Math.round(30 * s);
  CHAR_HEIGHT = Math.floor(181 * s);
  DISPLAY_2D = Math.round(220 * s);
  FOCUS_GIF = Math.round(220 * s);
  setPet3dGeometryScale(s);
  setPet2dGeometryScale(s);
}
function scaleSubmenu(wrap) {
  return UI_SCALE_LEVELS.map((v) => {
    const label = Math.round(v * 100) + '%';
    const handler = () => applyUiScale(v);
    return {
      label,
      type: 'radio',
      checked: uiScale === v,
      click: wrap ? wrap('桌宠大小:' + label, handler) : handler,
    };
  });
}
/** 重新加载 2D / 3D 页面 query（门与门后场景由各自 applyScale 处理）。 */
function reloadScaledPages() {
  if (win && !win.isDestroyed()) {
    win.loadFile(path.join(__dirname, 'index.html'), { search: '?scale=' + uiScale })
      .catch((error) => console.warn('[scale] index reload:', error.message));
  }
  if (pet3dWindow && !pet3dWindow.isDestroyed()) {
    pet3dWindow.loadFile(path.join(__dirname, 'pet3d.html'), { search: pet3dSearch() })
      .then(() => { pushPet3dViewport(); })
      .catch((error) => console.warn('[scale] pet3d reload:', error.message));
  }
}
/** 秒改档位：不重启、不重走入場动画，按脚底 y / 右边缘 x 锚点重设四窗口。 */
function applyUiScale(next) {
  if (UI_SCALE_LEVELS.indexOf(next) < 0 || next === uiScale) return;
  let anchor = null;
  if (pet3dWindow && !pet3dWindow.isDestroyed()) {
    const b = pet3dWindow.getBounds();
    anchor = { right: b.x + b.width, foot: b.y + b.height - FOOT_INSET_3D };
  }
  writeUiScale(next);
  uiScale = next;
  applyScaleConstants();
  logScaleState('menu:' + Math.round(next * 100) + '%');
  // 上一档位量到的身体盒不能用于新档位：先清空，夹取回退到本档位固定可见框；
  // 页面重载完成后由 pet3d:ready 重新测量。
  clampBodyBoxes.left = null;
  clampBodyBoxes.right = null;
  scaleReloadPending = true;
  if (charFlow) { charFlow.size = PET3D_SIZE; charFlow.footInset = FOOT_INSET_3D; }
  if (pet3dWindow && !pet3dWindow.isDestroyed() && anchor) {
    const nextBounds = {
      x: anchor.right - PET3D_SIZE,
      y: anchor.foot + FOOT_INSET_3D - PET3D_SIZE,
      width: PET3D_SIZE,
      height: PET3D_SIZE,
    };
    // 放大后仍按当前档位可见框把角色夹回工作区（只内收，不跳回屏幕中央）
    pet3dWindow.setBounds(clamp3dBoundsToDisplay(nextBounds));
  }
  sync2dWindowTo3d();
  if (doorWindow) doorWindow.applyScale(PET3D_SIZE, DOOR_BOTTOM_GAP, uiScale);
  if (doorSceneWindow) doorSceneWindow.applyScale(PET3D_SIZE, DOOR_BOTTOM_GAP, uiScale);
  reloadScaledPages();
  pushPet3dViewport();
  savePosition();
}

// 3D 页面每次就绪都补发可视区；换档后的重载还要按新尺寸重测身体盒，
// 否则拖拽 clamp 会沿用上一档位的身体盒（正常启动不受影响）。
ipcMain.on('pet3d:ready', () => {
  pushPet3dViewport();
  if (scaleReloadPending) {
    scaleReloadPending = false;
    scheduleClampBodyMeasure('scale', 350, 0);
  }
});

let WINDOW_WIDTH = 300;
let WINDOW_HEIGHT = 400;
const EDGE_MARGIN = 24;
/**
 * 3D 角色开关：默认启用。
 *   默认            → 入场/退场走 CharacterFlow（3D），到达后留在 3D Idle（左前 3/4）
 *   --no-character3d → 完全走原 2D playArrival / exitWorldFlow，行为与接入前一致
 * 过渡期保留 --character3d 作为显式开启（等价于默认），避免旧脚本/快捷方式失效。
 */
const CHARACTER3D =
  !process.argv.includes('--no-character3d') &&
  !process.argv.some((item) => item === '--character3d=0' || item === '--character3d=false');
const DRAG_INTERVAL_MS = 16;
const DRAG_WATCHDOG_MS = 8000;

// 角色脚底到窗口底边的距离，必须和 pet.css 的 --stage-pad-bottom 一致
let PET_FEET_INSET = 24;
const WALK_MS = 4000;
const DOOR_OPEN_MS = 1200;
const DOOR_CLOSE_MS = 700;
// 进情景模式：走回门口的时长（比普通走路略短一点，别让观众等太久）
const ENTER_WALK_MS = 3800;
// 到门口后背对镜头站住的时间
const TURN_BACK_MS = 380;
// 倒退进门（缩小 + 上移 + 淡出）的时长，与 pet.css .pet-slot.is-door-out 对齐
const DOOR_ENTER_MS = 900;
// 门关上之后在屏幕上多停一会儿，让观众看清「门关上了」
const DOOR_HOLD_MS = 700;
// 进/出门的缩放淡出淡入时长，必须和 pet.css 里 .pet-slot 的 transition 一致
const DOOR_TRANSITION_MS = 450;
// 渲染层收到过渡消息后，下一帧才会真正开始动画；先露出窗口前给一点缓冲
const DOOR_IN_PREROLL_MS = 60;
// 宠物起步时藏在门后，走出这么多像素后才提到门上面（「从门后走出来」）
let DOOR_EXIT_PX = 26;

let win = null;
let tray = null;
let isQuitting = false;
let quietMode = false;
let autoLaunchEnabled = false;
let autoLaunchReady = false;
/** 番茄钟：专注期间临时强制安静模式，结束后恢复原来的安静状态 */
let focusTimer = null;
let focusUntil = 0;
let focusPreviousQuiet = false;
let focusMinutes = 25;
let focusEnding = false;
let focusExitResolve = null;

/* 原生右键菜单：弹出后是系统级 modal loop，失焦/隐藏时可能残留，
 * 残留项被外部窗口事件误点会直接触发「进入情景模式」→ 角色突然退场。
 * 用「实例 + 令牌」双重保险：关闭即作废令牌，作废后的迟到点击一律忽略。 */
let activeContextMenu = null; // 当前弹出的 Menu 实例
let activeMenuToken = 0;      // 有效令牌；0 = 没有「开着且可点」的菜单
let menuSeq = 0;              // 自增序列，保证每个菜单令牌唯一
let menuPopupAt = 0;          // 最近一次 popup 时刻
const MENU_POPUP_GRACE_MS = 250; // popup 自身引起的短暂失焦不算外部失焦

/* 门 / 走路 / 情景模式 */
let doorWindow = null;
let focusWindow = null;
// 门后场景窗口（垫在角色窗口下面，与门窗口同 bounds；3D 流程专用）
let doorSceneWindow = null;
// 三层窗口的唯一控制器：scene+doorFrame 成对显隐 + 方向相关层级切换
let doorStack = null;
let walker = null;
let flowBusy = false;
let worldMode = 'desktop'; // desktop | world
let arrivalStarted = false;
// 进情景模式前的窗口位置：出场要回到这里，而不是永远右下角
let preWorldBounds = null;
// 朝向推送的合并计时器（拖动时窗口每 16ms 动一次，不能每次都发 IPC）
let facingPushTimer = null;

let dragTimer = null;
let dragWatchdog = null;
let dragGrabOffset = { x: 0, y: 0 };

/* ---------------- 位置持久化 ---------------- */

function positionFile() {
  return path.join(app.getPath('userData'), 'window-position.json');
}

function savePosition() {
  if (!win || win.isDestroyed()) return;
  try {
    const bounds = win.getBounds();
    fs.writeFileSync(positionFile(), JSON.stringify({ x: bounds.x, y: bounds.y }), 'utf8');
  } catch (error) {
    /* 位置记忆失败不影响使用 */
  }
}

function readSavedPosition() {
  try {
    const raw = fs.readFileSync(positionFile(), 'utf8');
    const parsed = JSON.parse(raw);
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number') return parsed;
  } catch (error) {
    /* 没有存档或解析失败，走默认位置 */
  }
  return null;
}

// 存档位置是否还能用：只要角色（不是整个窗口）还压在某块屏幕上就恢复
function isOnSomeDisplay(x, y) {
  const bounds = { x, y, width: WINDOW_WIDTH, height: WINDOW_HEIGHT };
  return screen.getAllDisplays().some((display) => overlapsWorkArea(bounds, display.workArea));
}

function defaultPosition() {
  const { workArea } = screen.getPrimaryDisplay();
  return {
    x: Math.round(workArea.x + workArea.width - WINDOW_WIDTH - EDGE_MARGIN),
    y: Math.round(workArea.y + workArea.height - WINDOW_HEIGHT - EDGE_MARGIN),
  };
}

// 统一按「角色可见区域」夹取：窗口可以上下部分出屏，角色不能被裁掉
function clampToDisplay() {
  if (!win || win.isDestroyed()) return;
  const bounds = win.getBounds();
  const display = screen.getDisplayMatching(bounds);
  const { x, y } = clampToWorkArea(bounds, display.workArea);

  if (x !== bounds.x || y !== bounds.y) {
    win.setBounds({ x, y, width: bounds.width, height: bounds.height });
  }
}

function resetPosition() {
  if (!win || win.isDestroyed()) return;
  noteInteraction('reset');

  // 3D 待机：重置 420 窗口到入场终点，2D 动作层跟着对齐，不显示它
  if (is3dLayer()) {
    if (walker) walker.cancel();
    const target = charFlow ? charFlow.clampBounds(charFlow.arrivalBounds()) : null;
    if (target) pet3dWindow.setBounds(target);
    sync2dWindowTo3d();
    savePosition();
    return;
  }

  // 手动重置位置时先掐断走路，避免两处同时改坐标
  if (walker) walker.cancel();
  const { x, y } = defaultPosition();
  win.setBounds({ x, y, width: WINDOW_WIDTH, height: WINDOW_HEIGHT });
  clampToDisplay();
  savePosition();
  pushFacing();
}

/* ---------------- 朝向 ---------------- */

/**
 * 朝向锁：3D 模式交棒到 2D 待机后置 'left'，退场时清 null。
 * 只影响 3D 模式；--no-character3d 下永远是 null，旧流程行为不变。
 * @type {'left'|'right'|null}
 */
let facingLock = null;

/** 按主屏 workArea 中线算当前该朝哪边（窗口没了返回 null） */
function currentFacing() {
  if (!win || win.isDestroyed()) return null;
  return facingForBounds(win.getBounds(), screen.getPrimaryDisplay().workArea);
}

/**
 * 开/关朝向锁。开的时候同时把朝向摆到锁定侧，并让渲染层停掉自发转身。
 */
function setFacingLock(next) {
  const value = next === 'left' || next === 'right' ? next : null;
  if (facingLock === value) return;
  facingLock = value;
  sendToRenderer(
    { type: 'facing-lock', on: Boolean(value), facing: value || 'left' },
    { silent: true },
  );
}

/**
 * 把「窗口位置决定的朝向」告诉渲染层。
 * delay > 0 时合并连续调用：拖动和缓动走位都会高频改坐标，不能每次都发 IPC。
 */
function pushFacing(delay) {
  if (facingPushTimer) {
    clearTimeout(facingPushTimer);
    facingPushTimer = null;
  }

  const send = () => {
    facingPushTimer = null;
    if (!win || win.isDestroyed()) return;
    // 走路途中朝向已经随 walk 消息下发了，这里不抢
    if (walker && walker.isWalking()) return;
    // 朝向锁生效时（拖拽中除外），位置不再决定朝向
    const isDragging = Boolean(dragTimer);
    const locked = facingLock && !isDragging ? facingLock : null;
    const facing = locked || currentFacing();
    if (!facing) return;
    sendToRenderer({ type: 'facing', facing, reason: locked ? 'lock' : 'bounds' }, { silent: true });
  };

  const wait = Number(delay) || 0;
  if (wait > 0) facingPushTimer = setTimeout(send, wait);
  else send();
}

/* ---------------- 窗口 ---------------- */

function createWindow() {
  win = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    roundedCorners: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });

  win.setAlwaysOnTop(true, 'floating');
  win.setMenuBarVisibility(false);

  try {
    const saved = readSavedPosition();
    const position =
      saved && isOnSomeDisplay(saved.x, saved.y) ? saved : defaultPosition();
    win.setBounds({
      x: position.x,
      y: position.y,
      width: WINDOW_WIDTH,
      height: WINDOW_HEIGHT,
    });
  } catch (error) {
    console.warn('[window] 定位失败：', error);
  }

  win.loadFile(path.join(__dirname, 'index.html'), { search: '?scale=' + uiScale }).catch((error) => {
    console.error('[renderer] index.html 加载失败：', error);
  });

  // 透明窗在少数 Windows 环境下 ready-to-show 不触发，加兜底
  const showTimer = setTimeout(() => {
    startArrivalFlow();
  }, 1500);

  win.once('ready-to-show', () => {
    clearTimeout(showTimer);
    // 不直接显示：先开中央的门，让看山从门口走到右下角
    startArrivalFlow();
  });

  win.on('close', (event) => {
    if (isQuitting) return;
    // 2D 动作层关闭不能退掉整个应用
    event.preventDefault();
    if (win && !win.isDestroyed()) win.hide();
  });

  win.on('closed', () => {
    stopDrag();
    if (walker) walker.cancel();
    win = null;
  });

  // 原生菜单失焦 / 窗口隐藏时必须关掉，否则残留菜单项会被外部窗口事件误点
  win.on('blur', () => onBrowserWindowBlur('2d-blur'));
  win.on('hide', () => closeActiveContextMenu('2d-hide'));

  // 窗口被移动（拖动 / 系统改坐标 / 显示区变化）后同步朝向。
  // 走位过程中由 walk 消息自己带朝向，这里跳过，避免两路互相打脸。
  win.on('moved', () => {
    if (flowBusy) return;
    if (walker && walker.isWalking()) return;
    pushFacing(120);
  });

  win.webContents.on('did-fail-load', (_event, code, description) => {
    console.error('[renderer] 加载失败：', code, description);
  });

  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('[renderer] 渲染进程退出：', details && details.reason);
  });
}

function showWindow() {
  if (!win || win.isDestroyed()) {
    createWindow();
    return;
  }
  noteInteraction('show');
  if (is3dLayer()) {
    // 3D 待机是当前视觉层：显示它，别把 2D 弹出来
    if (!pet3dWindow.isVisible()) pet3dWindow.showInactive();
    pet3dWindow.setAlwaysOnTop(true, 'floating');
    pet3dWindow.moveTop();
    fadeLayer3d(1, 0);
    setPet3dInteractive(true);
    return;
  }
  if (!win.isVisible()) win.showInactive();
  raisePetWindow();
  // 从情景模式里被手动叫回来时，清掉进门留下的「缩小透明」状态
  sendToRenderer({ type: 'door-transition', phase: 'reset' }, { silent: true });
  // 窗口可能被系统挪过，重新按位置定一次朝向
  pushFacing();
}

function toggleWindow() {
  if (!win || win.isDestroyed()) {
    createWindow();
    return;
  }
  noteInteraction('toggle');
  if (is3dLayer()) {
    if (pet3dWindow.isVisible()) {
      pet3dWindow.hide();
      setPet3dInteractive(false);
    } else {
      showWindow();
    }
    return;
  }
  if (win.isVisible()) win.hide();
  else showWindow();
}

/* ---------------- 门 / 走路 / 情景模式 ---------------- */

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 宠物窗口要稳定压在最上层：不依赖「后显示的自然在上」 */
function raisePetWindow() {
  if (!win || win.isDestroyed()) return;
  win.setAlwaysOnTop(true, 'floating');
  win.moveTop();
}

/** 角色站在门口时的窗口左上角坐标（脚底对齐门底、水平对齐门中线） */
function petSpotAtDoor() {
  const anchor = doorWindow.getAnchor();
  const { workArea } = screen.getPrimaryDisplay();

  const x = Math.round(anchor.centerX - WINDOW_WIDTH / 2);
  const y = Math.round(anchor.doorBottomY - (WINDOW_HEIGHT - PET_FEET_INSET));

  return {
    x: Math.min(Math.max(x, workArea.x), workArea.x + Math.max(0, workArea.width - WINDOW_WIDTH)),
    y: Math.min(Math.max(y, workArea.y), workArea.y + Math.max(0, workArea.height - WINDOW_HEIGHT)),
  };
}

/**
 * 走一段路：渲染层播 walk 动作（没有 walk 素材就用 wander），
 * 位移期间窗口临时忽略鼠标，结束后恢复，避免走路时被误点。
 */
async function walkToSpot(target, durationMs, options) {
  if (!win || win.isDestroyed() || !walker) return false;

  const opts = options || {};

  // 先定朝向：调用方显式给了就用，否则按「目标在当前窗口的左边还是右边」算，
  // 渲染层据此播 walk_right / walk_left（不写死方向）
  const facing =
    opts.facing === 'left' || opts.facing === 'right'
      ? opts.facing
      : facingToWalk(win.getBounds(), target) || currentFacing();

  win.setIgnoreMouseEvents(true, { forward: true });
  sendToRenderer({ type: 'walk', running: true, facing, endPose: opts.endPose || null }, { silent: true });

  let completed = false;
  try {
    completed = await walker.walkTo(target, {
      durationMs: durationMs || WALK_MS,
      onProgress: opts.onProgress,
    });
  } catch (error) {
    console.error('[walk] 移动失败：', error);
  } finally {
    sendToRenderer({ type: 'walk', running: false }, { silent: true });

    if (win && !win.isDestroyed()) {
      win.setIgnoreMouseEvents(false);
      if (completed) {
        win.setPosition(Math.round(target.x), Math.round(target.y));
      }
      clampToDisplay();
    }
  }

  return completed;
}

/**
 * 「从门后走出来」：宠物起步时藏在门后（门窗口在上），
 * 水平位移超过 DOOR_EXIT_PX 后把宠物窗提到门上面，看起来是从门洞里走出来的。
 */
function makeDoorExitRaiser(startX) {
  const state = { raised: false, startX };

  state.onProgress = (pos) => {
    if (state.raised) return;
    if (Math.abs(pos.x - state.startX) >= DOOR_EXIT_PX) {
      state.raised = true;
      raisePetWindow();
    }
  };

  // 走路被取消 / 位移不够时兜底：别让宠物一直压在门后面
  state.finish = () => {
    if (state.raised) return;
    state.raised = true;
    raisePetWindow();
  };

  return state;
}

/**
 * 让门窗口盖住宠物窗（「宠物藏在门后」）。
 * showInactive() 之后窗口才真正映射到屏幕，所以隔一帧再抬一次，
 * 避免宠物窗抢在上面让角色「凭空出现在门洞前」。
 */
function holdDoorOnTop() {
  if (!doorWindow) return;
  doorWindow.raise();
  setTimeout(() => {
    if (!isQuitting && doorWindow) doorWindow.raise();
  }, 150);
}

/** 启动：门在屏幕正中打开 → 看山从门后走出来 → 走到右下角 → 关门 */
async function playArrival() {
  // onShown 会把宠物抬到最前，这里随后再把门抬上去：开门这段宠物藏在门后
  await doorWindow.open({ durationMs: DOOR_OPEN_MS, onShown: raisePetWindow });

  if (!win || win.isDestroyed()) return;

  const spot = petSpotAtDoor();
  win.setBounds({ x: spot.x, y: spot.y, width: WINDOW_WIDTH, height: WINDOW_HEIGHT });
  win.showInactive();

  // 门在宠物窗上面 → 站在门口的角色被门洞暖光挡住，看不到「凭空出现」
  holdDoorOnTop();

  const exit = makeDoorExitRaiser(spot.x);
  await walkToSpot(defaultPosition(), WALK_MS, { onProgress: exit.onProgress });
  exit.finish();

  await doorWindow.close({ durationMs: DOOR_CLOSE_MS });

  console.log('[flow] 入场完成，看山已在右下角');
}

function startArrivalFlow() {
  if (arrivalStarted) return;
  arrivalStarted = true;

  // 默认（3D 开启）：入场走 3D（门也是 3D 门），到达后交棒给 2D 待机。
  // 3D 初始化失败时退回原来的 2D 入场流程，一行都不改。
  if (CHARACTER3D) {
    startArrival3D().catch((error) => {
      console.error('[3d] 入场失败，回退 2D：', error);
      applyFallback2dArrival();
    });
    return;
  }

  playArrival().catch((error) => {
    console.error('[flow] 入场流程失败，回退到直接显示：', error);
    if (doorWindow) doorWindow.destroy();
    if (win && !win.isDestroyed()) {
      win.setIgnoreMouseEvents(false);
      if (!win.isVisible()) win.showInactive();
    }
  });
}

/* ---------------- 3D 角色（默认启用，--no-character3d 关闭） ----------------
 * 默认创建 3D 窗口；带 --no-character3d 时这些代码一行都不执行，
 * 现有 2D 入场/退场完全不受影响。
 *
 * 分层约定：
 *   入场走路 = 3D 窗口（420×420）
 *   到达右下角 = 交棒给 2D 窗口（index.html，朝左镜像待机，可点击/拖拽）
 *   退场 = 交棒回 3D，走回门口
 */

let PET3D_SIZE = 420;
/** 2D / 3D 交棒的交叉淡入淡出时长 */
const HANDOFF_MS = 260;

let pet3dWindow = null;
let charFlow = null;
let pet3dTried = false;
let pet3dAvailable = false;
let layerInFront = '2d'; // '2d' | '3d'
/* 3D 桌面待机的交互状态（阶段 2）：
 * 默认整个窗口穿透，只有命中角色轮廓时才临时取消穿透；
 * 拖拽期间必须保持「吃鼠标」，否则收不到 pointerup。 */
let pet3dClickThrough = true;
let pet3dDragging = false;
let drag3dTimer = null;
let drag3dWatchdog = null;
let drag3dOffset = { x: 0, y: 0 };
let cursorWatchdog = null;
let interludeBusy = false;
let interludeCancelled = false;

function createPet3dWindow() {
  if (pet3dWindow && !pet3dWindow.isDestroyed()) return pet3dWindow;

  pet3dWindow = new BrowserWindow({
    width: PET3D_SIZE,
    height: PET3D_SIZE,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    roundedCorners: false,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, 'pet3d-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  pet3dWindow.setAlwaysOnTop(true, 'floating');
  pet3dWindow.setMenuBarVisibility(false);
  // 3D 窗口默认是「整窗穿透」，只有命中角色轮廓时才由渲染层通知主进程
  // 临时取消穿透（见 setPet3dClickThrough）——不会留下 420×420 的挡桌面矩形。
  pet3dWindow.setIgnoreMouseEvents(true, { forward: true });

  pet3dWindow.loadFile(path.join(__dirname, 'pet3d.html'), {
    search: pet3dSearch(),
  }).catch((error) => {
    console.error('[3d] pet3d.html 加载失败：', error);
  });

  pet3dWindow.on('closed', () => {
    pet3dWindow = null;
  });

  // 3D 待机时右键菜单就挂在这个窗口上，失焦/隐藏同样要立刻关掉
  pet3dWindow.on('blur', () => onBrowserWindowBlur('3d-blur'));
  pet3dWindow.on('hide', () => closeActiveContextMenu('3d-hide'));

  return pet3dWindow;
}

function waitPet3dReady(timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    ipcMain.once('pet3d:ready', () => finish(true));
    // 页面自己报错（GLB 加载失败 / WebGL 不可用）时立刻回退，不用等超时
    ipcMain.once('pet3d:fail', (_event, payload) => {
      console.warn('[3d] 页面报告失败：', payload);
      finish(false);
    });
  });
}

/** 创建 + 等模型就绪；失败返回 false（调用方回退 2D） */
async function ensureCharacter3d() {
  if (pet3dAvailable && charFlow) return true;
  if (pet3dTried) return false;
  pet3dTried = true;

  if (!doorWindow) {
    console.warn('[3d] 门窗口还没准备好');
    return false;
  }

  createPet3dWindow();
  const ready = await waitPet3dReady(8000);
  if (!ready) {
    console.warn('[3d] 角色 8s 内没就绪，回退 2D');
    if (pet3dWindow && !pet3dWindow.isDestroyed()) pet3dWindow.destroy();
    pet3dWindow = null;
    return false;
  }

  const flowLog = (tag, data) =>
    console.log('[flow] ' + tag + (data ? ' ' + JSON.stringify(data) : ''));
  // 唯一控制器：scene 永远最底，pet / doorFrame 按出场/退场方向切换一次；
  // scene+doorFrame 的 show/hide 全部在 DoorStack 内同一 tick 成对完成。
  doorStack = new DoorStack({
    petWindow: pet3dWindow,
    doorWindow,
    sceneWindow: doorSceneWindow,
    log: flowLog,
  });
  charFlow = new CharacterFlow({
    petWindow: pet3dWindow,
    doorWindow,
    sceneWindow: doorSceneWindow,
    doorStack,
    size: PET3D_SIZE,
    footInset: FOOT_INSET_3D,
    speed: 180,
    // 时序日志进 stdout：验收靠它断言「场景层门完全关闭后才隐藏」等时机
    log: flowLog,
  });
  pet3dAvailable = true;
  console.log('[3d] 角色就绪');
  return true;
}

/* ---- 交棒用的淡入淡出（2D 走 DOM，3D 走 canvas opacity） ---- */

function fadeLayer2d(alpha, ms) {
  if (!win || win.isDestroyed()) return Promise.resolve();
  const script =
    "(function(){var s=document.querySelector('.stage');if(!s)return;" +
    `s.style.transition='opacity ${Math.max(0, ms)}ms linear';s.style.opacity='${alpha}';})()`;
  return win.webContents.executeJavaScript(script).catch(() => {});
}

function fadeLayer3d(alpha, ms) {
  if (!pet3dWindow || pet3dWindow.isDestroyed()) return;
  pet3dWindow.webContents.send('pet3d:command', { type: 'fade', to: alpha, ms });
}

/* ---------------- 3D 桌面待机：逐像素命中 / 拖拽 / 穿透看门狗 ---------------- */

/** 3D 层是不是当前桌面待机层（--no-character3d 下永远 false） */
function is3dLayer() {
  return Boolean(
    CHARACTER3D &&
      pet3dAvailable &&
      layerInFront === '3d' &&
      pet3dWindow &&
      !pet3dWindow.isDestroyed(),
  );
}

function setPet3dClickThrough(ignored, reason) {
  if (!pet3dWindow || pet3dWindow.isDestroyed()) return;
  // 拖拽期间要收 pointerup，不能被命中结果重新打成穿透
  if (pet3dDragging && ignored) return;
  if (pet3dClickThrough === ignored) return;
  pet3dClickThrough = ignored;
  pet3dWindow.setIgnoreMouseEvents(ignored, { forward: true });
}

function stopCursorWatchdog() {
  if (cursorWatchdog) {
    clearInterval(cursorWatchdog);
    cursorWatchdog = null;
  }
}

/**
 * 兜底：3D 窗口默认整窗穿透，真实鼠标移动不一定会送进页面，
 * 命中状态可能永远停在「穿透」→ 角色点不到。
 * 每 80ms 用系统光标位置主动让页面重新判一次命中：
 *   - 光标在窗口内：发给页面 recheck
 *   - 光标离开窗口：强制恢复穿透
 * 不依赖 forward:true 的 mousemove，CDP 测试也不会掩盖真实问题。
 */
function startCursorWatchdog() {
  stopCursorWatchdog();
  cursorWatchdog = setInterval(() => {
    if (!is3dLayer() || !pet3dWindow.isVisible() || pet3dDragging) return;
    const point = screen.getCursorScreenPoint();
    const b = pet3dWindow.getBounds();
    const inside =
      point.x >= b.x && point.y >= b.y && point.x < b.x + b.width && point.y < b.y + b.height;
    if (!inside) {
      if (!pet3dClickThrough) setPet3dClickThrough(true, 'cursor-left-window');
      return;
    }
    pet3dWindow.webContents.send('pet3d:command', {
      type: 'recheck',
      x: point.x - b.x,
      y: point.y - b.y,
    });
  }, 80);
}

function setPet3dInteractive(on) {
  if (!pet3dWindow || pet3dWindow.isDestroyed()) return;
  const enabled = Boolean(on);
  pet3dWindow.webContents.send('pet3d:command', { type: 'interactive', on: enabled });
  if (enabled) {
    // 重新显示时按当前光标立刻重判一次，别等下一次移动才恢复可点
    const point = screen.getCursorScreenPoint();
    const b = pet3dWindow.getBounds();
    const x = point.x - b.x;
    const y = point.y - b.y;
    if (x >= 0 && y >= 0 && x < b.width && y < b.height) {
      pet3dWindow.webContents.send('pet3d:command', { type: 'recheck', x, y });
    }
    startCursorWatchdog();
  } else {
    stopCursorWatchdog();
    pet3dDragging = false;
    pet3dClickThrough = true;
    pet3dWindow.setIgnoreMouseEvents(true, { forward: true });
  }
}

/** 把隐藏的 2D 窗口摆到和 3D 同一个脚底锚点（动作层交棒时不跳位置） */
function sync2dWindowTo3d() {
  if (!win || win.isDestroyed() || !charFlow || !pet3dWindow || pet3dWindow.isDestroyed()) return;
  const anchor = charFlow.anchorOf(pet3dWindow.getBounds());
  win.setBounds(boundsFor2dAnchor(anchor));
}

/** 阶段 1：入场到位后不交棒 2D，直接留在 3D Idle（原地、按落点定朝向、不走路、不开门） */
async function enterIdle3d() {
  if (!pet3dWindow || pet3dWindow.isDestroyed()) return false;

  // 入场到右下角：按「所在 display workArea + 角色可见框中心」初始化当前侧，
  // 默认右下角 = 右半边 → 朝左 3/4（-45°），与历史一致；之后拖拽再动态更新。
  const arrivalBounds = pet3dWindow.getBounds();
  const arrivalWorkArea = screen.getDisplayMatching(arrivalBounds).workArea;
  idle3dFacing = facingForBounds(pet3dRect(arrivalBounds), arrivalWorkArea);

  // 只有一张 Walk clip：先停在「并排站姿」帧，原地转身到当前侧的 3/4 朝向，
  // 转完再开始呼吸（页面内部处理，窗口位置完全不动）。
  pet3dWindow.webContents.send('pet3d:command', {
    type: 'idle',
    yaw: idle3dYawRad(),
    turnMs: IDLE_TURN_MS,
  });
  // 入场后就下发一次窗口位置：之后第一下点击的气泡不用等再同步
  pushPet3dViewport();
  fadeLayer3d(1, 0);
  pet3dWindow.setAlwaysOnTop(true, 'floating');
  pet3dWindow.moveTop();

  // 2D 退到幕后当「动作层」，位置先对齐，之后只在右键点播时短暂露面
  if (!win || win.isDestroyed()) return false;
  sync2dWindowTo3d();
  win.hide();
  await fadeLayer2d(1, 0);

  layerInFront = '3d';
  setFacingLock(idle3dFacing);
  setPet3dInteractive(true);
  scheduleIdle3d();
  // 启动：入场原地转身结束后量一次当前朝向的真实身体盒，供左右 clamp 使用
  scheduleClampBodyMeasure('arrival', IDLE_TURN_MS + CLAMP_BODY_SETTLE_MS);
  console.log('[3d] 桌面待机 = 3D Idle（' +
    (idle3dFacing === 'right' ? '右前 3/4 / 朝右' : '左前 3/4 / 朝左') +
    ' / 原地 / 可点击 / 透明区穿透）');
  return true;
}

/* 2D 待机的实测锚点（像素级量出来的，不是算出来的）：
 *   idle.gif 镜像后脚底距窗口底 22px，内容中心比窗口中心偏右 3px，可见高 178px
 * 交棒时按这两个偏移摆窗口，脚底和中心才能和 3D 的最后一帧对齐。 */
let PET2D_FEET_INSET = 22;
let PET2D_CENTER_OFFSET = 3;

function boundsFor2dAnchor(anchor) {
  return {
    x: Math.round(anchor.x - WINDOW_WIDTH / 2 - PET2D_CENTER_OFFSET),
    y: Math.round(anchor.y - (WINDOW_HEIGHT - PET2D_FEET_INSET)),
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
  };
}

function anchorOf2d(bounds) {
  return {
    x: bounds.x + WINDOW_WIDTH / 2 + PET2D_CENTER_OFFSET,
    y: bounds.y + WINDOW_HEIGHT - PET2D_FEET_INSET,
  };
}

/** 3D → 2D：同一位置、同一脚底线交叉淡入（临时动作层 / 旧流程交棒）
 *  side 必须跟随当前待机侧：拖到屏幕左侧时是 face right，不能写死朝左。 */
async function handoff3dTo2d(side) {
  if (!win || win.isDestroyed() || !charFlow) return false;
  const facing = side === 'right' ? 'right' : 'left';

  // 3D 交出去之后不再接管鼠标，避免 420 透明矩形留在最前面
  setPet3dInteractive(false);
  const anchor = charFlow.anchorOf();
  win.setBounds(boundsFor2dAnchor(anchor));
  // 先把 2D 摆成透明并转到朝左，再显示窗口：不会先闪一帧正面
  await fadeLayer2d(0, 0);
  sendToRenderer({ type: 'facing', facing, reason: 'arrival-2d' }, { silent: true });
  win.showInactive();
  raisePetWindow();

  await sleep(80);
  fadeLayer3d(0, HANDOFF_MS);
  await fadeLayer2d(1, HANDOFF_MS);
  await sleep(HANDOFF_MS + 40);

  if (pet3dWindow && !pet3dWindow.isDestroyed()) pet3dWindow.hide();
  layerInFront = '2d';
  // 按位置再校一次朝向（左半边 face right / 右半边 face left），和 3D 当前侧一致
  setFacingLock(facing);
  pushFacing(0);
  console.log(
    '[3d] 已交棒 2D（朝' + (facing === 'right' ? '右' : '左') + '待机），3D 窗口可见=' +
      (pet3dWindow && !pet3dWindow.isDestroyed() ? pet3dWindow.isVisible() : 'destroyed'),
  );
  return true;
}

/** 2D → 3D：同一锚点交叉淡入，之后由 CharacterFlow 走位 */
async function handoff2dTo3d() {
  if (!pet3dAvailable || !charFlow || !win || win.isDestroyed()) return false;

  const anchor = anchorOf2d(win.getBounds());
  const spot = charFlow.boundsForAnchor(anchor);

  charFlow.petPlaced = true;
  pet3dWindow.setBounds(spot);
  // 从全透明开始，避免「3D 先满血出现再淡入」的闪一下
  pet3dWindow.webContents.send('pet3d:command', { type: 'fade', to: 0, ms: 0 });
  pet3dWindow.showInactive();
  pet3dWindow.moveTop();

  await sleep(120);
  fadeLayer3d(1, HANDOFF_MS);
  await fadeLayer2d(0, HANDOFF_MS);
  await sleep(HANDOFF_MS + 40);

  win.hide();
  // 复位 2D 的透明度（下次淡入不能被这次的 0 卡住）
  await fadeLayer2d(1, 0);
  layerInFront = '3d';
  console.log('[3d] 2D → 3D 交棒完成');
  return true;
}

/** 入场：门开 → 3D 出现在门槛 → 走到右下角 → 留在 3D Idle（阶段 1） */
async function startArrival3D() {
  noteInteraction('arrival');
  const ok = await ensureCharacter3d();
  if (!ok) {
    applyFallback2dArrival();
    return;
  }
  if (flowBusy) return;
  flowBusy = true;
  try {
    await charFlow.enter({ onArrived: () => enterIdle3d() });
    console.log('[3d] 入场完成，右下角为 3D Idle');
  } finally {
    flowBusy = false;
    // enterIdle3d 在 flowBusy=true 时调度会被挡掉，入场收尾后补一次
    if (is3dLayer()) scheduleIdle3d();
  }
}

/** 3D 起不来：彻底退回原来的 2D 入场（不改旧流程的任何行为） */
function applyFallback2dArrival() {
  pet3dAvailable = false;
  charFlow = null;
  if (pet3dWindow && !pet3dWindow.isDestroyed()) pet3dWindow.destroy();
  pet3dWindow = null;

  console.warn('[3d] 退回 2D 入场流程');
  playArrival().catch((error) => {
    console.error('[flow] 2D 入场也失败了，直接显示：', error);
    if (doorWindow) doorWindow.destroy();
    if (win && !win.isDestroyed()) {
      win.setIgnoreMouseEvents(false);
      if (!win.isVisible()) win.showInactive();
    }
  });
}

/** 退场：3D Idle（或临时 2D 动作层）→ 走回门口 → 进门 → 关门 */
async function exit3D(worldId) {
  if (flowBusy) return false;
  if (process.env.LKS_E2E === '1') {
    console.log('[e2e] exit3D stack ' + String(new Error().stack).split('\n').slice(1, 5).join(' | '));
  }
  noteInteraction('exit');
  flowBusy = true;
  try {
    if (!(await ensureCharacter3d())) return false;
    if (!win || win.isDestroyed()) return false;

    const before = win.getBounds();
    preWorldBounds = { x: before.x, y: before.y };

    if (is3dLayer() && pet3dWindow.isVisible()) {
      // 阶段 1 的新默认：3D 本来就在最前面，不用交棒，直接让走位接管
      setPet3dInteractive(false);
      charFlow.petPlaced = true;
      fadeLayer3d(1, 0);
    } else if (!(await handoff2dTo3d())) {
      return false;
    }
    // 2D 已经藏起来，解锁：万一退场失败要退回 2D，行为回到原来的待机模式
    setFacingLock(null);

    // 退场可能因为上一次 flow 的 busy 直接返回 {ok:false}；
    // 不能把 busy 当成功，否则角色会永远停在门口原地走。
    let result = await Promise.race([
      charFlow.exit(),
      sleep(9000).then(() => ({ ok: false, reason: 'timeout' })),
    ]);
    if (!result || !result.ok) {
      console.error('[3d] 退场未完成，执行兜底：', result);
      // 再给 busy 一次机会；仍失败则强制隐藏 3D，避免卡在门口
      if (result && result.reason === 'busy') {
        await sleep(800);
        result = await Promise.race([
          charFlow.exit(),
          sleep(9000).then(() => ({ ok: false, reason: 'timeout' })),
        ]);
      }
      if (!result || !result.ok) {
        setPet3dInteractive(false);
        if (pet3dWindow && !pet3dWindow.isDestroyed()) pet3dWindow.hide();
        layerInFront = '2d';
        if (win && !win.isDestroyed()) {
          win.setIgnoreMouseEvents(false);
          if (!win.isVisible()) win.showInactive();
        }
        return false;
      }
    }

    // 即使 CharacterFlow 返回成功，也要确认角色窗口真的藏了。
    if (pet3dWindow && !pet3dWindow.isDestroyed() && pet3dWindow.isVisible()) {
      console.warn('[3d] 退场返回成功但 3D 窗口仍可见，强制隐藏');
      pet3dWindow.hide();
    }
    setPet3dInteractive(false);
    layerInFront = '2d';

    sendToRenderer({ type: 'world', action: 'enter', worldId }, { silent: true });
    setWorldMode('world');
    console.log('[3d] 退场完成');
    return true;
  } catch (error) {
    console.error('[3d] 退场失败：', error);
    return false;
  } finally {
    flowBusy = false;
  }
}

/* ---------------- 2D 临时动作层（阶段 3 的主流程骨架） ----------------
 * 3D Idle → 淡出 3D → 同锚点显示 2D GIF → 动作结束 → 淡回 3D Idle。
 * 2D 只在「用户右键点播动作 / 长时间待机小表演」短暂露面，不常驻。
 * 聊天不再借这层：3D 待机的聊天面板就在 3D 窗口里开（requestChat → open-chat）。
 */
const INTERLUDE_MAX_MS = 12000;

async function play2dInterlude(name, options) {
  const opts = options || {};
  if (interludeBusy || flowBusy || !is3dLayer() || !pet3dWindow.isVisible()) return false;

  interludeBusy = true;
  interludeCancelled = false;
  try {
    if (!(await handoff3dTo2d(idle3dFacing))) return false;
    // fromTap 让 2D 页面把这次聊天当成「正对单击第 1 下」，进入好奇并开计数
    sendToRenderer(
      { type: opts.type || 'action', name, fromTap: Boolean(opts.fromTap) },
      { silent: true },
    );

    const startedAt = Date.now();
    const minMs = Number(opts.minMs) || 0;
    const maxMs = Number(opts.maxMs) || INTERLUDE_MAX_MS;
    const waitForIdle = opts.waitForIdle !== false;

    while (Date.now() - startedAt < maxMs) {
      await sleep(140);
      if (!win || win.isDestroyed() || interludeCancelled) break;
      if (Date.now() - startedAt < minMs) continue;

      /* 聊天面板还开着时绝对不能回 3D：用户要继续点宠物累计 3 下 / 5 下，
       * 一旦切回 3D，2D 状态机被藏起来，点击链路就断了。
       * 只有「关闭聊天」或输入「对不起」转回后才会自然结束。 */
      if (opts.waitForChatClose) {
        let mood = null;
        try {
          mood = await win.webContents.executeJavaScript(
            'window.LKS && window.LKS.app && window.LKS.app.__mood ? ' +
              'window.LKS.app.__mood.getSnapshot() : null',
          );
        } catch (error) {
          /* 2D 页面还没就绪就按普通动作流程走 */
        }
        if (mood && mood.chatOpen) continue;
      }

      if (!waitForIdle) break;
      let snapshot = null;
      try {
        snapshot = await win.webContents.executeJavaScript(
          'window.LKS && window.LKS.app && window.LKS.app.getSnapshot ? window.LKS.app.getSnapshot() : null',
        );
      } catch (error) {
        break;
      }
      // 一次性动作自己会切回 idle（manifest.durationMs），以此为准，不猜时长
      if (!snapshot || snapshot.state === 'idle') break;
    }

    await sleep(120); // GIF 尾帧与 2D idle 交叉淡出的余量
    if (!(await handoff2dTo3d())) return false;
    await enterIdle3d();
    console.log('[3d] 2D 临时层结束，已回到 3D Idle');
    return true;
  } finally {
    interludeBusy = false;
    // enterIdle3d 里那次调度会被 interludeBusy / idle3dBusy 挡掉；
    // 等当前 idle 动作收尾后再补一次，保证 2D 小表演结束后还能继续 20~32s 计时。
    if (is3dLayer()) {
      scheduleIdle3d();
      setTimeout(() => {
        if (is3dLayer()) scheduleIdle3d();
      }, 300);
    }
  }
}

/* ---------------- 跳跃 + 2D 动作（右键点播的新主线） ----------------
 * 开始：3D Idle → 下蹲 200ms → 底部停 40ms → 起跳转 360°（空中 500ms）
 *       → 落地压扁 80ms → 落地帧硬切 2D 落地姿态 → 2D 待机 → GIF
 * 回程：GIF 结束 → 2D 待机 100ms → 2D 下蹲 180ms → 下蹲底部硬切 3D
 *       → 3D 起跳转 360°（空中 500ms）→ 落地压扁 80ms → 回弹 → 3D Idle
 *
 * 两端都有 360° 转圈；回程不是「纯跳」，是从下蹲底部弹起转满一圈再落地。
 * 关键点：两个窗口全程都在原地，切换只是「谁的 canvas 不透明」——
 *   3D 窗口不 hide（避免 show 的几十毫秒空档），只把 canvas opacity 打到 0；
 *   2D 窗口提前在 opacity 0 的状态就位（素材解码好、朝左、idle、落地压扁），
 *   切的那一刻两个 opacity 一起翻，没有淡入淡出、没有缩放、没有位移。
 *   切点两边都是「压扁」姿态（同位置 / 同大小 / 同脚底）：
 *     去程在落地帧、回程在下蹲底部，绝不在站立时硬切。
 */
const JUMP_MS = 740;             // 200 下蹲 + 40 底停 + 500 空中；落地帧报 jump-done
const RETURN_JUMP_MS = 500;      // 回程：从下蹲底部起跳，只有空中 500ms 转 360°
const LAND_HOLD_MS = 80;         // 落地压扁停留（去程切 2D 前 / 回程回弹前）
const IDLE_2D_HOLD_MS = 90;      // 去程切 2D 后的落地姿态保持
const RETURN_IDLE_2D_MS = 100;   // 回程 GIF 结束后的 2D 待机 80~100ms
const CROUCH_2D_MS = 180;        // 回程 2D 下蹲 180ms
const LAND_RECOVER_MS = 180;     // 3D 从落地压扁帧回弹到 Idle

let jumpWaiter = null;

/** 直接给 3D 页面发指令（跳跃 / 落地预置 / 回弹 / 复位） */
function sendPet3dCommand(payload) {
  if (pet3dWindow && !pet3dWindow.isDestroyed()) {
    pet3dWindow.webContents.send('pet3d:command', payload);
  }
}

/** 下发「窗口在屏幕上的位置 + 所在 workArea」给 3D 页面。
 *  气泡 / 聊天面板靠它判断窗口顶部是不是已经跑到屏幕外，从而决定贴在头上还是翻到下方。
 *  只看窗口自身的 client 坐标是不够的：420 窗口里角色只占下面 180px，
 *  拖到屏幕顶部时上面 210px 的留白整块都在屏幕外。 */
function pushPet3dViewport() {
  if (!pet3dWindow || pet3dWindow.isDestroyed()) return;
  const b = pet3dWindow.getBounds();
  const wa = screen.getDisplayMatching(b).workArea;
  sendPet3dCommand({
    type: 'viewport',
    screen: { x: b.x, y: b.y, width: b.width, height: b.height },
    workArea: { x: wa.x, y: wa.y, width: wa.width, height: wa.height },
  });
}

/** 2D 落地 / 下蹲姿态：只切 CSS 类，不动素材、不对位、不淡入。
 *  immediate=true 用于动作结束（2D 窗口已 hide）：同步清 transform，
 *  因为隐藏窗口不推进 CSS transition，等 120ms 回弹会把半蹲残留下来。 */
async function set2dLandingPose(on, immediate) {
  if (!win || win.isDestroyed()) return false;
  try {
    return await win.webContents.executeJavaScript(
      "(function(){var a=window.LKS&&window.LKS.app;" +
        "return a&&a.setLandingPose?a.setLandingPose(" + (on ? 'true' : 'false') +
        "," + (immediate ? 'true' : 'false') + "):false;})()",
    );
  } catch (error) {
    console.warn('[3d] 2D 落地姿态失败：', error);
    return false;
  }
}

/** 让 3D 跳一次；页面在落地帧报 jump-done 才返回（超时按 ms 兜底硬切）。
 *  cmd='jump' 是去程（下蹲+底停+空中），cmd='return-jump' 是回程（从下蹲底部起跳，只有空中）。 */
function sendJump(ms, cmd) {
  if (!pet3dWindow || pet3dWindow.isDestroyed()) return Promise.resolve(false);
  const wait = Math.max(200, Math.min(6000, Number(ms) || JUMP_MS));
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (jumpWaiter === finish) jumpWaiter = null;
      resolve(ok);
    };
    // 页面没回（崩溃 / 掉帧）：按 ms 硬切，别把动作卡死
    timer = setTimeout(() => finish(false), wait + 400);
    jumpWaiter = finish;
    sendPet3dCommand({ type: cmd || 'jump', ms: wait });
  });
}

/** 读 2D 状态机的当前状态（不用轮询整个页面，只要 state） */
async function read2dState() {
  if (!win || win.isDestroyed()) return null;
  try {
    const snapshot = await win.webContents.executeJavaScript(
      "(function(){var a=window.LKS&&window.LKS.app;return a&&a.getSnapshot?a.getSnapshot():null;})()",
    );
    return snapshot ? snapshot.state : null;
  } catch (error) {
    return null;
  }
}

/**
 * 让 2D 窗口先以「透明 + idle + 朝左」就位。
 * 这样等下的硬切只是一次 opacity 翻转，不涉及 show 窗口的延迟和素材解码。
 */
/* ---- 3D → 2D 的身体对位（按角色真实包围盒，不按窗口 bounds） ----
 * 两边各自量「不透明像素的包围盒」（窗口内坐标）：
 *   3D：整块 readPixels 扫 alpha（阈值 180：接触阴影的软影 alpha 能到 ~145，
 *       用 90 会把影子算进身体，脚底线比真实脚底低 7.5px）
 *   2D：把 idle.gif 首帧画进离屏 canvas 扫 alpha（朝左时按镜像扫；平涂素材全不透明）
 * 摆位时让 2D 的包围盒去贴 3D 的包围盒：脚底 Y 对齐 + 身体中心 X 对齐。
 * 2D 窗口位置因此允许和 3D 窗口不同（300×400 vs 420×420 本来就不一样）。
 * 不缩放任何一边：身高差就让它差在中心 Y 上（实测 180.0 vs 178.8 → 差 0.6px）。
 */
let bodyBox3d = null;
let bodyBox2d = null;
let cut3dBounds = null; // 切到 2D 之前的 3D 窗口，回程精确还原
let cut2dBounds = null; // 切到 2D 时摆下的 2D 窗口，没被拖过就按它还原
let actionFlowAt = 0;   // 本次动作从哪一刻开始（给验收标定切点用，纯日志）

async function measure3dBodyBox() {
  if (!pet3dWindow || pet3dWindow.isDestroyed()) return null;
  try {
    const box = await pet3dWindow.webContents.executeJavaScript(
      'window.__pet3d.ready.then(function (a) { return a.measureBody ? a.measureBody() : null; })',
    );
    if (!box || !box.ok) {
      console.warn('[3d] 量不出 3D 身体盒：', box && box.reason);
      return null;
    }
    return box;
  } catch (error) {
    console.warn('[3d] 3D 身体盒测量失败：', error);
    return null;
  }
}

async function measure2dBodyBox(facing) {
  if (!win || win.isDestroyed()) return null;
  const side = facing === 'right' ? 'right' : 'left';
  try {
    const box = await win.webContents.executeJavaScript(
      '(function () {' +
        'var a = window.LKS && window.LKS.app;' +
        "return a && a.measureIdleBody ? a.measureIdleBody('" + side + "') : null;" +
        '})()',
    );
    if (!box || !box.ok) {
      console.warn('[3d] 量不出 2D 身体盒：', box);
      return null;
    }
    return box;
  } catch (error) {
    console.warn('[3d] 2D 身体盒测量失败：', error);
    return null;
  }
}

/** 3D 身体盒换算到屏幕坐标（用当前 3D 窗口位置） */
function box3dOnScreen() {
  if (!bodyBox3d || !pet3dWindow || pet3dWindow.isDestroyed()) return null;
  const b = pet3dWindow.getBounds();
  const left = b.x + bodyBox3d.left;
  const right = b.x + bodyBox3d.right;
  const top = b.y + bodyBox3d.top;
  const bottom = b.y + bodyBox3d.bottom;
  return {
    left, right, top, bottom,
    cx: (left + right) / 2,
    cy: (top + bottom) / 2,
    foot: bottom,
    width: right - left,
    height: bottom - top,
  };
}

/** 2D 身体盒换算到屏幕坐标（用给定的 2D 窗口位置） */
function box2dOnScreen(bounds) {
  if (!bodyBox2d) return null;
  const b = bounds || (win && !win.isDestroyed() ? win.getBounds() : null);
  if (!b) return null;
  const left = b.x + bodyBox2d.left;
  const right = b.x + bodyBox2d.right;
  const top = b.y + bodyBox2d.top;
  const bottom = b.y + bodyBox2d.bottom;
  return {
    left, right, top, bottom,
    cx: (left + right) / 2,
    cy: (top + bottom) / 2,
    foot: bottom,
    width: right - left,
    height: bottom - top,
  };
}

/** 让 2D 窗口摆到「2D 身体盒贴上 3D 身体盒」的位置 */
function bounds2dForBody(box3) {
  const p = bodyBox2d;
  const cx2 = (p.left + p.right) / 2;
  return {
    x: Math.round(box3.cx - cx2),
    y: Math.round(box3.foot - p.bottom),
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
  };
}

function logBodyAlign(tag) {
  const b3 = box3dOnScreen();
  const b2 = box2dOnScreen();
  if (!b3 || !b2) {
    console.log('[3d] body-align ' + tag + ' 不可用（回退锚点）');
    return;
  }
  const f = (v) => (v >= 0 ? '+' : '') + v.toFixed(1);
  console.log(
    '[3d] body-align ' + tag +
      ' 脚底差 ' + f(b2.foot - b3.foot) + 'px' +
      ' 中心X差 ' + f(b2.cx - b3.cx) + 'px' +
      ' 中心Y差 ' + f(b2.cy - b3.cy) + 'px' +
      ' | 3d ' + b3.width.toFixed(1) + 'x' + b3.height.toFixed(1) +
      ' 2d ' + b2.width.toFixed(1) + 'x' + b2.height.toFixed(1),
  );
}

async function prepare2dIdleLayer(facing) {
  if (!win || win.isDestroyed() || !charFlow) return false;
  // 动作方向必须跟角色当前朝向一致：左下角 = 朝右，右下角 = 朝左。
  // 这一段以前写死 'left'，拖到左半边后右键动作会朝左（方向错），这里按当前侧下发。
  const side = facing === 'right' ? 'right' : 'left';
  // 先用旧锚点摆一下：2D 页面得先有布局尺寸，才能量到身体盒
  win.setBounds(boundsFor2dAnchor(charFlow.anchorOf()));
  win.setIgnoreMouseEvents(false);

  let ok = false;
  try {
    ok = await win.webContents.executeJavaScript(
      "(function(){" +
        "var a=window.LKS&&window.LKS.app;if(!a||!a.prepareIdleSide)return false;" +
        "var r=a.prepareIdleSide('" + side + "');if(!r)return false;" +
        "var s=document.querySelector('.stage');" +
        "if(s){s.style.transition='none';s.style.opacity='0';}" +
        "return r.state==='idle'&&r.facing==='" + side + "';})()",
    );
  } catch (error) {
    console.warn('[3d] 2D 预置失败：', error);
    return false;
  }
  if (!ok) return false;

  win.showInactive();
  // 3D 保持在最上层：不透明时它盖住 2D，透明后 2D 才露出来（不需要再抬 2D）
  if (pet3dWindow && !pet3dWindow.isDestroyed()) {
    pet3dWindow.setAlwaysOnTop(true, 'floating');
    pet3dWindow.moveTop();
  }
  await sleep(40); // 让透明窗口先合成一帧

  // 按身体包围盒对位：3D 跳跃前先量（此时是中性站姿）
  if (!bodyBox3d) bodyBox3d = await measure3dBodyBox();
  bodyBox2d = (await measure2dBodyBox(side)) || bodyBox2d;
  if (bodyBox3d && bodyBox2d) {
    const spot = bounds2dForBody(box3dOnScreen());
    cut2dBounds = spot;
    const cur = win.getBounds();
    if (cur.x !== spot.x || cur.y !== spot.y) win.setBounds(spot);
    logBodyAlign('切前');
  } else {
    cut2dBounds = win.getBounds();
  }
  await sleep(24);
  // 量完站直身体盒、摆好窗口之后才压成落地姿态：对位算法 / 窗口位置零改动，
  // 切点那一刻 2D 已经是半蹲，和 3D 落地压扁帧同脚底、同大小。
  await set2dLandingPose(true);
  return true;
}

/** 硬切 3D → 2D：3D 变全透明、2D 变不透明，同一帧完成，不淡入。
 *  facing = 动作应该用的朝向侧：拖到左半边（朝右）时 2D GIF 必须也朝右。 */
async function cut3dTo2d(facing) {
  const side = facing === 'right' ? 'right' : 'left';
  setPet3dInteractive(false);
  const b = pet3dWindow && !pet3dWindow.isDestroyed() ? pet3dWindow.getBounds() : null;
  cut3dBounds = b ? { ...b } : null;
  const b2 = win && !win.isDestroyed() ? win.getBounds() : null;
  fadeLayer3d(0, 0);
  await fadeLayer2d(1, 0);
  layerInFront = '2d';
  setFacingLock(side);
  pushFacing(0);
  logBodyAlign('切后');
  console.log(
    '[3d] cut 2d 3d=' + (b ? b.x + ',' + b.y : '?') + ' 2d=' + (b2 ? b2.x + ',' + b2.y : '?') +
      (actionFlowAt ? ' t=' + (Date.now() - actionFlowAt) + 'ms' : ''),
  );
}

/** 硬切 2D → 3D：3D 变回不透明（窗口一直在，没有 show 空档），随后收起 2D */
async function cut2dTo3d() {
  if (!pet3dWindow || pet3dWindow.isDestroyed() || !win || win.isDestroyed() || !charFlow) {
    return false;
  }
  const cur2d = win.getBounds();
  let spot = null;
  const untouched = cut2dBounds && cur2d.x === cut2dBounds.x && cur2d.y === cut2dBounds.y;
  if (untouched && cut3dBounds) {
    // 2D 没被拖过：精确回到切出前那一格，位置/大小零跳变
    spot = cut3dBounds;
  } else if (bodyBox3d && bodyBox2d) {
    // 被拖过：按 2D 现在所在位置的身体盒反算 3D 窗口，脚底和身体照样对齐
    const b2 = box2dOnScreen(cur2d);
    const size = charFlow.size;
    spot = {
      x: Math.round(b2.cx - (bodyBox3d.left + bodyBox3d.right) / 2),
      y: Math.round(b2.foot - bodyBox3d.bottom),
      width: size,
      height: size,
    };
  } else {
    spot = charFlow.boundsForAnchor(anchorOf2d(cur2d));
  }
  const anchor = charFlow.anchorOf(spot);
  charFlow.petPlaced = true;
  pet3dWindow.setBounds(spot);
  pet3dWindow.setAlwaysOnTop(true, 'floating');
  pet3dWindow.moveTop();
  fadeLayer3d(1, 0);
  await sleep(16);
  win.hide();
  layerInFront = '3d';
  logBodyAlign('回 3D');
  console.log('[3d] cut 3d bounds=' + spot.x + ',' + spot.y + ' anchor=' +
    Math.round(anchor.x) + ',' + Math.round(anchor.y) +
    (actionFlowAt ? ' t=' + (Date.now() - actionFlowAt) + 'ms' : ''));
  return true;
}

/** 右键动作的完整编排：跳跃 360° → 落地帧硬切 2D → GIF → 2D 下蹲 → 硬切 3D 落地 → Idle */
async function play2dActionWithJump(name) {
  if (interludeBusy || flowBusy) return false;
  if (!is3dLayer() || !pet3dWindow.isVisible()) return false;

  // 动作从菜单点出来时先把原生菜单收干净，整屏录制里不能留下菜单残留
  closeActiveContextMenu('action');

  interludeBusy = true;
  interludeCancelled = false;
  const startedAt = Date.now();
  actionFlowAt = startedAt;
  // 动作方向在「起跳前」就记下来：拖到左半边 = 朝右，右半边 = 朝左。
  // 360° 转圈只是视觉过渡，不能把朝向转丢；落地后 2D GIF、动作结束回 3D 都保持这一侧。
  const actionFacing = idle3dFacing;
  try {
    // 0) 预置 2D：idle + 当前侧 + opacity 0；量完站直身体盒、摆好窗口后压成落地姿态
    if (!(await prepare2dIdleLayer(actionFacing))) return false;

    // 1) 3D 跳跃：下蹲 200ms → 底部停 40ms → 空中 500ms 转满 360° → 落地帧报 jump-done
    const t0 = Date.now();
    const jumped = await sendJump(JUMP_MS);
    console.log('[3d] jump ' + (Date.now() - t0) + 'ms' + (jumped ? '' : '（页面未回，按 ' + JUMP_MS + 'ms 硬切）'));

    // 落地压扁停 80ms（观众能看清落地），期间 3D 停在 landing 静态帧、2D 已是落地姿态
    await sleep(LAND_HOLD_MS);

    // 2) 落地帧硬切到 2D：不淡入、不缩放、不位移，切点两边都是 0.95 压扁
    await cut3dTo2d(actionFacing);
    // 3D 已透明，复位成站直 Idle：后续对位量到的仍是中性站姿（观众看不到这一步）
    sendPet3dCommand({ type: 'landing-reset' });

    // 3) 2D 从落地半蹲姿态开始（切点那一刻就是压扁的，不是站直帧），保持 90ms
    //    再自然起身（120ms transform 回弹），然后才播动作 GIF
    const holdStart = Date.now();
    await sleep(IDLE_2D_HOLD_MS);
    console.log('[3d] idle2d ' + (Date.now() - holdStart) + 'ms（落地姿态）');
    await set2dLandingPose(false);
    await sleep(120);

    // 4) 播 2D 动作 GIF（硬切，不淡入）
    sendToRenderer({ type: 'action', name, instant: true }, { silent: true });
    const dispatchedAt = Date.now();
    await sleep(70);
    let state = await read2dState();
    console.log('[3d] play2d action=' + name + ' state=' + state);

    if (state === name) {
      while (Date.now() - dispatchedAt < INTERLUDE_MAX_MS) {
        await sleep(110);
        if (flowBusy || layerInFront !== '2d') break; // 被退场/其它流程接管
        state = await read2dState();
        if (state === 'idle') break;
      }
    }
    console.log('[3d] action2d done ' + (Date.now() - dispatchedAt) + 'ms state=' + state);

    // 5) 回程：2D 待机 100ms → 2D 下蹲 180ms。切点落在「下蹲底部」：
    //    2D 保持压扁，3D 预置成下蹲底部静态帧，两边都不是站直、同大小同脚底。
    const hold2 = Date.now();
    await sleep(RETURN_IDLE_2D_MS);
    console.log('[3d] idle2d ' + (Date.now() - hold2) + 'ms（收尾待机）');
    await set2dLandingPose(true);
    await sleep(CROUCH_2D_MS);

    // 3D 预置成下蹲底部静态帧，硬切回来时观众看到的不是站直 Idle
    sendPet3dCommand({ type: 'prepare-crouch' });
    await sleep(24); // 让 3D 下蹲底部帧先合成一帧，再翻 opacity
    await cut2dTo3d();
    console.log('[3d] crouch-cut 3d=0.9500 2d=0.9500（切点两边都在下蹲底部，不是站直）');

    // 6) 3D 从下蹲底部弹起：空中 500ms 转满 360° → 落地帧报 jump-done（回程也有转圈，不是纯跳）
    const r0 = Date.now();
    const returned = await sendJump(RETURN_JUMP_MS, 'return-jump');
    console.log('[3d] return-jump ' + (Date.now() - r0) + 'ms' +
      (returned ? '' : '（页面未回，按 ' + RETURN_JUMP_MS + 'ms 兜底）'));
    await sleep(LAND_HOLD_MS); // 3D 落地压扁停 80ms

    // 7) 3D 从落地压扁帧回弹到 Idle
    sendPet3dCommand({ type: 'landing-recover', ms: LAND_RECOVER_MS });
    await sleep(LAND_RECOVER_MS + 40);
    // 2D 已 hide，同步清掉压扁 transform，避免半蹲残留到普通 2D 待机
    await set2dLandingPose(false, true);

    setFacingLock(idle3dFacing);
    setPet3dInteractive(true);
    pushPet3dViewport();
    console.log('[3d] 动作层结束，已回到 3D Idle（总 ' + (Date.now() - startedAt) + 'ms）' +
      ' side=' + actionFacing);
    return true;
  } catch (error) {
    console.error('[3d] 跳跃 + 2D 动作失败：', error);
    // 尽力把画面收回到 3D，别停在半截
    try {
      if (layerInFront === '2d') {
        sendPet3dCommand({ type: 'landing' });
        await cut2dTo3d();
        sendPet3dCommand({ type: 'landing-recover', ms: LAND_RECOVER_MS });
        await set2dLandingPose(false, true);
      }
    } catch (restoreError) {
      console.error('[3d] 回到 3D 失败：', restoreError);
    }
    return false;
  } finally {
    interludeBusy = false;
    if (is3dLayer()) {
      // 回到 3D 后仍保持动作前那一侧（拖到另一半才按落点翻，否则只确认一次）
      updateIdle3dFacing('action-end');
      scheduleIdle3d();
    }
  }
}

/* ---------------- 阶段 4：很久没理才做一个原地小动作 ----------------
 * 规则：
 *   - 20~32 秒无交互才触发；一次只做一个；结束必回 3D Idle
 *   - 普通模式：可短途散步，也可原地转身 / 2D 困倦·思考·打招呼
 *   - 安静模式：绝不走路，只做原地转身 / 2D 小动作
 *   - 用户一交互立刻取消；拖拽 / 走位 / 动作层播放中都不触发
 * 优先级：拖拽 > 用户动作 > 长时间待机动作 > 3D Idle
 */
const E2E_IDLE_MS = Number(process.env.LKS_E2E_IDLE_MS) || 0;
// 第一次 15s，之后每次 10s；LKS_E2E_IDLE_MS 供验收统一覆盖两种间隔
const IDLE3D_FIRST_MS = E2E_IDLE_MS || 15 * 1000;
const IDLE3D_REPEAT_MS = E2E_IDLE_MS || 10 * 1000;
const IDLE3D_TURN_BACK_MS = 2600;

let idle3dTimer = null;
let idle3dTurnTimer = null;
let idle3dToken = 0;
let idle3dBusy = false;
/** 本次「不被打扰」周期里是否已经自己玩过一次：第一次 15s，之后 10s */
let idle3dHasPlayed = false;
/** 3D 聊天面板状态：打开或正在输入时暂停自发待机 */
let pet3dUiState = { typing: false, chatOpen: false };
/** 上一次自发待机做了什么：'walk' | 'action' | 'turn'，用来避免连续走路 */
let lastIdle3dKind = null;
/** 上一次 2D 小表演名字，避免连续两次都是 sleepy */
let lastIdle3dActionName = null;

/* ---------------- 3D Idle 动态朝向（拖拽落点决定，不再固定 -45°） ----------------
 * 角色中心在「所在 display workArea」中线左 → 朝右 3/4；中线右 → 朝左 3/4。
 *   · 判定按「角色可见框中心」pet3dRect(bounds)，不按窗口 bounds
 *   · 多屏：用所在 display 的 workArea（screen.getDisplayMatching）
 *   · 中线 ±40px 滞回（facingForBoundsHyst 复用 2D 的 facingForBounds 规则）
 *   · 只在拖拽结束更新；动作 / 跳跃 / 入场退场走位 / 自发小动作期间不更新
 *   · 回 3D Idle 保持当前侧：所有 idle 下发一律走 idle3dYawRad()，不再写死 -45°
 * 页面收到 yaw 后会再加 modelYawOffset(90°)，所以这里传「最终 rotation.y − 90°」。
 */
const IDLE3D_FACE_LEFT_DEG = -45;   // 朝左 3/4（鼻子朝画面左）→ 角色在右半边
const IDLE3D_FACE_RIGHT_DEG = 45;   // 朝右 3/4（鼻子朝画面右）→ 角色在左半边
const IDLE3D_HYST_PX = 40;         // 中线 ±40px 滞回，中心附近来回拖不抖
/** 当前侧：'left' | 'right'（指脸朝哪边）。默认右下角 = 右半边 = 朝左 3/4 */
let idle3dFacing = 'left';

/** 当前侧对应的 idle yaw（rad，传给 3D 页面 type:'idle' 命令） */
function idle3dYawRad() {
  const finalDeg = idle3dFacing === 'right'
    ? IDLE3D_FACE_RIGHT_DEG
    : IDLE3D_FACE_LEFT_DEG;
  return (finalDeg * Math.PI) / 180 - Math.PI / 2; // 页面再加 modelYawOffset(90°)
}

/**
 * 拖拽结束（或验收 drag-to）：按所在 display workArea + 角色可见框中心 + ±40 滞回，
 * 复用 2D 的 facingForBounds 规则更新 3D Idle 朝向；动作 / 跳跃 / 走位期间不更新。
 * 发生切换时下发 idle（原地转身，不平移、不改窗口、不动脚底锚点）。
 * @returns {boolean} 是否发生切换
 */
function updateIdle3dFacing(reason) {
  if (!is3dLayer() || !pet3dWindow || pet3dWindow.isDestroyed()) return false;
  // 动作 / 跳跃 / 入场退场走位 / 自发小动作 / 拖拽中：一律不更新朝向
  if (interludeBusy || flowBusy || idle3dBusy || layerInFront !== '3d' || pet3dDragging) return false;

  const bounds = pet3dWindow.getBounds();
  const workArea = screen.getDisplayMatching(bounds).workArea;
  const characterBounds = pet3dRect(bounds); // 角色可见框，不是窗口 bounds
  const next = facingForBoundsHyst(characterBounds, workArea, idle3dFacing, IDLE3D_HYST_PX);
  const centerX = characterBounds.x + characterBounds.width / 2;
  const middle = workArea.x + workArea.width / 2;

  const changed = next !== idle3dFacing;
  if (changed) {
    idle3dFacing = next;
    sendPet3dCommand({ type: 'idle', yaw: idle3dYawRad(), turnMs: IDLE_TURN_MS });
    // 左右 clamp 必须取「当前朝向」的身体盒：已缓存就立刻按新盒重夹（贴边不裁切），
    // 未缓存就等转身结束后测量、再幂等重夹。朝向判定本身与上下边界都不受影响。
    reClamp3dAfterBodyMeasure('facing-switch');
    scheduleClampBodyMeasure('facing-switch', IDLE_TURN_MS + CLAMP_BODY_SETTLE_MS);
  }
  // 专注时 3D 不可见，但电脑 GIF 必须跟随落点镜像
  if (focusTimer && pet3dWindow && !pet3dWindow.isDestroyed()) {
    pet3dWindow.webContents.send('pet3d:command', {
      type: 'focus-facing',
      facing: idle3dFacing,
    });
  }
  console.log(
    '[3d] 朝向(' + (reason || 'drag-end') + ') side=' + idle3dFacing +
      (changed ? '→切换' : ' 保持') + ' centerX=' + Math.round(centerX) +
      ' middle=' + Math.round(middle) + ' hyst=±' + IDLE3D_HYST_PX +
      ' workArea=' + workArea.x + ',' + workArea.y + ',' + workArea.width + 'x' + workArea.height +
      ' idleYawDeg=' + (idle3dFacing === 'right' ? IDLE3D_FACE_RIGHT_DEG : IDLE3D_FACE_LEFT_DEG),
  );
  return changed;
}

// 入场结束的原地转身时长（只转朝向，不平移、不播走路）
const IDLE_TURN_MS = 500;

/* ---------------- 3D 拖拽左右 clamp 用的「当前朝向真实身体盒」 ----------------
 * 与 2D 对位用的 bodyBox3d 完全独立：那个是跳跃前的中性站姿盒、测过就不更新，
 * 且 2D 对位 / 跳跃 / 动作一律不动。这里只服务左右 clamp。
 *   · 按 idle3dFacing 分两个朝向缓存：3/4 朝左 / 朝右时身体盒不同，必须取当前朝向那一帧
 *   · Idle 呼吸 / sway 会让单帧盒左右漂 2~3px，一次刷新连测数帧取包络
 *     （left 取最小、right 取最大），保证任何相位下拖到边缘都不裁切
 *   · 测量走 executeJavaScript 是异步的；clamp 是同步（16ms 拖拽循环），只读缓存
 *   · 量不到 / 朝向还没测过 → petGeometry 的固定 PET3D_LEFT / PET3D_RIGHT 兜底
 *   · 上下边界始终用 PET3D_TOP / PET3D_BOTTOM，与身体盒无关（上下不动）
 */
const CLAMP_BODY_FRAMES = 3;
const CLAMP_BODY_FRAME_GAP_MS = 30;
const CLAMP_BODY_SETTLE_MS = 60; // 转身结束后再多等一帧稳定
const clampBodyBoxes = { left: null, right: null };
let clampBodyTimer = null;
let clampBodySeq = 0;

function currentClampBodyBox() {
  return clampBodyBoxes[idle3dFacing] || null;
}

function clampBodyUsable(box) {
  return Boolean(box && box.ok !== false &&
    Number.isFinite(box.left) && Number.isFinite(box.right) &&
    Number.isFinite(box.top) && Number.isFinite(box.bottom) &&
    box.left >= 0 && box.right > box.left && box.right <= PET3D_SIZE &&
    box.top >= 0 && box.bottom > box.top && box.bottom <= PET3D_SIZE);
}

/** 测量完成后按新盒幂等重夹一次：朝向切换后身体盒可能更宽，避免贴边时被裁切。
 *  只在当前朝向已有盒时执行；没盒时保持现状，等测量完成后再夹（不回退到固定值）。 */
function reClamp3dAfterBodyMeasure(reason) {
  if (!currentClampBodyBox()) return;
  if (!pet3dWindow || pet3dWindow.isDestroyed() || pet3dDragging || !is3dLayer()) return;
  const cur = pet3dWindow.getBounds();
  const clamped = clamp3dBoundsToDisplay(cur);
  if (clamped.x === cur.x && clamped.y === cur.y) return;
  pet3dWindow.setBounds(clamped);
  sync2dWindowTo3d();
  savePosition();
  console.log('[3d] 身体盒更新后幂等重夹(' + reason + ') ' +
    JSON.stringify(cur) + ' → ' + JSON.stringify(clamped) +
    ' bodyRect=' + JSON.stringify(pet3dBodyRect(clamped, currentClampBodyBox())));
}

async function refreshClampBodyBox(reason, attempt) {
  if (!pet3dWindow || pet3dWindow.isDestroyed() || !is3dLayer()) return null;
  // 动作 / 跳跃 / 走位 / 拖拽 / 2D 层期间量到的不是稳定的 Idle 站姿 → 稍后重试
  if (interludeBusy || flowBusy || idle3dBusy || pet3dDragging || layerInFront !== '3d') {
    const n = (attempt || 0) + 1;
    if (n <= 4) scheduleClampBodyMeasure(reason, 300, n);
    return null;
  }
  const facing = idle3dFacing;
  const seq = ++clampBodySeq;
  const frames = [];
  for (let i = 0; i < CLAMP_BODY_FRAMES; i += 1) {
    const box = await measure3dBodyBox();
    if (clampBodyUsable(box)) frames.push(box);
    await sleep(CLAMP_BODY_FRAME_GAP_MS);
  }
  if (seq !== clampBodySeq || facing !== idle3dFacing || !frames.length) return null;
  const box = {
    left: Math.min(...frames.map((f) => f.left)),
    right: Math.max(...frames.map((f) => f.right)),
    top: Math.min(...frames.map((f) => f.top)),
    bottom: Math.max(...frames.map((f) => f.bottom)),
    frames: frames.length,
    facing,
  };
  clampBodyBoxes[facing] = box;
  console.log('[3d] 身体盒(' + reason + ') side=' + facing +
    ' bodyLeft=' + box.left.toFixed(1) + ' bodyRight=' + box.right.toFixed(1) +
    ' width=' + (box.right - box.left).toFixed(1) +
    ' bodyTop=' + box.top.toFixed(1) + ' bodyBottom=' + box.bottom.toFixed(1) +
    ' frames=' + box.frames +
    ' | 左右边界 minX=wa.x-' + box.left.toFixed(1) +
    ' maxX=wa.right-' + box.right.toFixed(1) +
    '（无测量时兜底 wa.x-' + PET3D_LEFT + ' / wa.right-' + PET3D_RIGHT + '）');
  reClamp3dAfterBodyMeasure(reason);
  return box;
}

function scheduleClampBodyMeasure(reason, delayMs, attempt) {
  if (clampBodyTimer) clearTimeout(clampBodyTimer);
  clampBodyTimer = setTimeout(() => {
    clampBodyTimer = null;
    refreshClampBodyBox(reason, attempt || 0).catch((error) =>
      console.warn('[3d] 身体盒测量失败：', error));
  }, delayMs);
}

// 长时间待机的原地转头仍转向画面右（rotation.y = 90°）
const YAW_RIGHT = Math.atan2(0, 1);

function idle3dCanFire() {
  return Boolean(
    is3dLayer() &&
      pet3dWindow.isVisible() &&
      !pet3dUiState.typing &&
      !pet3dUiState.chatOpen &&
      !focusTimer &&
      !focusEnding &&
      !flowBusy &&
      !interludeBusy &&
      !idle3dBusy &&
      !pet3dDragging &&
      !dragTimer &&
      !drag3dTimer,
  );
}

function stopIdle3dTimers() {
  idle3dToken += 1; // 让所有在途回调失效
  if (idle3dTimer) clearTimeout(idle3dTimer);
  if (idle3dTurnTimer) clearTimeout(idle3dTurnTimer);
  idle3dTimer = null;
  idle3dTurnTimer = null;
}

/** 把进行中的自发动作掐掉，立刻回到默认左前 3/4 的 3D Idle */
function cancelIdle3dAction() {
  const wasBusy = idle3dBusy;
  stopIdle3dTimers();
  if (!wasBusy) return;
  idle3dBusy = false;
  interludeCancelled = true;
  if (is3dLayer() && pet3dWindow.isVisible()) {
    // 打断后回到当前侧的 3D Idle（不是写死的左前 3/4）
    pet3dWindow.webContents.send('pet3d:command', { type: 'idle', yaw: idle3dYawRad() });
    // 回到 Idle 后重新量一次当前朝向的身体盒，左右 clamp 始终用最新站姿
    scheduleClampBodyMeasure('back-idle', IDLE_TURN_MS + CLAMP_BODY_SETTLE_MS);
    console.log('[3d] 自发小动作被用户交互打断，回到 3D Idle（保持当前侧）');
  }
}

/** 重新计时（交互后、动作结束后、模式变化后都调它） */
function scheduleIdle3d() {
  stopIdle3dTimers();
  // E2E 守卫（唯一）：只有 LKS_E2E=1 且显式 LKS_E2E_DISABLE_IDLE=1 时，
  // 彻底不排自发待机计时器，角色不会自己散步 / 转身 / 演 2D 小动作，
  // 避免干扰拖拽 clamp 等坐标类断言。正常用户仍按 15s 首次、10s 后续散步。
  if (process.env.LKS_E2E === '1' && process.env.LKS_E2E_DISABLE_IDLE === '1') return;
  if (!idle3dCanFire()) return;
  const delay = idle3dHasPlayed ? IDLE3D_REPEAT_MS : IDLE3D_FIRST_MS;
  const token = idle3dToken;
  idle3dTimer = setTimeout(() => {
    if (token !== idle3dToken) return;
    runIdle3dAction().catch((error) => console.error('[3d] 自发小动作失败：', error));
  }, delay);
  console.log(
    '[3d] 长时间待机计时 ' + Math.round(delay / 1000) + 's' +
      (idle3dHasPlayed ? '（后续）' : '（首次）'),
  );
}

/** 任何用户交互：立刻取消当前自发动作，并从这一刻重新计时 */
function noteInteraction(reason) {
  cancelIdle3dAction();
  idle3dHasPlayed = false;
  lastIdle3dKind = null;
  lastIdle3dActionName = null;
  scheduleIdle3d();
  if (reason) console.log('[3d] interaction (' + reason + ')');
}

/** 随机挑一个「满屏散步」目标：横跨当前 display，偶尔换一条高度，落在可见区内。 */
function idle3dWalkTarget() {
  if (!pet3dWindow || pet3dWindow.isDestroyed()) return null;
  const bounds = pet3dWindow.getBounds();
  const workArea = screen.getDisplayMatching(bounds).workArea;
  const minX = workArea.x - PET3D_LEFT;
  const maxX = workArea.x + workArea.width - PET3D_RIGHT;
  if (maxX <= minX) return null;

  // 目标横跨整块屏幕，不再只走当前点旁边一小段；保持在同一条高度
  const target = {
    x: Math.round(minX + Math.random() * (maxX - minX)),
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
  };
  const clamped = clamp3dBoundsToDisplay(target, bounds);
  const distance = Math.hypot(clamped.x - bounds.x, clamped.y - bounds.y);
  if (distance < 260) {
    // 随机到脚边就走到对面，避免“小段来回”
    clamped.x = bounds.x < workArea.x + workArea.width / 2 ? maxX : minX;
    clamped.y = bounds.y;
  }
  return clamp3dBoundsToDisplay(clamped, bounds);
}

async function runIdle3dAction(options) {
  const opts = options || {};
  if (!idle3dCanFire()) return;
  idle3dBusy = true;
  const token = idle3dToken;
  // 安静模式：不做任何主动位移，只原地做小动作 / 转身。
  // 普通模式：走路与原地小动作交替，避免连续两次都抽到走路。
  const canWalk = !quietMode;
  const roll = Math.random();
  let walkedIdle = false;
  try {
    const walkChance = canWalk && lastIdle3dKind !== 'walk' ? 0.35 : 0;
    // forceWalk（E2E 强制散步）同样遵守安静模式：quiet 下不能有任何主动位移，
    // 会落回下面的原地转身 / 2D 小表演分支。正常用户路径不受影响。
    const wantWalk = (opts.forceWalk && canWalk) ||
      (!opts.forceTurn && walkChance > 0 && roll < walkChance);
    if (wantWalk && charFlow) {
      const target = idle3dWalkTarget();
      if (target) {
        const current = pet3dWindow.getBounds();
        const distance = Math.hypot(target.x - current.x, target.y - current.y);
        if (distance >= 80) {
          console.log('[3d] 长时间待机：独自散步 ' + Math.round(distance) + 'px');
          await charFlow.walkToBounds(target, { speed: 260 });
          if (token !== idle3dToken) return;
          walkedIdle = true;
          lastIdle3dKind = 'walk';
          // walkToBounds 只搬窗口、不结束 3D 的 Walk 动画；到点必须发 Idle，
          // 否则窗口停了、腿还在原地一直走。
          pet3dWindow.webContents.send('pet3d:command', {
            type: 'idle',
            yaw: idle3dYawRad(),
            turnMs: IDLE_TURN_MS,
          });
          console.log('[3d] 独自散步结束，回 3D Idle');
          return;
        }
      }
    }

    // 走路之后的下一次一定做原地动作/转身；普通模式小动作优先，安静模式只做原地动作。
    const actionChance = canWalk ? 0.58 : 0.60;
    if (!opts.forceTurn && (opts.force2d || Math.random() < actionChance)) {
      const pool = ['sleepy', 'thinking', 'greeting'];
      const choices = pool.filter((n) => n !== lastIdle3dActionName);
      const name = choices[Math.floor(Math.random() * choices.length)] || pool[0];
      lastIdle3dActionName = name;
      console.log('[3d] 长时间待机：跳跃 + 2D 小表演 ' + name);
      lastIdle3dKind = 'action';
      // 自己玩的小表演也走完整跳跃转场，不再直接淡出到 2D；
      // play2dActionWithJump 内部按 idle3dFacing 固定动作方向并负责回 3D。
      await play2dActionWithJump(name);
    } else {
      console.log('[3d] 长时间待机：原地转身（不改位置）');
      lastIdle3dKind = 'turn';
      // 注意：play2dInterlude 里 layerInFront 会临时变 '2d'，这里不能调它
      pet3dWindow.webContents.send('pet3d:command', { type: 'idle', yaw: YAW_RIGHT });
      await new Promise((resolve) => {
        idle3dTurnTimer = setTimeout(resolve, IDLE3D_TURN_BACK_MS);
      });
      if (token !== idle3dToken) return; // 被用户打断了
      // 转回来时回到当前侧，不重置成固定的左前 3/4
      pet3dWindow.webContents.send('pet3d:command', { type: 'idle', yaw: idle3dYawRad() });
    }
  } finally {
    idle3dBusy = false;
    if (token === idle3dToken) {
      idle3dHasPlayed = true;
      if (walkedIdle) updateIdle3dFacing('idle-walk');
      // 回到 Idle：原地转身 / 2D 小表演结束后重新量当前朝向的身体盒
      scheduleClampBodyMeasure('back-idle', IDLE_TURN_MS + CLAMP_BODY_SETTLE_MS);
      scheduleIdle3d();
    }
    // 跳跃转场会走自己的 interlude 收尾并可能换 token；这里补一次兜底，
    // 保证「自己玩一次」之后 10s 计时不会丢。
    setTimeout(() => {
      if (is3dLayer()) scheduleIdle3d();
    }, 400);
  }
}



function setWorldMode(mode) {
  worldMode = mode === 'world' ? 'world' : 'desktop';
  refreshTrayMenu();
}

/** 进入情景模式：门先开 → 走到门口 → 转身背对 → 倒退进门 → 关门停一会儿 → 隐藏 */
async function enterWorldFlow(worldId) {
  if (flowBusy) return false;
  flowBusy = true;

  try {
    if (!win || win.isDestroyed()) return false;
    if (!win.isVisible()) win.showInactive();
    raisePetWindow();

    // 记下进门前的窗口位置：出场要回到这里（不再固定右下角）
    const before = win.getBounds();
    preWorldBounds = { x: before.x, y: before.y };

    // 1) 门先在屏幕中央打开，并一直保持开着（不等宠物走到门口才开）
    await doorWindow.open({ durationMs: DOOR_OPEN_MS, onShown: raisePetWindow });

    // 2) 从当前位置走到门口：窗口在左就往右走，在右就往左走，不写死方向；
    //    走完直接落到「背对镜头」的姿态
    const doorSpot = petSpotAtDoor();
    const facing = facingToWalk(win.getBounds(), doorSpot) || currentFacing();
    await walkToSpot(doorSpot, ENTER_WALK_MS, { endPose: 'back', facing });

    // 3) 站住 380ms，让观众看清「要进门了」
    await sleep(TURN_BACK_MS);

    // 4) 倒着退进门：900ms 缩小 + 上移 + 淡出（不是直接 hide）
    sendToRenderer({ type: 'door-transition', phase: 'out' }, { silent: true });
    await sleep(DOOR_ENTER_MS + 40);

    win.hide();

    // 5) 宠物藏好之后门才关
    await doorWindow.close({ durationMs: DOOR_CLOSE_MS, keepVisible: true });

    // 6) 门板上之后先别藏窗口，让「门关上了」留在屏幕上
    await sleep(DOOR_HOLD_MS);
    doorWindow.hide();

    // 7) 交棒给现有 stub（教室场景由 B 接）
    sendToRenderer({ type: 'world', action: 'enter', worldId }, { silent: true });
    setWorldMode('world');
    console.log('[flow] 已进入情景模式：' + worldId + '（场景由 B 接）');
    return true;
  } catch (error) {
    console.error('[flow] 进入情景模式失败：', error);
    return false;
  } finally {
    flowBusy = false;
  }
}

/** 退出情景模式：门出现 → 宠物在门口放大淡入 → 走到右下角 → 关门 */
async function exitWorldFlow() {
  if (flowBusy) return false;
  flowBusy = true;

  try {
    if (!win || win.isDestroyed()) return false;

    await doorWindow.open({ durationMs: DOOR_OPEN_MS, onShown: raisePetWindow });

    const spot = petSpotAtDoor();
    win.setBounds({ x: spot.x, y: spot.y, width: WINDOW_WIDTH, height: WINDOW_HEIGHT });

    // 出场目标：回到进门前的位置；没有记录（例如首启就被拖进世界）才回默认右下角
    const target = preWorldBounds
      ? { x: preWorldBounds.x, y: preWorldBounds.y }
      : defaultPosition();
    // 目标在右就往右走，在左就往左走 —— 淡入时先定好，避免「背着走」
    const facing = facingToWalk(spot, target) || currentFacing();

    // 先把状态机切回 idle（顺便清掉进门时留下的背面姿态），再淡入：
    // 否则会以 back.png 淡入、450ms 后才翻回正面，很扎眼
    sendToRenderer({ type: 'world', action: 'exit' }, { silent: true });
    setWorldMode('desktop');
    // 在门口就把脸转向要走的方向，走出门第一步方向就是对的
    sendToRenderer({ type: 'facing', facing, reason: 'world-exit' }, { silent: true });

    // 先在隐藏状态下让渲染层落到「门口的小号透明态」，再显示窗口：
    // 这样用户看到的第一帧就是缩小透明的，不会闪一下全尺寸
    sendToRenderer({ type: 'door-transition', phase: 'in' }, { silent: true });
    await sleep(DOOR_IN_PREROLL_MS);

    win.showInactive();
    // 先让门待在宠物上面：角色藏在门洞暖光后面，等走出门口再露出来
    holdDoorOnTop();

    // 450ms 放大淡入（多给一帧余量，等渲染层 rAF 真正启动过渡），之后才开始走动
    await sleep(DOOR_TRANSITION_MS + 40);

    const exit = makeDoorExitRaiser(spot.x);
    await walkToSpot(target, WALK_MS, { facing, onProgress: exit.onProgress });
    exit.finish();

    await doorWindow.close({ durationMs: DOOR_CLOSE_MS });

    sendToRenderer(
      {
        type: 'toast',
        title: '情景模式',
        text: '教室场景还没接入，刚才只走了 enterWorld / exitWorld 的桩。',
      },
      { silent: true },
    );

    console.log('[flow] 已退出情景模式');
    return true;
  } catch (error) {
    console.error('[flow] 退出情景模式失败：', error);
    return false;
  } finally {
    flowBusy = false;
  }
}

/* ---------------- 拖动（光标跟随） ---------------- */

function stopDrag() {
  if (dragTimer) {
    clearInterval(dragTimer);
    dragTimer = null;
  }
  if (dragWatchdog) {
    clearTimeout(dragWatchdog);
    dragWatchdog = null;
  }
}

function beginDrag() {
  if (!win || win.isDestroyed()) return;

  stopDrag();
  // 走路和手动拖动不能同时改坐标
  if (walker) walker.cancel();

  const cursor = screen.getCursorScreenPoint();
  const bounds = win.getBounds();
  dragGrabOffset = { x: cursor.x - bounds.x, y: cursor.y - bounds.y };

  dragTimer = setInterval(() => {
    if (!win || win.isDestroyed()) {
      stopDrag();
      return;
    }
    const point = screen.getCursorScreenPoint();
    win.setPosition(
      Math.round(point.x - dragGrabOffset.x),
      Math.round(point.y - dragGrabOffset.y),
    );
  }, DRAG_INTERVAL_MS);

  // 万一 renderer 丢了 pointerup，别让定时器一直跑
  dragWatchdog = setTimeout(() => endDrag(), DRAG_WATCHDOG_MS);
}

function endDrag() {
  if (!dragTimer && !dragWatchdog) return;
  stopDrag();
  clampToDisplay();
  savePosition();
  // 落点决定朝向：左半边脸朝右，右半边脸朝左
  pushFacing();
}

/* ---- 3D 待机拖拽：和 2D 同一套「主进程按光标跟随」，操作的是 420 窗口 ----
 * 与 2D 不同：拖拽**每帧**就按「角色可见框」夹到所在 display 的 workArea
 * （窗口可部分出屏，角色不裁切），松手幂等再夹一次 → 过程跟手不瞬跳、松手不突变。
 * 朝向只在拖拽结束按落点更新（见 updateIdle3dFacing），动作 / 跳跃期间不动。
 */

/** 3D 拖拽统一夹取：左右按「当前朝向的真实身体盒」clamp（量不到才回退固定值），
 *  上下仍用固定 PET3D_TOP / PET3D_BOTTOM。窗口可出屏，角色不出屏。
 *  displayRef 传「当前窗口 bounds」可让循环与松手用同一块 display，避免跨屏边界瞬跳。
 *  facingOverride 供验收 drag-to 传「落点对应的朝向」——落点决定朝向，贴边落点必须
 *  按那个朝向的盒夹，否则切换朝向后身体盒变窄会留下几 px 空白（clamp 只内收不外延）。
 *  指定朝向的盒还没测过时用当前朝向盒近似（两者只差几 px），绝不回退固定 120/300。 */
function clamp3dBoundsToDisplay(bounds, displayRef, facingOverride) {
  const workArea = screen.getDisplayMatching(displayRef || bounds).workArea;
  const facing = facingOverride || idle3dFacing;
  const box = clampBodyBoxes[facing] || currentClampBodyBox();
  const { x, y } = clamp3dToWorkArea(bounds, workArea, box);
  return { x, y, width: bounds.width, height: bounds.height };
}

function stopDrag3d() {
  if (drag3dTimer) {
    clearInterval(drag3dTimer);
    drag3dTimer = null;
  }
  if (drag3dWatchdog) {
    clearTimeout(drag3dWatchdog);
    drag3dWatchdog = null;
  }
}

function beginDrag3d() {
  if (!is3dLayer() || pet3dDragging) return;

  stopDrag3d();
  pet3dDragging = true;
  const cursor = screen.getCursorScreenPoint();
  const bounds = pet3dWindow.getBounds();
  drag3dOffset = { x: cursor.x - bounds.x, y: cursor.y - bounds.y };

  // 拖拽期间窗口要能收到 pointerup，不能被命中结果改成穿透
  pet3dClickThrough = false;
  pet3dWindow.setIgnoreMouseEvents(false);

  drag3dTimer = setInterval(() => {
    if (!pet3dWindow || pet3dWindow.isDestroyed()) {
      endDrag3d();
      return;
    }
    const point = screen.getCursorScreenPoint();
    const cur = pet3dWindow.getBounds();
    const target = {
      x: Math.round(point.x - drag3dOffset.x),
      y: Math.round(point.y - drag3dOffset.y),
      width: cur.width,
      height: cur.height,
    };
    // 每帧按「当前朝向真实身体盒」夹取左右（上下仍按固定值）：窗口能部分出屏，
    // 但角色永远完整留在 workArea 内。
    // 只在位置真的变化时 setPosition，连续跟手、不瞬跳。
    const { x, y } = clamp3dBoundsToDisplay(target, cur);
    if (x !== cur.x || y !== cur.y) pet3dWindow.setPosition(x, y);
  }, DRAG_INTERVAL_MS);
  drag3dWatchdog = setTimeout(endDrag3d, DRAG_WATCHDOG_MS);
}

function endDrag3d() {
  if (!pet3dDragging) return;
  stopDrag3d();
  pet3dDragging = false;
  if (!pet3dWindow || pet3dWindow.isDestroyed()) return;

  // 松手：用与拖拽循环同一套夹取再算一次（幂等，位置不突变），脚底锚点不变
  const cur = pet3dWindow.getBounds();
  const clamped = clamp3dBoundsToDisplay(cur);
  if (clamped.x !== cur.x || clamped.y !== cur.y) pet3dWindow.setBounds(clamped);
  sync2dWindowTo3d();
  savePosition();
  setPet3dInteractive(true);
  // 窗口换了位置：把新的屏幕位置同步给页面，气泡在屏幕顶部附近时会自动翻到头部下方
  pushPet3dViewport();
  const box = currentClampBodyBox();
  console.log('[3d] 拖拽结束 ' + JSON.stringify(clamped) +
    ' charRect=' + JSON.stringify(pet3dRect(clamped)) +
    ' bodyRect=' + JSON.stringify(pet3dBodyRect(clamped, box)) +
    ' bodyLeft=' + (box ? box.left.toFixed(1) : '兜底/' + PET3D_LEFT) +
    ' bodyRight=' + (box ? box.right.toFixed(1) : '兜底/' + PET3D_RIGHT) +
    ' facing=' + idle3dFacing);
  // 拖拽结束才按落点更新朝向（动作 / 跳跃期间 updateIdle3dFacing 内部会跳过）
  updateIdle3dFacing('drag-end');
}

/* ---------------- 托盘 ---------------- */

function trayIcon() {
  const candidates = [
    path.join(__dirname, 'resources', 'tray.ico'),
    path.join(__dirname, 'resources', 'tray.png'),
    path.join(__dirname, 'assets', 'tray.png'),
    path.join(__dirname, '..', 'liukanshan_preview_dark.png'),
  ];

  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    const image = nativeImage.createFromPath(candidate);
    if (!image.isEmpty()) return { image, source: candidate };
  }
  return null;
}

/* ---------------- 开机自动启动 ---------------- */

function autoLaunchFile() {
  return path.join(app.getPath('userData'), 'auto-launch.json');
}

function readAutoLaunchPref() {
  try {
    const raw = JSON.parse(fs.readFileSync(autoLaunchFile(), 'utf8'));
    if (typeof raw.enabled === 'boolean') return raw.enabled;
  } catch (error) {
    /* 首次启动或文件损坏：用默认值 */
  }
  // 默认不自动注册登录项：发给他人的包不能未经同意开机自启。
  // 用户可在右键 / 托盘里手动勾选“开机自动启动”。
  return false;
}

function applyAutoLaunch(enabled, options) {
  const opts = options || {};
  const on = Boolean(enabled);
  autoLaunchEnabled = on;
  autoLaunchReady = true;

  try {
    const settings = { openAtLogin: on, path: process.execPath };
    // 开发模式：electron.exe 需要把项目路径作为参数；打包版直接启动 exe
    if (!app.isPackaged) settings.args = [app.getAppPath()];
    app.setLoginItemSettings(settings);
  } catch (error) {
    console.warn('[auto-launch] 设置失败：', error);
  }

  if (opts.persist !== false) {
    try {
      fs.mkdirSync(path.dirname(autoLaunchFile()), { recursive: true });
      fs.writeFileSync(autoLaunchFile(), JSON.stringify({ enabled: on }, null, 2));
    } catch (error) {
      console.warn('[auto-launch] 保存偏好失败：', error);
    }
  }

  if (tray) refreshTrayMenu();
}

function initAutoLaunch() {
  applyAutoLaunch(readAutoLaunchPref(), { persist: false });
  console.log('[auto-launch] 开机自动启动=' + autoLaunchEnabled);
}

function buildTrayMenu() {
  return Menu.buildFromTemplate([
    { label: '显示看山', click: showWindow },
    { label: '桌宠大小', submenu: scaleSubmenu() },
    ...todoFeature.trayItems(),
    {
      label: '隐藏看山',
      click: () => {
        noteInteraction('hide');
        if (win && !win.isDestroyed()) win.hide();
        if (is3dLayer() && pet3dWindow.isVisible()) {
          pet3dWindow.hide();
          setPet3dInteractive(false);
        }
      },
    },
    {
      // 进入情景模式后宠物窗是隐藏的，右键点不到，只能从托盘出来
      label: '退出情景模式',
      enabled: worldMode === 'world' && !flowBusy,
      click: () => requestWorldSwitch({ kind: 'exit', source: 'tray', userClick: true }),
    },
    { type: 'separator' },
    {
      label: '安静模式',
      type: 'checkbox',
      checked: quietMode,
      click: (item) => applyQuietMode(item.checked, { notifyRenderer: true }),
    },
    {
      label: focusTimer ? '结束专注（番茄钟）' : '陪我专注（番茄钟）…',
      click: () => (focusTimer ? finishFocus('manual') : openFocusDialog()),
    },
    {
      label: '开机自动启动',
      type: 'checkbox',
      checked: autoLaunchEnabled,
      click: (item) => applyAutoLaunch(item.checked),
    },
    { type: 'separator' },
    { label: '退出', click: quitWithDoor },
  ]);
}

function refreshTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(buildTrayMenu());
}

function createTray() {
  const icon = trayIcon();

  if (!icon) {
    console.warn(
      '[tray] 没有可用托盘图标。运行 node scripts/make-tray-png.js 生成 resources/tray.png。',
    );
    return;
  }

  console.log('[tray] 图标来源：' + icon.source);
  tray = new Tray(icon.image.resize({ width: 16, height: 16 }));
  tray.setToolTip('刘看山');
  refreshTrayMenu();

  tray.on('click', toggleWindow);
}

function applyQuietMode(enabled, options) {
  const opts = options || {};
  quietMode = Boolean(enabled);
  refreshTrayMenu();
  // 安静模式不散步，但仍保留原地小动作；切换后立即重排待机计时
  if (CHARACTER3D) scheduleIdle3d();

  if (opts.notifyRenderer && win && !win.isDestroyed()) {
    win.webContents.send('pet:state', { type: 'quiet-mode', enabled: quietMode });
  }
}

/* ---------------- 番茄钟：定时开关安静模式 ---------------- */

function showFocusBubble(text) {
  const value = String(text == null ? '' : text);
  if (!value) return;
  if (is3dLayer() && pet3dWindow && !pet3dWindow.isDestroyed() && pet3dWindow.isVisible()) {
    pet3dWindow.webContents.send('pet3d:command', {
      type: 'todo-bubble',
      text: value,
      durationMs: 4200,
    });
    return;
  }
  sendToRenderer({ type: 'toast', title: '看山', text: value }, { silent: true });
}

function showFocusEndCard(text) {
  const value = String(text == null ? '' : text);
  if (!value) return;
  if (is3dLayer() && pet3dWindow && !pet3dWindow.isDestroyed() && pet3dWindow.isVisible()) {
    pet3dWindow.webContents.send('pet3d:command', {
      type: 'todo-bubble',
      text: value,
      persistent: true,
      kind: 'focus-end',
    });
    return;
  }
  sendToRenderer({ type: 'toast', title: '看山', text: value }, { silent: true });
}

function waitFocusExit(timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      if (focusExitResolve === finish) focusExitResolve = null;
      clearTimeout(timer);
      resolve(Boolean(ok));
    };
    const timer = setTimeout(() => finish(false), Math.max(1200, Number(timeoutMs) || 3500));
    focusExitResolve = finish;
  });
}

async function startFocus(minutes) {
  if (focusTimer || focusEnding) {
    console.log('[focus] 已经在专注中');
    return false;
  }
  const mins = Math.max(1, Math.min(180, Math.round(Number(minutes) || 25)));
  const e2eMs = Number(process.env.LKS_E2E_FOCUS_MS);
  const durationMs = Number.isFinite(e2eMs) && e2eMs > 0 ? e2eMs : mins * 60 * 1000;
  focusEnding = true;
  focusMinutes = mins;
  focusPreviousQuiet = quietMode;
  focusUntil = Date.now() + durationMs;
  focusTimer = setTimeout(() => finishFocus('done'), durationMs);

  // 专注不是安静模式的“少动”：先把当前自发动作和计时全部掐掉
  cancelIdle3dAction();
  stopIdle3dTimers();
  applyQuietMode(true, { notifyRenderer: true });
  if (focusWindow) focusWindow.close();
  refreshTrayMenu();

  try {
    // 先跳起转 360°，落地后再切电脑 GIF 前半段（掏出电脑、坐下）
    await sendJump(JUMP_MS);
    if (!focusTimer) return false;
    if (is3dLayer() && pet3dWindow && !pet3dWindow.isDestroyed()) {
      pet3dWindow.webContents.send('pet3d:command', {
        type: 'focus-work',
        on: true,
        minutes: mins,
        facing: idle3dFacing,
        remainingMs: Math.max(0, focusUntil - Date.now()),
        enterMs: 1400,
        exitMs: 2600,
      });
    }
    showFocusBubble('好，' + mins + ' 分钟专注开始');
    console.log('[focus] start ' + mins + 'min quiet=' + quietMode + ' prevQuiet=' + focusPreviousQuiet);
    return true;
  } finally {
    focusEnding = false;
  }
}

async function finishFocus(reason) {
  if (!focusTimer || focusEnding) return false;
  focusEnding = true;
  clearTimeout(focusTimer);
  focusTimer = null;
  focusUntil = 0;
  const mins = focusMinutes;
  const done = reason === 'done';
  console.log('[focus] finish begin reason=' + reason);

  try {
    if (is3dLayer() && pet3dWindow && !pet3dWindow.isDestroyed() && pet3dWindow.isVisible()) {
      // 先播后半段：灯泡 → 收电脑 → 站起
      const exited = waitFocusExit(4200);
      pet3dWindow.webContents.send('pet3d:command', {
        type: 'focus-work',
        on: false,
        exitMs: 2600,
      });
      await exited;
      // 回程跳只接受 crouch-hold：先把 3D 摆成下蹲底部，再发 return-jump
      pet3dWindow.webContents.send('pet3d:command', { type: 'prepare-crouch' });
      await sleep(80);
      // 再跳起转 360° 回 3D Idle
      await sendJump(RETURN_JUMP_MS, 'return-jump');
      applyQuietMode(focusPreviousQuiet, { notifyRenderer: true });
      showFocusEndCard(mins + '分钟结束喽！');
    } else {
      applyQuietMode(focusPreviousQuiet, { notifyRenderer: true });
      sendToRenderer({ type: 'toast', title: '看山', text: mins + '分钟结束喽！' }, { silent: true });
    }
  } catch (error) {
    console.error('[focus] finish failed：', error);
    applyQuietMode(focusPreviousQuiet, { notifyRenderer: true });
  } finally {
    focusEnding = false;
    refreshTrayMenu();
    if (is3dLayer()) scheduleIdle3d();
    console.log('[focus] finish reason=' + reason + ' quiet=' + quietMode);
  }
  return true;
}

function openFocusDialog() {
  if (focusTimer) {
    finishFocus('manual');
    return;
  }
  if (!focusWindow) focusWindow = new FocusWindow();
  focusWindow.open(25);
}

function quitApp() {
  isQuitting = true;
  if (focusTimer) clearTimeout(focusTimer);
  focusTimer = null;
  stopDrag();
  if (walker) walker.dispose();
  if (doorWindow) doorWindow.destroy();
  app.quit();
}

let quittingWithDoor = false;

/** 右键 / 托盘「退出」：先走完整门口退场，门关好后再退出进程。
 *  不是直接把窗口 hide 掉——那会让刘看山凭空消失。 */
async function quitWithDoor() {
  if (quittingWithDoor || isQuitting) return;
  quittingWithDoor = true;
  try {
    // 正在入场 / 退场 / 2D 动作：等它收尾，别在门口抢流程
    for (let i = 0; i < 50 && (flowBusy || interludeBusy); i += 1) {
      await sleep(200);
    }

    if (CHARACTER3D && pet3dWindow && !pet3dWindow.isDestroyed() && pet3dWindow.isVisible()) {
      const ok = await exit3D('quit');
      if (!ok) console.warn('[quit] 门口退场未完成，直接退出');
      // 给关门动画和三层窗口收尾留一点余量
      await sleep(220);
    }
  } catch (error) {
    console.error('[quit] 退场失败，直接退出：', error);
  } finally {
    quittingWithDoor = false;
    quitApp();
  }
}

/* ---------------- 右键菜单 ---------------- */

/** 关闭当前右键菜单并作废旧令牌：之后任何迟到点击都不再生效 */
function closeActiveContextMenu(reason) {
  if (!activeContextMenu && activeMenuToken === 0) return;
  const menu = activeContextMenu;
  activeContextMenu = null;
  activeMenuToken = 0;
  try {
    if (menu) menu.closePopup();
  } catch (error) {
    /* 已经关掉的菜单再 closePopup 可能抛错，忽略 */
  }
  console.log('[menu] 关闭右键菜单 reason=' + reason);
}

/** 窗口失焦：popup 自身引起的短暂失焦不算「用户点了别处」 */
function onBrowserWindowBlur(reason) {
  if (menuPopupAt && Date.now() - menuPopupAt < MENU_POPUP_GRACE_MS) return;
  closeActiveContextMenu(reason);
}

/** 每个菜单项都过这层守卫：只有「当前开着且令牌有效」的菜单才接受点击 */
function guardedMenuClick(label, token, handler) {
  return (...args) => {
    if (activeMenuToken !== token || !activeContextMenu) {
      console.log('[menu] 忽略已关闭菜单的迟到点击 label=' + label);
      return;
    }
    // 有效点击先置为「已消费」，清掉引用，避免同一次点击被重复投递
    activeContextMenu = null;
    activeMenuToken = 0;
    console.log('[menu] 用户点击 label=' + label);
    handler(...args);
  };
}

function popupContextMenu(browserWindow) {
  closeActiveContextMenu('re-popup');
  const token = ++menuSeq;
  const g = (label, handler) => guardedMenuClick(label, token, handler);

  const menu = Menu.buildFromTemplate([
    {
      label: '动作',
      submenu: [
        { label: '打招呼', click: g('打招呼', () => sendAction('greeting')) },
        { label: '程序猿', click: g('程序猿', () => sendAction('thinking')) },
        { label: '颠球', click: g('颠球', () => sendAction('happy')) },
        { label: '瞌睡', click: g('瞌睡', () => sendAction('sleepy')) },
        { label: '惊吓', click: g('惊吓', () => sendAction('wander')) },
      ],
    },
    { label: '聊天', click: g('聊天', requestChat) },
    { label: '桌宠大小', submenu: scaleSubmenu(g) },
    ...todoFeature.contextItems(g),
    { type: 'separator' },
    {
      label: '进入情景模式',
      enabled: !flowBusy,
      click: g('进入情景模式', () =>
        requestWorldSwitch({
          kind: 'enter',
          source: 'context-menu',
          userClick: true,
          worldId: 'classroom',
        })),
    },
    { type: 'separator' },
    {
      label: '安静模式',
      type: 'checkbox',
      checked: quietMode,
      click: g('安静模式', (item) => applyQuietMode(item.checked, { notifyRenderer: true })),
    },
    {
      label: focusTimer ? '结束专注（番茄钟）' : '陪我专注（番茄钟）…',
      click: g('专注', () => (focusTimer ? finishFocus('manual') : openFocusDialog())),
    },
    {
      label: '开机自动启动',
      type: 'checkbox',
      checked: autoLaunchEnabled,
      click: g('开机自动启动', (item) => applyAutoLaunch(item.checked)),
    },
    { label: '重置位置', click: g('重置位置', resetPosition) },
    { type: 'separator' },
    { label: '退出', click: g('退出', quitWithDoor) },
  ]);

  activeContextMenu = menu;
  activeMenuToken = token;
  menuPopupAt = Date.now();
  console.log('[menu] 弹出右键菜单 token=' + token);
  menu.popup({
    window: browserWindow,
    callback: () => {
      // 菜单被系统关闭（点选 / 点外部 / ESC / 失焦）：统一走清理逻辑，
      // 保证引用与令牌一起作废，不会留下「菜单已关但事件还在」的可点项。
      if (activeMenuToken === token && activeContextMenu === menu) {
        closeActiveContextMenu('dismiss');
      }
    },
  });
}

/**
 * 世界切换的唯一入口（进入 / 退出情景模式）。
 * 3D 模式下桌面待机是 3D，2D 页面常年隐藏、只在临时动作层短暂出现：
 * 隐藏 2D 页面里的定时器 / 自动状态 / 挂起菜单残留 / 程序事件发来的
 * pet:enter-world / pet:exit-world 都不是真实用户点击，一律拒绝并记录。
 * 真实用户点原生菜单项走 guardedMenuClick → userClick:true，不受影响。
 * --no-character3d 下不做来源限制，旧 2D 流程行为不变。
 */
function requestWorldSwitch({ kind, source, userClick, worldId }) {
  const record = {
    action: kind,                  // 'enter' | 'exit'
    source,                        // 'context-menu' | 'tray' | 'ipc:2d-renderer'
    userClick: Boolean(userClick),
    time: new Date().toISOString(),
    character3d: CHARACTER3D,
    is3dIdle: is3dLayer(),
    interludeBusy: Boolean(interludeBusy),
    idle3dBusy: Boolean(idle3dBusy),
    flowBusy: Boolean(flowBusy),
  };

  if (CHARACTER3D && !userClick) {
    record.decision = 'rejected';
    record.reason = 'non-user-click during 3D idle';
    console.log('[world] ' + JSON.stringify(record));
    return false;
  }

  record.decision = 'accepted';
  console.log('[world] ' + JSON.stringify(record));
  const id = typeof worldId === 'string' && worldId ? worldId : 'default';
  if (kind === 'enter') {
    if (CHARACTER3D) exit3D(id);
    else enterWorldFlow(id);
  } else {
    if (CHARACTER3D) startArrival3D();
    else exitWorldFlow();
  }
  return true;
}

/** 点播一次性动作：3D 待机时走「下蹲 200ms → 底停 40ms → 起跳转 360° → 落地硬切 2D GIF
 *  → 2D 下蹲 180ms → 下蹲底部硬切 3D → 3D 起跳转 360° → 落地回 Idle」。
 *  3D 层不可用（加载失败 / 已退场）时才走原来的 2D 直发。 */
function sendAction(name) {
  noteInteraction('action');
  if (CHARACTER3D && pet3dAvailable && layerInFront === '3d') {
    play2dActionWithJump(name)
      .then((ok) => {
        if (ok) return null;
        // 跳跃/2D 层起不来：退回原来的交叉淡入 2D 动作，动作本身不能丢
        return play2dInterlude(name);
      })
      .catch((error) => {
        console.error('[3d] 跳跃流程失败：', error);
        play2dInterlude(name).catch((err) => console.error('[3d] 2D 动作失败：', err));
      });
    return;
  }
  sendToRenderer({ type: 'action', name });
}

/** 背对且聊天没开时，禁止新开聊天（连 open-chat 也不发）。
 *  两个窗口都要问：2D 状态机的 back-turn，以及 3D 窗口自己的 mood。
 *  3D 待机时聊天面板就在 3D 窗口里，只有那条路径能真正「开聊天」；
 *  3D 页面的 mood.openChat() 还有第二层背对拒绝，双保险。 */
async function backTurnBlocksChat() {
  if (win && !win.isDestroyed()) {
    try {
      const mood = await win.webContents.executeJavaScript(
        'window.LKS && window.LKS.app && window.LKS.app.__mood ? ' +
          'window.LKS.app.__mood.getSnapshot() : null',
      );
      if (mood && mood.mood === 'back-turn' && !mood.chatOpen) return true;
    } catch (error) {
      /* 2D 页面没就绪：当作没有背对 */
    }
  }
  if (pet3dWindow && !pet3dWindow.isDestroyed() && is3dLayer()) {
    try {
      const mood3d = await pet3dWindow.webContents.executeJavaScript(
        'window.__pet3dMood ? window.__pet3dMood.snapshot() : null',
      );
      if (mood3d && mood3d.backTurn && !mood3d.chatOpen) return true;
    } catch (error) {
      /* 3D 页面还没就绪 */
    }
  }
  return false;
}

/** 聊天统一入口：右键菜单「聊天」/ pet:open-chat IPC / pet3d:debug chat 都走这里。
 *  3D 待机（layerInFront === '3d'）：只给 pet3dWindow 发 { type: 'open-chat' }，
 *    · 不调 play2dInterlude、不 handoff3dTo2d、不隐藏 3D、不显示 2D；
 *    · 聊天面板就在 3D 窗口里打开，角色全程是 3D，不会冒出第二只；
 *    · 聊天期间戳角色仍走 3D 的 Mood3D（curious / 1·3·5 计数）。
 *  2D 模式：才走原来的 sendToRenderer({ type: 'chat-request' })，正常路径不变。
 *  fromTap=true 表示「点角色」而不是右键菜单，只给 2D 页面按第 1 下计数用。
 *  背对且聊天没开时两个窗口都拒绝（连 open-chat 也不发）。 */
async function requestChat(options) {
  const opts = options || {};
  if (await backTurnBlocksChat()) {
    console.log('[3d] 背对时不能新开聊天（requestChat 被拒绝）');
    return;
  }
  noteInteraction('chat');
  if (CHARACTER3D && pet3dAvailable && layerInFront === '3d') {
    // 和 pet3d:tap 一致：先把窗口屏幕位置同步给 3D 页面，气泡 / 聊天框仍按头部锚点摆位
    pushPet3dViewport();
    sendPet3dCommand({ type: 'open-chat' });
    console.log('[3d] chat -> pet3d:command open-chat（3D 窗口内开面板，不切 2D 层）');
    return;
  }
  sendToRenderer({ type: 'chat-request', fromTap: Boolean(opts.fromTap) });
}

/* ---------------- IPC ---------------- */

/**
 * 给渲染层发消息。
 * silent = true 时不自动显示窗口（情景模式里宠物窗是隐藏的，不能被顺手弹出来）。
 */
function sendToRenderer(payload, options) {
  const opts = options || {};
  if (!win || win.isDestroyed()) return;
  if (!opts.silent) {
    if (!win.isVisible()) win.showInactive();
    raisePetWindow();
  }
  win.webContents.send('pet:state', payload);
}

function registerIpc() {
  ipcMain.on('pet:open-chat', () => {
    // 统一聊天入口：3D 待机由 requestChat() 的 3D 分支发 open-chat（不切 2D），
    // 2D 模式仍由 requestChat() 发原来的 chat-request，正常路径不变。
    requestChat();
  });

  ipcMain.on('focus:start', (_event, minutes) => {
    startFocus(Number(minutes) || 25);
  });
  ipcMain.on('focus:cancel', () => {
    if (focusWindow) focusWindow.close();
  });
  ipcMain.on('pet3d:focus-exit-done', () => {
    if (focusExitResolve) {
      const finish = focusExitResolve;
      focusExitResolve = null;
      finish(true);
    }
  });

  // 门的开场动画、走动、进出情景模式都由主进程编排，这里只接渲染层的请求。
  // 3D 待机时 2D 页面是隐藏的，它发来的世界切换一律视为「非用户点击」：
  // requestWorldSwitch 会拒绝并记录来源，真实用户点原生菜单走的是 guardedMenuClick。
  ipcMain.on('pet:enter-world', (_event, worldId) => {
    requestWorldSwitch({
      kind: 'enter',
      source: 'ipc:2d-renderer',
      userClick: false,
      worldId: typeof worldId === 'string' ? worldId : 'default',
    });
  });

  ipcMain.on('pet:exit-world', () => {
    requestWorldSwitch({ kind: 'exit', source: 'ipc:2d-renderer', userClick: false });
  });

  ipcMain.on('pet:set-quiet', (_event, enabled) => {
    // renderer 是 quiet 状态的发起方，这里只同步托盘勾选，不回推避免回声
    applyQuietMode(Boolean(enabled), { notifyRenderer: false });
  });

  ipcMain.on('pet:drag-begin', () => {
    noteInteraction('2d-drag-begin');
    beginDrag();
  });
  ipcMain.on('pet:drag-end', () => endDrag());

  ipcMain.on('pet:context-menu', (event) => {
    noteInteraction('2d-context-menu');
    const target = BrowserWindow.fromWebContents(event.sender);
    if (target && !target.isDestroyed()) popupContextMenu(target);
  });

  /* ---- 3D 桌面待机的交互（阶段 2） ---- */
  ipcMain.on('pet3d:ui-state', (_event, payload) => {
    if (!is3dLayer()) return;
    const next = {
      typing: Boolean(payload && payload.typing),
      chatOpen: Boolean(payload && payload.chatOpen),
    };
    const wasPaused = pet3dUiState.typing || pet3dUiState.chatOpen;
    pet3dUiState = next;
    const nowPaused = next.typing || next.chatOpen;

    if (nowPaused) {
      // 聊天打开 / 正在输入：立刻掐掉当前自发动作，并停止计时
      if (!wasPaused) {
        idle3dHasPlayed = false;
        cancelIdle3dAction();
        stopIdle3dTimers();
        console.log('[3d] 聊天中，暂停自发待机 typing=' + next.typing + ' chatOpen=' + next.chatOpen);
      }
    } else if (wasPaused) {
      // 聊天关闭：从 15s 重新开始
      idle3dHasPlayed = false;
      scheduleIdle3d();
      console.log('[3d] 聊天关闭，恢复自发待机计时');
    }
  });

  ipcMain.on('pet3d:pointer', (_event, payload) => {
    if (!is3dLayer() || !pet3dWindow.isVisible()) return;
    const hit = Boolean(payload && payload.hit);
    setPet3dClickThrough(!hit, hit ? 'on-character' : 'transparent');
  });

  ipcMain.on('pet3d:drag-begin', () => {
    noteInteraction('drag-begin');
    beginDrag3d();
  });
  ipcMain.on('pet3d:drag-end', () => endDrag3d());

  // 跳跃落地：去程 phase='land' 在落地帧硬切 2D；回程 phase='return-land'
  // 是 3D 从下蹲底部起跳转满 360° 后的落地（回弹 Idle）。两条日志都是验收证据。
  ipcMain.on('pet3d:jump-done', (_event, payload) => {
    if (!jumpWaiter) return;
    jumpWaiter(true);
    if (payload && payload.phase === 'land') {
      console.log(
        '[3d] jump-land crouch=' + payload.crouchMs + 'ms hold=' + payload.holdMs +
          'ms air=' + payload.airMs + 'ms peak=' + payload.peakPx + 'px spin=' +
          payload.spinDeg + ' squash=' + payload.squash,
      );
    } else if (payload && payload.phase === 'return-land') {
      console.log(
        '[3d] return-jump-land air=' + payload.airMs + 'ms peak=' + payload.peakPx +
          'px spin=' + payload.spinDeg + ' squash=' + payload.squash,
      );
    }
  });

  ipcMain.on('pet3d:context-menu', () => {
    // 这条日志同时是「右键菜单能打开」的验收证据
    console.log('[3d] context-menu from 3d idle');
    noteInteraction('context-menu');
    if (pet3dWindow && !pet3dWindow.isDestroyed()) popupContextMenu(pet3dWindow);
  });

  ipcMain.on('pet3d:tap', (_event, payload) => {
    if (!is3dLayer() || !pet3dWindow.isVisible()) return;
    noteInteraction('tap');
    // 气泡 / 聊天要贴到头部并在窗口顶部出屏时翻转：先把窗口的屏幕位置同步给页面
    pushPet3dViewport();
    // 单击轮廓 = 进 3D 情绪（curious：body_happy + 歪头 + 气泡 + 开聊天），
    // 不再只是点一下头。1/3/5 计数、body 切换、气泡、聊天输入都在 3D 窗口里由
    // Mood3D / mood3d-ui 驱动，这里只转发，不切 2D 层 —— 否则第二只角色会出现，
    // 也会破坏 final-check / drag3d-e2e 的窗口层级断言。
    pet3dWindow.webContents.send('pet3d:command', { type: 'tap' });
    console.log('[3d] tap ' + JSON.stringify(payload || {}));
  });

  /* 仅验收进程（LKS_E2E=1）：无人值守环境点不到系统原生菜单，
   * 用同一个处理函数触发动作 / 聊天 / 退场 / 入场，避免为了测试改产品行为。 */
  if (process.env.LKS_E2E === '1') {
    /** 读窗口原生 HWND（十进制字符串），供验收对照 Win32 z-order */
    function hwndOf(winObj) {
      if (!winObj || winObj.isDestroyed()) return null;
      try {
        const buf = winObj.getNativeWindowHandle();
        let v = 0n;
        for (let i = Math.min(buf.length, 8) - 1; i >= 0; i--) v = (v << 8n) | BigInt(buf[i]);
        return v.toString();
      } catch (_) {
        return null;
      }
    }

    ipcMain.on('pet3d:debug', (_event, cmd) => {
      if (!cmd || typeof cmd.type !== 'string') return;
      console.log('[e2e] command ' + JSON.stringify(cmd));
      switch (cmd.type) {
        case 'action':
          sendAction(String(cmd.name || 'happy'));
          break;
        case 'chat':
          requestChat();
          break;
        case 'exit':
          // 验收通道模拟「真实用户点右键菜单」：走统一入口，带 userClick 标记
          requestWorldSwitch({
            kind: 'enter', source: 'e2e-user-sim', userClick: true, worldId: 'classroom',
          });
          break;
        case 'arrival':
          requestWorldSwitch({ kind: 'exit', source: 'e2e-user-sim', userClick: true });
          break;
        case 'reset':
          resetPosition();
          break;
        case 'drag-to':
          // 验收通道：无人值守环境拖不了真实系统光标，直接把 3D 窗口摆到指定落点，
          // 复用与 endDrag3d 相同的「按当前朝向真实身体盒 clamp + 拖拽结束朝向更新」真实逻辑。
          if (is3dLayer() && pet3dWindow && !pet3dWindow.isDestroyed()) {
            // 无人值守环境偶发「幽灵 pointerdown」会启动 beginDrag3d：若放任它继续，
            // drag-to 的朝向更新会被 pet3dDragging 守卫跳过，随后 endDrag3d 又按系统
            // 光标把窗口拉走并改写朝向。验收通道以 drag-to 为准 —— 先停掉残留拖拽，
            // 但不走 endDrag3d 的朝向更新，避免污染滞回状态。
            if (pet3dDragging) {
              stopDrag3d();
              pet3dDragging = false;
              setPet3dInteractive(true);
              console.log('[e2e] drag-to 前清理残留拖拽（无人值守幽灵 pointerdown）');
            }
            const cur = pet3dWindow.getBounds();
            const target = {
              x: Number.isFinite(cmd.x) ? Math.round(cmd.x) : cur.x,
              y: Number.isFinite(cmd.y) ? Math.round(cmd.y) : cur.y,
              width: cur.width,
              height: cur.height,
            };
            const targetWorkArea = screen.getDisplayMatching(cur).workArea;
            // 落点决定朝向：贴边落点要按「落点对应朝向」的真实身体盒夹，
            // 否则切换朝向后身体盒变窄/变宽会在屏幕边缘留下几 px 空白
            // （clamp 只会把越界位置往内收，不会主动往外推到新边界）。
            const targetFacing = facingForBoundsHyst(
              pet3dRect(target), targetWorkArea, idle3dFacing, IDLE3D_HYST_PX);
            const clampBox = clampBodyBoxes[targetFacing] || currentClampBodyBox();
            const clamped = clamp3dBoundsToDisplay(target, cur, targetFacing);
            pet3dWindow.setBounds(clamped);
            sync2dWindowTo3d();
            savePosition();
            updateIdle3dFacing('drag-to');
            pushPet3dViewport();
            console.log('[e2e] drag-to ' + JSON.stringify(clamped) +
              ' charRect=' + JSON.stringify(pet3dRect(clamped)) +
              ' bodyRect=' + JSON.stringify(pet3dBodyRect(clamped, clampBox)) +
              ' bodyLeft=' + (clampBox ? clampBox.left.toFixed(1) : '兜底/' + PET3D_LEFT) +
              ' bodyRight=' + (clampBox ? clampBox.right.toFixed(1) : '兜底/' + PET3D_RIGHT) +
              ' facing=' + idle3dFacing);
          }
          break;
        case 'idle-walk':
          // 仅验收进程可用：强制走一次自发散步，让 idle3d-e2e 不必等 15s 随机抽中走路。
          // quiet 约束在 runIdle3dAction 内统一生效（forceWalk 也不能突破 !quietMode）。
          cancelIdle3dAction();
          runIdle3dAction({ forceWalk: true }).catch((error) =>
            console.error('[e2e] idle-walk 失败：', error),
          );
          break;
        case 'idle-2d':
          cancelIdle3dAction();
          runIdle3dAction({ force2d: true }).catch((error) =>
            console.error('[e2e] idle-2d 失败：', error),
          );
          break;
        case 'idle-now':
          cancelIdle3dAction();
          runIdle3dAction({ forceTurn: true }).catch((error) =>
            console.error('[e2e] idle-now 失败：', error),
          );
          break;
        case 'quiet':
          applyQuietMode(Boolean(cmd.on), { notifyRenderer: true });
          break;
        case 'scale':
          applyUiScale(Number(cmd.value));
          break;
        case 'scale-state':
          console.log('[e2e] scale-state ' + JSON.stringify({
            uiScale, WINDOW_WIDTH, WINDOW_HEIGHT, PET3D_SIZE, FOOT_INSET_3D,
            CHAR_HEIGHT, DISPLAY_2D, FOCUS_GIF, DOOR_BOTTOM_GAP,
            PET3D_LEFT, PET3D_RIGHT,
            pet3d: pet3dWindow && !pet3dWindow.isDestroyed() ? pet3dWindow.getBounds() : null,
            win2d: win && !win.isDestroyed() ? win.getBounds() : null,
            door: doorWindow && doorWindow.win && !doorWindow.win.isDestroyed() ? doorWindow.win.getBounds() : null,
            scene: doorSceneWindow && doorSceneWindow.win && !doorSceneWindow.win.isDestroyed() ? doorSceneWindow.win.getBounds() : null,
            charFlowSize: charFlow ? charFlow.size : null,
          }));
          break;
        case 'focus':
          if (cmd.action === 'end') finishFocus('manual');
          else startFocus(Number(cmd.minutes) || 25);
          break;
        case 'state': {
          const b = pet3dWindow && !pet3dWindow.isDestroyed() ? pet3dWindow.getBounds() : null;
          const wa = b ? screen.getDisplayMatching(b).workArea : null;
          console.log(
            '[e2e] state ' +
              JSON.stringify({
                layerInFront,
                clickThrough: pet3dClickThrough,
                dragging: pet3dDragging,
                visible: Boolean(pet3dWindow && !pet3dWindow.isDestroyed() && pet3dWindow.isVisible()),
                // 验收只读：3D 聊天绝不能把 2D 临时层显示出来，也不能启动 interlude
                win2dVisible: Boolean(win && !win.isDestroyed() && win.isVisible()),
                interludeBusy: Boolean(interludeBusy),
                // 验收只读：退场门窗口的可见性（门先出现、最后隐藏）
                doorVisible: Boolean(
                  doorWindow && doorWindow.win && !doorWindow.win.isDestroyed() &&
                  doorWindow.win.isVisible(),
                ),
                // 验收只读：门后场景窗口的可见性（退场开始出现、门完全关闭后才隐藏）
                doorSceneVisible: Boolean(
                  doorSceneWindow && doorSceneWindow.win && !doorSceneWindow.win.isDestroyed() &&
                  doorSceneWindow.win.isVisible(),
                ),
                // 验收只读：唯一控制器的当前动态层相对层级（pet-above / door-above）
                doorStackMode: doorStack ? doorStack.getMode() : null,
                doorStackVisible: Boolean(doorStack && doorStack.isVisible()),
                // 验收只读：三层窗口的原生 HWND（十进制），供 Win32 z-order 对照
                hwnds: {
                  pet: hwndOf(pet3dWindow),
                  door: hwndOf(doorWindow && doorWindow.win),
                  scene: hwndOf(doorSceneWindow && doorSceneWindow.win),
                },
                bounds: b,
                workArea: wa,
                charRect: b ? pet3dRect(b) : null,
                clampBodyBox: currentClampBodyBox(),
                clampSource: currentClampBodyBox() ? 'body' : 'fixed',
                clampBounds: wa ? clamp3dXBounds(wa, currentClampBodyBox()) : null,
                bodyRect: b ? pet3dBodyRect(b, currentClampBodyBox()) : null,
                idleFacing: idle3dFacing,
                idleYawDeg: idle3dFacing === 'right'
                  ? IDLE3D_FACE_RIGHT_DEG : IDLE3D_FACE_LEFT_DEG,
                quietMode,
                focus: Boolean(focusTimer),
                focusUntil: focusUntil ? new Date(focusUntil).toISOString() : null,
              }),
          );
          break;
        }
        case 'menu':
          if (pet3dWindow && !pet3dWindow.isDestroyed()) popupContextMenu(pet3dWindow);
          break;
        default:
          break;
      }
    });
  }
}

/* ---------------- 生命周期 ---------------- */

const gotLock = app.requestSingleInstanceLock();

// 主进程兜底：无人值守长时间跑时，任何未捕获异常写进 crash.log，避免只弹一个
// “A JavaScript error occurred…” 对话框而拿不到堆栈。
function logMainCrash(kind, error) {
  try {
    const file = path.join(app.getPath('userData'), 'crash.log');
    const text =
      '[' + new Date().toISOString() + '] ' + kind + '\n' +
      (error && error.stack ? error.stack : String(error)) + '\n\n';
    fs.appendFileSync(file, text);
  } catch (writeError) {
    /* 日志写不进去也不能再抛 */
  }
  console.error('[main-crash] ' + kind, error);
}
process.on('uncaughtException', (error) => logMainCrash('uncaughtException', error));
process.on('unhandledRejection', (reason) => logMainCrash('unhandledRejection', reason));

if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showWindow();
  });

  app.whenReady().then(() => {
    uiScale = readUiScale();
    applyScaleConstants();
    logScaleState('startup');
    app.setAppUserModelId('com.liukanshan.pet');
    app.setName('刘看山');
    initAutoLaunch();
    Menu.setApplicationMenu(null);

    // 待办 + 提醒：唯一接线点。IPC / 调度 / 面板窗口 / 气泡都在 todo-feature 内部，
    // 这里只把窗口 getter 交给它，不改 idle / 开机自启的任何一行。
    todoFeature.init({
      userDataPath: app.getPath('userData'),
      getWindows: () => ({ pet3d: pet3dWindow, win2d: win, is3d: is3dLayer() }),
      sendToRenderer,
      onFocus: (minutes) => startFocus(minutes),
    });

    // 全局兜底：任意窗口失焦都关掉挂起的原生菜单（窗口级 blur 之外再保一层）
    app.on('browser-window-blur', () => onBrowserWindowBlur('app-blur'));

    registerIpc();

    walker = new WalkController({ getWindow: () => win });
    doorWindow = new DoorWindow({ size: PET3D_SIZE, bottomGap: DOOR_BOTTOM_GAP, scale: uiScale });
    // 门后场景窗口：启动时就创建并预加载页面（隐藏窗口），退场/入场开门时
    // 垫到角色窗口下面，不产生首次加载延迟
    doorSceneWindow = new DoorSceneWindow({ size: PET3D_SIZE, bottomGap: DOOR_BOTTOM_GAP, scale: uiScale });
    doorSceneWindow.ensure().catch((error) => {
      console.error('[door-scene] 预加载失败：', error);
    });

    createWindow();
    createTray();

    app.on('activate', () => showWindow());
  });
}

app.on('before-quit', () => {
  isQuitting = true;
  stopDrag();
  if (walker) walker.dispose();
});

app.on('window-all-closed', () => {
  // 托盘应用：窗口关了也不退出
});

app.on('will-quit', () => {
  stopDrag();
  if (walker) walker.dispose();
  if (doorWindow) doorWindow.destroy();
  if (focusWindow) focusWindow.destroy();
  if (doorSceneWindow) doorSceneWindow.destroy();
  doorStack = null;
  if (pet3dWindow && !pet3dWindow.isDestroyed()) pet3dWindow.destroy();
  if (tray) {
    tray.destroy();
    tray = null;
  }
});
