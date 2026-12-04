# 退场：走进门 → 门关上 → 角色消失（真实屏幕截图）

4 张都是**真实整屏录制**（`scripts/screen-capture.js` 整屏采集，非逐窗口 capturePage 合成），
再按门窗口区域（屏幕 430,144,420×420 DIP）1:1 裁出来 —— 看到的就是当时屏幕上真实的合成结果（含窗口 z-order、透明区）。

| 文件 | 时刻 | 对应动作 |
| --- | --- | --- |
| `1-walking-to-door.png` | 录制 8402ms | 从右下角走回门口，**门外**、正常大小，门已开 |
| `2-standing-inside-door-open.png` | 9790ms | 停 Walk → 原地 500ms 转身背对镜头 → 再迈 22px，**站在门洞里，门还开着** |
| `3-door-half-closed-character-covered.png` | 10026ms | 门板从右侧扫过来，**角色右侧被门板遮住**（裁切边界竖直、贴着门板自由边） |
| `4-door-closed-character-gone.png` | 10318ms | 门**完全关闭**，角色被门板盖满，随后窗口隐藏 |

## 这一版退场的做法

```
走回门口（scale 1.0）→ 停 Walk
→ 原地 500ms 转身，最终 yaw 180°（背对镜头）
→ yaw 锁定，再迈 22px 站进门洞（脚底离开门槛）
→ 门板在角色前面关上（700ms）
→ 门关好后才 hide() 角色窗口
→ 复位层级、收掉门窗口
```

- **不缩小**：`walkToBounds` 的 `scaleFrom / scaleTo` 都是 1，`idle()` 不动缩放的 `scaleGroup`。
  实测退场全程每 100ms 采样 `info.scale` 恒为 `1`（见下）。
- **不淡出**：删掉了 `door-in` 的 900ms 缩小淡出（连同 pet3d 的 `.is-door-in` 规则）。
- **不瞬移**：转身只改 `yawGroup.rotation.y`，窗口位置不动（实测转身 500ms 内 `screenY` 恒为 166）。
- **遮挡不用切窗口 z-order**：门洞里的后墙/地板是实心的，把门窗口压到角色上面，角色会整块被后墙吃掉
  （`exit-real1` 的实测帧就是空门洞）。改成门页面逐帧算出**门板自由边的屏幕 x**，主进程把它换算到角色窗口坐标，
  渲染层用 `clip-path: inset(0 R 0 0)` 把门板右侧的部分裁掉 —— 与「门板挡在角色前面」像素等价。
- 门关好后先 `raisePet()` 再 `hide()`：Windows 上对已隐藏的透明窗再 `setAlwaysOnTop + moveTop`
  会把它重新显示出来（旧流程靠 opacity 0 掩盖了这个 bug）。

## 实测（真实 app，`LKS_E2E=1`，逐 100ms 采样）

```
[before] scale=1 mode=idle yaw=-45
  4ms   scale=1 mode=walk  yaw=-45    y=308
2398ms  scale=1 mode=idle  yaw=250.7  y=166   ← 走到门口停住
2614ms  scale=1 mode=idle  yaw=228.5  y=166   ← 原地转身中（位置不动）
2936ms  scale=1 mode=idle  yaw=180    y=166   ← 转完，背对镜头
3046ms  scale=1 mode=walk  yaw=180    y=162   ← 锁 yaw 走进门洞
3370ms  scale=1 mode=idle  yaw=180    y=144   ← 站定（比门槛高 22px）
4243ms  scale=1 mode=idle  yaw=180    y=144   ← 关门 / 隐藏期间 scale 仍是 1
```

全套截图对应的那次运行日志：`docs/acceptance/final-exit.log`（真实 app 11/11）。
