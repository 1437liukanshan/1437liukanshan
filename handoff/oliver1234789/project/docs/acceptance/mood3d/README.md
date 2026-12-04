# 3D 点击情绪（pet_mood 三 body）→ 验收证据

`node scripts/mood3d-e2e.js`：纯 Node 假时钟单测 + 源码静态断言 + 真实 Electron 实机点击，
**33 项断言全通过**，完整输出见 `run.log`，截图见本目录 `*.png`。

资产：`assets/pet/pet_mood.glb`
（1 Armature / 24 骨 / 1 skin / 3 mesh `body_normal` `body_happy` `body_annoyed` / 1 walking）。
`node scripts/check-mood-asset.js assets/pet/pet_mood.glb` → 阻断判据 10/10 通过。

## 一、行为（全部在 3D 窗口内完成）

| 触发 | 表现 |
| --- | --- |
| 默认 | 3D 待机，`body_normal` 可见，`body_happy` / `body_annoyed` 隐藏，右下角 3/4 待机 |
| 单击（第 1 下） | `body_happy` + Head 歪头 9° + 气泡「干啥呀？」+ **同时打开聊天输入** + 起 1/3/5 计数，约 2s 回 `body_normal` |
| 第 3 下 | `body_annoyed` + Head 左右摇 ±13°（3 个来回）+ 随机气泡（「别戳啦！」/「再戳咬你哦！」），约 2.5s 回 `body_normal`；脊柱 / 肩 / 腿脚一律不动 |
| 第 5 下 | `body_annoyed`（自带 `><` 眼，不回 `body_normal`）+ `moodYawGroup` 转 180° 背对 + 双臂收成抱胸 + 头部右上侧 💢 + 常驻提示「刘看山现在生气了，你要跟他道歉否则他不会理你」，保持背对；8s 自动转回，或聊天里输入含「对不起」立刻转回 |
| 转回正面 | 隐藏 💢、手臂恢复松臂、气泡「原谅你啦~」、计数清零 |
| 背对时 | 单击 / 双击 / 拖拽 / 右键全部无效（渲染层 pointer 守卫 + `Mood3D` 状态机双保险），不计数、不进 curious、不新开聊天 |
| 聊天开着 | 气泡 / 💢 是 `pointer-events:none`，聊天面板只在角色上方空白区，继续点角色仍累计 3 / 5 下 |
| 计数窗口 | 1.2s 内累计；拖拽 / 右键 / 离场（层切走）中断并清零 |

## 二、实现口径（为什么不会出现第二只角色）

- 只加载**一份** `pet_mood.glb`，三个 body 共用同一 skin；`setMoodBody()` **只写 `.visible`**，
  三个 mesh 的 `position / rotation / scale` 全程不动（R9 每次采样都比对），不重新绑骨、不生成第二只。
- 情绪姿态只借现有骨骼：`Head`（歪头 z 轴 / 摇头 y 轴）、`LeftArm/LeftForeArm/RightArm/RightForeArm`
  （抱胸）、`moodYawGroup`（背对 180°，独立于入场 / 走路 / 拖拽用的 `yawGroup`）。
- 抱胸用「模型空间定方向 + 世界空间对准」（与 `relaxArms` 同一套换算），不用局部欧拉角硬拧：
  这副骨架手臂短（肩到指尖 ≈0.30）而躯干正面深 ≈0.28、半宽 ≈0.50，手伸不到身体正前方之外，
  抱胸落在腹前表面（`applyMoodArms` 里有实测轴向注释）。`03b` 就是从正面拍的验收图。
- 聊天输入框在透明窗口里必须算进命中（`hitAt = 角色像素 ∪ 聊天面板矩形`），否则透明窗口按
  逐像素穿透，点不进输入框；角色像素上不叠任何遮挡层。
- 3D 窗口自己就是聊天入口：单击不切 2D 临时层，所以不会出现 2D 那只角色，也不动窗口层级。

## 三、33 项断言

`U)` 纯 Node（假时钟 + DOM stub，真实执行 `Mood3D.js` / `mood3d-ui.js`）

| 断言 | 内容 |
| --- | --- |
| U1 | 单击 → `curious` / `body_happy` / 歪头 9° /「干啥呀？」/ 聊天打开 |
| U2 | 约 2s 回 `body_normal`，计数清零，聊天保持打开、气泡收起 |
| U3 | 三击 → `impatient` / `body_annoyed` / 摇头峰值 12.93°、5 次符号翻转（2~3 个来回）/ tilt 恒 0；2.5s 回 `body_normal` |
| U4 | 五击 → `back-turn` / `body_annoyed`（`><` 眼）/ 抱胸 / 💢 / 常驻道歉提示 / 计数清零；4s 后仍背对、提示仍在 |
| U5 | 背对单击、双击：`handled=false`，不再切任何状态、不弹气泡、💢 不消失 |
| U6 | 背对且聊天没开：`openChat()` 返回 false，面板不弹 |
| U7 | 背对 + 聊天已开 + 含「对不起」：转回 + 💢 隐藏 + 聊天收起 +「原谅你啦~」+ 计数清零 |
| U8 | 7.99s 仍背对、8s 自动回；聊天已开且正在输入时挂起，失焦立刻回 |
| U9 | 1.2s 窗口、超时从 1 重数、`interrupt` 清零并收起聊天 |
| U10 | 聊天没开时输入「对不起」无效（唯一交互退出） |
| U11 | `hitChat` 只覆盖聊天面板矩形，角色区 / 空白区不靠它命中 |

`S)` 源码静态断言

| 断言 | 内容 |
| --- | --- |
| S1 | 模型是 `assets/pet/pet_mood.glb` + 三个 body key |
| S2 | `setMoodBody` 只有 3 处 `.visible`，无 `position/rotation/scale` 赋值、无 `SkinnedMesh` 重建 / `bind` |
| S3 | 只 `scene.add(gltf.scene)` 一次；缺 body 直接失败；3D 路径无 `.gif` |
| S4 | tick 里 `poseAt` 驱动 Head / 抱胸 / root yaw，且只在 `mode === 'idle'` 叠姿态 |
| S5 | `type === 'tap'` 调 `mood.tap()`，旧点头脉冲 `tapPulse` 已删除 |
| S6 | `hitAt` 用于 hover 与 recheck（聊天框可点） |
| S7 | `moodLocked()` 守卫 `pointerdown` / `contextmenu` / 起拖 |
| S8 | `#mood-layer` / 气泡 / 💢 都是 `pointer-events:none`，只有聊天面板 `auto` |
| S9 | `pet3d.html` 脚本顺序 Mood3D → mood3d-ui → pet3d.js |
| S10 | `getInfo()` 带 `mood`，另有 `window.__pet3dMood` 验收句柄 |

`R)` 真实 app（`LKS_E2E=1` + CDP 合成鼠标真点，坐标 210,300 落在角色身上）

| 断言 | 内容 |
| --- | --- |
| R0 | 待机：三 mesh 同骨架 / 24 骨 / 只有 `body_normal` 可见 / 变换未改 / 2D 层不在前台 |
| R1 | 单击 → `curious`、`body_happy`、tilt 9°、「干啥呀？」、聊天可见 |
| R2 | 连着点（聊天开着）→ `impatient`、`body_annoyed`、count=3、实测摇头峰值 12.6° |
| R3 | 连点 5 下 → `back-turn`、`body_annoyed`、`eyes=open`（露出烘焙的 `><`）、`moodYawDeg=180°`、抱胸、💢、道歉提示 |
| R3b | 正面验收图：双手从体侧收到腹前（±0.28）、左右对称、在身体前方 |
| R4 | 背对点击 / 双击：无 `[3d] tap` 上报、count=0、`body_annoyed` 不变、💢 不消失 |
| R5 | 聊天已开 + 真实输入「对不起」→ 回正、yaw≈0°、💢 隐藏、聊天收起、「原谅你啦~」 |
| R6 | 背对 + 聊天没开：`openChat()=false`、面板不弹 |
| R7 | 背对 8s 自动回正（实测等待 7.4s，含已在背对的时间） |
| R8 | 六个采样点（idle/curious/impatient/back-turn/idle/idle）每次恰好 1 个可见 body，2D 层始终 `layerInFront=3d` |
| R9 | 六个采样点 `transformsUnchanged` 全为 true |
| R10 | 3D 窗口控制台 0 error / 0 warn |

## 四、截图（本目录）

| 文件 | 状态 |
| --- | --- |
| `00-idle.png` | 3D 待机（`body_normal`） |
| `01-curious.png` | 单击：`body_happy` + 歪头 +「干啥呀？」+ 聊天输入 |
| `02-impatient.png` | 三击：`body_annoyed` + 摇头 +「别戳啦！」 |
| `03-back-turn.png` | 五击：`body_annoyed` + 背对 180° + 抱胸 + 💢 + 道歉提示 |
| `03b-back-turn-arms-front.png` | 同一帧把背对旋转临时归零拍的正面图：验抱胸确有形（拍完立刻还原 π） |
| `04-forgiven.png` | 输入「对不起」后：回正 +「原谅你啦~」，💢 与聊天都收起 |
| `05-auto-return.png` | 8 秒自动转回后的待机 |

截图用 CDP `Page.captureScreenshot`，只把窗口默认背景临时设成浅灰（便于看角色），
不影响产品渲染与命中测试；**没有录视频**。

> 输入框那条链路（R5）是在真实输入框元素上派发 `input` + `Enter` 键事件，
> 走的是产品自己的 `submit() → Mood3D.submitChat()`；无人值守环境里没有真实系统光标，
> 系统级点击投递没有自动验，靠 S6（`hitAt` 覆盖聊天面板）+ S8（只有聊天面板 `pointer-events:auto`）
> 两道静态断言锁住「输入框可点、角色像素不被遮挡」。

## 五、回归（本轮实跑）

`npm test` 33/33 · `action2d-e2e` 59/59 · `final-check` 11/11 · `layer-e2e` 9/9 ·
`drag3d-e2e` 18/18 · `mood-e2e`（2D 兜底路径）11/11 · `mood3d-e2e` 33/33 ·
`fixes3d-e2e` 19/19（本轮新增，见 `../fixes3d/README.md`）。

> 本轮（动作朝向 / 💢 位置 / 松手 Q 弹 / 气泡锚点 / 背对姿态）改了背对的 body：
> 由 `body_normal` 改为 `body_annoyed`，并把 💢 从窗口右上角挪到头部右上侧。
> U4 / R3 / R4 三条断言的**判据跟着行为改**（不是为通过而放宽），其余 30 条一字未动。

旧断言按新行为改口径，**没有为测试通过回退功能**：

- `final-check` 第 3 条：点 3D 身体后预期 `curious / body_happy / 气泡「干啥呀？」/ 聊天可见`，
  验完调 `__pet3dMood.reset()` 收回情绪，后面的拖拽 / 右键动作 / 退场链路一字未动。
- `drag3d-e2e` 5b（真实拖拽）：先 `__pet3dMood.reset()` 退出情绪再按下起拖，
  避免聊天面板占住命中区干扰「按下 → 起拖」这条真实指针路径；判据与阈值未改。

## 六、冻结项（本轮未动）

门、入场 / 退场、跳跃 360° 转场与硬切链路、拖拽边界与 3D 朝向判定、2D/3D 身体对齐、
2D 兜底路径、窗口位置。没有 360° 转身（背对只转 180°），没有移动窗口，
没有用 2D GIF / 眼睛贴图 / 抠眼睛，没有重做资产或重新绑骨。
