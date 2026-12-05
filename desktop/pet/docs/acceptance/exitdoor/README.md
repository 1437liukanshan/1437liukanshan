# 退场门「方向相关层级 + 统一显隐」验收

时间：2026-12-01
脚本：`node scripts/exitdoor-e2e.js`（29 项：U 单测 5 + S 静态 7 + R 实机 17）
结果：**29 / 29 通过**（`run.log`）

## 本次修复的两个问题

1. **出场被门板挡住**（上一版把层级写死成 `scene<pet<door`，角色永远在门板后面）：

   层级改为「scene 固定最底 + pet/doorFrame 按方向切换一次」，全部经唯一的
   **DoorStack** 控制器（`src/main/DoorStack.js`）：

   ```
   出场(enter)：doorFrame 在上（角色从门后出现）
                → 走出 26px 后 pet 切到上面（只切一次，角色完整走出，门框只遮背景）
   退场(exit)：pet 在上（角色在门外，门不挡角色）
                → 到门槛前（remaining≤40px）doorFrame 切到上面（只切一次）
                → 进门被门板挡住 → 关门
   门后场景（DoorSceneWindow）永远垫在最底。
   ```

   R8 用 Win32 `GetTopWindow/GW_HWNDNEXT` 实测退场门开满时（角色在门外）：
   `pet[0] < door[1] < scene[2]`（数值小=靠顶）—— 门不挡角色；
   R12 门板关上后门洞中心变门板色 `[189,141,96]` —— 进门由门板实体遮挡。

2. **scene 与门/门框显隐时刻不一致**（三个窗口各自 show/hide）：

   `DoorStack.showAll()/hideAll()` 是唯一显隐入口，scene 与 doorFrame 在
   **同一个同步 tick** 成对 show / 成对 hide（两窗口操作相邻、中间无 await、
   无 setTimeout）。退场收尾顺序：关门 → 先隐藏角色 → 最后 hideAll（场景随门一起收）。
   CharacterFlow 里不再有任何 `sceneWindow.show/hide`、`doorWindow.show/hide`；
   `closeDoor` 一律 `keepVisible:true`，杜绝 DoorWindow 自己单独藏门。
   R10 实测：所有可见性采样 `doorVisible === doorSceneVisible`（0 点不一致），
   门开着期间同时可见、门关完一起消失。

## DoorStack 接口

`showAll(mode)` / `hideAll()` / `restack(mode)` / `restackPetAboveDoor()` /
`restackDoorAbovePet()`（另有 `ensure()` 预加载、`enforce()` 角色 show 后同步
强化层级但不打切换日志）。`restack` 幂等：mode 未变直接返回，整个流程只切
一次、不反复切、不闪帧。日志：`[flow] layer door-top scene<pet<door` /
`[flow] layer pet-top scene<door<pet`。

层级日志实测（layer-e2e 9/9）：入场 `door-top → pet-top` 各一次、
退场 `pet-top → door-top` 各一次。

## 关键实测（run.log）

- 门板 418ms 已开始转、开门完成 +867ms；日志 `exit.doorReady` 早于 `walk.start`（R4）
- scene 层门洞 mid/low 不透明暖色、纵深 Δ=41；两层门框外 6 点全部 alpha=0（R5/R6）
- 门槛过渡带（cssY 376..388）25 行 alpha 全 ≥60，seam 点 alpha=255（R7，无缝不回归）
- 走位/转身/进洞全程门保持 ≈120° 零回落（R9）
- 关门半程 scene 层门洞仍不透明（R11）
- 单门单角色单场景：door.html×1、door-scene.html×1、pet3d.html×1（R1）
- 收尾：pet=false、door=false、scene=false、stackVisible=false、win2d=false（R13）
- 出场/退场层级日志各切一次、不反复；全程不切 2D（R-pre2/R14）

## 截图

- `01-scene-layer-open-room.png`：门开满时 scene 层（暖色房间，含延伸到门槛的地板）
- `02-frame-layer-open-door.png`：门开满时 frame 层（门框 + 旋开 120° 的门板）
- `03-door-half-closed.png` / `04-door-closed.png`：关门半程 / 关满（frame 层）

真实整屏的方向层级截图见 `docs/acceptance/layer/`（入场门洞里 → 走出翻层；
退场门外走回 → 门槛翻层 → 门半关遮角色 → 门关满）。

## 回归

npm test 33/33、action2d 59/59、final-check 11/11、layer 9/9、drag3d 18/18、
mood3d 33/33、fixes3d 19/19、clickspring 15/15、jumpknees 21/21、chat3d 26/26、
forgive3d 16/16、exitdoor 29/29 —— 全绿。

## 冻结项（未改动）

门模型/GLB、120° 开门角度、相机、门配色（wallNear/wallFar/floorNear/floorFar/
side/ceil/warm）、stencil 裁切、门槛抬升曲线（LIFT 7.21 / RAMP 24）、地板延伸
（floorExtendY -1.01）、角色、点击、跳跃、拖拽、2D 入场/退场路径。
