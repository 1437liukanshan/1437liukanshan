# ASSETS_TODO · 刘看山桌宠素材清单

> 更新时间：2026-11-24
>
> 结论：**6 个透明 GIF + 3 张透明三视图 PNG 已就位**。缺素材时仍保留占位降级链，不会崩。

## 一、已就位

### 动态 GIF（320×320，透明，直接使用）

| 文件 | 来源 | 对应 state |
| --- | --- | --- |
| `idle.gif` | 待机_5秒_320x320_20fps_透明.gif | `idle` |
| `greeting.gif` | 打招呼_4秒_320x320_20fps_透明.gif | `curious` / `forgive` 降级 |
| `wander.gif` | 晃悠_320x320_3秒_20fps_透明.gif | `dodge` 降级 |
| `thinking.gif` | 电脑_6秒_320x320_20fps_透明.gif | `thinking` |
| `sleepy.gif` | 瞌睡_5秒_320x320_20fps_透明.gif | `sleepy` |
| `happy.gif` | 运球_4秒_320x320_20fps_透明.gif | `happy` |

### 透明三视图 PNG（320×320，RGBA）

| 文件 | 来源 | alpha bbox | 用途 |
| --- | --- | --- | --- |
| `front.png` | 原始 `绿底.jpg` 高清抠图（640×640，已做去绿边） | `(140, 104, 501, 624)` / 显示时按 0.5 缩放 | `curious` / `annoyed` / `forgive` |
| `front_straight.png` | `正面-removebg-preview.png` | `(74, 52, 246, 312)` | 可选：正面对镜头，尚未接 manifest |
| `side.png` | `侧面-removebg-preview.png` | `(62, 52, 257, 312)` | `dodge` |
| `back.png` | `背面-removebg-preview.png` | `(74, 52, 246, 312)` | `cold` |

三张 PNG 都是：

- 320×320
- 透明背景
- 脚底对齐 `y = 312`
- 水平居中
- 不带灰底/绿底/白底/标签

### 可选表情变体（已生成，尚未接 manifest）

| 文件 | 用途 |
| --- | --- |
| `front_happy.png` | 好奇 / 和好时的 `^ ^` 眼 |
| `front_angry.png` | 生气时的 `> <` 眼 |

它们当前**没有**写进 `manifest.json`，因为自动测试仍按 `front.png` 作为三视图首选。  
如果要启用，需要把 `curious` / `annoyed` / `forgive` 的首选改成对应变体，并同步更新测试预期。

## 二、当前 manifest 顺序

```text
curious: front.png → placeholder/front.svg → greeting.gif → idle.gif
annoyed: front.png → placeholder/front.svg → greeting.gif → idle.gif
dodge:   side.png  → placeholder/side.svg  → wander.gif  → idle.gif
cold:    back.png  → placeholder/back.svg  → idle.gif
forgive: front.png → placeholder/front.svg → greeting.gif → idle.gif
```

三张 PNG 已存在，因此现在会优先使用真实三视图，而不是占位 SVG。

## 三、验证

已运行：

```powershell
node scripts/build-manifest-data.js
node scripts/smoke-test.js
```

结果：**20 / 20 通过**，包括“素材齐备时优先使用三视图 PNG”。

## 四、可选优化

1. 把 `front_happy.png` / `front_angry.png` 接进 manifest，让戳戳反馈有表情变化。
2. 如果想消除 GIF 与 PNG 之间约 2–3px 的脚底差异，可把三张 PNG 的脚底线从 `312` 调到 `314`，或把 manifest anchor 调到 `314`。
3. 透明区域点透、alpha 命中判定，仍属于后续优化，不影响当前 Demo。

## 五、镜像素材（2026-11-25 新增）

已生成左右两套，供“转身/走路方向”使用：

| 朝右 | 朝左 |
| --- | --- |
| `front.png`（3/4 正面） | `front_left.png` |
| `front_happy.png` | `front_happy_left.png` |
| `front_angry.png` | `front_angry_left.png` |
| `front_straight.png` | `front_straight_left.png` |
| `side_right.png`（鼻朝右） | `side.png`（鼻朝左） |
| `idle.gif` | `idle_left.gif` |
| `greeting.gif` | `greeting_left.gif` |
| `thinking.gif` | `thinking_left.gif` |
| `happy.gif` | `happy_left.gif` |
| `sleepy.gif` | `sleepy_left.gif` |
| `wander.gif` | `wander_left.gif` |
| `walk_right.gif`（占位） | `walk_left.gif`（占位） |

说明：

- 镜像 GIF 是逐帧翻转，总时长与原 GIF 一致；Pillow 会合并重复帧，所以帧数可能略少。
- `walk_right.gif` / `walk_left.gif` 是**侧视图简易走路占位**：前腿来自原图，后腿是克隆+错位，不是正式 3D 走路循环。
- 正式的走路和双眼表情仍建议从原始 3D 模型渲染。

