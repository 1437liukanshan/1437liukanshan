# forgive3d —— 道歉回正「原谅你啦~」用 body_happy（^ ^ 眼）验收

- 日期：2026-11-30
- 脚本：`scripts/forgive3d-e2e.js`（`node scripts/forgive3d-e2e.js`）
- 结果：**通过 16 / 16**（4 单测 + 4 静态 + 8 实机），run.log 为当次运行完整输出

## 需求

输入含「对不起」道歉转回正面后，**不是立刻 body_normal**：

1. 取消 8 秒计时 → `forgive('apology')` 第一步 `_clearTimer()`
2. 转回正面 → `moodPose.backTurn=false`，`stepMoodYaw` 把 moodYawGroup 从 180° 平滑归零
3. 转回后显示 body_happy → 新状态 `Mood3D.forgiven`，`getSnapshot().body='body_happy'`
4. 隐藏 body_annoyed → `setMoodBody` 同帧三赋值，annoyed 必然隐藏
5. 隐藏 💢 → `onAnger(false)`（onForgive 里再兜一次）
6. 气泡「原谅你啦~」→ `onForgive(LINES.forgive)`，`bubbleHideAt=+1800` 与保持时长同步
7. Head 轻微回正/点头 → `poseAt('forgiven')` 给 `nodDeg`（600ms 内 0→6°→0 一次轻微点头），
   tick 里 `poseBone('head', moodPose.nodDeg || 0, shake, tilt)`；「回正」由 yaw 归零完成
8. 保持 1.5–2 秒 → `RULES.forgivenMs=1800`，实机实测 **1914ms**（含轮询斜差）
9. 再回 body_normal → `_enter('forgiven', 1800, () => reset('forgiven-timeout'))`，
   reset 走既有 onReset：body_normal + 清气泡 + 清计数
10. 清空点击计数 → forgive 里 `count=0`

**不用贴图眼睛**：`^ ^` 是 `pet_mood.glb` 的 `body_happy` mesh 自带烘焙笑眼
（和 `body_annoyed` 自带 `><` 同理）。onForgive 全程不碰 eyeRig / eyeTex / CanvasTexture，
实机 `eyes='open'`（贴片隐藏）——静态断言 S3 + 实机 R2 双重取证。

**不切 2D**：本轮改动段（onForgive / forgive）无 play2dInterlude / chat-request / handoff；
实机 `layerInFront='3d'`、`win2dVisible=false`、`interludeBusy=false`（S4 + R1/R5 取证）。

## 8 秒自动转回（对照组，行为不变）

`forgive('timeout')` 保持原路径：直接 `_setState('idle')` + `onReset` →
body_normal、💢收起、清计数；**不弹**「原谅你啦~」、**不用** ^ ^（`seen.forgives=[]`，
实机日志无原谅记录）。U3 单测 + R4 实机（等待 7650ms，从背对确认起算）。

## 状态不变式（三、状态）

- `body_happy` 只在 `curious` / `forgiven`（原谅期间）出现 —— getSnapshot 映射
- `body_annoyed` 只在 `impatient` / `back-turn`
- `body_normal` 是默认和 8 秒自动回

## 实现要点

- `Mood3D.forgive(reason)` 分叉：apology 走 `_enter('forgiven')` + `onForgive`，
  **不调 onReset**（onReset = 立刻 body_normal + 清气泡，恰是本轮要改掉的）；
  timeout 原样。
- `pet3d.js onForgive`：道歉不是点击、没有 Q 弹峰值帧，body 不能走 pendingMoodBody
  延迟切换 → 这里立刻 `cancelClickSpring()` + `setMoodBody('body_happy')`。
- forgiven 期间可被 tap（→ curious，计时顶掉）/ interrupt（拖拽/退场，最高优先）打断；
  `submitChat` 在 forgiven 态不误触发（要求 `isBackTurn()`）。

## 检查项

| # | 内容 | 结果 |
|---|---|---|
| U1 | 道歉 → forgiven/body_happy/气泡/💢收起/清计数/nodDeg>0/backTurn=false | PASS |
| U2 | 1500/1799ms 仍 forgiven；1800ms → idle/body_normal + 气泡清 | PASS |
| U3 | 8s 自动回：body_normal、无原谅气泡、💢收起、forgives=[] | PASS |
| U4 | tap→curious / interrupt→idle，forgiven 计时不复活 | PASS |
| S1 | forgivenMs=1800 ∈ [1500,2000]；body 映射 | PASS |
| S2 | apology 分支 `_enter('forgiven')` 不调 onReset；timeout 分支原样 | PASS |
| S3 | onForgive 立即 body_happy + cancelClickSpring；无贴图眼睛；nod 接线+读数 | PASS |
| S4 | 改动段零 2D 依赖；8s/道歉常量未动 | PASS |
| R0 | 真实 3D app 启动 | PASS |
| R1 | 验收1/2/4/8 实机：forgiven/body_happy/yaw≈0/💢off/气泡/count=0/layer=3d | PASS |
| R2 | 验收3：eyes=open（贴片隐藏）+ body_happy 可见 + 变换未改，^ ^ 见截图 | PASS |
| R3a | 验收5：道歉 ~1.2s 后仍 forgiven/body_happy/气泡在 | PASS |
| R3b | 验收5/6：保持实测 1914ms 后回 body_normal，气泡清 | PASS |
| R4 | 验收7：8s 自动回 body_normal、无原谅日志 | PASS |
| R5 | 验收9：全程单 body 可见、同骨架、变换未改、2D 在后台 | PASS |
| R6 | 控制台 0 error / 0 warn | PASS |

## 截图

| 文件 | 内容 |
|---|---|
| `01-forgiven-happy.png` | 道歉后：`^ ^` 弯笑眼 +「原谅你啦~」气泡 + 正面单角色 |
| `02-back-to-normal.png` | 1.8s 后：body_normal、气泡已清 |
| `03-auto-return-normal.png` | 8s 自动回：body_normal、无气泡 |

## 冻结项

模型资产 / 24 骨骼 / 门 / 入场退场 / 跳跃时序 / 拖拽边界 / 聊天入口（上一轮 open-chat 路径）/
2D 正常路径均未改动；回归由 mood3d / chat3d / fixes3d / clickspring / jumpknees 等套件守住。
