# 刘看山桌宠 · 进度真相文件

> 这是本项目**唯一的进度真相来源**。Codex 与 DSH 两边开工前都要先读它，收尾时必须追加一条记录。
> 详细历史仍在 `outputs/desktop-preview-status.md`；需求基线在 `outputs/product-requirements.md`。

- 最后更新：2026-12-05 16:25（DSH）
- 当前版本：**0.3.2**（安装包已发微信群「刘看山AI陪伴」）
- 同步状态：GitHub 接入进行中（等待凭据，见“GitHub 同步”）

## 当前状态

| 项目 | 状态 |
|---|---|
| Windows 安装包 | 0.3.2 已产出，175.2 MB，NSIS x64 |
| 聊天服务 | 随应用启动，DeepSeek 真实模型，三种场景；0.3.2 起密钥内置 |
| 场景功能 | 桌宠外壳、教室、办公室、小游戏、待办、番茄钟已打包（未逐项人工点测） |
| 分发 | 微信群已收 0.3.2 zip；微信拦 .exe、可收 .zip |
| 遗留问题 | 本机 `C:\Program Files\liukanshan-pet` 有机器级 0.3.1，导致新安装包弹 UAC 管理员授权（被窗口挡住时表现为“双击没反应”） |
| Git | 本地改动未提交；DSH 的 PATH 里没有 git（用 Codex 内置 git 路径） |

## 里程碑

| 日期 | 事件 |
|---|---|
| 2026-11-24 | 聊天模块完成：DeepSeek 接入、三场景、24h 记录、8 项测试 |
| 2026-11-25 | 口吻优化，27 次真实回复对比 |
| 2026-11-26 | 校园场景接入，14 项测试、构建、2 次真实代理请求 |
| 2026-12-03 | 团队仓库迁移到 `1437liukanshan/1437liukanshan`（私有） |
| 2026-12-05 00:30 | 四个分支 ZIP 取得并解压（pet-scenario-mode / chat-activities / handoff / classroom） |
| 2026-12-05 14:38 | **0.3.0 安装包**：首次构建成功。修复：npm 不在 PATH 导致 electron-builder 失败；`resources/tray.png` 未打包 |
| 2026-12-05 14:53 | **0.3.1**：加刘看山图标、版本元数据、装完自启动；appId 改为 `com.liukanshan.desktop.pet` 规避旧全局安装冲突 |
| 2026-12-05 16:05 | **0.3.2**：内置 `resources/chat/chat.env`，首次启动复制到 `%APPDATA%\liukanshan-pet\`，接收方无需填密钥；已发微信群 |

## 关键决策（后续不要反复推翻）

1. **密钥内置**（2026-12-05 用户明确要求）：安装包携带 `chat.env`，装完即聊。代价：拿到包的人都能提取密钥。轮换方式：替换 `work/desktop-build/pet/resources/chat/chat.env` 后重新打包。
2. **分发用 zip，不直接发 exe**：实测微信接收 175 MB zip 正常，exe 会被拦。
3. **appId 变更**：0.3.0 = `com.liukanshan.pet`；0.3.1 起 = `com.liukanshan.desktop.pet`（规避机器级旧版冲突）。
4. **无出图模式**：DSH 里没有生图工具时，讲课课件改走矢量排版（见 skill-teacher 的 `references/vector-fallback.md`），与本项目无关但同属用户环境约定。
5. **机器级旧安装**：本机 Program Files 下有 0.3.1（/allusers）。安装新包前建议“设置→应用”卸载它，否则会弹 UAC。

## 待办

- [ ] 清理本机 `C:\Program Files\liukanshan-pet` 的机器级 0.3.1（需一次 UAC），之后重测 0.3.2 静默安装
- [ ] 演示前人工点测：进教室、办公室、猜拳/五子棋/你画我猜、待办提醒、番茄钟
- [ ] 决定是否给 DeepSeek key 设消费上限；外泄时换 key 并重打包
- [ ] **接入 GitHub（等用户给 PAT 或浏览器授权）**，之后改为每步 `scripts/step-commit.ps1` 推送
- [ ] 首次 clone 后建立集成分支，把 `work/desktop-build` 整合源码纳入版本管理
- [ ] 可选：做免安装绿色版（解压即用、无 UAC）用于群发

## 构建与验证命令

```powershell
$root = "C:\Users\23586\Documents\Codex\2026-11-24\32"
$node = "C:\Users\23586\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
$env:PATH = "$root\work\bin;$($node | Split-Path);" + $env:PATH
$env:ELECTRON_BUILDER_CACHE = "$root\work\electron-builder-cache"
$env:electron_config_cache = "$root\work\electron-cache"
$env:npm_config_cache = "$root\work\npm-cache"
$env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
Set-Location "$root\work\desktop-build\pet"
& $node "node_modules\electron-builder\cli.js" --win nsis --x64 --publish never
```

- 聊天联调：`node work/desktop-review/verify-chat.mjs <node> <desktop-entry.mjs> <chat.env> campus`
- 产物：`outputs/desktop-installer/Liukanshan-Setup-<version>-x64.exe` + `win-unpacked/`
- 说明文档：`outputs/desktop-installer/安装说明.md`

## 文件索引

| 用途 | 路径 |
|---|---|
| 构建工程 | `work/desktop-build/pet`（主进程 `main.js`，聊天 `src/main/ChatRuntime.js`） |
| 教室场景 | `work/desktop-build/classroom`（Vite 构建到 `dist`） |
| 聊天服务 | `work/desktop-build/pet/resources/chat`（含 `chat.env`） |
| 分支源码 | `work/desktop-branches/` |
| 私钥配置 | `work/liukanshan-private/.env`（不进仓库） |
| 安装包产物 | `outputs/desktop-installer/` |
| 需求基线 | `outputs/product-requirements.md` |
| 历史进度 | `outputs/desktop-preview-status.md` |

## GitHub 同步（a 方案，进行中）

目标：每一步完成后自动 commit + push，Codex 与 DSH 都能从仓库接着做；比赛提交时直接用仓库地址。

- 已准备：`.gitignore`（排除依赖/产物/密钥/日志）、`scripts/step-commit.ps1`（自动找内置 git、校验 PROGRESS 是否更新、pull --rebase 后推送）、`outputs/CODEX-PROMPT.md`（给 Codex 的接力提示词）。
- 当前阻塞：本机 `gh` 未登录，DSH 拿不到仓库凭据，尚未 clone/推送。
- 接入步骤：
  1. 用户提供 `repo` 权限的 PAT，或在浏览器完成一次 `gh auth login` 设备授权；
  2. clone `1437liukanshan/1437liukanshan` 到本目录（或 `git remote add origin`）；
  3. 建立集成分支（如 `integrate/0.3.x`），把 `work/desktop-build` 的整合源码纳入版本管理；
  4. 首轮提交后，之后每一步用 `scripts/step-commit.ps1`。
- 提交信息：`step: <做了什么> [dsh]` 或 `[codex]`，便于区分执行者。
- 推送失败：`git pull --rebase --autostash` 后重试；禁止 force push。

## 维护约定

- 每次改动结束，在本文件顶部更新“最后更新”，并在里程碑追加一行（日期、版本、验证结果、遗留）。
- 需求或方案变化，同时更新 `outputs/product-requirements.md` 的变更记录。
- 未验证的事项必须标“未验证/未点测”，不把“打包成功”写成“功能已验证”。
