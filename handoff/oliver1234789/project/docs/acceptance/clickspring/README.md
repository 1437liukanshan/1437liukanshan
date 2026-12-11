# 点击 Q 弹 + 压扁最大帧换 body（clickspring）

在上一轮 5 个修复之上新增的行为。**不改模型资产、不重绑骨、不碰门 / 入场 / 退场 / 跳跃转场 / 拖拽边界、不切 2D 层、不出现第二个角色。**

运行：`node scripts/clickspring-e2e.js`（15/15）
日志：`run.log`　截图：本目录 5 张 PNG

---

## 一、要求与病根

| # | 要求 | 修法 |
|---|---|---|
| 1 | 每次正对点击都有 280–320ms Q 弹，曲线 1.00→0.92→1.05→0.98→1.00，只改 `yawGroup.scale`、X 反向补偿 0.6、脚底/窗口不动、不走路 | 把原先只服务「拖拽松手」的弹簧抽成 `beginSpring(kind, pending)`；`startDragSpring` / `startClickSpring` 共用同一组 `springOn / springAt / min / max`，`stepDragSpring` 是唯一的推进器 |
| 2 | 在压扁最大帧（约点击后 60–80ms）换 body：第 1 下 `body_happy`、第 3 / 5 下 `body_annoyed`；不是点完就换，也不是弹完才换；切完继续回弹；无两个身体、无透明度闪烁 | `Mood3D.onState` 只把目标 body 记进 `pendingMoodBody`，**不再立刻切 mesh**；`stepDragSpring` 跑过 `SPRING_PEAK_T`（0.22 × 320 ≈ 70ms）时把 scale 精确钉到 `SPRING_PEAK_S=0.92`，再由 `applySpringBodySwitch()` 调 `setMoodBody()`（同帧三赋值），随后继续 1.05→0.98→1.00 |
| 3 | 第 1 下 Q 弹 + 换脸 → 歪头 →「干啥呀？」→ 开聊天；第 3 下 → 摇头 → 随机气泡；第 5 下 → 180° 背对 + 抱胸 + 💢 + 道歉提示 | 新增 `moodVisualReady`：点击弹簧期间为 `false`，`tick` 里 `moodActive && moodVisualReady` 才应用歪头/摇头/背对/抱胸；峰值帧换完脸置 `true`。气泡、聊天、💢、常驻提示仍由 `Mood3D` hooks 同步发（DOM 呈现不 gate） |
| 4 | 拖拽与点击共用弹簧；新点击直接重开不叠加；跳跃/动作/转身期间不弹；背对点击不弹；聊天打开时仍可弹和计数；不与跳跃抢 transform | `startClickSpring` 不受 `springOn` 阻挡（重开），`startDragSpring` 保留 `springOn` 守卫（不叠加）；两者都守 `mode !== 'idle' || turn || !breathOn`；`stepDragSpring` 中途被接管立刻 `springOn=false` + `yawGroup.scale.set(1,1,1)` 让出；`interrupt` 时 `cancelClickSpring()` 让出，别挡住随后拖拽 Q 弹；`Mood3D.tap()` 背对提前 `return handled:false`，走不到 `onTapAccepted` |
| 5 | 状态机保持可单测 | `Mood3D` 只新增一个默认空 hook `onTapAccepted(count, snap)`，在 `tap()` 成功返回前调用；纯逻辑 / 假时钟 U 系列 11 项不受影响 |

**为什么把峰值点从 0.14 移到 0.22**：原拖拽弹簧的压扁最大点在 `0.14 × 320 ≈ 45ms`。用户要求换 body 发生在「点击后 60–80ms」，因此把 `SPRING_KEYS[1].t` 改为 `0.22`（70ms）。曲线形状、min/max、脚底与窗口不动全部不变（`fixes3d` 第 11 项实机仍 0.920→1.049→1.00）。`fixes3d-e2e.js` 的 S4 静态断言同步从 `0.14` 改为 `0.22`，19 项数量与覆盖不变。

**rAF 跳帧的兜底**：CDP 长 `Runtime.evaluate` 会节流渲染，偶尔一帧直接跨过 `t=0.22`（此时 squash 已回升到 ~0.95）。切换帧会先把 `yawGroup.scale` 精确钉回 `0.92` 再换脸，保证「换 body 时确实是最大压扁」，下一帧仍按 p 继续过冲——曲线不改，也不会出现两个身体或淡入淡出。

---

## 二、验收断言（15 项）

### S) 源码静态断言（4 项）

| # | 断言 |
|---|---|
| S1 | 只有一组 `let springOn`；`startDragSpring` / `startClickSpring` 都走 `beginSpring`；320ms / X 补偿 0.6 / 四段曲线；弹簧段不含 walk / playAction / startJump / setBounds |
| S2 | `onState` 只写 `pendingMoodBody`（无 `setMoodBody(`）；`stepDragSpring` 在 `p >= SPRING_PEAK_T` 调 `applySpringBodySwitch()`；`setMoodBody` 同帧三赋值、不含 opacity / material / transition |
| S3 | 点击入口无 `springOn` 守卫（重开）；拖拽入口保留；`mode/turn/breathOn` 冲突守卫；`cancelClickSpring` 让出；中途让出 transform |
| S4 | `Mood3D.tap()` 背对 `return handled:false` 在 `onTapAccepted` 之前；hooks 调 `startClickSpring()`；`tick` 用 `moodActive && moodVisualReady` gate |

### R) 真实 app + CDP（11 项）

| # | 断言 | 实测 |
|---|---|---|
| R0 | 启动：3D 待机、`body_normal`、弹簧未启动、三材质不透明 | `state=idle body=body_normal springOn=false opaque=true` |
| 1 | 点 1 下：有 Q 弹、压扁帧切 `^ ^`、换完才歪头 | 峰值帧 **t=76ms squash=0.92** → `body_happy`；真点击曲线 `min=0.92 max=1.05`；`gate(false→true)=true`；`[3d] tap=true`；歪头 `9°`；气泡「干啥呀？」+ 聊天开 |
| 2 | 点 3 下：有 Q 弹、压扁帧切 `> <`、换完才摇头 | 峰值帧 **t=81ms squash=0.92** `body_happy → body_annoyed`；trace 三次点击各一次切换 `true/true/true`；曲线 `0.92 / 1.0499 / end 1.0092`；摇头峰值 `12.9°`；随机气泡 `别戳啦！` |
| 3 | 点 5 下：有 Q 弹、压扁帧切 `> <`、换完才 180° 背对 | 峰值帧 **t=76ms squash=0.92** → `body_annoyed`；trace 五次各一次切换 `true/true/true/true/true`；曲线 `0.92 / 1.0499`；`yaw=180°`、抱胸、💢、常驻道歉提示 |
| 4 | Q 弹脚底锚点不动、只动 `yawGroup.scale` | 脚底 `Δ=0.0px`；采样帧 `jumpYPx=0 / spinDeg=0 / mode=idle` |
| 5 | Q 弹窗口位置不动 | 前后 bounds 都是 `836,308` |
| 6 | 没有两个身体 | 263 帧采样 `visibleBodyCount` 全为 1；切换 `body_normal → body_happy` 单帧完成 |
| 7 | 没有透明度闪烁 | 263 帧 `canvasOpacity=1`、`materialsOpaque=true`；`setMoodBody` 无 opacity / material 操作 |
| 8 | 拖拽 Q 弹仍正常、不叠加、不换 body | `min=0.923 max=1.049 end=1.009`，52 帧 `mode=idle:-`，`kind` 含 `drag`，body 切换数 `12→12` |
| 9 | 背对点击无 Q 弹 | 真点 3 下 `[3d] tap=false`；35 帧 `springOn=false / squash≈1`；`state=back-turn`、💢 仍在 |
| R10 | 3D 窗口控制台 0 error / 0 warn | 通过 |

**「不是点完再换、不是等弹簧结束再换」的证据**：`spring.bodyAt`（切换时弹簧已跑的 ms）为 76 / 81 / 76ms，远小于 `SPRING_MS=320`；`switchForTap()` 在 trace 的 `bodySwitches` 里能按绝对 `at` 对齐到每一次点击，且每一次都有且仅有一条 `kind:'spring'` 记录；过冲 `1.05` 位于 `t=0.42`，严格晚于峰值 `0.22`，说明切完仍在继续回弹。

**采样方式说明**：页面内长 `Runtime.evaluate`（`awaitPromise`）会节流 rAF，导致逐帧 squash 采样偏稀疏、弹簧过冲段跑不完。因此：
- 「压扁帧换 body」的时序用 `bodySwitches` 记录（每条带绝对 `at` / `springT` / 切换瞬间 `squash`）定位；
- 「完整曲线」用脚本侧独立测量 `measureSpring()`（每次 tap 由独立 CDP eval 发出，rAF 正常推进）读 `spring.min/max` 与结束 `squash`；
- 「每次点击各一次切换」用 trace 内逐次对齐的 switch 记录；
- 「无双身体 / 无闪烁」用 263 帧逐帧 `visibleBodyCount` / `canvasOpacity` / `materialsOpaque`。

---

## 三、截图

| 文件 | 内容 |
|---|---|
| `01-click1-curious.png` | 第 1 下之后：`^` 眼（`body_happy`）、歪头、气泡「干啥呀？」、聊天输入框「说点什么…」+ 发送 |
| `02-click3-impatient.png` | 第 3 下之后：`body_annoyed`、摇头中的随机气泡 |
| `03-click5-back-turn.png` | 第 5 下之后：背对（看不见脸）、抱胸、💢 贴头部右上、常驻道歉提示、聊天框仍在可见区 |
| `04-drag-spring.png` | 拖拽松手 Q 弹（同一条弹簧，不换 body） |
| `05-backturn-no-spring.png` | 背对时点击：无 Q 弹、💢 与提示不动 |

截图都在点击后弹簧结束 / 状态动作稳定时拍摄，用于确认「换完脸 + 表演」的最终观感；压扁那一帧的时序证据来自上面的结构化读数，不靠截图。

---

## 四、冻结项（本轮未动）

- `pet_mood.glb` 模型资产、24 骨骼、共享 Skeleton、只切 `visible` 的换 body 方式
- 门板 / 入场 / 退场 / 跳跃转场（去程 360°、回程接住）/ 拖拽边界
- 2D 层正常路径、动作朝向 `actionFacing`、💢 与气泡的头部锚点 / 可见区 clamp
- `Mood3D` 的计数窗口、curious / impatient / back-turn 时长、8s 自动回、「对不起」原谅逻辑
- 上一轮 `fixes3d` 的 19 项（仅 S4 的峰值点字面量 0.14→0.22）

## 五、回归

`npm test` 33/33 · `action2d-e2e` 59/59 · `final-check` 11/11 · `layer-e2e` 9/9 ·
`drag3d-e2e` 18/18 · `mood-e2e` 11/11 · `mood3d-e2e` 33/33 · `fixes3d-e2e` 19/19 ·
`clickspring-e2e` **15/15（新增）**
