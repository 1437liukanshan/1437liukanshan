# 跳跃弯膝缓冲 + 不耐烦台词扩池（jumpknees）

在「点击 Q 弹 + 压扁最大帧换 body」之上的一轮改动。**不改模型资产、不重新绑骨、不改门 / 入场 / 退场 / 跳跃转场 / 拖拽边界 / 点击 Q 弹、不动跳跃时序。**

运行：`node scripts/jumpknees-e2e.js`（21/21）
日志：`run.log`　截图：本目录 5 张 PNG

---

## 一、跳跃弯膝

### 病根与思路

原跳跃只压扁 `yawGroup.scale.y`，腿是直的，观感像「整个身体被压扁」而不是「蹲下去再弹起」。
本轮**只借现有 6 根腿骨叠局部旋转**（`bone.rotateX`），不新增骨骼、不重绑、不写 `position/scale/visible/material`，
`yawGroup` 的 `position / rotation / scale` 与窗口 bounds 一律不碰，因此不与点击 Q 弹抢 transform。

实测（腿骨轴向探针，用后已弃）结论：这副骨架腿骨的局部 X 轴就是矢状面摆腿轴，左右腿符号一致，不需要镜像。
统一深蹲近似公式：

```
up   = -k / 2      // 大腿前抬
leg  = +k          // 膝盖弯（2 倍）
foot = -k / 2      // 脚掌反向补偿，保持贴地
lean = 4° * frac   // spine 前倾（与腿兄弟分支，动它脚完全不动）
```

`k=0` 等价于不动（只清读数）。`restoreSnapshot()` 每帧先把腿恢复成 rest 直腿再叠一层，绝不累积。
脚趾基线用 `model.worldToLocal()` 换算成模型空间，逆掉 yawGroup 的 360° 旋转与 scale，漂移读数不受转圈干扰。

### 各阶段

| 阶段 | k（膝角） | 动作 |
|---|---|---|
| 下蹲 crouch 200ms | `0 → 32°` | 大腿前抬、膝盖弯、脚掌反向贴地、身体前倾 4°、`scale.y → 0.95` |
| 底停 hold 40ms | `32°` | 蓄住，不转圈 |
| 起跳 air 前段（a<0.15） | `32° → 0` | 膝盖快速伸直、脚掌离地 |
| 空中 air 中段（0.28≤a<0.82） | `12°` | 膝盖微收，脚不完全绷直，不干扰 360° 转圈 |
| 落地前 air 末段（a≥0.82） | `12° → 0` | 腿伸向地面 |
| 落地 land 帧 | `27°` | 接触瞬间弯膝 + 身体下沉 `scale.y=0.95`，脚掌贴地 |
| landing-recover 160ms | `27° → 0` | 缓冲、膝盖回正、回 Idle |

- 去程落地帧与回程落地帧都是 3D 前台可见帧，都给接触弯膝；**2D 窗口在前台播放的那一段 3D 已隐藏**，`crouch-hold` / `landing` 静态帧的 tick 只 `render()`，不重摆骨骼，不会硬加 3D 膝盖。
- 回程才走 `landing-recover`（观众看得见「接触弯膝 → 缓冲 → 回正 → 回 Idle」）；去程落地后由 2D 动作层接管。
- 跳跃时序常量一个没改：`200 + 40 + 500 = 740ms`、`25px` 高、两端各 360°、`LAND_RECOVER_MS = 160`（120~180ms 区间内）。

### 实机读数（真实主流程，去程 + 回程）

```
去程  crouchMax=32  airStraightMin=0  airTuckMax=12  airReachMin=0
      landMax=27  leanMax=4  toeMinY=0.0015  driftPx=5.0366
      stages=crouch>hold>air>land  spinPeak=360  samples=134
回程  stages=crouch-hold>air>land>recover
      crouchMax=32  airTuckMax=12  landMax=27  recoverMin=0
      toeMinY=0.0015  samples=127
```

- 脚趾全程最低世界 y `0.0015 > 0` → **不穿地**；模型空间水平漂移最大 `5.04px` → **不脚滑**。
- 脚底锚点 `jumpYPx=0`、窗口 bounds 前后都是 `836,308`，回 Idle 后 `squash≈1`、`k=0`。

### 为什么用「产品内部单调峰值读数」

冷启动直调 `api.jump()` 逐帧采样会被 Chromium 的 rAF 虚拟节流（上一轮 clickspring 也踩过），
曲线采样不可靠。沿用项目里 `jumpSpinPeakDeg` 的成熟做法：每个姿态函数摆完、`updateMatrixWorld` 之后
自己记一笔 `sampleJumpLegs(stage)`，按阶段累积 `crouchMax / airStraightMin / airTuckMax / airReachMin /
landMax / recoverMin / leanMax / toeMinWorldY / toeMaxDriftPx / stages`。
`getInfo().jumpLegPeaks` 读一次即可还原整条曲线，与 CDP 采样时机无关；`getInfo().jumpLegs` 另给当前帧读数。

---

## 二、不耐烦台词扩池

`Mood3D.LINES.impatient` 从 2 条扩到 **12 条**（用户给的 12 句全收）：

```
别戳啦！ / 再戳咬你哦！ / 住手住手！ / 烦不烦啊你！ / 不许戳我！ / 我生气咯！
有点边界感！ / 再戳就真生气了！ / 你手欠是不是！ / 够了啊！ / 别戳了，痒！ / 再戳不理你了！
```

- 3 下不耐烦时 `_pickNoRepeat()` 从「排除上一句」的池里等概率随机（**不是轮播**），`lastImpatient` 跨 reset / interrupt / 自动转回保留，保证连续两次不重复同一句。
- 气泡 `.mood-bubble` 本来就有 `max-width:260px + white-space:pre-wrap + word-break:break-word + pointer-events:none`；
  `layoutMoodUI()` 用 `sizeOf()` 实测高度摆位并 clamp 进可见区，长句自动换行、不溢出、不挡角色点击。
- 台词只改 `onBubble` 的参数：状态机 / 摇头（±13°、3 个来回）/ 抱胸 / 背对 / 退场 / 走路全部不动；聊天打开时仍能计数、仍能出气泡。

实机：3 下气泡 `够了啊！`、下一轮 `有点边界感！`（不重句）；灌入 24 字长句后气泡 `204×62` 两行完整、位于 `(114,133)`，聊天输入框仍在其上方可见区。

---

## 三、验收断言（21 项）

### U) 纯 Node 假时钟（4 项）
U1 池 ≥10、12 句全在、无重复｜U2 连续 500 次抽取 0 次重上一句｜U3 3 下 impatient + `body_annoyed` + 摇头 + 气泡出自池 + 不进背对｜U4 两轮 3 下不重句、聊天已开仍能进 impatient。

### S) 源码静态（6 项）
S1 六根腿骨 + 2 脚趾 + spine 全部 `getObjectByName` 复用，`applyJumpKnees` 只写骨骼旋转｜S2 `-k/2 / +k / -k/2` 公式与 32/12/27/4 落在要求区间｜S3 跳跃时序常量一个没改｜S4 去程/回程落地弯膝 + 160ms 缓冲 + 2D 接管期静态帧不重摆 + 点击 Q 弹守卫｜S5 台词池不重句 + 长句 CSS + 实测高度 clamp｜S6 `jumpLegs` / `jumpLegPeaks` 读数接线。

### R) 真实 app + CDP（11 项）
R0 启动｜R1 下蹲静态帧 k=32、脚贴地、脚底/窗口不动、前倾 4°｜R2 落地静态帧 k=27、`squash=0.95`、360° 已满｜R3 160ms 缓冲 27°→0 回 Idle｜R4 去程完整跳跃各阶段 + 不穿地不脚滑｜R5 回程看得见缓冲（crouch-hold>air>land>recover）｜R6 360° 完整 + 脚底/窗口/缩放不动｜R7 3 下台词池 + 聊天已开仍显示 + 不挡点击｜R8 长句气泡换行不溢出｜R9 两轮不重句 + 点击 Q 弹仍 0.92/1.05｜R10 控制台 0 error / 0 warn。

---

## 四、截图

| 文件 | 内容 |
|---|---|
| `01-crouch-knees.png` | 下蹲底部静态帧：32° 弯膝、脚掌贴地、身体略前倾 |
| `02-landing-knees.png` | 落地接触静态帧：27° 弯膝 + 0.95 下沉 |
| `03-idle-after-recover.png` | 缓冲结束回 Idle：膝盖回正、站直 |
| `04-impatient-line.png` | 3 下不耐烦：随机台词气泡 + 聊天输入框 |
| `05-long-line-bubble.png` | 24 字长句气泡自动换成两行，聊天框仍在可见区 |

---

## 五、冻结项（本轮未动）

- `pet_mood.glb` 资产 / 24 骨骼 / 共享 Skeleton / 只切 `visible` 的换 body 方式
- 门板 / 入场 / 退场 / 跳跃转场（去程 360°、回程接住）/ 拖拽边界
- 点击 Q 弹（共用弹簧、压扁最大帧换 body）、2D GIF 正常路径
- 跳跃时序 `200/40/500/740ms`、25px 高、0.95 压扁、160ms 缓冲之外的既有行为

## 六、回归

`npm test` 33/33、`action2d` 59/59、`final-check` 11/11、`layer` 9/9、`drag3d` 18/18、
`mood3d` 33/33、`fixes3d` 19/19、`clickspring` 15/15（详见各目录 `run.log`）。
