# 刘看山桌面桌宠 · 交接说明

> 交接分支：`handoff/scenes-2026-12-04-oliver1234789`
> 工程目录：`handoff/oliver1234789/project/`
> 原工程：`C:\Users\Yang\Downloads\liukanshan-pet`（本次未修改）
> 交接时间：2026-12-04

## 1. 实际完成的场景与进入方式

这是一个**单一 Electron 桌面应用**，不是多个独立项目。场景都挂在同一个透明置顶窗口/主进程上，没有为了分类拆成多个工程。

### 1.1 3D 桌面待机（默认场景）

启动应用后自动进入：

```text
透明 420×420 窗口
→ 3D 门打开
→ 刘看山从门后走到右下角
→ 转身进入 3D Idle
```

入口文件：

- `pet3d.html`
- `src/renderer/pet3d/pet3d.js`
- `src/renderer/pet3d/pet3d.css`
- `src/main/CharacterFlow.js`
- `src/main/DoorStack.js`
- `src/main/DoorSceneWindow.js`

### 1.2 3D 点击情绪

| 点击次数 | 表现 |
| --- | --- |
| 1 | `^ ^` + 歪头 + “干啥呀？” + 打开聊天 |
| 3 | `> <` + 摇头 + 不耐烦台词 |
| 5 | 转身背对 + 抱臂 + 💢 + 8 秒后转回；在聊天里说“对不起”会原谅 |

主要代码：

- `src/renderer/pet3d/Mood3D.js`
- `src/renderer/pet3d/mood3d-ui.js`
- `main.js` 的 `pet3d:tap`、`pet3d:ui-state`

### 1.3 3D 门 / 入场 / 退场

- 门在 `assets/door/door_final_colored.glb`
- 门框、门板、门后场景分三层窗口；`DoorStack` 控制 `scene < pet < doorFrame` 的方向相关层级。
- 退出不是直接消失：右键退出/托盘退出会先走回门、开门、进门、关门，再退出应用。

主要文件：

- `door.html`
- `door-scene.html`
- `door-preload.js`
- `src/main/DoorSceneWindow.js`
- `src/main/DoorStack.js`
- `src/main/CharacterFlow.js`

### 1.4 右键动作 / 2D 过渡

右键菜单里的“打招呼 / 思考 / 睡觉 / 转圈”等，会把 3D Idle 通过跳跃转场切到 2D 动作 GIF，再切回 3D。2D 是**过渡与兜底**，不是第二套角色。

- 2D 页面：`index.html`、`preload.js`
- 2D 动作清单：`assets/pet/manifest.json`、`assets/pet/manifest.data.js`
- 2D 渲染：`src/renderer/` 下的动作页逻辑

### 1.5 待办、提醒、番茄钟

- 右键“待办与提醒”打开面板：`src/renderer/todo/todo.html`
- 数据文件：`todos.json`（Electron `app.getPath('userData')`，不在仓库中）
- 聊天输入 `提醒我 + 时间 + 事件` 会创建待办
- 聊天输入 `陪我专注 + 时长` 会启动番茄钟
- 番茄钟：3D 跳起转 360° → 掏出电脑 GIF → 打字循环 + 倒计时 → 收电脑/灯泡/站起 → 回程跳转 3D → 结束卡片

主要文件：

- `src/main/TodoStore.js`
- `src/main/TodoReminderService.js`
- `src/main/todo-feature.js`
- `src/main/parseReminderText.js`
- `src/main/FocusWindow.js`
- `src/renderer/focus/focus.*`

### 1.6 2D 完整兜底

启动参数：

```bash
electron . --no-character3d
```

会走完整的旧 2D 流程，不依赖 3D 模型。3D 初始化失败时也有 fallback。

## 2. 已完成 / 演示 / 占位

### 已完成

- 3D 待机、走路、转身、入场、退场
- 点击 1/3/5 情绪
- 聊天面板、点击打开、输入框
- 待办与提醒（本地 JSON）
- 中文数字时间、AM/PM 推断
- 持久提醒卡片、“知道了”、“10分钟后再提醒”
- 番茄钟自定义时长、对话触发、倒计时、结束确认
- 拖拽、贴边约束、拖动后朝向
- 托盘、右键菜单、隐藏/显示、开机自启开关
- 无边框透明置顶窗口、逐像素点击穿透

### 演示/占位

- 右键的“校园/办公室/公园”类外部场景**不在本工程内**；本工程只有桌宠自己的门和房间。
- 聊天没有接真实大模型。除 `提醒我…` 和 `陪我专注…` 两类本地命令外，普通聊天没有真实回复。
- 没有 Windows 安装包；当前是便携目录 + `启动看山.bat`。

### 没有做

- 云端会话/长期记忆
- 多人/账号系统
- 自动更新
- 正式代码签名

## 3. 技术栈与运行

- Electron `^33.0.0`
- Three.js（`src/renderer/door/vendor/three.module.js`）
- GLTFLoader（同目录）
- Node.js：建议 20+；本项目验证环境使用 Node 24
- Windows 10/11 x64

安装、启动：

```bash
npm install
npm start
```

`npm start` 的 `prestart` 会先执行：

```bash
node scripts/build-manifest-data.js
```

生成 `assets/pet/manifest.data.js`。

2D 兜底：

```bash
npx electron . --no-character3d
```

构建资源清单：

```bash
npm run build:manifest
```

测试：

```bash
npm test
node scripts/todo-unit.js
```

E2E 脚本需要 Electron + CDP，按脚本内说明单独运行，例如：

```bash
node scripts/exitdoor-e2e.js
node scripts/todo-e2e.js
```

> E2E 依赖本机 Electron 和调试端口，不是纯 Node 单测；交接环境没有重新安装 `node_modules` 时，先 `npm install`。

### 关于打包

当前没有 `electron-builder`/安装包脚本。已有可运行版本是通过 Electron 运行时 + `resources/app` 组装出的便携目录，另有 `启动看山.bat`：

```text
刘看山-演示版-20261203\
  刘看山.exe
  启动看山.bat
  resources\app\...
```

`release/` 是构建产物，本次交接**不包含**，避免把个人 profile 和 180MB 产物塞进仓库。后续负责安装包的 Agent 需要自行补 `electron-builder` 或等价脚本。

## 4. 场景入口、组件、模型和动画资源

### 3D 角色

- 模型：`assets/pet/pet_mood.glb`（约 42.5MB）
  - 1 个 Armature
  - 24 个关节
  - 3 个 SkinnedMesh：`body_normal`、`body_happy`、`body_annoyed`
  - 共用同一套骨架/蒙皮
- 备用模型：`assets/pet/liukanshan_retry.glb`
- 页面：`pet3d.html`
- 渲染/姿态/跳跃：`src/renderer/pet3d/pet3d.js`
- 情绪状态机：`src/renderer/pet3d/Mood3D.js`
- UI 锚点：`src/renderer/pet3d/mood3d-ui.js`

### 门

- 模型：`assets/door/door_final_colored.glb`
- 门框/门板：`door.html`
- 门后房间：`door-scene.html`
- 门窗口与层级：`src/main/DoorSceneWindow.js`、`src/main/DoorStack.js`

### 2D 素材

- `assets/pet/*.gif`
- `assets/pet/*.png`
- `assets/pet/manifest.json`
- `assets/pet/manifest.data.js`
- 占位 SVG：`assets/pet/placeholder/`

### 番茄钟动画

- `assets/pet/focus_enter.webp`：掏出电脑坐下
- `assets/pet/focus_work.webp`：打字循环（已裁掉开头/结尾和灯泡段）
- `assets/pet/focus_exit.webp`：冒灯泡、收电脑、站起

> 这三张是 220×220 原生尺寸的动画 WebP，页面按 1:1 显示，避免 320→220 二次缩放发糊。旧的 `focus_*.gif` 仅保留作历史/回退，不再被页面引用。

## 5. 交互链路

### 点击角色

```text
pet3d.js pointerup
→ window.pet3d.tap (pet3d-preload.js)
→ main.js pet3d:tap
→ sendPet3dCommand({type:'tap'})
→ pet3d.js mood.tap()
→ Mood3D 计数 1/3/5、切 body、产生气泡/聊天
```

### 打开聊天

```text
点击第 1 下 / 右键“聊天”
→ pet3d.js mood.openChat()
→ mood3d-ui.js openChat()
→ 输入框显示
```

### 发送消息

```text
mood3d-ui.js onSubmit
→ window.pet3d.chatSubmit(text)
→ pet3d-preload.js
→ main.js：todoFeature 的 pet3d:chat-submit
→ 命中 提醒我… / 陪我专注… 时走本地命令
→ 否则回 pet3d.js mood.submitChat（目前只处理“对不起”等情绪逻辑）
```

### 显示回复

- 提醒/番茄钟：`pet3d:command` 的 `todo-bubble` 气泡或提醒卡片
- 普通聊天：**没有真实模型回复**，不会产生外部 AI 文本

### 结束聊天

- 输入框失焦/关闭
- `pet3d.js` 上报 `pet3d.ui-state`，主进程暂停自发待机
- 5 次点击背对状态下聊天输入“对不起”会走原谅逻辑并恢复

## 6. 聊天是真实模型还是模拟

**当前没有接真实模型。**

- 只有两个本地命令：
  - `提醒我 + 时间 + 事件`
  - `陪我专注 + 时长`
- 其它文本只进入 `Mood3D.submitChat()`，用于道歉/原谅等情绪演示。
- 没有 API Key、没有模型请求、没有会话服务。
- 仓库根目录的团队聊天服务是独立模块，不属于本交接工程；后续由整合方接入。

## 7. 聊天接口（如果后续接入）

本工程当前没有发出聊天网络请求，因此没有既有请求格式可抄。

建议整合方在本工程 `main.js` 的 `pet3d:chat-submit` 处理链里增加一个明确的适配层：

```text
renderer text
→ main process adapter
→ team chat HTTP API
→ renderer bubble/reply
```

不要把模型密钥放进 Electron 渲染进程；建议只放主进程或独立本地服务。`.env.example` 已给出可选 `CHAT_API_BASE_URL` 占位，不含真实凭据。

## 8. Electron 外壳

已有 Electron 外壳：

- 主进程：`main.js`
- 透明无边框窗口、置顶、托盘、右键菜单、单实例
- 3D/2D/门 三套 BrowserWindow 协调
- 开发：`npm start`
- 2D 兜底：`electron . --no-character3d`
- 打包：当前为手工组装便携版，没有安装包脚本

## 9. 外部服务、资源和已知问题

### 外部服务

- 当前不需要外部服务
- 团队聊天服务是另一个模块，未在本工程中启动

### 资源

- `assets/pet/pet_mood.glb` 42.5MB，是最大文件
- 没有使用 Git LFS；如果后续仓库策略要求 LFS，需要迁移
- 仓库中不包含 `node_modules`、`release`、个人 `profile`、日志

### 已知问题 / 未验证

- 没有正式 Windows 安装包
- `npm install` 需要能下载 Electron；国内网络可设 `ELECTRON_MIRROR`
- 当前打包版默认不开机自启，需要用户手动勾选
- 普通聊天没有真实 AI 回复
- E2E 依赖本机 Electron/CDP，交接环境未重新跑完整 18 套
- 本工程不含队友的校园/办公室场景；不要把根目录 `campus/` 与本工程混为一个应用
- 没有做多显示器边界以外的特殊处理

## 10. 对后续整合的重要约束

1. **保留单主进程**：不要把桌宠再包成第二个 Electron 主程序，否则托盘/单实例/窗口层级会冲突。
2. **不要覆盖仓库根目录的聊天服务或 `campus/`**：本工程放在 `handoff/oliver1234789/project/`。
3. **不要把 `release/`、`node_modules/`、`.run-*`、个人 profile 提交**。
4. **资源不能省**：`pet_mood.glb`、门模型、GIF、三视图、字体/托盘图都是运行必需。
5. **聊天接入点**：优先在主进程做适配，不要把密钥放到页面。
6. **窗口坐标**：3D 窗口/门窗口/2D 窗口是独立 BrowserWindow，整合时不要只搬 HTML。
7. **模型/骨架**：`body_normal` / `body_happy` / `body_annoyed` 共用一套骨架；改模型会破坏情绪切换和跳跃。
8. **门层**：`scene < pet < doorFrame` 的方向相关层级由 `DoorStack` 管理，不要用固定 z-index 替代。
