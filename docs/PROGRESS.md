# 刘看山桌宠 · 进度真相文件

> 这是本项目**唯一的进度真相来源**。Codex 与 DSH 两边开工前都要先读它，收尾时必须追加一条记录。
> 详细历史仍在 `outputs/desktop-preview-status.md`；需求基线在 `outputs/product-requirements.md`。

- 最后更新：2026-12-06（Codex）
- 当前版本：**0.5.3**（办公室走过去聊天）
- 同步状态：GitHub **公开**仓库，默认分支 **main**（原 integrate/0.3.2 已合并）；发布走 Release 双资产

## 当前状态

| 项目 | 状态 |
|---|---|
| Windows 安装包 | **0.5.3** 已产出：NSIS x64 175.2 MB + portable zip 216.1 MB |
| 聊天服务 | 随应用启动，DeepSeek 真实模型；校园/办公室分场景口吻；密钥内置，`chat.env` 不进仓库 |
| 场景功能 | 教室、十年后办公室、跨场景记忆、十年后转场、纸条扔回、办公室走过去聊天、两款小游戏、主动邀请/找话、待办、番茄钟 |
| 分发 | GitHub Release 双资产（setup + portable）；桌面留一个微信版 zip；机器已安装 0.5.3 |
| 遗留问题 | 教室三款小游戏已在 0.5.3 源码生产预览中逐项点测；发布包现场复核待做；安装包未签名；演示密钥公开（余额约 ¥19） |
| Git | 默认分支 main；提交后缀 `[dsh]` / `[codex]`；推送前 `git pull --rebase --autostash` |

## 里程碑

| 日期 | 事件 |
|---|---|
| 2026-12-06 | **0.5.3 教室小游戏验收（Codex）**：从聊天邀请进入三款游戏，出布获胜、棋盘落子后刘看山画叉、看图输入「雪人」判对。Edge 回归覆盖猜拳胜负平、五子棋双入口/重复落子/重开、你画我猜 34 项检查。修正五子棋脚本被日记本遮住的点击点，更新棋盘投影。生产构建和画猜逻辑测试通过。本轮范围为源码构建的场景预览。 |
| 2026-12-06 | **0.5.3 下载入口**：README 改为直达 GitHub Release 的安装版和便携版资产；用 Release API 核对两项资产名和 SHA256，均与发布记录一致。 |
| 2026-11-24 | 聊天模块完成：DeepSeek 接入、三场景、24h 记录、8 项测试 |
| 2026-11-25 | 口吻优化，27 次真实回复对比 |
| 2026-11-26 | 校园场景接入，14 项测试、构建、2 次真实代理请求 |
| 2026-12-03 | 团队仓库迁移到 `1437liukanshan/1437liukanshan`（私有） |
| 2026-12-05 00:30 | 四个分支 ZIP 取得并解压（pet-scenario-mode / chat-activities / handoff / classroom） |
| 2026-12-05 14:38 | **0.3.0 安装包**：首次构建成功。修复：npm 不在 PATH 导致 electron-builder 失败；`resources/tray.png` 未打包 |
| 2026-12-05 14:53 | **0.3.1**：加刘看山图标、版本元数据、装完自启动；appId 改为 `com.liukanshan.desktop.pet` 规避旧全局安装冲突 |
| 2026-12-05 16:05 | **0.3.2**：内置 `resources/chat/chat.env`，首次启动复制到 `%APPDATA%\liukanshan-pet\`，接收方无需填密钥；已发微信群 |
| 2026-12-05 17:34 | **0.3.4**：修复 world 静态服务 404 导致主进程崩溃；修复场景加载途中关闭窗口的空引用。 |
| 2026-12-05 17:50 | **0.3.5 平行入口**：右键菜单与托盘新增「进入教室 / 进入办公室」，教室新增「去办公室」按钮，办公室保留「回到教室」；worldId 决定直接加载的场景。 |
| 2026-12-05 20:15 | **Release v0.3.11 已发布**：https://github.com/1437liukanshan/1437liukanshan/releases/tag/v0.3.11 ，SHA256 `EBD760DDFA830685E5B95AD98AE4A633D53551609674128438908954E67A1876`。旧 0.3.10 桌面包已删除。 |
| 2026-12-05 20:45 | **Release v0.3.12 已发布**：https://github.com/1437liukanshan/1437liukanshan/releases/tag/v0.3.12 ，SHA256 `EE8F8E42101F846994552AE2BE9CBDA0F0A002650F92E9F3E695BA1C15BED3DF`。机器上已静默升级到 0.3.12，桌面只留一个微信版 zip。 |
| 2026-12-05 21:30 | **Release v0.5.0 已发布**：https://github.com/1437liukanshan/1437liukanshan/releases/tag/v0.5.0 ，双资产（setup 175.2MB / portable 216.1MB）；机器已升级 0.5.0，桌面只留一个微信版 zip。 |
| 2026-12-05 22:05 | **Release v0.5.1 已发布**：https://github.com/1437liukanshan/1437liukanshan/releases/tag/v0.5.1 ，双资产；机器升级 0.5.1，桌面单包留 0.5.1。 |
| 2026-12-05 22:30 | **Release v0.5.2 已发布**：https://github.com/1437liukanshan/1437liukanshan/releases/tag/v0.5.2 ，双资产；机器升级 0.5.2，桌面单包。 |
| 2026-12-06 00:15 | **Release v0.5.3 已发布**：https://github.com/1437liukanshan/1437liukanshan/releases/tag/v0.5.3 ，双资产；机器升级 0.5.3。 |
| 2026-12-06 00:00 | **0.5.3**：办公室点刘看山→镜头走近→他回头看向你→聊天面板打开；结束聊天镜头与朝向复位。验收 PASS。 |
| 2026-12-05 22:15 | **0.5.2**：桌面 60s 未进场景→系统通知+气泡邀请（点通知/点角色进对应场景）；聊天 60s 用户不说话→刘看山按场景主动找话（最多 3 次）。验收 PASS。 |
| 2026-12-05 21:50 | **0.5.1**：收拾工位加入「高中的纸条」「毕业照」并触发回忆台词；老板来了新增「翻毕业照」摸鱼；工位显示器旁加相框（2016·高三(2)班）。验收 PASS。 |
| 2026-12-05 21:10 | **0.5.0**：十年后主题落地——教室纸条记忆带进办公室开场白与对话；教室→办公室加「十年后」全屏转场（返程「那年夏天」）；安装版与免安装版统一到同一版本。 |
| 2026-12-05 20:30 | **0.3.12**：教室扔纸团新增「扔回去」——收到纸条后可点按钮把纸团扔回刘看山，他接住并回一句；验收 PASS（气泡出现、桌面纸条消失）。 |
| 2026-12-05 20:05 | **0.3.11**：合入搭档的 door-center 补丁——用 3D 门板真实开口中心 + 角色身体中心对齐，替换原先写死的 191/262/180 魔法数字；100% 与 150% 缩放下误差均 <1px。新增动画中断后的缩放兜底（防变大/变扁）。 |
| 2026-12-05 19:12 | **仓库转为公开（比赛提交）**：main 已合并整合分支，补了 README 与截图；仓库与 Release 均可匿名访问。已告知密钥随安装包公开的风险。 |
| 2026-12-05 19:52 | 仓库瘦身：删除旧 campus 副本、probe 脚本与冒烟快照，102.3 MB / 322 文件；新增 docs/安装说明.md。生成微信可传的 `刘看山桌宠-0.3.10-安装包.zip`（175.2 MB）。 |
| 2026-12-05 19:42 | **Release v0.3.10 已发布**：https://github.com/1437liukanshan/1437liukanshan/releases/tag/v0.3.10 ，SHA256 `A5EAE0E92D442265280924C6939652654D33D0C8EB7F6CCD6F5C9516D7E1C595`。桌面与构建目录只保留该版本。 |
| 2026-12-05 19:30 | **0.3.10**：进门改为「人物中心对准门洞中心、以中心为锚点缩到 0.42、再关门」；实测中心误差 ≤1px。旧包只保留 0.3.10。 |
| 2026-12-05 19:12 | **Release v0.3.8 已发布**：https://github.com/1437liukanshan/1437liukanshan/releases/tag/v0.3.8 ，SHA256 `4706D26E3D073EFC8F63CDF4409A473C1FA06C6F39E9548CBA116AAA8BEE8702`。旧安装已清理：桌面旧包、outputs 旧构建删除，机器级 0.3.7 已卸载，注册表无残留。 |
| 2026-12-05 19:02 | **0.3.8**：进门时缩小到 0.42、脚留门槛，门先压上层再关、关到一半才淡出；实测角色完全落在门框内。同时清理桌面旧安装包与 outputs 旧构建，仅保留 0.3.8。 |
| 2026-12-05 18:58 | **Release v0.3.7 已发布**：https://github.com/1437liukanshan/1437liukanshan/releases/tag/v0.3.7 ，SHA256 `CDA250B94DF16D4758676892CBD466AD2827DE6D65B1EF83D7351A31413E3798`。 |
| 2026-12-05 18:48 | **0.3.7**：修复“进场景时半截身子还在门外、门就关了”——走进门洞时缩小到 0.5 倍并随关门淡出；实测角色在门内消失后门才合拢。 |
| 2026-12-05 18:40 | **Release v0.3.6 已发布**：https://github.com/1437liukanshan/1437liukanshan/releases/tag/v0.3.6 ，资产 175.2 MB，SHA256 `8F31465ACB21A1338BFE977BB0A733A506E67C1D557246C81965F047124A4D6D`。办公室小游戏与两处修复已打包。 |
| 2026-12-05 18:28 | **0.3.6**：办公室新增「老板来了·摸鱼打地鼠」与「收拾工位」两款小游戏；修复进入办公室时加载文案仍显示“进入教室”；修复进门时脚下接触阴影露在门板外。 |
| 2026-12-05 18:05 | **GitHub Release v0.3.5 已发布**：https://github.com/1437liukanshan/1437liukanshan/releases/tag/v0.3.5 ，资产 `Liukanshan-Setup-0.3.5-x64.exe`（175.2 MB），SHA256 `CB4A8936B909E288FF2894BF2329DFDCC334CD251E1CDD5A191461F4707B1103`。 |
| 2026-12-05 17:55 | **干净环境点测**：全新目录 + 全新用户数据跑通启动/入场/点击/穿透/拖拽/动作/教室/办公室/场景切换/回到桌面，10/11 项通过；报告见 `outputs/acceptance-cleanenv-0.3.5.md`（仓库 `docs/acceptance/`）。 |
| 2026-12-05 17:40 | **GitHub Release v0.3.3 已发布**：https://github.com/1437liukanshan/1437liukanshan/releases/tag/v0.3.3 ，资产 `Liukanshan-Setup-0.3.3-x64.exe`（175.2 MB，已上传校验）。采用 electron-builder 技能的发布流程。 |
| 2026-12-05 17:30 | **0.3.3**：重新打包，内含分场景口吻与去 AI 味规则；win-unpacked 启动、内置密钥聊天验证通过；安装包 175.2 MB，SHA256 `8A7EBD5DC3F2B99D826BAFB4CC6DBD5AA8B4D403B9961BBB8044522AFAE70EAC` |
| 2026-12-05 17:20 | **分场景口吻重做**：校园=同学、办公室=同组同事（新增工作身份与关注点）、公园=散步朋友、桌面=室友；加入 10 条去 AI 味硬规则（禁分点、禁客服腔、禁复述、限长）。真实模型对比 7 条示例通过，办公室回复如"第几版了。这次改的是能先糊过去的那种吗。" |

## 关键决策（后续不要反复推翻）

1. **密钥内置**（2026-12-05 用户明确要求）：安装包携带 `chat.env`，装完即聊。代价：拿到包的人都能提取密钥。轮换方式：替换 `work/desktop-build/pet/resources/chat/chat.env` 后重新打包。
2. **分发用 zip，不直接发 exe**：实测微信接收 175 MB zip 正常，exe 会被拦。
3. **appId 变更**：0.3.0 = `com.liukanshan.pet`；0.3.1 起 = `com.liukanshan.desktop.pet`（规避机器级旧版冲突）。
4. **发布方式**：GitHub Release（tag v0.3.x），`appId` 自 0.3.1 起冻结为 com.liukanshan.desktop.pet，不再变更。`GH_TOKEN` 只在本机使用。
5. **无出图模式**：DSH 里没有生图工具时，讲课课件改走矢量排版（见 skill-teacher 的 `references/vector-fallback.md`），与本项目无关但同属用户环境约定。
6. **场景平行入口**：教室与办公室都由 `worldId` 直接加载，不强制先教室；菜单/托盘/教室按钮三处入口。打包前必须把新 `classroom/dist` 同步到 `pet/classroom/dist`，否则用的是旧 UI。
7. **机器级旧安装**：本机 Program Files 下有 0.3.1（/allusers）。安装新包前建议“设置→应用”卸载它，否则会弹 UAC。

## 待办

- [ ] 清理本机 `C:\Program Files\liukanshan-pet` 的机器级 0.3.1（需一次 UAC），之后重测 0.3.2 静默安装
- [x] 教室三款小游戏：0.5.3 源码生产预览的界面点测与自动回归通过。
- [ ] 演示前用发布包复核：进教室、办公室、三款小游戏、待办提醒、番茄钟
- [ ] 决定是否给 DeepSeek key 设消费上限；外泄时换 key 并重打包
- [x] 接入 GitHub，每步用 `scripts/publish-step.ps1` 提交推送（分支 `integrate/0.3.2`）
- [x] 建立集成分支并把 `work/desktop-build` 源码纳入版本管理（提交 f0242a4）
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

## GitHub 同步（a 方案，已接入）

仓库：https://github.com/1437liukanshan/1437liukanshan （私有）
集成分支：`integrate/0.3.2`（首提交 `f0242a4`，已推送）
仓库里新增：`desktop/pet/`（Electron 桌宠源码）、`desktop/classroom/`（教室场景源码）、`docs/`（本文件与需求基线）、`scripts/`。

- 每步发布命令：
  `powershell -ExecutionPolicy Bypass -File scripts\publish-step.ps1 -Message "step: <做了什么> [dsh]"`
  它会把 `work/desktop-build` 的源码同步进 `repo/desktop`、更新 `docs/PROGRESS.md`、commit、pull --rebase、push。
- Codex 侧用同名脚本（`[codex]` 后缀），或在仓库里直接 commit+push。
- 凭据：token 存在 `work/liukanshan-private/github-token.txt`（已被 .gitignore 排除），remote URL 也带 token，仅本地可见。
- 提交信息：`step: <做了什么> [dsh]` 或 `[codex]`。
- 推送失败：`git pull --rebase --autostash` 后重试；禁止 force push。

## 维护约定

- 每次改动结束，在本文件顶部更新“最后更新”，并在里程碑追加一行（日期、版本、验证结果、遗留）。
- 需求或方案变化，同时更新 `outputs/product-requirements.md` 的变更记录。
- 未验证的事项必须标“未验证/未点测”，不把“打包成功”写成“功能已验证”。

- 2026-12-06 / 0.5.4 / 补回同事显示器右下角动画，给打包流程加入场景重建、锁定版 Node 运行时和私有配置排除规则，修复开发资源路径及便携 profile。TypeScript 与 Vite 生产构建通过。

- 2026-12-06 / 0.5.4 / 独立场景入口使用同一份本机记忆，猜拳按实际出手累加场次和胜场；桌宠登录项与 Windows 应用标识同步。
