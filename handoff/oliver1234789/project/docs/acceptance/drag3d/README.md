# 3D 拖动后朝向 + 拖拽边界 → 验收证据

`node scripts/drag3d-e2e.js`（真实 app + CDP，**18 项断言全通过**，`run.log` 为完整输出）。

无人值守环境拖不了真实系统光标，验收通道新增仅 `LKS_E2E=1` 生效的
`pet3d:debug { type:'drag-to', x, y }`，**复用与 `endDrag3d` 完全相同**的
「按当前朝向真实身体盒 clamp + 拖拽结束朝向更新」产品逻辑；另外用 CDP 真实派发
`mousePressed / mouseMoved / mouseReleased` 验证 `beginDrag3d` 的每帧 clamp 路径。

实测环境：`workArea = 0,0,1280×752`（中线 640），3D 窗口 420×420。

**本轮变更范围**：只改 3D 拖拽的**左右边界**——从固定 `PET3D_LEFT=120 /
PET3D_RIGHT=300`（假设可见宽 180）改成 `measureBody()` 量到的当前朝向真实身体盒。
**上下边界、朝向判定、2D、跳跃 / 动作 / 门 / 对齐全部未动。**

## 一、朝向按落点动态决定（不再固定 -45°）

复用 2D `src/main/facing.js` 的 `facingForBounds` 规则，新增 `facingForBoundsHyst`
包装实现中线 ±40px 滞回；**2D 原函数一字未改**（`npm test` 33/33 保持）。

```text
角色可见框中心 < 所在 display workArea 中线 - 40  → 'right' → 右前 3/4（yaw +45°）
角色可见框中心 > 所在 display workArea 中线 + 40  → 'left'  → 左前 3/4（yaw -45°）
中线 ±40px 带内                                   → 保持当前侧（来回拖不抖）
```

| 落点 | 窗口 x | 真实身体盒 x | facing | yawDeg |
| --- | --- | --- | --- | --- |
| 入场右下角（默认） | 836 | 988.5 | `left` | −45 |
| 拖到最左 | **−151**（出屏 151） | **0**（贴工作区左边） | `right` | **+45** |
| 拖到最右 | **1013** | right = **1279.5**（贴工作区右边） | `left` | −45 |
| 中心 ±30 来回 6 次 | 变化 | — | 始终 `left`（不抖） | −45 |

- 判定按 `pet3dRect(bounds)` 的**角色可见框中心**，不是窗口 bounds 中心；
  `pet3dCenterX({x:836}) = 1046 = 836 + 210`。**本轮未改朝向判定**。
- 多屏用 `screen.getDisplayMatching(bounds).workArea`：纯几何 `U4` 用同一角色中心
  `cx=2000` 在主屏（中线 960）判 `left`、在右侧副屏（中线 2880）判 `right`，
  证明不是固定主屏中线。
- **只在拖拽结束更新**，动作 / 跳跃 / 入场退场走位 / 自发小动作期间跳过。
- **回 3D Idle 保持当前侧**：拖到左侧成 `right` 后完整跑一遍
  「跳跃 → 2D GIF → 回程」动作，结束仍 `facing=right / yaw=45 / mode=idle`，
  没有被重置成默认的 −45°。

主进程日志样例（每次拖拽落点一条）：

```text
[3d] 朝向(drag-to) side=left→切换 centerX=1223 middle=640 hyst=±40 workArea=0,0,1280x752 idleYawDeg=-45
[3d] 朝向(drag-to) side=right→切换 centerX=59 middle=640 hyst=±40 workArea=0,0,1280x752 idleYawDeg=45
[3d] 朝向(drag-to) side=left 保持 centerX=640 middle=640 hyst=±40 workArea=0,0,1280x752 idleYawDeg=-45
```

## 二、拖拽边界：上下固定不动、左右按「当前朝向真实身体盒」clamp

上下边界始终固定，与身体盒无关（一字未改）：

```text
窗口 420×420
  顶部留白 210     ← 角色头顶 PET3D_TOP（上下不动）
  脚底距窗口底 30  ← 角色脚底 PET3D_BOTTOM = 390（上下不动）
```

左右原先固定假设「角色可见宽 180 / 左留白 120 / 右留白 300」，但实测 3D 身体
只有约 114~120px 宽，且 3/4 朝左 / 朝右时身体盒不同 —— 固定值把边界撑大了，
拖到最左 / 最右时角色离屏幕边缘还有约 30px 空白。现在左右改用 `pet3d.js`
已有的 `measureBody()` 量到的**当前朝向真实身体盒**（窗口内 DIP 坐标）：

- 启动 / 回 Idle / 朝向切换（等 500ms 转身结束后）各测一次，**连测 3 帧取包络**
  （`left` 取最小、`right` 取最大），覆盖 Idle 呼吸 / sway 的 ±2px 漂移，防贴边裁切；
- 按 `idle3dFacing` 分 `left` / `right` 两个缓存；测量是异步 `executeJavaScript`，
  clamp 是同步 16ms 循环，只读缓存；**量不到才回退固定 `PET3D_LEFT/RIGHT` 兜底**；
- `minX = workArea.x - bodyBox.left`、`maxX = workArea.right - bodyBox.right`；
  `clamp3dXBounds()` 取整且方向保守（`Math.ceil` / `Math.floor`），身体盒带小数也不裁切，
  同时 `bounds.x` 一定是整数，`setBounds` 不会因小数坐标在 DPI 缩放下把窗口宽度舍成 421；
- **上下仍用 `PET3D_TOP / PET3D_BOTTOM`**；朝向判定仍用固定 `pet3dRect` / `pet3dCenterX`；
  2D 对位用的 `bodyBox3d` 完全独立；
- 拖动中每帧按当前朝向盒 clamp，松手幂等再夹一次；测量完成后也幂等重夹，
  贴边时不会因朝向切换被裁切；`drag-to` 验收通道按**落点对应朝向**取盒，
  避免切换后盒变窄留下几 px 空白；
- 日志 `[3d] 身体盒(...) side=... bodyLeft=... bodyRight=...` 写出实测值：
  朝左示例 `bodyLeft=152.5 bodyRight=266.5 width=114.0`、
  朝右示例 `bodyLeft=151.0 bodyRight=269.5 width=118.5`；
  `pet3d:debug state` 另输出 `clampBodyBox` / `bodyRect` / `clampBounds` / `clampSource`。

`clamp3dToWorkArea(bounds, workArea, bodyBox)` 的四条边界（本环境 workArea 高 752、宽 1280）：

| 边界 | 公式 | 实测 | 效果 |
| --- | --- | --- | --- |
| `minY` | `wa.y - 210` | **−210** | 窗口顶出屏 210，角色头顶贴屏幕上边（**不动**） |
| `maxY` | `wa.y + h - 390` | **362** | 窗口底出屏 30，脚底贴屏幕下边 `foot=752`（**不动**） |
| `minX` | `wa.x - bodyBox.left`（朝右 ≈ 151） | **−151** | 身体左缘贴工作区左边 |
| `maxX` | `wa.right - bodyBox.right`（朝左 ≈ 266.5） | **1013** | 身体右缘贴工作区右边 |

实测左右空白明显减少：

| | 固定值（旧） | 真实身体盒（新） | 改善 |
| --- | --- | --- | --- |
| `bodyLeft / bodyRight` | `120 / 300`（假设可见宽 180） | 朝左 `152.5 / 266.5`、朝右 `151.0 / 269.5`（实测宽 114~119） | 不再写死 180 |
| `minX` / `maxX` | `−120` / `980` | `≈ −151` / `≈ 1013` | 两端各多贴 31~33px |
| 拖到最左身体左缘 | 离屏幕左边 `32.5px` | `0px`（贴边） | 少 31px 空白 |
| 拖到最右身体右缘 | `1250px`（离右边 30px） | `1279.5px`（离右边 0.5px） | 少约 30px 空白 |

四角实测（**真实身体盒 `bodyRect` 全部落在 workArea 内**；固定 `charRect` 只保留给脚底锚点）：

```text
tl@-151,-210 foot=180 | tr@1013,-210 foot=180
bl@-151, 362 foot=752 | br@1013, 362 foot=752
```

- **拖拽每帧 clamp**（`beginDrag3d` 16ms 循环），窗口在边缘平滑停住，不会先跑出去再被拉回。
  连续轨迹窗口 x `870,760,650,540,430,320,210,100,-10`（等步 110，无瞬跳）。
- **松手幂等**：`endDrag3d` 用同一函数再算一次，坐标相同就不 `setBounds`。
  真实拖拽路径实测 `拖中@430,76 → 松手@430,76`（`Δ=0,0px 幂等=true`）。
- `sync2dWindowTo3d()` / `boundsFor2dAnchor()` / `anchorOf()` 一字未改，
  2D/3D 身体对齐、切点锚点、门、门槛、入场/退场层级全部冻结。

## 三、18 项断言与用户验收清单对应

| 断言 | 用户项 | 结果 |
| --- | --- | --- |
| `U1/U2` | ⑤ 滞回 ±40 不抖（纯几何） | 中心带内保持、越界才翻 |
| `U3` | ②④ 上下不动 / 左右按真实盒 / 无测量兜底 | `topY=-210 bottomY=650 leftX=-120 rightX=1620`（兜底）→ 真实盒 `leftX=-150 rightX=1650`（各多贴边 30px）；上下传不传身体盒完全一致 |
| `U4` | 一⑩ 多显示器用所在 display | 主屏 `left` / 副屏 `right` |
| `U5` | 一⑨ 按角色中心不按窗口 bounds | `pet3dCenterX` 口径未改 |
| `0` | 默认右下角仍 −45°（不回归） | `facing=left yaw=-45 mode=idle` |
| `1` | ① 拖到屏幕顶部头不裁切、④ 顶部仍能贴边 | `bounds.y=-210 bodyRect.y=0.0 bodyTop=210` |
| `2` | ② 拖到最左身体左缘贴边、完整、朝右、⑦ 空白减少 | `bounds.x=-151 bodyRect.x=0.0 bodyLeft=151`（固定 120，多贴边 31.0px）`facing=right yaw=45` |
| `3` | ③ 拖到最右身体右缘贴边、完整、朝左 | `bounds.x=1013 bodyRect.right=1279.5 bodyRight=266.5`（固定 300，多贴边 33.5px）`facing=left yaw=-45` |
| `4` | ④ 四个角角色完整、底部仍能贴边 | 四角 `bodyRect` 全在 workArea 内、`foot=180 / 752` |
| `5/5b` | ⑤ 中心不抖 / 不瞬跳 / 松手不突变 | facing 序列全 `left`；真实拖拽 `Δ=0,0px 幂等=true` |
| `6` | ⑥ 拖拽后 3D Idle 朝向正确 | `facing=right yaw=45 mode=idle` |
| `7` | ⑦ 动作结束回 3D 保持当前侧 | 动作后仍 `right / 45 / idle` |
| `8` | ⑧ 朝向切换正常、跳跃/入场/退场不回归、⑨ 33/33、⑩ 59/59 | 朝向切换后盒刷新 + 幂等重夹；`final` 11/11、`layer` 9/9、33/33、59/59 |
| `9` | ⑨ 33/33 | 实跑 `smoke-test` 通过 33/33 |
| `10` | ⑩ 59/59 不回归 | `action2d-e2e` 最新 `run.log` 59/59 |

回归实跑结论：`npm test` 33/33、`action2d-e2e` 59/59（连续两次）、
`final-check` 11/11、`layer-e2e` 9/9、`drag3d-e2e` 18/18。

## 四、截图

截图均为 3D **窗口内容** `840×840`（420 DIP）；窗口本身允许部分出屏，所以
「贴边」以 `state.bodyRect` 的**屏幕坐标数值**为准，截图用来看角色完整与朝向。

| 文件 | 看什么 |
| --- | --- |
| `00-3d-idle.png` | 入场默认右下角，左前 3/4（−45°） |
| `01-top-head-not-cut.png` | 拖到顶部，角色头顶贴屏幕上边、未被裁切 |
| `02-left-face-right.png` | 拖到最左，身体左缘贴边、单只角色完整、转成右前 3/4（+45°） |
| `03-right-face-left.png` | 拖到最右，身体右缘贴边、角色完整、左前 3/4（−45°） |
| `04-corner-{tl,tr,bl,br}.png` | 四角：真实身体盒不出屏、脚底锚点落回 workArea |
| `05-idle-after-drag.png` | 拖拽结束后 3D Idle 朝向与当前侧一致 |
| `06-after-action-keep-side.png` | 完整动作结束后仍是当前侧，未被重置 |
