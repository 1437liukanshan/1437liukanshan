# 五处修复验收（动作朝向 / 💢 / Q 弹 / 气泡锚点 / 背对）

`node scripts/fixes3d-e2e.js`：5 项源码静态断言 + 14 项真实 Electron 实机验收，
**19 项全通过**，完整输出见 `run.log`，截图见本目录 `*.png`。
`mood3d-e2e` 33/33 同步跑过（背对 body 改成 `body_annoyed` 后判据跟着行为改）。

## 一、问题与修法

### 1) 拖着走之后右键动作方向错

**病根**：`play2dActionWithJump()` 在切 2D 时三处写死 `left` ——
`prepare2dIdleLayer()` 只肯 `prepareIdleLeft()` 并断言 `facing==='left'`、
`measure2dBodyBox()` 只量朝左的身体盒、`cut3dTo2d()` 里 `setFacingLock('left')`。
角色在左半边（朝右）时，2D GIF 一律按朝左播。

**修法**：起跳前 `const actionFacing = idle3dFacing;`，一路传下去 ——
`prepareIdleSide(side)`（新接口，`prepareIdleLeft` 保留为 `'left'` 别名）、
`measureIdleBody(side)`、`cut3dTo2d(side)`、动作结束 `setFacingLock(idle3dFacing)`。
360° 转圈只动 `yawGroup.rotation.y` 的视觉过渡，不回写 `idle3dFacing`；
`updateIdle3dFacing()` 在动作期间本来就被 `interludeBusy` 挡住，落地后按当前位置确认一次
（拖到另一半才翻，否则保持起跳前那一侧）。

### 2) 💢 位置错误

**病根**：`.mood-anger { right:26px; top:26px }` —— 钉在 420 窗口的右上角，
不是刘看山的右上角。

**修法**：去掉 `right`，改由 `layoutMoodUI()` 写 `left/top`：
头部锚框 = 身体包围盒上沿（耳尖）+ `Head` 骨骼投影的 x，`💢` 放在
`headBox.right + 2, headBox.top - 6`，并 clamp 进窗口（4px 边距）。
DOM 在窗口里，按钮天然跟着窗口走；无论拖到哪，与头部的相对偏移保持不变（实测 48.5 → 47.5px）。

### 3) 拖动后的 Q 弹没了

**修法**：松手（`finishPress` 的 `wasDrag` 分支）启动 320ms 短弹簧，
只动 `yawGroup.scale`（原点在脚底）+ `Head` 小角度跟随：
`1.00 → 0.92 → 1.05 → 0.98 → 1.00`，X 轴按 `1+(1-sy)*0.6` 反向补偿保持体积感。
守卫：`mode !== 'idle' || turn || springOn || !breathOn` 一律不启动；
中途被走位 / 跳跃 / 动作 / 转圈接管立刻让出 transform（`stepDragSpring` 里退出）。
拖拽中不弹，只在松手后弹；不触发走路、不播动作、不动窗口。

### 4) 气泡 / 聊天离角色太远，拖到顶部看不到

**病根**：气泡写死 `top:34px`、聊天写死 `top:96px`。420 窗口里角色只占下面 180px，
拖到屏幕顶部时窗口顶部 210px 整块跑到屏幕外 —— 固定顶部 = 直接出屏。

**修法**：主进程在窗口移动 / 点击前下发 `{type:'viewport', screen, workArea}`
（`pushPet3dViewport()`，入场、拖拽结束、drag-to、单击前各一次），
页面用它算「窗口里还在屏幕内的纵向区间」，再按头部锚框摆位：

- 气泡：头部上方 10px（8~12px 要求），水平居中于头部；上方放不下 → 翻到头部下方，尖角朝上（`.is-below`）
- 聊天：气泡在头上方时压气泡上方；气泡已翻到下方时放到气泡**下方**，不挡脸；最后 clamp 进可见区，保证输入框永远点得到
- 气泡 / 💢 都是 `pointer-events:none`，只有聊天的 `pointer-events:auto`；`hitAt` 仍只多认聊天面板矩形

> 几何取舍：角色贴屏幕顶部时，头部上方没有任何可见空间、脚底下方只有 30px，
> 「翻到下方又不碰身体」在这个 420×420 窗口里做不到。落地做法是「贴着下巴往下放」：
> 脸保持完整可见，气泡压在上半身、聊天压在下半身。正常位置（角色在屏幕下方三分之二）
> 气泡一律在头上方 10px，不碰身体。

### 5) 背对时眼睛和不耐烦状态

**修法**：`Mood3D.getSnapshot().body` 把 `back-turn` 也算 `body_annoyed`（自带烘焙 `><` 眼，
`eyes` 保持 `open` 不贴眼皮/睁眼贴片），进入背对时 `onBubble(persist:true)` 推常驻提示
「刘看山现在生气了，你要跟他道歉否则他不会理你」；`persist` 的气泡不按 2s 收起，
直到道歉 / 8s 自动转回（`onReset` 清掉）。背对期间收到 `idle`（换朝向）会把
`moodArmsCrossed` 置 false，下一帧重新抱上，不会因为重摆骨骼把抱胸冲掉。

## 二、断言清单（19）

`S)` 源码静态断言：S1 动作朝向按侧贯穿 prepare/measure/cut/回 3D；S2 💢 无 `right`、按 `hb.right` 摆；
S3 气泡锚头部 + `is-below` + `visibleBand`；S4 320ms 四段弹簧 + 守卫 + 只动 `yawGroup.scale`/Head；
S5 背对 `body_annoyed` + 常驻提示。

`R)` 真实 app（`LKS_E2E=1` + CDP 真点 / 真拖）：

| 断言 | 结果 |
| --- | --- |
| R0 | 3D 待机 + workArea 已知 |
| 1 | 拖到左侧（朝右）→ 动作：2D `facing=right` → 回 3D `idleFacing=right` / `yawDeg=45` |
| 2 | 拖到右侧（朝左）→ 动作：2D `facing=left` → 回 3D `idleFacing=left` / `yawDeg=-45` |
| 3 | 💢 `{left:250, top:204}`：在头部右上侧、不出窗口、**不是**窗口右上角 |
| 4 | 拖到别处：与头部相对偏移 48.5 → 47.5px（跟着角色走） |
| 5 | 背对：`body_annoyed` + `armsCrossedApplied` + 💢 + 道歉提示 |
| 6 | 提示 3s 后仍在（不按 2s 收起） |
| 7 | 8s 自动转回：`body_normal`、💢 与提示收起 |
| 8 | 气泡在头上方：间距 10.0px、水平偏差 0.3px、聊天在气泡上方 |
| 9 | 拖到屏幕顶部（`bounds.y=-210`，可见区 top=210）：气泡翻到 `top=315`（头部 210），聊天 `362~409` 在可见区且可点 |
| 10 | 贴右边缘：气泡 `171~261`，不出 420 |
| 11 | 松手 Q 弹：`squash 0.921 → 1.050 → 1.006`，35 次采样，脚底 Δ=0.0px，松手 bounds `1017,216` 全程不变，`mode=idle`、无走路 |
| 12 | 全程恰好一个 body 可见、2D 层在后台 |
| 13 | 3D 窗口控制台 0 error / 0 warn |

## 三、截图（本目录）

| 文件 | 内容 |
| --- | --- |
| `01-left-action-face-right.png` | 角色拖到左半边后右键动作：2D GIF 朝右（镜像后） |
| `02-right-action-face-left.png` | 角色拖到右半边后右键动作：2D GIF 朝左 |
| `03-anger-at-head.png` | 💢 在头部右上侧（不再窗口角），气泡贴头、聊天可见 |
| `04-bubble-head.png` | 气泡在头上方 10px、水平居中 |
| `05-bubble-flip-below-top.png` | 拖到屏幕顶部：气泡翻到下巴下方，聊天在气泡下方、脸不被挡 |
| `06-bubble-right-edge.png` | 贴右边缘气泡不越界 |
| `07-drag-spring.png` | 松手 Q 弹期间的画面（脚底/窗口都不动） |

## 四、冻结项（本轮未动）

模型资产 / 骨骼绑定 / 门 / 入场 / 退场 / 跳跃 360° 转场与硬切链路 /
拖拽边界与 3D 朝向判定 / 2D 兜底路径 / 窗口位置 / 2D 与 3D 身体对齐。
没有用 2D GIF 当正常路径，没有出现两个角色，没有为了旧测试回退行为。
