# 3D 情绪合体资产规格

> 状态：**资产已到位并接入**。`assets/pet/pet_mood.glb` 已按本文规格产出
> （`node scripts/check-mood-asset.js assets/pet/pet_mood.glb` → 阻断判据 10/10 通过），
> 运行时只切 `visible`、不重新绑骨。接入结果与验收见 `docs/acceptance/mood3d/`。
> 下面保留当初的规格与判据原文，作为资产验收口径。

## 一、为什么停下

全量核查 62 个 glb（`Downloads/` 根、`pet_assets_work/**`、项目 `assets/`）：
不存在 `body_normal / body_happy / body_annoyed` 命名，也不存在「一个 glb 内
3 个 mesh 共享同一 skin」的文件。详见本文第五节对照表。

## 二、目标产物

- 推荐路径：`assets/pet/pet_mood.glb`（或任意绝对路径，产出后告知即可）
- 单个 GLB，**不需重新绑骨**：一个骨架、一个 skin、三份 body mesh、一个 walk 动画
- 校验：`node scripts/check-mood-asset.js <path>`，全部 11 项 PASS 才算合格

## 三、精确结构规格

| 项 | 要求 |
| --- | --- |
| Armature | **恰好 1 个 `skin`**，`joints` 沿用项目 `liukanshan_retry.glb` 的 24 根骨命名（`Hips / Spine / Spine1 / Spine2 / neck / Head / LeftArm / LeftForeArm / RightArm / RightForeArm / LeftUpLeg / LeftLeg / LeftFoot / RightUpLeg / RightLeg / RightFoot …`）。校验脚本同时兼容无前缀 `Head` 与 mixamo 前缀 `mixamorig:Head`，两种命名都算同一套骨骼 |
| mesh | **3 个**，精确命名 `body_normal`、`body_happy`、`body_annoyed` |
| 权重 | 三个 mesh 的 primitive 都含 `JOINTS_0` + `WEIGHTS_0`，且 `POSITION / JOINTS_0 / WEIGHTS_0` 的 accessor `count` **三者完全一致**（同拓扑、同一套权重，切换不跳形） |
| 绑定 | 三个 mesh 各自的 node 都指向**同一个 `skin` 索引** → 运行时只切 `.visible`，不重建 SkinnedMesh、不 bind 新骨架 |
| Walk | **1 个 walking 动画**，其 channel target node 全部落在该 skin 的 `joints` 内（沿用现有 `walking_man` 或 mixamo `Walking` 均可） |
| Head | 骨架含 `Head` / `neck` 骨，供歪头、摇头 pose 使用；含 `LeftArm` / `RightArm` 供抱胸 pose 使用 |
| 场景 | 三个 mesh 都被场景 node 引用，可独立 toggle `visible` |

三份 body 的**差异只允许是表情**：换材质 / 换表情贴图 / 局部 morph，
几何主体与权重必须一致。这样 `body_happy` 与 `body_annoyed` 之间切换不会出现身体尺寸或站位跳变。

## 四、11 条机器判据（`scripts/check-mood-asset.js`）

| 编号 | 判据 | 对应你的要求 |
| --- | --- | --- |
| C1 | 三个 body mesh 命名齐全 | 使用 `body_normal / body_happy / body_annoyed` |
| C2 | 恰好 1 个 skin | 同一套 Armature |
| C3 | 三个 mesh 均带 `JOINTS_0 / WEIGHTS_0` | 同一套权重 |
| C4 | 三个 mesh 指向同一 skin | 只切 mesh 可见性、不重新绑骨 |
| C5 | 三个 mesh 顶点数一致 | 身体不跳 |
| C6 | 权重 accessor 数一致 | 同一套权重 |
| C7 | `joints >= 20` | 沿用项目 24 joint Armature |
| C8 | 含 Head / neck / LeftArm / RightArm | 同一套 Head |
| C9 | 存在 walking 动画 | 同一套 Walk |
| C10 | walk 通道目标落在该 skin joints 内 | 同一套 Walk |
| C11 | 三个 mesh 均挂到场景节点 | 可只切 `visible` |

脚本 `--self-test` 用内置合规结构自检判据本身，避免「永远判不合格」。

## 五、现有资产为何全部不合格

| 文件 | mesh / skin / joint / anim | 不合格原因 |
| --- | --- | --- |
| `assets/pet/liukanshan_retry.glb`（项目现用） | 1 / 1 / 24 / `walking_man` | 只有 1 个 body，可作骨架基底 |
| `Meshy_AI_Cute_Dog_Multi_View_20261129...glb`（happy） | 1 / 0 / 0 / 无 | `pygltflib` 静态贴图模型，无骨架无权重 |
| `Meshy_AI_Winking_Cartoon_Dog_20261129...glb`（annoyed） | 1 / 0 / 0 / 无 | 同上 |
| `Meshy_AI_Cute_Dog_Rigged_20261129_..._All_animation.glb` | 1 / 1 / 24 / Running+Walking | 唯一合格骨架基底，但只有 1 个 mesh，无情绪变体 |
| `pet_assets_work/head_models/curious_happy.glb` | 1 / 1 / 2 / Curious | 自建 2-joint `*_HeadRig`，无 Walk，与 walk 骨架不是一套 |
| `pet_assets_work/head_models/impatient_annoyed.glb` | 1 / 1 / 2 / Impatient | 同上，且骨架名不同 |
| `pet_assets_work/head_split/*.glb` | 2 / 0 / 0 / Curious | Body+Head 几何切分、HeadPivot 空物体旋转，无 skin |
| `door_final_colored.glb` | 5 / 0 / 0 / 无 | 门组件，与角色无关 |

今天 17:21–17:40 的 `make_head_models.py` / `make_head_split.py` /
`inspect_curi_rig.py` / `render_curi_walk.py` 属于歪头/摇头资产探索，
产出的是 3 套互不同骨架的散件，尚未合成为同骨架三 mesh。

## 六、可行的产出路线（供选择，本轮未执行）

1. **以 `Meshy_AI_Cute_Dog_Rigged_20261129_..._All_animation.glb` 为基底**（推荐）：
   它已有 24 joint 完整骨架 + Walking + Running。保留同一几何与权重，复制出
   3 份 mesh，各自换表情材质/贴图得到 `body_normal / body_happy / body_annoyed`，
   导出为单个 glb。完全满足「不重新绑骨、只切可见性」。
2. 以项目 `assets/pet/liukanshan_retry.glb` 的 `char1` 为基底同理复制三份。
3. 由 Meshy/Blender 重新导出一份含三 mesh 的合体 glb（需保证三者共用同一 skin）。

不建议：把两个 `pygltflib` 静态模型直接拿来切 —— 它们无骨架、拓扑不同，
切换必然违反「同一套权重」与「身体不跳」。

## 七、接入预案（已按此实施，细节见 `docs/acceptance/mood3d/`）

1. `pet3d.js`：加载合体 glb，取得三个 SkinnedMesh；新增 `setMoodBody('normal'|'happy'|'annoyed')`
   **只切 `.visible`**；`Head` 歪头 / 摇头用现有 `Head` 骨 pose；背对用 yaw 180 +
   `LeftArm/RightArm` 抱胸 pose + 💢 叠加。不新增骨架、不重新 bind。
2. `main.js`：`pet3d:tap` 改为进入 `curious`（**不再只点头**），接 `MoodController`：
   显示 `body_happy` + Head 歪头 + 气泡「干啥呀？」+ 同时打开聊天 + 起 1/3/5 计数；
   3 下 `impatient`（`body_annoyed` + 摇头 + 随机气泡）、5 下 `back-turn`；
   背对时单击/双击/拖拽全部无效、不新开聊天、不计数、不隐藏 💢；
   唯一交互退出为「聊天已开 + 输入含『对不起』」；8 秒自动转回；
   聊天面板开着期间 2D 临时层不回 3D（沿用 `a7ab919` 的 `waitForChatClose`）。
3. 验收脚本按新预期改，**不回退产品行为**：
   `final-check` 点击宠物预期进入 curious/聊天；
   `drag3d-e2e` 点击改点非宠物区域或先退出 mood；
   新增 3D 情绪用例（三 mesh 可见性互斥、同一骨架、身体不跳）。
4. 回归：`npm test` 33/33、`action2d-e2e` 59/59、`drag3d-e2e` 18/18、
   `final-check` 11/11、`layer-e2e` 9/9、`mood-e2e` 11/11。
5. 冻结：门、入场、退场、跳跃、拖拽边界、2D 动作链路与切层编排均不动。
6. 独立提交，不与 `c6d3056` / `1e48512` / `5f5822a` / `a7ab919` 混淆。

## 八、不使用 2D 假装完成

`a7ab919` 的 2D 状态机实现保留（相关回归仍绿），但**不作为本次交付**。
「不用 2D GIF 作为正常路径」指情绪三状态的正常表现必须由上述 3D 合体 mesh 承担。
