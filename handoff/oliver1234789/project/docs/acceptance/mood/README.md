# 聊天入口 + 背对交互 → 验收证据

`node scripts/mood-e2e.js`（纯 Node 假时钟 + 最小 DOM stub，真实执行 2D 状态机 /
`MoodController` / `PointerController`，并对 `pet.css` / `PetStage.js` 做姿态静态断言），
**11 项断言全通过**，完整输出见 `run.log`。

## 一、状态名对照（内部名不动，保 33/33 原样通过）

| 用户语义名 | 内部状态名 | 素材 / 姿态 |
| --- | --- | --- |
| 好奇 `curious` | `curious` | `front_happy.png` + 原地歪头 |
| 不耐烦 `impatient` | `annoyed` | `front_angry.png` + 原地摇头 + 随机气泡 |
| 背对 `back-turn` | `cold` | `back.png` + 抱胸叠加 + 💢 生气图标 |

`PetStateMachine.MOOD_ALIASES` / `getMood()` / `getSnapshot().mood` 提供语义映射，
`smoke-test.js` 断言的内部状态名一字未改。

## 二、规则

- **正对第 1 下**：进入好奇、显示「干啥呀？」、**同时打开聊天面板**（气泡带输入框）。
  面板定位在角色头顶，卡片变高只向上延伸，不覆盖角色像素；`Bubble` 只吞面板内的
  `pointerdown`，所以聊天打开后继续点宠物仍走 `PointerController` 累计 3 下 / 5 下。
- **第 3 下**：不耐烦 + 摇头 + 随机气泡（4 条文案池），聊天面板保持打开。
- **第 5 下**：背对，切 `back.png`，挂抱胸叠加层与 💢，计数清零。
- **背对时**：`PointerController.canInteract()` 返回 false，`pointerdown` 直接不接 ——
  单击 / 双击 / 拖拽全部无效，不 `beginDrag`、不计数、不进好奇、不转回、不隐藏 💢。
- **唯一交互退出**：聊天已打开 **且** 输入包含「对不起」→ 转回正面 + 隐藏 💢 +
  气泡「原谅你啦~」+ 清空计数。旧的「对不起」按钮已移除，按钮不再能直接原谅。
- **聊天没开时**：背对不能新开聊天（`MoodController.openChat()` 返回 false，主进程
  `backTurnBlocksChat()` 也拒绝切 2D 临时层），8 秒后自动转回。
- **8 秒自动转回**：`RULES.coldMs = 8000` 不变。判断：**聊天已开且用户正在输入时暂停**
  自动回转（到期只记 `pendingAutoForgive`），输入框失焦 / 提交后立刻转回，避免打字
  打到一半角色自己转回来。聊天未开时严格 8 秒。
- **三个状态身体不跳**：好奇 / 不耐烦 / 背对的 CSS 只做 `rotate` / 极轻 `scale`，
  `transform-origin: 50% 92%`（脚底轴），**不含任何 `translate`**；摇头与呼吸的
  keyframes 同样不含 `translate`。旧版好奇 `translateY(-3px)`、不耐烦
  `translateX(20px)`、背对呼吸 `translateY(-1.5px)` 已全部去掉。

## 三、11 项断言与用户验收对应

| 断言 | 用户项 | 结果 |
| --- | --- | --- |
| `1)` | 正对单击 | `mood=curious count=1 chatOpen=true text=干啥呀？`，歪头用 rotate 无位移 |
| `2)` | 正对连点 3 | `mood=impatient count=3 line=一下一下的，痒！ chatOpen=true` |
| `3)` | 正对连点 5 | `mood=back-turn state=cold pokeCount=0`，抱胸层 + 💢 同时 on |
| `4)` | 背对时点 | 单击 / 双击全 `handled=false`，`pokeCount` 不变，仍 `cold` |
| `5)` | 背对时拖 | 背对 `drags=0 taps=0`；正对 `drags=1`（守卫只拦背对） |
| `6)` | 背对不能新开聊天 | 未开→`false`、面板保持关闭；已开→幂等 `true` |
| `7)` | 输入「对不起」 | `forgiven=true state=forgive pokeCount=0 text=原谅你啦~`，输入框隐藏 |
| `8)` | 8 秒自动回 | 8a 严格 `8s→forgive→900ms→idle`；8b 正在输入暂停、失焦立刻转回 |
| `9)` | 三个状态身体不跳 | `curious/annoyed/cold + wobble/breathe` 均无 `translate` |
| `10)` | 33/33 | `npm test` 通过 33 / 33 |
| `11)` | 59/59 / 18/18 | `action2d/run.log` 59/59、`drag3d/run.log` 18/18 |

实跑回归结论：`npm test` 33/33、`action2d-e2e` 59/59、`final-check` 11/11、
`layer-e2e` 9/9、`drag3d-e2e` 18/18、`mood-e2e` 11/11。

## 四、happy / annoyed 的 3D 素材（登记，本轮未接入渲染）

用户提供的两个 3D 模型（位于 `C:\Users\Yang\Downloads\`）：

| 语义 | 文件 | 解析结果 |
| --- | --- | --- |
| `happy`（好奇 / 开心 3D） | `Meshy_AI_Cute_Dog_Multi_View_20261129_image-to-3d-texture.glb` | `pygltflib` 导出的静态贴图模型：无骨骼、无动画、无节点/mesh 命名 |
| `annoyed`（不耐烦 3D） | `Meshy_AI_Winking_Cartoon_Dog_20261129_image-to-3d-texture.glb` | 同上，静态贴图模型 |

另有一个带骨骼的候选：`Meshy_AI_Cute_Dog_Rigged_20261129_animated_mixamo_All_animation.glb`
（26 个 `mixamorig:*` 骨骼、`Running` / `Walking` 动画）。

项目当前 3D 角色用的是 `assets/pet/liukanshan_retry.glb`（26 个骨骼，含 `Head` /
`LeftArm` / `RightArm` / `Spine`），只有它才有能力做「Head 歪头 / 摇头 / 抱胸」。

**本轮取舍**：三个状态必须共用同一只角色且「身体不跳」，直接切换两个不同 glb
会带来尺寸 / 站位跳变，与验收第 9 条冲突；而这两个静态模型无骨骼，做不了歪头 /
抱胸。所以本轮仍用同一套 2D 素材表现三状态，3D 模型仅登记为后续素材来源。
如果后续要真正接入 3D 模型切换，需要单独处理统一缩放、脚底锚点与骨骼重定向。

## 五、冻结项（本轮未动）

门、入场 / 退场、跳跃转场（`sendJump` 硬切链路）、拖拽边界与 3D 朝向判定、
2D/3D 身体对齐、切点锚点、模型。

`play2dInterlude` 只新增了可选的 `maxMs` / `waitForChatClose` / `fromTap` 参数，
**仅聊天调用传入**；自发小动作与动作兜底不传，行为一字不变。

> 后续更新：3D 待机的单击已改为进 3D 情绪（`pet3d:tap` → `Mood3D.tap()`，
> `body_happy` + 歪头 + 气泡 + 窗口内聊天），**仍不切 2D 临时层**，
> 所以 `final-check` / `drag3d-e2e` 的窗口层级断言照旧成立。
> 3D 那条链路的规则、断言与截图见 `docs/acceptance/mood3d/`；本文档描述的 2D 兜底路径保持不变。
