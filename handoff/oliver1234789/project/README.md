# 刘看山桌宠 · 表现层

Electron 透明置顶窗里的刘看山。**只做表现层**：3D 门、3D 待机、2D 动作、戳一戳状态机、拖动、托盘。
默认 `electron .` 走 3D 流程，`electron . --no-character3d` 回退完整旧 2D 流程。
没接 DeepSeek，没有记忆/日记/待办，聊天只有一个 stub。

## 快速开始

```bash
npm install
npm start          # = electron .（默认 3D）
# 或
electron . --no-character3d   # 回退完整旧 2D 流程
```

国内拉 Electron 慢可以先设镜像：

```powershell
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
```

> `npm start` 会先跑 `prestart`，把 `assets/pet/manifest.json` 编译成 `manifest.data.js`。
> 原因见下面「为什么有个 manifest.data.js」。

## 当前状态（演示 / 打包版）

> 这一节是**默认行为**。下面「交互 / 门与走动 / 状态机」等章节描述的是
> `--no-character3d` 回退的旧 2D 流程，保留作为回退说明。

| 能力 | 当前实现 |
| --- | --- |
| 默认 3D / 回退 | `electron .` 默认 3D；`--no-character3d` 回退旧 2D 完整流程，一行不改 |
| 3D 门 | Three.js 正视图、右铰链 **120°** 开门；门框 / 门板 / 门槛不变 |
| 门内空间与暖光 | 拱形 stencil 裁出后墙 + 地板 + 略暗侧壁 + 暖色拱顶（纯色渐变、无贴图、门框外零像素）；`0xffb070` PointLight + 拱形柔光片 + 门口椭圆光斑，随开门度渐亮，关门完全不可见 |
| 3D 待机 | 桌面默认待机 = **3D Idle**：**恢复到 bind/rest 中性站姿**（不是 Walk 帧——腿对称、双脚并排、上臂校正为自然下垂）+ 呼吸 + 轻微重心 / 头部摆动，**脚不动**、**3/4 朝向按拖拽落点动态决定**（默认右下角 = 右半边 → 左前 3/4 / yaw -45°；拖到左半边 → 右前 3/4 / yaw +45°，中线 ±40px 滞回，见「3D 拖动后朝向与拖拽边界」一节）、原地不换位置 |
| 右键动作 | 一律走 **3D 下蹲 200ms → 底停 40ms → 起跳 25px、空中 500ms 转满 360° → 落地压扁 5%（停 80ms）→ 落地帧硬切 2D → 2D 落地半蹲 90ms → 2D 动作 GIF → 2D 待机 100ms → 2D 下蹲 180ms → 下蹲底部硬切 3D → 3D 起跳 25px、空中 500ms 再转满 360° → 落地压扁 → 回弹 3D Idle**（**两端都转圈**）。全程**不淡入淡出、不缩小、不缩放 2D**：3D 只是把 canvas opacity 打到 0，2D 提前在 opacity 0 就位，切的那一刻两边一起翻；跳的是 `yawGroup` 不是窗口，窗口位置 / 脚底锚点全程不动；两个切点都落在「下蹲底部或落地压扁」，绝不在站直时硬切；2D 窗口位置按「角色真实包围盒」贴到 3D 上（脚底 + 身体中心）。详情见「右键动作：两端 360° 跳跃 + 落地/下蹲底部切层」一节 |
| 2D 兜底 / 长待机 | 3D 页面加载失败、或已退场回 2D 时，动作直接发 2D；长待机的 2D 小表演仍用原来的交叉淡入。同位置 / 同尺寸 / 同脚底，左向用右向原 GIF 镜像，不用 `*_left.gif` |
| 逐像素命中 | 3D 窗口 420×420 按最后一帧 alpha 逐像素判定：轮廓可点 / 可拖 / 可右键，透明区 `setIgnoreMouseEvents(true, { forward: true })` 穿透到桌面，不挡桌面 |
| 3D 拖动后朝向 / 拖拽边界 | 拖拽结束才按「**所在 display 的 workArea 中线 + 角色可见框中心 + ±40px 滞回**」定 3D Idle 朝向（复用 2D 的 `facingForBounds`）：左半边朝右 3/4、右半边朝左 3/4，**不再固定 -45°**；动作 / 跳跃 / 走位期间不更新，回 3D Idle 保持当前侧。拖拽**每帧** clamp：**上下**仍按固定顶留白 210 / 脚底距底 30（一字未改）；**左右**改用 `measureBody()` 量到的「当前朝向真实身体盒」（实测宽 114~119px，不再写死 180），`minX = wa.x - bodyBox.left` / `maxX = wa.right - bodyBox.right`，量不到才回退固定值兜底；窗口可部分出屏，角色头可贴屏幕顶、脚底可贴屏幕底、身体左右缘可贴屏幕左右边，但**角色不被裁切、不整只离开工作区**，过程跟手不瞬跳、松手不突变。详情见「3D 拖动后朝向与拖拽边界」一节 |
| 长待机不走路 | 至少 90–180 秒无交互才**一次一个**原地转身 / 左右看 / 偶尔 2D 小表演；禁止自主走路、自主进门、自主换位置、自动拖拽；用户一交互立刻取消，安静模式不触发 |
| 入场 / 退场 | 入场：门后出现在门槛 → 走到右下角 → **停 Walk → 原地 500ms 转身到落点对应的 3/4 朝向 → 开始呼吸**。退场：**全程 scale 1.0，不缩小、不淡出** —— 走回门口 → 停 Walk → 原地 500ms 转身背对镜头 → 再迈 22px 站进门洞 → 门板在角色前面关上 → 门关好了才隐藏角色 → 复位层级。层级用**真窗口 z-order**：每次跨门槛只切一次（入场 `door-top → pet-top`，退场 `pet-top → door-top → pet-top`）；「角色在门后」期间门洞后墙那一块 mesh 临时隐藏，让门洞保持透明，否则实心后墙会把角色整块吃掉 |
| 门槛高度补偿 | 门槛顶面比门框底面高 **7.21px**（实测 548.79 vs 556.00）。`THRESHOLD_LIFT_PX` 在跨门槛前后 24px 位移内平滑升降，脚底始终落在门槛顶面，离开后回到 30px 基线，不瞬跳、不悬浮 |
| 角色色温 | 主光中性微冷 + `0xdfe9ff` 补光，`0xffb070` 只做后侧轮廓；3D 身体接近 2D idle 的冷白，不给 2D GIF 加暖色滤镜 |

验收证据：`docs/acceptance/interior-final/`（11 张图 + README）、`docs/acceptance/idle-yaw/`（3D 待机站位）、`docs/acceptance/exit-walk/`（退场 4 张）、`docs/acceptance/layer/`（层级 8 张 + `run.log`）、`docs/acceptance/threshold/`（门槛 4 张，3 倍放大）、`docs/acceptance/action2d/`（三个动作各 4 张 3D↔2D 切换图 + 切点前后两帧 + 叠图/差异图 + 0.25 倍速两端跳跃 10 阶段图 + `run.log`）、`docs/acceptance/drag3d/`（拖动后朝向 + 四角/顶部/左右边界图 + `run.log`）、`docs/acceptance/final-run.log`（最终实机确认）、`docs/acceptance/mood/`（聊天入口 + 背对交互 11 项验收 + `run.log`）。
回归结论：`npm test` 33/33、`action2d-e2e` 59/59、`drag3d-e2e` 18/18、`mood-e2e` 11/11、`layer-e2e` 9/9、`idle3d-e2e` 长验收（含 185 秒静置）36/36、`--no-character3d` 旧流程 8/8。

## 右键动作：两端 360° 跳跃 + 落地/下蹲底部切层

3D 骨骼动作、抖毛两条路线都已放弃（骨骼代码还留在 `pet3d.js` 里，但右键不再触发）。
现在的点播是一条**去程、回程各转满一次 360°**的硬切流水线：

```text
【开始】3D Idle
  → 下蹲蓄力 200ms       （压到 0.95，明显不是抖动，脚底不动）
  → 底部停 40ms          （保持压扁，蓄住这一下）
  → 跳起 25px            （空中 500ms，绕 Y 轴匀速转满 360°）
  → 落地压扁 5%（停 80ms）
  → 落地帧硬切 2D        （1 帧内、不淡入 / 不缩小 / 不位移）
  → 2D 落地半蹲 90ms     → 120ms 自然起身
  → 2D 动作 GIF
【回程】GIF 结束
  → 2D 待机 100ms → 2D 下蹲 180ms
  → 下蹲底部硬切 3D      （2D 下蹲 0.95 / 3D 下蹲底部静态帧 0.95，同位置同脚底）
  → 3D 起跳 25px         （空中 500ms，再转满 360° —— 不是纯跳）
  → 落地压扁 5%（停 80ms）→ 回弹 180ms → 3D Idle
```

- **两端都转圈，回程不是纯跳**：去程 `jump` 与回程 `return-jump` 走同一套 `poseJump` 抛物线与
  `yaw + 2π·a`，各自落地帧都主动报 `jump-done`（`phase='land'` / `'return-land'`）。回程不是
  「下蹲 → 硬切 3D 落地帧 → 起身」，而是从下蹲底部**真的再跳一次 25px、再转满 360°**。
- **跳的是角色，不是窗口**：3D 只动 `yawGroup.position.y`（正交相机按 `pxPerUnit` 把 25px
  换算成世界单位）、`rotation.y`、`scale.y`。窗口 bounds 全程不动，空中不横移，落地脚回原脚底。
  `scaleGroup`、骨骼、Idle yaw、Walk、门、门槛、层级、拖拽边界全部不动。
- **两个切点都在「下蹲底部或落地」，绝不在站直时硬切**：去程在**落地压扁帧**切 2D；回程在
  **2D 下蹲底部**切到 3D 的 `crouch-hold` 静态帧（同 0.95、同脚底），随后才弹起转圈。
  `crouch-cut 3d=0.9500 2d=0.9500` 是这一帧的权威日志。
- **硬切怎么做**：两个窗口全程都在原地。3D 窗口**不 hide**（hide 之后再 show 有几十毫秒空档），
  只把 canvas 的 `opacity` 打到 0；2D 窗口提前以 `opacity: 0` + `idle` + 朝左就位，
  切的那一帧只翻两个 opacity。去程落地帧报 `jump-done` 后主进程再停 80ms 让观众看清落地，
  然后 `cut3dTo2d()`；回程 `cut2dTo3d()` 后立即 `sendJump(RETURN_JUMP_MS, 'return-jump')`。
- **不许有残影**：2D 的 `prepareIdleLeft()` 用 `goIdle({instant:true})` +
  `setFacing('left', {fadeMs:0})`。动作开始还会先 `closeActiveContextMenu`，整屏录制里不留菜单残留。
- **2D 从落地/下蹲姿态开始**：素材里没有落地帧，只给 `.pet-slot` 临时加
  `scaleY(0.95)`（`transform-origin: 50% 100%`，脚底不动），不改素材、不改对位算法、
  不改窗口 bounds。主进程**先量站直身体盒、摆好窗口**，之后才压成落地/下蹲姿态，
  所以 `measureIdleBody` / `bounds2dForBody` 拿到的仍是中性站姿盒。动作结束时 2D 窗口已
  `hide`（隐藏窗口不推进 CSS transition），用 `setLandingPose(false, true)` 同步清掉 transform。
- **按「身体」对位，不按窗口 bounds**：3D 用整块 `readPixels` 扫 alpha（阈值 180，排除接触
  阴影），2D 把 `idle.gif` 首帧画进离屏 canvas 扫 alpha。**脚底 Y 对齐 + 身体中心 X 对齐**，
  剩下的中心 Y 差是两边身高真实差（实测 +0.9px）。2D 窗口因此和 3D 窗口不是同一个位置
  （实测 `897,320` vs `836,308`），**不缩放 2D** 来凑比例。对位基线取主进程
  `body-align 切后`（缓存的中性站姿盒），不受 3D Idle 呼吸 / sway 摆动相位影响。

### 跳跃参数与验收

| 项 | 值 | 说 |
| --- | --- | --- |
| 开始下蹲 | 200ms，`scale.y → 0.95`（≥180ms，5~7%） | 明显蓄力，脚底不动 |
| 底部停 | 40ms（30~50ms） | 保持 0.95 不转圈，「蓄住」而非抖动 |
| 跳跃高度 | 25px（20~30px 内） | `yawGroup.position.y`，抛物线 `4a(1-a)` |
| 空中 / 转圈 | 去程 500ms + 回程 500ms，各**转满 360°** | `yaw + 2π·a` |
| 落地压扁 / 停留 | 5%（`scale.y = 0.95`）/ 80ms | 切 2D 前 / 回弹前都停一下 |
| 回程 2D 待机 / 下蹲 | 100ms / 180ms | 下蹲底部才切 3D，不站直硬切 |

0.25 倍速真整屏录制：去程 740ms→2960ms、回程 500ms→2000ms，两段连录，落盘 **10 张阶段图**
`stage-01-3d-crouch` / `stage-02-3d-hold` / `stage-03-3d-spin360` / `stage-04-land-cut-2d` /
`stage-05-gif` / `stage-06-2d-crouch` / `stage-07-cut-3d` / `stage-08-return-spin360` /
`stage-09-return-land` / `stage-10-3d-idle`。叠图 `jump-overlay.png` / `return-overlay.png`
看两端转圈幅度，`cut-overlay-*.png` 看切点对位。

页面给四个**单调峰值**（`spinPeakDeg` / `crouchMin` / `jumpPeakPx` / `jumpStage`）：落地那一帧
`mode` 立刻变 landing、底停只有 40ms，6ms 采样可能整段漏掉，用峰值与阶段标记让验收稳定读到
「转满 360° / 下蹲压到 0.95 / 跳了 25px / 有底停」，同时仍要求 `spinDeg` 空中渐进 >300° 证明是
匀速转不是瞬跳。详见 `docs/acceptance/action2d/README.md`。

## 3D 拖动后朝向与拖拽边界

这一节只描述 **3D 桌面待机（420×420 窗口）的拖拽**。2D 窗口（300×400）的朝向与
`clampToWorkArea` 一字不改；2D/3D 身体对齐、切点锚点、门、门槛、入场/退场层级也不动。

### 一、朝向：按落点动态决定，不再固定 -45°

复用 2D 的 `src/main/facing.js`（`facingForBounds` 规则 + 新增的 `facingForBoundsHyst`
滞回包装，2D 原函数保持原样）。判定用的不是窗口 bounds，而是 **3D 角色可见框中心**
（`pet3dRect(bounds).x + width/2`）：

```text
角色中心在所在 display workArea 中线左  → 'right' → 右前 3/4（最终 yaw +45°，鼻子朝画面右）
角色中心在所在 display workArea 中线右  → 'left'  → 左前 3/4（最终 yaw -45°，鼻子朝画面左）
中线 ±40px 滞回带内                    → 保持当前侧（中心附近来回拖不抖）
```

- **多显示器**：`screen.getDisplayMatching(bounds).workArea`，用角色所在那块屏的中线，
  不是固定主屏中线。
- **只在拖拽结束更新**：`endDrag3d()` 收尾时调 `updateIdle3dFacing()`；拖拽过程中朝向不变。
- **动作 / 跳跃 / 入场退场走位 / 自发小动作期间不更新**：这些状态都直接跳过。
- **回 3D Idle 保持当前侧**：`enterIdle3d` / 打断恢复 / 自发转身转回 / 跳跃回程的所有
  `type:'idle'` 下发，一律走 `idle3dYawRad()`（按当前侧取 ±45°），不再写死 `YAW_IDLE`。
  转身只改 `yawGroup.rotation.y`，窗口、脚底锚点、模型、Walk、门都不动。
- 默认右下角（右半边）仍是左前 3/4 / -45°，与历史一致。

主进程把「最终 rotation.y − modelYawOffset(90°)」作为 `yaw` 传给 3D 页面；页面
`idle(rad, ..., { turnMs })` 用固定时长原地转身过去。验收读 `getInfo().yawDeg` 与
`[e2e] state` 的 `idleFacing` / `idleYawDeg` 双向核对。

### 二、拖拽边界：上下固定不动、左右按「当前朝向真实身体盒」clamp

`src/main/petGeometry.js` 里 3D 专属几何（2D 的 `PET_TOP/PET_BOTTOM/clampToWorkArea`
完全独立）。上下边界始终固定，与身体盒无关：

```text
窗口 420×420
  顶部留白 210     ← 角色头顶 PET3D_TOP（上下不动）
  脚底距窗口底 30  ← 角色脚底 PET3D_BOTTOM = 390（上下不动）
```

左右原先固定假设「角色可见宽 180 / 左右留白 120」，但实测 3D 身体只有
约 114~120px 宽，且 3/4 朝左 / 朝右时身体盒不同 —— 固定值把边界撑大了，
拖到最左 / 最右时角色离屏幕边缘还有约 30px 空白。现在左右改用 `pet3d.js`
已有的 `measureBody()` 量到的**当前朝向真实身体盒**：

- 启动 / 回 Idle / 朝向切换（等 500ms 转身结束后）各测一次，连测 3 帧取包络
  （`left` 取最小、`right` 取最大），覆盖 Idle 呼吸 / sway 的 ±2px 漂移；
- 按 `idle3dFacing` 分两个朝向缓存；测量是异步 `executeJavaScript`，
  clamp 是同步 16ms 循环，只读缓存；量不到才回退固定 `PET3D_LEFT/RIGHT` 兜底；
- `minX = workArea.x - bodyBox.left`、`maxX = workArea.right - bodyBox.right`；
  边界取整且方向保守（`ceil` / `floor`），身体盒带小数也不裁切、窗口坐标是整数；
- **上下仍用 `PET3D_TOP / PET3D_BOTTOM`，一字未改**；朝向判定仍用固定
  `pet3dRect` / `pet3dCenterX`，一字未改；2D 对位用的 `bodyBox3d` 完全独立；
- 拖动中每帧按当前朝向盒 clamp，松手幂等再夹一次；测量完成后也幂等重夹，
  贴边时不会因朝向切换被裁切。
- 日志 `[3d] 身体盒(...) side=... bodyLeft=... bodyRight=...` 写出实测值；
  `pet3d:debug state` 另输出 `clampBodyBox` / `bodyRect` / `clampBounds` / `clampSource`。

`clamp3dToWorkArea(bounds, workArea, bodyBox)` 的四条边界：

| 边界 | 允许值 | 效果 |
| --- | --- | --- |
| `minY` | `workArea.y - 210` | 窗口顶出屏 210，角色头顶贴屏幕上边（**不动**） |
| `maxY` | `workArea.y + height - 390` | 窗口底出屏 30，角色脚底贴屏幕下边（**不动**） |
| `minX` | `workArea.x - bodyBox.left`（实测 ≈ −151） | 窗口左边出屏约 151，身体左缘贴屏幕左边 |
| `maxX` | `workArea.x + width - bodyBox.right`（实测 ≈ 1013） | 窗口右边出屏约 120，身体右缘贴屏幕右边 |

实测 `workArea = 0,0,1280×752`，左右空白明显减少：

| | 固定值（旧） | 真实身体盒（新） | 改善 |
| --- | --- | --- | --- |
| `bodyLeft / bodyRight` | `120 / 300`（假设可见宽 180） | 朝左 `152.5 / 266.5`、朝右 `151.0 / 269.5`（实测宽 114~119） | 不再写死 180 |
| `minX` / `maxX` | `−120` / `980` | `≈ −151` / `≈ 1013` | 两端各多贴 31~33px |
| 拖到最左身体左缘 | 离屏幕左边 `32.5px` | `0px`（贴边） | 少 31px 空白 |
| 拖到最右身体右缘 | `1250px`（离右边 30px） | `1279.5px`（离右边 0.5px） | 少约 30px 空白 |

- **拖拽每帧就 clamp**（`beginDrag3d` 的 16ms 循环里调 `clamp3dBoundsToDisplay`），
  而不是松手才夹 → 窗口在边缘平滑停住，不会先跑出去再被拉回来。
- **松手幂等**：`endDrag3d` 用同一个函数再算一次，只有坐标不同才 `setBounds` → 位置不突变。
- 循环与松手都用「当前窗口 bounds 匹配的 display」，避免跨屏边界时 display 切换导致瞬跳。
- `sync2dWindowTo3d()` / `boundsFor2dAnchor()` / `anchorOf()` 一字不改，脚底锚点照旧对齐。

### 三、验收

`node scripts/drag3d-e2e.js`（真实 app + CDP，18 项断言全通过，证据在
`docs/acceptance/drag3d/`）。无人值守环境拖不了真实系统光标，验收通道新增仅 `LKS_E2E=1`
生效的 `pet3d:debug { type:'drag-to', x, y }`，复用与 `endDrag3d` 相同的 clamp + 朝向更新逻辑。

| 项 | 看什么 |
| --- | --- |
| 1 | 拖到屏幕顶部：头不裁切（真实身体盒顶贴屏幕上边，窗口 `y = wa.y-210`） |
| 2 / 3 | 拖到左 / 右侧：身体左 / 右缘贴工作区边、角色完整、朝右 / 朝左 3/4、左右空白明显减少 |
| 4 | 拖到四个角：真实身体盒不出屏、脚底锚点（窗口底-30）落回 workArea |
| 5 / 5b | 中心 ±40 来回拖不抖（滞回）、连续轨迹不瞬跳、真实拖拽路径每帧 clamp、松手幂等 clamp 不突变 |
| 6 / 7 | 拖拽后 3D Idle 朝向正确；动作结束回 3D 仍保持当前侧（没被重置成 -45°） |
| 8 | 跳跃 / 落地切 2D / 回程 360° / 入场 / 退场 / 层级不回归 |
| 9 / 10 | `npm test` 33/33、`action2d-e2e` 59/59 |
| `U3` | 纯几何：上下传不传身体盒完全一致、左右按真实盒、无测量回退固定值 |

截图（均为 3D **窗口内容** 840×840 / 420 DIP；窗口本身允许部分出屏，所以
「贴边」以 `state.bodyRect` 的屏幕坐标数值为准，截图用来看角色完整与朝向）：
`00-3d-idle` / `01-top-head-not-cut` / `02-left-face-right` / `03-right-face-left` /
`04-corner-{tl,tr,bl,br}` / `05-idle-after-drag` / `06-after-action-keep-side`，
外加 `U)` 纯几何断言（滞回、真实身体盒 clamp / 兜底、多显示器、角色中心口径）。

## 目录结构

```text
liukanshan-pet/
├─ main.js                       # 透明窗 / 托盘 / 显示隐藏 / 退出 / 拖窗 / 转发消息 / 3D 主流程编排
├─ preload.js                    # contextBridge 白名单
├─ index.html                    # 2D 舞台（动作层 / 回退流程）
├─ pet3d.html                    # 3D 角色窗口（默认桌面待机）
├─ pet3d-preload.js              # 3D 窗口白名单桥（含逐像素命中上报）
├─ door.html                     # 独立的门窗口页面（3D 门 + 门内空间 + 门口光斑）
├─ door-preload.js               # 门窗口的白名单桥
├─ docs/acceptance/              # 验收图与最终实机确认日志
├─ assets/pet/
│  ├─ manifest.json              # 素材与状态的唯一真源
│  ├─ manifest.data.js           # 自动生成（prestart）
│  ├─ idle.gif / greeting.gif …  # 透明 GIF
│  └─ placeholder/*.svg          # 三视图缺失时的占位
├─ resources/tray.png            # 托盘图标（scripts/make-tray-png.js 生成）
├─ scripts/
│  ├─ build-manifest-data.js     # manifest.json → manifest.data.js
│  ├─ make-tray-png.js           # 纯 Node 生成托盘图标
│  ├─ smoke-test.js              # 无 GUI 下的逻辑冒烟测试（npm test）
│  ├─ interior-shot.js           # 门内 / 角色验收图（浅深底）
│  ├─ idle3d-e2e.js              # 3D 待机端到端验收（含 185s 静置）
│  ├─ drag3d-e2e.js              # 3D 拖动后朝向 + 拖拽边界验收
│  ├─ mood-e2e.js                # 聊天入口 + 背对交互 11 项验收
│  ├─ action2d-e2e.js            # 两端 360° 跳跃 + 切层动作验收
│  ├─ idle3d-legacy.js           # --no-character3d 旧流程校验
│  └─ final-check.js             # 最终实机确认（只启动一次 app）
├─ src/main/
│  ├─ DoorWindow.js              # 420×420 透明门窗口（居中、点击穿透）
│  ├─ CharacterFlow.js           # 3D 入场 / 退场走位与窗口层级
│  ├─ facing.js                  # 朝向纯几何（facingForBounds + 滞回包装）
│  ├─ petGeometry.js             # 2D/3D 角色可见框与拖拽 clamp
│  └─ WalkController.js          # easeInOutCubic 缓动移动 PetWindow
└─ src/renderer/
   ├─ pet.css                    # 桌宠窗口样式
   ├─ door.css                   # 门窗口样式（含 #door-spot 门口光斑）
   ├─ door-app.js                # 门窗口装配（收 open/close 指令）
   ├─ door/door3d.js             # Three.js 门 + 门内拱形空间 / 暖光 / 光斑
   ├─ pet3d/pet3d.js             # 3D 角色：Walk / Idle / 逐像素命中 / 色温
   └─ pet/
      ├─ manifest.js             # 读清单 + 探测素材 + 降级解析
      ├─ PetStage.js             # 舞台/双缓冲换图/拖拽视觉
      ├─ PetStateMachine.js      # 状态机（动画的唯一权威）
      ├─ MoodController.js       # 聊天入口 / 背对交互规则（纯逻辑）
      ├─ IdleDirector.js         # 20 秒无人理的自发动作
      ├─ PokeController.js       # 点击 → 状态机事件
      ├─ PointerController.js    # 5px 拖拽/点击判定
      ├─ DoorController.js       # 门窗口里的开门/关门动画
      ├─ EyeOverlay.js           # 眼睛层（眨眼/眯眼/消失）
      ├─ Bubble.js               # 气泡 / 聊天面板（带输入框）
      └─ app.js                  # 装配
```

## 交互

| 操作 | 结果 |
| --- | --- |
| 正对单击（第 1 下） | `curious`（`front_happy.png`）+ 原地歪头 + 气泡「干啥呀？」+ **同时打开聊天面板**（带输入框）。面板在角色头顶、不覆盖角色像素，继续点宠物仍累计 3 下 / 5 下 |
| 第 3 下（2 秒内） | `impatient`（内部 `annoyed`，`front_angry.png`）+ 原地摇头 + 随机气泡，聊天保持打开 |
| 第 4 下 | 仍是 `impatient`（只续命，不跳独立状态） |
| 第 5 下 | `back-turn`（内部 `cold`），切 `back.png` + 抱胸叠加 + 💢，计数清零 |
| 背对时单击 / 双击 / 拖拽 | 全部无反应：不计数、不新开聊天、不进好奇、不转回、不隐藏 💢 |
| 聊天已开 + 输入含「对不起」 | 转回正面 + 隐藏 💢 + 气泡「原谅你啦~」+ 清空计数（`forgive` → `idle` + 10 秒冷却） |
| 聊天没开 | 背对时不能新开聊天；8 秒后自动转回，不需要用户操作 |
| 三个状态 | 只绕脚底轴旋转 / 极轻呼吸，CSS 无 `translate`，**身体不跳** |
| 20 秒没交互 | 随机播 `wander` / `sleepy` / `happy` / `thinking`（3~6 秒），一动就打断 |
| 拖动（> 5px，仅正对） | 跟手移动，松手回弹并吸附回屏幕内 |
| 右键 | 动作子菜单（打招呼 / 程序猿 / 颠球 / 瞌睡 / 惊吓） / 聊天 / 进入情景模式 / 安静模式 / 重置位置 / 退出 |
| 托盘 | 显示 / 隐藏 / 退出情景模式 / 安静模式 / 退出 |
| 关闭窗口 | 只是隐藏；托盘「退出」才真正退出 |

冷却期内再连点只会 `curious`，不会重复生气。安静模式下 20 秒发呆只随机 `sleepy` / `wander`。
聊天已开且用户正在输入时，8 秒自动回转会暂停，输入框失焦 / 提交后立刻转回（不打断打字）。
详见「聊天入口与背对交互」一节与 `docs/acceptance/mood/`。

## 聊天入口与背对交互

规则收敛在 `src/renderer/pet/MoodController.js`（纯逻辑，可单测），状态机只做增量扩展：

- 内部状态名 `curious / annoyed / cold` **保持不变**（`smoke-test` 33/33 原样通过），
  对外用 `MOOD_ALIASES` / `getMood()` 映射成 `curious / impatient / back-turn`。
- `Bubble.js` 支持 `input`：好奇气泡本身就是聊天面板（文案 + 输入框 + 发送），
  不设自动隐藏；面板只占角色头顶，用户继续点宠物仍走 `PointerController` 累计点击。
  `app.js` 里旧的「聊两句」按钮和「对不起」按钮都已移除 —— 唯一交互退出是**真的输入**「对不起」。
- `PointerController.canInteract()` 在背对时返回 false，连 `pointerdown` 都不接，
  所以单击 / 双击 / 拖拽一律无效，也不会触发 `beginDrag`。
- `PetStage.js` 新增 `.pet-arms-crossed` 抱胸叠加层，与 `.anger-badge`（💢）一起
  只在 `cold` 时 `is-on`；都是同一只角色身上的叠加，不会出现两个角色。
- `pet.css` 三状态一律 `transform-origin: 50% 92%` + `rotate` / 极轻 `scale`，
  去掉了旧的好奇 `translateY(-3px)`、不耐烦 `translateX(20px)`、背对呼吸 `translateY(-1.5px)`。
- 8 秒自动回转由 `setAutoForgivePaused()` 控制：聊天已开且正在输入时暂停（到期记
  `pendingAutoForgive`），失焦 / 提交后立刻转回；聊天未开时严格 8 秒。
- 主进程 `requestChat()` 的 2D 临时层不再 3.2 秒无条件切回，改为
  `waitForChatClose` 跟随聊天面板，保证连点计数不被切层打断；
  `play2dInterlude` 新增的 `maxMs / waitForChatClose / fromTap` 仅聊天调用传入，
  自发小动作与动作兜底行为一字不变。默认 3D 待机单击（`pet3d:tap`）仍只点头，
  因为 `final-check` / `drag3d-e2e` 都用合成鼠标点/拖 3D 窗口，切层会破坏窗口层级断言。

**happy / annoyed 的 3D 素材（登记，本轮未接入渲染）**：
`C:\Users\Yang\Downloads\Meshy_AI_Cute_Dog_Multi_View_20261129_image-to-3d-texture.glb`（happy）
与 `Meshy_AI_Winking_Cartoon_Dog_20261129_image-to-3d-texture.glb`（annoyed）
都是 `pygltflib` 导出的**静态贴图模型**（无骨骼、无动画、无节点命名）；项目当前 3D 角色
`assets/pet/liukanshan_retry.glb` 才有 `Head` / `LeftArm` / `RightArm` 等骨骼。
三个状态必须共用同一只角色且「身体不跳」，直接切换两个不同 glb 会带来尺寸 / 站位跳变，
静态模型也做不了歪头 / 抱胸，所以本轮仍用同一套 2D 素材表现三状态，3D 模型留作后续素材来源。

## 门与走动（`--no-character3d` 旧 2D 流程）

> 以下描述的是**回退流程**（CSS 3D 门 + 2D walk GIF）。默认 3D 流程见上面「当前状态」。

门是**单开的奶油门**：象牙色厚拱框 + 一整扇焦糖色门板 + 门板左侧的深色圆球把手，右侧两颗铰链（画在门板下层，关门时被门板盖住，不会出现在门板正面）。
开门用 CSS 3D（`perspective: 4200px` + `rotateY(63deg)`，`transform-origin: 100% 50%`，透视原点压在右下角）绕右边向外旋开，不是滑门。
门板左缘挂着一块**与门板垂直的侧面**（`--leaf-depth: 13px`），只在开门时淡入 —— 关门时它和视线平行、且 `opacity: 0`，正面是干净的一整块。
门比上一版小一圈（274×292，原 300×320），门洞暖光是琥珀色而不是惨白。

门不在桌宠窗口里，而是一个独立的 **420×420 透明置顶窗**（`door.html`），放在主屏工作区正中，
`focusable:false` + `setIgnoreMouseEvents(true, { forward: true })`，纯视觉层，点击一律穿透到桌面。

| 流程 | 顺序 |
| --- | --- |
| 启动 | 单扇门先关着 300ms → 绕右侧铰链 rotateY 旋开 900ms（合计 1.2s）→ 门保持开着，看山**在门后**（把门窗口临时提到宠物窗上面）→ 起步走出 34px 后再把宠物窗提回门上面，看起来是「从门洞里走出来」→ 4s 走到右下角（朝右）→ 宠物走完才关门 700ms、门窗隐藏 |
| 进入情景模式 | 门**先**在中央旋开 1.2s 并保持开着 → 朝左走到门口 3.8s（`walk_left`）→ 转身用 `back.png` 停 380ms → **900ms 缩小(0.55)+上移+淡出** → 隐藏宠物窗 → 关门 700ms → 门留在屏幕上再停 700ms 才隐藏 → 回调 `enterWorld('classroom')` 桩 |
| 退出情景模式 | 门打开 → 看山以 0.55+透明出现（此时仍在门后，被门洞暖光挡住）→ **450ms 放大+淡入** → 走出 34px 后提到门上面 → 朝右走到右下角 4s → 关门（托盘「退出情景模式」触发） |

`WalkController` 在主进程里用 `setPosition` 按 `easeInOutCubic` 每 16ms 推一步，目标位置 clamp 到主屏
workArea；同一时刻只允许一个 walk，新的会先取消旧的；移动期间窗口临时忽略鼠标，结束恢复。
走路前由 `WalkController.directionTo()` 比较目标 x 与当前 x 决定朝向，渲染层播 `walk_right.gif` / `walk_left.gif`；
走完保持最后朝向，不强制回右边。

进门姿态（背对镜头）用 manifest 里的 `enterDoor`（`back.png`），由渲染层直接渲染，**不经过状态机**：
`cold` 会带生气图标，不能拿来当转身。走完这一趟时主进程随 `walk` 消息下发 `endPose: 'back'`，
渲染层在走路结束的同一帧就落到背面，中间不会闪一帧 idle。

层叠：宠物窗显示时一律 `setAlwaysOnTop(true, 'floating')` + `moveTop()`，不依赖「后显示的自然在上」；
「从门后走出」时反过来由 `DoorWindow.raise()` 把门窗口提到最前，走出 `DOOR_EXIT_PX = 34` 像素后再由 `makeDoorExitRaiser()` 把宠物提回上面。

朝向（facing）只影响取素材，不参与状态机：`manifest.get(state, 'left')` 取候选上的 `left` 字段（镜像素材），
没有 `_left` 变体就回退原素材（`back.png` 两个方向通用）。

层叠关系不靠「后显示的自然在上」：宠物窗每次显示（开场、出门、托盘叫回）都会 `setAlwaysOnTop(true,'floating')`
+ `moveTop()`，门窗只在 `show()` 时抬一次，所以宠物始终压在门上。

进出门的缩放淡出由渲染层的 `.pet-slot.is-door-out / .is-door-in` 两个类完成（450ms），
主进程发 `{type:'door-transition', phase:'out'|'in'}`，等过渡结束再隐藏/开始走路；
从托盘把宠物从情景模式里叫回来时发 `phase:'reset'` 清掉缩小态。

## 状态机

```text
idle ──tap×1~2──▶ curious ──1.5s──▶ idle
idle ──tap×3/2s──▶ annoyed ──2.6s──▶ idle(+10s 冷却)
annoyed ──tap(第4次)──▶ annoyed（续命，不换状态）
annoyed ──tap(第5次)──▶ cold ──8s | 对不起──▶ forgive ──0.9s──▶ idle(+10s 冷却)
```

状态机是动画的唯一权威。外部（点击、拖拽、以后的 AI 层）只能 `dispatch` 事件：

```js
stateMachine.dispatch({ type: 'tap', burst: 3 });
stateMachine.dispatch({ type: 'forgive' });
```

状态变化会派发 DOM 事件，上层可以订阅：

```js
document.addEventListener('pet:state', (e) => console.log(e.detail));   // { state, asset, ... }
document.addEventListener('pet:activity', (e) => console.log(e.detail)); // { event: 'poked_angry', ... }
```

`pet:activity` 的 `event` 就是 `poked_curious` / `poked_angry` / `poked_cold`。

对外语义名由 `MOOD_ALIASES` 提供：`curious`（好奇）/ `impatient`（= `annoyed`）/
`back-turn`（= `cold`），`getMood()` 与 `getSnapshot().mood` 返回语义名，
内部状态名与时间常量一字未改。`cold` 的 8 秒定时器在
`setAutoForgivePaused(true)`（聊天已开且正在输入）时只记 `pendingAutoForgive`，
恢复后立刻 `goForgive()`；聊天未开时严格 8 秒自动转回。

## 素材与 manifest

所有路径都只在 `assets/pet/manifest.json` 里，业务代码不写死任何素材名。

每个 state 用 `candidates` 表示优先级，第一项即首选（也就是它的 `src` / `type` / `loop`）：

```json
"cold": {
  "candidates": [
    { "src": "back.png", "type": "png", "loop": true },
    { "src": "placeholder/back.svg", "type": "svg", "loop": true },
    { "src": "idle.gif", "type": "gif", "loop": true }
  ]
}
```

加载时会先探测每条候选是否真的存在，取第一个可用的。

三视图相关的状态（`curious` / `annoyed` / `forgive` / `dodge` / `cold`）在没有 PNG 时**先退到占位 SVG**，
再退到 `greeting.gif` / `wander.gif` / `idle.gif`。这样表情（眨眼、眯眼）由 `EyeOverlay` 保证，
不会因为缺图就把"好奇"变成"打招呼"。占位图也全丢的情况下还会继续往 GIF 退，
最后连 `idle.gif` 都没了也能靠占位起来，所以**素材全丢也不会崩**。

缺什么素材写在 `ASSETS_TODO.md`。

## 为什么有个 manifest.data.js

`file://` 页面里 `fetch` / `XHR` 读本地 JSON 会被 Chromium 的同源策略拦掉，
而 `<script src>` 不受限制。所以用 `scripts/build-manifest-data.js` 把 JSON 包成
JS 文件。`manifest.json` 仍然是唯一真源，`manifest.data.js` 是构建产物。

改了 manifest 之后跑一次 `npm run build:manifest`（或直接 `npm start`）。

## IPC

`preload.js` 只暴露这些方法，不把 `ipcRenderer` 交给页面：

```js
window.pet = {
  openChat(), enterWorld(worldId), exitWorld(), setQuietMode(enabled), onState(callback),
  beginDrag(), endDrag(), openContextMenu(),
};
```

前 5 个是约定的白名单。后 3 个是实现桌面级交互必须的**具体方法**：

- `beginDrag` / `endDrag`：无边框透明窗如果用 `-webkit-app-region: drag`，点击事件会被系统吞掉，
  没法同时支持「拖动」和「点击」；所以改由主进程按光标位置跟手移动窗口。
- `openContextMenu`：右键菜单必须走系统原生菜单，否则会被 300×400 的窗口裁掉。

主进程收到的消息：

| 通道 | 作用 |
| --- | --- |
| `pet:open-chat` | 回推 `{type:'chat-request'}`，渲染层显示聊天 stub |
| `pet:enter-world` | 主进程编排：走回中央 → 开门 → 隐藏宠物窗 → 回推 `{type:'world', action:'enter'}` |
| `pet:exit-world` | 主进程编排：开门 → 走出门口 → 走到右下角 → 关门 |
| `pet:set-quiet` | 同步托盘勾选状态 |
| `pet:drag-begin` / `pet:drag-end` | 开始/结束光标跟随 |
| `pet:context-menu` | 弹原生右键菜单 |

主进程回推给渲染层的消息（`pet:state`）：`chat-request` / `action` / `world` / `quiet-mode`，
以及门与走动新增的 `walk`（`{running:true|false}`，渲染层据此播/停走路动作）和 `toast`。

门窗口有独立的 `door-preload.js`，只暴露 `onCommand / ready / done`；`door:command` 下行，
`door:ready` / `door:done` 上行。

安全设置：`contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`，
无 `eval`、无远程脚本，页面带 CSP（只放行本地 `file:`，禁止任何远程源）。

## 测试

无 GUI 环境下也能跑核心逻辑：

```bash
node --check main.js
node --check preload.js
npm test        # = node scripts/smoke-test.js
```

`npm test` 用最小 DOM/timer stub 真实执行状态机与控制器，覆盖：
戳一戳全流程、10 秒冷却、安静模式、5px 拖拽阈值、素材降级链、眼睛层开关、存档位置、3D 门 120° / 正视图。
当前 **33 / 33 全部通过**。

端到端验收（需 GUI 环境）：`node scripts/idle3d-e2e.js --wait=185`（36/36）、
`node scripts/final-check.js`（最终实机确认 11/11）、`node scripts/idle3d-legacy.js`（旧 2D 流程 8/8）。

## 已知问题与取舍

以下四项是**已知取舍，不是待修 bug**。项目已进入演示 / 打包阶段，不再调整效果：

| 项 | 说明 |
| --- | --- |
| 鞋穿插 | Walk 第 8 / 16 帧两只鞋互相穿插，来自 GLB 原始绑定动画；不改骨骼 / 权重 |
| 身体接缝 | 腹部下缘有硬折痕，是模型本身的蒙皮折痕；不改模型 |
| 2D 动作与 3D 待机画风差异 | 2D GIF 与 3D 模型不是同一套渲染；交棒用同位置、同尺寸、同脚底 + 交叉淡入淡出压住跳变，不重做 2D 素材 |
| 浅色壁纸对比度 | 奶油门 + 冷白角色在米白壁纸上对比度偏低；不做壁纸采样、不加描边层 |

**这些是已知取舍，不是待修 bug。**

其余工程限制（与视觉取舍无关）：

- 走动只支持主屏：`WalkController` / `DoorWindow` / 3D 走位都按 `screen.getPrimaryDisplay()` 定位，多屏未处理。
- 拖拽时窗口由主进程按光标位置移动，多显示器且缩放比例不同时可能有一两像素的偏差。
- `cold` 目前用静态占位背面图，视觉上是「不动的一坨」，已加轻微呼吸动画。
- `manifest.data.js` 需要和 `manifest.json` 保持同步，改了 json 记得 `npm run build:manifest`。
