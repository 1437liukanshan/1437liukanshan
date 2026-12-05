# chat3d —— 3D 模式右键「聊天」不切 2D 验收

本轮修复：3D 模式下右键「聊天」会切到 2D（`requestChat()` 的 3D 分支调了
`play2dInterlude(null, { type: 'chat-request' })`，把 3D 隐藏、2D 临时层显示，
聊天期间戳角色也变成 2D）。

修复后：所有聊天入口统一走 `requestChat()`；3D 分支只给 `pet3dWindow` 发
`{ type: 'open-chat' }`，聊天面板在 3D 窗口内打开，不切 2D、不出现第二只角色。

## 改动

- `main.js`
  - `requestChat()`：3D 分支改为 `pushPet3dViewport()` +
    `sendPet3dCommand({ type: 'open-chat' })`；删除 `play2dInterlude` 调用。
    2D 分支仍是 `sendToRenderer({ type: 'chat-request', fromTap })`，正常路径不变。
  - `pet:open-chat` IPC：由直接 `sendToRenderer` 改为 `requestChat()`（统一入口）。
  - `backTurnBlocksChat()`：守卫保留（背对且聊天没开时连 open-chat 也不发）。
  - debug `state` 读数新增 `win2dVisible` / `interludeBusy`（仅 LKS_E2E=1 的只读验收字段）。
- `src/renderer/pet3d/pet3d.js`
  - `onCommand` 新增 `open-chat` 分支：`if (mood.openChat()) moodUI.openChat();`。
    走状态机入口 → 背对拒绝 / 幂等 / `chatOpen` 标志 / 8s 自动转回 /「对不起」道歉
    全部照旧；不换 body、不改 Head 姿态、不进 1/3/5 计数、不加入 `LEAVE_IDLE`。
  - `onChatOpen` hook：`moodUI.showChat()` → `moodUI.openChat()` + `layoutMoodUI(true)`。
- `src/renderer/pet3d/mood3d-ui.js`
  - 新增 `openChat()`（= 显示聊天面板），`showChat()` 保留兼容旧脚本。

统一后的入口：
- 右键菜单「聊天」→ `requestChat`（原有绑定）
- `pet:open-chat` IPC → `requestChat()`（本次改）
- `pet3d:debug chat` → `requestChat()`（原有，验收通道与右键菜单同一处理函数）
- 2D 页面 `bridge.openChat()` → `pet:open-chat` → 同上

## 验收

`node scripts/chat3d-e2e.js`，**26 / 26 全绿**（U 6 + S 7 + R 11 + D 2）。

- **U) 纯 Node 假时钟 + DOM stub**
  - U1 `moodUI.openChat()` 只显示面板，不碰气泡/💢/输入值
  - U2 `mood.openChat()`：chatOpen=true 但 state/body/count/Head 姿态全不动、不触发 Q 弹
  - U3 背对且聊天没开：`openChat()` 返回 false，面板不弹、状态不动
  - U4 8s=8000ms 自动转回；道歉 forgive → idle +「原谅你啦~」
  - U5 聊天已开时戳角色仍能计数（curious + count=1），面板保持
  - U6 `openChat()` 幂等：3 次调用只 1 次 onChatOpen
- **S) 源码静态断言**
  - S1 3D 分支只发 open-chat：无 play2dInterlude / handoff / chat-request / 隐藏 3D / 显示 2D
  - S2 右键菜单、`pet:open-chat` IPC、`pet3d:debug chat`、2D 分支全部汇聚 `requestChat()`
  - S3 全仓不再有「3D 分支借 play2dInterlude 开聊天」
  - S4 open-chat 命令处理：不改 body/Head/count，不在 `LEAVE_IDLE`
  - S5 `moodUI.openChat()` 导出 + hook 接线 + `placeChat/headBox` 头部锚点不变
  - S6 CSS（面板可点 / 气泡不挡点击）+ 8s/道歉常量 + 跳跃/模型/拖拽边界常量原样
  - S7 debug state 暴露 `win2dVisible` / `interludeBusy`
- **R) 真实 3D app（LKS_E2E=1 + CDP）**（对应验收 1~8）
  - R0 3D 待机基线：layer=3d、2D 窗口隐藏、1 只角色、聊天未开
  - R1 右键「聊天」（debug chat = 同一 `requestChat`）→ 面板打开
    `chatVisible/chatOpen=true`、state=idle、count=0、body_normal、pose(0,0)（截图 01）
  - R2 仍是 3D：layerInFront 恒 3d、3D 窗口可见、`win2dVisible=false`、
    `interludeBusy=false`、无任何 handoff 日志、2D 页面 chat-request 计数=0、
    `visibleBodyCount=1` + `skinnedMeshes=3` + sameSkeleton、窗口 bounds 不变
  - R3 输入框可点：真实 CDP 点击输入框 → `activeElement=mood-chat-input`、
    `hitChat=true`、`pointer-events:auto`、气泡 `pointer-events:none`；
    聊天框中心 x=216 与 headBox.x=216 对齐（头部锚点）；点输入框不计戳（截图 02）
  - R4 聊天期间戳角色 → `curious + count=1 + body_happy + tilt 9° +「干啥呀？」`，
    聊天仍开、仍是 3D（截图 03）
  - R5 背对拒绝：主进程日志 `背对时不能新开聊天` + open-chat 增量=0 + 面板不弹 +
    💢 仍在 + 3D `mood.openChat()` 返回 false（双层守卫）（截图 04）
  - R6 8 秒自动转回正面、anger 收起（实机等待）
  - R7 聊天已开 + 背对 + 输入「对不起」→ idle +「原谅你啦~」+ 清计数（截图 05）
  - R8 `pet:open-chat` IPC → 也走 open-chat，2D 未收到 chat-request
  - R9 `pet3d:debug chat` 幂等重开，仍不切 2D / 不重复计数
  - R10 控制台 0 error / 0 warn
- **D) 真实 2D app（--no-character3d）**
  - D1 只有 2D 窗口、旧入场流程跑完、没有 3D 窗口
  - D2 `pet:open-chat` 仍走原来的 `chat-request`：2D 收到 1 条、2D 聊天面板打开
    （`chatOpen=true`、`bubble.isChatOpen=true`）、没有发 open-chat、没有交棒

## 回归

9 套全绿（详见 run.log）：
`npm test` 33/33、`action2d` 59/59、`final-check` 11/11、`layer` 9/9、
`drag3d` 18/18、`mood3d` 33/33、`fixes3d` 19/19、`clickspring` 15/15、
`jumpknees` 21/21。

冻结项未动：模型资产、骨骼、门、入场/退场、跳跃转场（740ms/25px/360°）、
拖拽边界、点击 Q 弹、2D GIF 正常路径。
