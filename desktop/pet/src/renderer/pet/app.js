/* app.js —— 装配层
 * 把 manifest / 舞台 / 状态机 / 控制器 / 气泡 / 门 / 发呆导演 串起来，并桥接 preload 的 window.pet。
 * 这里不做「对话 / 记忆 / 场景」逻辑，聊天只有 stub。
 */
(function (global) {
  'use strict';

  const LKS = (global.LKS = global.LKS || {});
  const bridge = global.pet || {};

  const MANIFEST_URL = './assets/pet/manifest.json';
  const QUIET_KEY = 'pet.quietMode';

  let manifest = null;
  let stage = null;
  let eyeOverlay = null;
  let bubble = null;
  let stateMachine = null;
  let moodController = null;
  let pointerController = null;
  let idleDirector = null;
  let idleTurn = null;
  let landingRecoverTimer = null;

  let quiet = false;
  let dragging = false;
  let chatFallbackTimer = 0;
  let walkTimer = 0;
  let walking = false;
  // 走完这一趟要落到哪个姿态（'back' = 背对镜头准备进门）。
  // 由主进程随 walk 消息下发，避免「走完先闪一帧 idle 再变背面」。
  let walkEndPose = null;
  // 窗外位置决定的朝向：非 idle 时先记下来，回到 idle 再落上去，避免打断动作
  let pendingFacing = null;
  // 朝向锁（3D 模式到达右下角后 = 'left'）：待机期间不允许被位置/自发转身改掉。
  // 默认 null，2D 模式永远保持 null，旧流程行为不变。
  let facingLock = null;
  let worldMode = false;

  /* ---------------- 启动 ---------------- */

  function boot() {
    const root = document.getElementById('app');
    const hint = document.getElementById('boot-hint');

    if (!root) {
      console.error('[pet] 缺少 #app 容器');
      return;
    }

    LKS.manifestLoader
      .load(MANIFEST_URL)
      .then((loaded) => start(root, hint, loaded))
      .catch((error) => {
        console.error('[pet] 启动失败：', error);
        if (hint) {
          hint.hidden = false;
          hint.classList.add('is-error');
          hint.innerHTML = '';
          const title = document.createElement('div');
          title.textContent = '素材清单加载失败，看山暂时起不来';
          const detail = document.createElement('div');
          detail.style.marginTop = '6px';
          detail.textContent = String(error && error.message ? error.message : error);
          hint.append(title, detail);
        }
      });
  }

  function start(root, hint, loaded) {
    manifest = loaded;

    if (hint) hint.hidden = true;

    stage = new LKS.PetStage(root, manifest);
    eyeOverlay = new LKS.EyeOverlay(stage.eyeHolder, manifest.canvas);
    bubble = new LKS.Bubble(root);
    // 门在独立的 DoorWindow 里，这个页面不再画门

    stateMachine = new LKS.PetStateMachine({
      stage,
      manifest,
      eyeOverlay,
      onStateChange: handleStateChange,
      onActivity: handleActivity,
    });

    moodController = new LKS.MoodController({
      sm: stateMachine,
      // 好奇：同一块面板同时显示「干啥呀？」和聊天输入框
      onCurious: (out) => openChatPanel({ text: out.line }),
      // 不耐烦：随机气泡，但聊天面板保持打开（不锁点击、不丢「聊天已开」状态）
      onImpatient: (out) => openChatPanel({ text: out.line }),
      // 背对：聊天已开就只换文案；没开则什么都不弹（背对时不能新开聊天）
      onBackTurn: (out) => {
        if (moodController.chatOpen) openChatPanel({ text: out.line });
        else if (bubble && bubble.isOpen) bubble.hide();
      },
      onForgive: (out) => console.info('[pet] 已原谅：' + out.line),
      onRejected: (reason) => console.info('[pet] 交互被拒绝：' + reason),
    });

    pointerController = new LKS.PointerController({
      target: stage.bodyEl,
      stage,
      bridge,
      threshold: 5,
      // 背对时连 pointerdown 都不接：单击 / 双击 / 拖拽一律无效，也不触发 beginDrag
      canInteract: () => moodController.canInteract(),
      onTap: () => {
        if (quiet) {
          // 安静模式：不产生情绪，只响应「用户主动点我」→ 开聊天（背对且没开时拒绝）
          if (!moodController.isBackTurn()) openChatPanel({ text: '我在，想说什么？' });
          return;
        }
        moodController.tap();
      },
      onDragStart: () => {
        dragging = true;
        stateMachine.dispatch({ type: 'dragStart' });
      },
      onDragEnd: () => {
        dragging = false;
        stateMachine.dispatch({ type: 'dragEnd' });
        if (idleDirector) idleDirector.bump();
        if (idleTurn) idleTurn.bump();
        // 拖动时按方向临时变过朝向：松手直接拉回锁定侧，别先落一次落点朝向再翻（会闪）
        if (facingLock) {
          pendingFacing = null;
          applyFacing(facingLock);
        } else {
          flushPendingFacing();
        }
      },
    }).bind();

    idleDirector = new LKS.IdleDirector({
      sm: stateMachine,
      bubble,
      isQuiet: () => quiet,
      isBusy: () => dragging,
      onAction: (name, ms) => console.log('[pet] 自发动作：' + name + '（' + ms + 'ms）'),
    });

    // 待机偶尔自己转个身：只换朝向，不碰状态机
    idleTurn = new LKS.IdleTurn({
      sm: stateMachine,
      stage,
      bubble,
      isBusy: () => dragging || walking,
      isWorld: () => worldMode,
    });

    bindActivity();
    bindContextMenu();
    bindBridge();
    restoreQuietMode();
    // 入场：门和走动由主进程编排，这里只等 walk 消息
    idleDirector.start();
    idleTurn.start();
  }

  /* ---------------- 交互监控（喂给发呆计时） ---------------- */

  function bindActivity() {
    document.addEventListener(
      'pointerdown',
      () => {
        // 点击/拖拽属于主动交互：顺手把正在播的发呆动作收掉
        if (idleDirector) idleDirector.notifyInteraction();
        // 自发转身也重新排队，别在用户刚碰过之后马上拧一下
        if (idleTurn) idleTurn.bump();
      },
      true,
    );

    // 鼠标在窗口里晃也算「有人在」，但只重置计时，不打断动作
    let lastMoveAt = 0;
    document.addEventListener(
      'pointermove',
      () => {
        if (!idleDirector) return;
        const now = Date.now();
        if (now - lastMoveAt < 250) return;
        lastMoveAt = now;
        idleDirector.bump();
      },
      { passive: true },
    );

    document.addEventListener(
      'contextmenu',
      () => {
        if (idleDirector) idleDirector.bump();
      },
      true,
    );
  }

  /* ---------------- 状态 → 上层 ---------------- */

  function handleStateChange(state, def, meta) {
    // 回到 idle 时，把动作期间压着的朝向补上
    if (state === 'idle') flushPendingFacing();

    document.dispatchEvent(
      new CustomEvent('pet:state', {
        detail: {
          state,
          asset: def && def.assetName,
          loop: def ? def.loop : false,
          coolingDown: Boolean(meta && meta.coolingDown),
          quiet: Boolean(meta && meta.quiet),
        },
      }),
    );

    /* 气泡 / 聊天面板统一由 MoodController 的回调驱动（好奇、不耐烦、背对），
     * 这里只在「转回正面」时收尾：隐藏输入框、清聊天状态、弹「原谅你啦~」。
     * 输入「对不起」和 8 秒自动回转都走这一条，行为一致。
     * 注意：annoyed / dodge / cold 期间绝对不能 hide 气泡 —— 那会把聊天面板
     * 一起收掉，用户就没法继续点宠物累计 3 下 / 5 下了。 */
    if (state === 'forgive') showForgiveBubble();
  }

  function handleActivity(event, info) {
    document.dispatchEvent(
      new CustomEvent('pet:activity', {
        detail: { event, state: info.state, at: info.at },
      }),
    );
    console.log('[pet] activity: ' + event + '（state=' + info.state + '）');
  }

  /* ---------------- 气泡 / 聊天面板 ---------------- */

  /**
   * 聊天面板：一块气泡同时显示文案 + 输入框。不设 autoHideMs，
   * 面板一直留在角色头顶（不覆盖角色像素），用户继续点宠物仍会走
   * PointerController 累计 3 下 / 5 下 —— 聊天打开不锁宠物点击。
   * 背对且聊天没开时直接拒绝（背对时不能新开聊天）。
   */
  function openChatPanel(options) {
    const opts = options || {};
    if (!bubble || quiet) return false;
    if (moodController.isBackTurn() && !moodController.chatOpen) {
      console.info('[pet] 背对时不能新开聊天');
      return false;
    }
    moodController.openChat();

    if (idleDirector) idleDirector.notifyInteraction();

    bubble.show({
      title: '看山',
      text: opts.text || '我在，想说什么？',
      actions: [
        {
          label: '关闭',
          kind: 'ghost',
          onClick: () => {
            bubble.hide();
            moodController.closeChat();
          },
        },
      ],
      // 唯一退出背对的交互：聊天已开 + 输入包含「对不起」。
      // 旧的「对不起」按钮已移除，按钮不再能直接触发 forgive。
      input: {
        placeholder: '说点什么…（背对时说「对不起」可以和好）',
        onSubmit: (text) => {
          bridge.chatSubmit?.(text);
          const result = moodController.submitChat(text);
          if (!result.forgiven && moodController.isBackTurn()) {
            console.info('[pet] 聊天输入未触发和好（需要包含「对不起」）');
          }
        },
        onTyping: (on) => moodController.setTyping(on),
      },
    });
    return true;
  }

  /** 转回正面：隐藏输入框 / 生气图标，清空计数，弹「原谅你啦~」 */
  function showForgiveBubble() {
    moodController.closeChat();
    if (!bubble || quiet) return;
    bubble.show({
      title: '看山',
      text: '原谅你啦~',
      actions: [{ label: '好', kind: 'ghost' }],
      autoHideMs: 2600,
    });
  }

  /* ---------------- 聊天（stub 入口） ---------------- */

  function requestChat() {
    if (typeof bridge.openChat === 'function') {
      bridge.openChat();
      // 主进程回包正常的话会被清掉；没回包也不至于点了没反应
      if (chatFallbackTimer) window.clearTimeout(chatFallbackTimer);
      chatFallbackTimer = window.setTimeout(() => {
        chatFallbackTimer = 0;
        showChatStub();
      }, 500);
      return;
    }
    showChatStub();
  }

  function showChatStub() {
    if (chatFallbackTimer) {
      window.clearTimeout(chatFallbackTimer);
      chatFallbackTimer = 0;
    }
    openChatPanel({ text: '我在，想说什么？' });
  }

  /* ---------------- 安静模式 ---------------- */

  function restoreQuietMode() {
    let stored = false;
    try {
      stored = global.localStorage.getItem(QUIET_KEY) === '1';
    } catch (error) {
      stored = false;
    }
    applyQuiet(stored, { silent: true, notifyMain: true });
  }

  function applyQuiet(enabled, options) {
    const opts = options || {};
    quiet = Boolean(enabled);

    try {
      global.localStorage.setItem(QUIET_KEY, quiet ? '1' : '0');
    } catch (error) {
      /* 无痕模式之类，忽略 */
    }

    if (stateMachine) stateMachine.dispatch({ type: 'setQuiet', enabled: quiet });

    if (opts.notifyMain !== false && typeof bridge.setQuietMode === 'function') {
      bridge.setQuietMode(quiet);
    }

    if (idleDirector) idleDirector.bump();

    if (!opts.silent && bubble && !quiet) {
      bubble.show({
        title: '看山',
        text: '安静模式已关闭，看山又开始冒头了。',
        actions: [{ label: '好', kind: 'ghost' }],
        autoHideMs: 2400,
      });
    } else if (!opts.silent && bubble && quiet) {
      bubble.show({
        title: '看山',
        text: '安静模式已开启：不会再主动打扰你，点我还能说话。',
        actions: [{ label: '好', kind: 'ghost' }],
        autoHideMs: 2600,
      });
    }
  }

  /* ---------------- 朝向（位置 ↔ 素材） ---------------- */

  /**
   * 主进程按「窗口在主屏哪半边」下发朝向。
   * 只在 idle 时立刻落上去；正在播动作/生气/发呆时先记下来，
   * 等回到 idle 再补 —— 免得动作播到一半被镜像。
   * @param {'left'|'right'} facing
   */
  function applyFacing(facing) {
    if (facing !== 'left' && facing !== 'right') return;
    if (!stage) return;

    // 朝向锁（只在 3D 模式存在）：
    //   - 非拖拽时只认锁定侧，位置算出来的朝向一律丢掉
    //   - 拖拽时允许按方向临时变（用户意图优先），松手由 onDragEnd 拉回锁定侧
    if (facingLock) {
      if (facing !== facingLock && !dragging) return;
      if (typeof stage.isTurning === 'function' && stage.isTurning()) {
        pendingFacing = facing;
        return;
      }
      pendingFacing = null;
      stage.setFacing(facing, { fadeMs: 200 });
      return;
    }

    if (!stateMachine || !stateMachine.isIdle() || dragging) {
      pendingFacing = facing;
      return;
    }

    // 翻转过程中换图会露馅：先记下来，转完再补
    if (typeof stage.isTurning === 'function' && stage.isTurning()) {
      pendingFacing = facing;
      return;
    }

    pendingFacing = null;
    stage.setFacing(facing, { fadeMs: 200 });
  }

  function flushPendingFacing() {
    if (!pendingFacing) return;
    // 正在翻转：等转完再落，别在侧面换图
    if (stage && typeof stage.isTurning === 'function' && stage.isTurning()) return;

    const facing = pendingFacing;
    pendingFacing = null;
    if (stage) stage.setFacing(facing, { fadeMs: 200 });
  }

  /**
   * 朝向锁：3D 模式交棒到 2D 待机时由主进程打开（left），退场时关闭。
   * 锁上时：
   *   - IdleTurn 停摆，不再自发转身
   *   - 位置算出来的朝向一律被忽略
   *   - 拖拽期间照常按方向临时变（那是用户意图），松手后回到锁定朝向
   */
  function setFacingLock(on, facing) {
    const next = on ? (facing === 'right' ? 'right' : 'left') : null;
    if (facingLock === next) return;

    facingLock = next;
    if (idleTurn && typeof idleTurn.setLocked === 'function') {
      idleTurn.setLocked(Boolean(next));
    }
    if (next) applyFacing(next);
    else flushPendingFacing();
  }

  function getFacingLock() {
    return facingLock;
  }

  /* ---------------- 进出门的过渡 ---------------- */

  /**
   * phase = 'out'：450ms 内缩到 0.55 并淡出，主进程等过渡结束后才隐藏窗口
   * phase = 'in' ：先把宠物摆成「门口的小号透明态」，下一帧再放大淡入
   */
  function playDoorTransition(phase) {
    if (!stage || !stage.slotEl) return;
    const slot = stage.slotEl;

    // reset：托盘手动把窗口叫回来时用，清掉进门留下的缩小态，避免「显示了却看不见」
    if (phase === 'reset') {
      resetDoorTransition();
      return;
    }

    // back：到门口转身背对镜头（back.png，不带任何情绪图标）
    if (phase === 'back') {
      startDoorPose('back');
      return;
    }

    slot.classList.remove('is-door-out', 'is-door-in');

    if (phase === 'in') {
      slot.classList.add('is-door-in');
      // 强制回流：起始态要先落到样式上，否则下面移除类时没有过渡起点
      void slot.offsetWidth;
      // 窗口此时可能还是隐藏的，rAF 会在显示后触发，正好从缩小态开始放大
      window.requestAnimationFrame(() => slot.classList.remove('is-door-in'));
      return;
    }

    // 同样先回流，避免「加类」和「起始帧」被合并掉
    void slot.offsetWidth;
    slot.classList.add('is-door-out');
  }

  function resetDoorTransition() {
    if (!stage || !stage.slotEl) return;
    stage.slotEl.classList.remove('is-door-out', 'is-door-in');
  }

  /* ---------------- 走路 / 世界 ---------------- */

  /**
   * 主进程在缓动移动窗口，这里让看山「走」起来。
   * 有 walk_right.gif / walk_left.gif，按走向取对应那套；
   * 没有 walk 素材时 manifest 会降级到 wander / idle。
   */
  function startWalkAnimation(facing) {
    if (!stateMachine) return;

    // 先把朝向落到舞台上，再进 walk 状态，第一帧就是正确方向
    if ((facing === 'left' || facing === 'right') && stage) stage.setFacing(facing);

    if (walking) return;
    walking = true;

    resetDoorTransition();
    if (idleDirector) idleDirector.stop();
    if (idleTurn) idleTurn.stop();
    if (bubble && bubble.isOpen) bubble.hide();

    stateMachine.dispatch({ type: 'interrupt' });
    stateMachine.dispatch({ type: 'action', name: 'walk' });

    // walk.gif 自己循环；这里只是兜底，被别的动作顶掉时补回走路
    if (walkTimer) window.clearInterval(walkTimer);
    walkTimer = window.setInterval(() => {
      if (!stateMachine || !walking) return;
      if (stateMachine.getState() !== 'walk') {
        stateMachine.dispatch({ type: 'action', name: 'walk' });
      }
    }, 800);
  }

  function stopWalkAnimation() {
    if (walkTimer) {
      window.clearInterval(walkTimer);
      walkTimer = 0;
    }
    if (!walking) return;
    walking = false;

    const endPose = walkEndPose;
    walkEndPose = null;

    if (stateMachine) {
      stateMachine.dispatch({ type: 'interrupt' });
      // 走路结束回 idle；进情景模式期间状态机是锁着的，保持原状
      if (!stateMachine.getSnapshot().locked) {
        // 进门流程要求「到门口直接转背面」：用 90° 翻转过去，中间不要闪一帧正面
        if (endPose) startDoorPose(endPose);
        else stateMachine.dispatch({ type: 'action', name: 'idle' });
      }
    }

    if (idleDirector) idleDirector.start();
    if (idleTurn) idleTurn.start();
  }

  /**
   * 到门口转身背对：用翻转（0→90° 换图→转回）换成背面，
   * 时长 360ms，主进程随后等 380ms 才开始进门过渡。
   */
  function startDoorPose(pose) {
    if (!stage || !manifest) return;
    if (pose !== 'back') return;

    if (typeof stage.turnToPose === 'function') {
      stage
        .turnToPose(pose, { duration: 360 })
        .catch((error) => console.error('[pet] 转身到背面失败：', error));
      return;
    }

    applyDoorPose(pose);
  }

  /**
   * 进门用的一次性姿态（目前只有 'back'）：
   * 渲染 manifest 里的 enterDoor（back.png），绕开状态机 ——
   * 不能用 cold，cold 会带生气图标。没有翻转能力时的兜底路径。
   */
  function applyDoorPose(pose) {
    if (!stage || !manifest) return;
    if (pose !== 'back') return;
    stage.render(manifest.get('enterDoor'));
  }

  function showToast(title, text) {
    if (!bubble || !text) return;
    bubble.show({
      title: title || '看山',
      text,
      actions: [{ label: '知道了', kind: 'ghost' }],
      autoHideMs: 4200,
    });
  }

  async function handleWorld(action, worldId) {
    if (!stateMachine) return;

    if (action === 'enter') {
      worldMode = true;
      if (idleTurn) idleTurn.stop();
      // 门和窗口都由主进程处理，这里只把状态机锁进「世界里」
      stateMachine.dispatch({ type: 'enterWorld', worldId });
      return;
    }

    worldMode = false;
    stateMachine.dispatch({ type: 'exitWorld' });
    stateMachine.unlock();
    // 先把进门时留下的「背面姿态」收掉，否则角色会以背面对着镜头淡入。
    // 出门朝哪边走由主进程随流程下发（facing 消息），这里不再写死 'right'。
    stateMachine.dispatch({ type: 'action', name: 'idle' });
    flushPendingFacing();
    if (idleTurn) idleTurn.start();
  }

  /* ---------------- 桥接主进程 ---------------- */

  function bindBridge() {
    if (typeof bridge.onState !== 'function') {
      console.info('[pet] 未检测到 window.pet.onState，主进程消息不会送达');
      return;
    }

    bridge.onState((payload) => {
      if (!payload || typeof payload.type !== 'string') return;

      switch (payload.type) {
        case 'quiet-mode':
          applyQuiet(Boolean(payload.enabled), { silent: false, notifyMain: false });
          break;
        case 'chat-request':
          // 3D 待机单击：按「正对第 1 下」进入好奇 + 同时打开聊天。
          // 右键菜单 / 托盘发起的聊天只开面板，不占用点击计数。
          if (payload.fromTap && moodController && !moodController.isBackTurn()) {
            moodController.tap();
          } else {
            showChatStub();
          }
          break;
        case 'action':
          playMenuAction(payload.name, { instant: payload.instant === true });
          break;
        case 'walk':
          if (payload.running) {
            walkEndPose = payload.endPose || null;
            startWalkAnimation(payload.facing);
          } else {
            stopWalkAnimation();
          }
          break;
        case 'door-transition':
          playDoorTransition(payload.phase);
          break;
        case 'facing':
          applyFacing(payload.facing);
          break;
        case 'facing-lock':
          setFacingLock(Boolean(payload.on), payload.facing);
          break;
        case 'toast':
          showToast(payload.title, payload.text);
          break;
        case 'world':
          handleWorld(payload.action, payload.worldId);
          break;
        default:
          break;
      }
    });
  }

  /** 右键「动作」子菜单过来的点播，不影响戳戳计数 */
  function playMenuAction(name, options) {
    if (!stateMachine || !name) return;
    if (idleDirector) idleDirector.bump();

    const ok = stateMachine.dispatch({
      type: 'action',
      name,
      instant: Boolean(options && options.instant),
    });
    if (!ok) {
      console.info('[pet] 动作 ' + name + ' 被当前状态(' + stateMachine.getState() + ')拒绝');
    }
  }

  function bindContextMenu() {
    document.addEventListener('contextmenu', (event) => {
      event.preventDefault();

      // 角色透明区域右键不弹菜单；气泡这类 UI 面板不在角色像素上，照常弹
      const target = event.target;
      const insideUi = Boolean(target && typeof target.closest === 'function' && target.closest('.bubble'));
      if (!insideUi && stage && typeof stage.hitTest === 'function') {
        if (!stage.hitTest(event.clientX, event.clientY)) return;
      }

      if (typeof bridge.openContextMenu === 'function') {
        bridge.openContextMenu();
      }
    });
  }

  /* ---------------- 就绪 ---------------- */

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }

  LKS.app = {
    /** 仅验收通道：直接驱动 / 读取「好奇 / 不耐烦 / 背对」交互规则 */
    __mood: {
      tap: () => (moodController ? moodController.tap() : null),
      submitChat: (text) => (moodController ? moodController.submitChat(text) : null),
      openChat: () => (moodController ? moodController.openChat() : null),
      closeChat: () => (moodController ? moodController.closeChat() : null),
      setTyping: (on) => (moodController ? moodController.setTyping(on) : null),
      getSnapshot: () => (moodController ? moodController.getSnapshot() : null),
      getBubble: () => (bubble ? {
        isOpen: bubble.isOpen,
        isChatOpen: bubble.isChatOpen,
        text: bubble.textEl ? bubble.textEl.textContent : '',
      } : null),
      getVisual: () => {
        const body = stage && stage.bodyEl;
        const badge = stage && stage.angerBadge;
        const arms = stage && stage.armsCrossedEl;
        return {
          state: body ? body.dataset.state : null,
          transform: body ? global.getComputedStyle(body).transform : null,
          badgeOn: badge ? badge.classList.contains('is-on') : null,
          armsOn: arms ? arms.classList.contains('is-on') : null,
        };
      },
      reset: () => {
        if (moodController) moodController.closeChat();
        if (bubble) bubble.hide();
        if (stateMachine) stateMachine.goIdle({ instant: true });
        return moodController ? moodController.getSnapshot() : null;
      },
    },
    getSnapshot: () => (stateMachine ? stateMachine.getSnapshot() : null),
    getIdleSnapshot: () => (idleDirector ? idleDirector.getSnapshot() : null),
    getIdleTurnSnapshot: () => (idleTurn ? idleTurn.getSnapshot() : null),
    getStage: () => stage,
    setFacing: (facing) => applyFacing(facing),
    getFacingLock,
    setFacingLock,
    openChat: showChatStub,
    setQuiet: (enabled) => applyQuiet(enabled, { notifyMain: true }),
    playAction: (name) => playMenuAction(name),
    /** 交棒前用：立刻回到 idle（不排动作、不动计时），随后由主进程摆朝向 */
    forceIdle: () => {
      if (!stateMachine) return null;
      stateMachine.goIdle({ instant: true });
      return stateMachine.getSnapshot();
    },
    /**
     * 3D 跳跃落地后硬切进 2D 前的预置：idle + 指定朝向，一律不淡入。
     * facing 必须跟角色当前朝向一致（左下角=朝右 / 右下角=朝左），
     * 否则拖到左半边后右键动作会朝左播 —— 这就是以前的写死 'left'。
     * 用默认的 200/300ms 交叉淡入会留下「上一个朝向的自己」的半透明残影，所以 fadeMs=0。
     */
    prepareIdleSide: (facing) => {
      if (!stateMachine || !stage) return null;
      const side = facing === 'right' ? 'right' : 'left';
      stateMachine.goIdle({ instant: true });
      stage.setFacing(side, { fadeMs: 0 });
      return { state: stateMachine.getState(), facing: stage.getFacing() };
    },
    /** 老名字保留：等价于 prepareIdleSide('left') */
    prepareIdleLeft: () => LKS.app.prepareIdleSide('left'),
    /**
     * 落地 / 下蹲姿态：只给 .pet-slot 临时加 scaleY(0.95)（原点在脚底），
     * 切点那一帧就是半蹲，随后 120ms 回弹。不改素材、不改 measureIdleBody
     * 的站位（量的时候必须是站直帧）、不改窗口 bounds 与脚底锚点、不淡入。
     * 主进程在「量完 2D 身体盒、摆好窗口」之后才调它，所以对位算法零改动。
     */
    setLandingPose: (on, immediate) => {
      const slot = stage && stage.slotEl;
      if (!slot) return false;
      if (landingRecoverTimer) {
        clearTimeout(landingRecoverTimer);
        landingRecoverTimer = null;
      }
      if (on) {
        slot.classList.remove('is-landing-out');
        slot.classList.add('is-landing');
      } else if (immediate) {
        // 动作结束时 2D 窗口已经 hide：隐藏窗口里 CSS transition 不会推进，
        // 不能等 120ms 回弹，否则 scaleY(0.95) 会一直残留，下次露面就是半蹲，
        // 对位测量也会量到被缩小的身体盒。这里同步把 transform 归零。
        const prev = slot.style.transition;
        slot.style.transition = 'none';
        slot.classList.remove('is-landing', 'is-landing-out');
        slot.style.transform = 'none';
        void slot.offsetWidth; // 强制 reflow，让归零立刻生效
        slot.style.transform = '';
        slot.style.transition = prev;
      } else {
        slot.classList.remove('is-landing');
        slot.classList.add('is-landing-out');
        landingRecoverTimer = setTimeout(() => {
          slot.classList.remove('is-landing-out');
          landingRecoverTimer = null;
        }, 180);
      }
      return true;
    },
    getLandingPose: () => Boolean(
      stage && stage.slotEl && stage.slotEl.classList.contains('is-landing'),
    ),
    /**
     * 当前「朝左 idle 首帧」的不透明包围盒（窗口 client 坐标，CSS px）。
     * 3D→2D 硬切时主进程用它把两边的身体（脚底 + 中心）对到一起，
     * 不再靠窗口 bounds 猜偏移。素材读不到像素时返回 null，调用方回退锚点算法。
     */
    measureIdleBody: (facing) => {
      if (!stage || !manifest) return Promise.resolve(null);
      const side = facing === 'right' ? 'right' : 'left';
      const def = manifest.get('idle', side);
      if (!def || !def.src) return Promise.resolve(null);
      return stage.measureSourceBox(def.src, Boolean(def.mirrored)).then((box) => {
        if (!box) return null;
        const slot = stage.slotEl.getBoundingClientRect();
        if (!slot.width || !slot.height) return null;
        // .pet-image 是 inset:0 + object-fit:contain：按宽高比装进 slot，居中
        const scale = Math.min(slot.width / box.naturalWidth, slot.height / box.naturalHeight);
        const cw = box.naturalWidth * scale;
        const ch = box.naturalHeight * scale;
        const ox = slot.left + (slot.width - cw) / 2;
        const oy = slot.top + (slot.height - ch) / 2;
        return {
          ok: true,
          left: +(ox + box.left * scale).toFixed(2),
          top: +(oy + box.top * scale).toFixed(2),
          right: +(ox + box.right * scale).toFixed(2),
          bottom: +(oy + box.bottom * scale).toFixed(2),
          width: +((box.right - box.left) * scale).toFixed(2),
          height: +((box.bottom - box.top) * scale).toFixed(2),
          naturalWidth: box.naturalWidth,
          naturalHeight: box.naturalHeight,
          scale: +scale.toFixed(4),
        };
      });
    },
    enterWorld: (worldId) => {
      const id = worldId || 'classroom';
      // 门 + 走动由主进程编排，优先走 IPC
      if (typeof bridge.enterWorld === 'function') bridge.enterWorld(id);
      else handleWorld('enter', id);
    },
    exitWorld: () => {
      if (typeof bridge.exitWorld === 'function') bridge.exitWorld();
      else handleWorld('exit');
    },
  };
})(window);
