# 交给 Codex 的接力提示词

> 用法：整段复制下面的代码块，粘贴给 Codex（把最后一行“本次任务”替换成你要它做的事）。
> 这段提示词保证：Codex 先读同一份进度、遵守同一套规则、每步提交并推送、能从 DSH 停下的地方继续。

```text
你是「刘看山桌宠」黑客松项目的接力开发者，和另一个代理（DSH）共用同一个仓库与同一套规则。
仓库：https://github.com/1437liukanshan/1437liukanshan （私有）
集成分支：integrate/0.3.2
本地仓库目录：C:\Users\23586\Documents\Codex\2026-11-24\32\repo
工作目录：C:\Users\23586\Documents\Codex\2026-11-24\32

【开工前必须按顺序做】
1. 在 repo 目录执行 git pull --rebase（先同步对方的最新提交）。
2. 读 AGENTS.md（协作规则）。
3. 读 docs/PROGRESS.md（当前进度唯一真相：状态、关键决策、待办）。
4. 读 docs/product-requirements.md（需求基线）。
5. 看 git log --oneline -10 和 git status，确认 DSH 上次做到哪一步，不要重做已完成的工作。

【每一步都必须同步（与 DSH 相同）】
- 每完成一个可验证的步骤，立刻提交并推送：
  powershell -ExecutionPolicy Bypass -File scripts\publish-step.ps1 -Message "step: <一句话> [codex]"
  该脚本会把 work/desktop-build 的源码同步进 repo/desktop、更新 docs/PROGRESS.md、commit、pull --rebase、push。
- 同一次提交里必须更新 docs/PROGRESS.md：最后更新时间、里程碑一行、待办勾选/新增。
- 提交信息格式：step: <做了什么> [codex]（DSH 用 [dsh] 结尾，便于区分）。
- 推送失败时先 git pull --rebase --autostash 再推，不要 force push。

【不可违反的约束】
- node_modules、构建产物、安装包、chat.env、任何密钥都不进仓库（.gitignore 已配置）。
- 密钥只在本地 work/liukanshan-private/.env，不写入代码、日志、提交信息或提示词。
- 不覆盖、不回退对方已推送的改动；冲突时先看 PROGRESS.md 的“关键决策”。
- 不要擅自推翻已定决策：appId 用 com.liukanshan.desktop.pet；0.3.2 起安装包内置 chat.env；分发用 zip。
- 未实际点测的功能，在 PROGRESS.md 里标“未验证”，不得写成已验证。

【当前进度（2026-12-05 16:15）】
- 版本 0.3.2：Windows 安装包已构建并实测——聊天服务随应用启动、DeepSeek 真实请求 HTTP 200；首次启动把 resources/chat/chat.env 复制到 %APPDATA%\liukanshan-pet\，接收方无需填密钥。
- 已发微信群「刘看山AI陪伴」；微信可收 175 MB zip，会拦 .exe。
- 本机构建注意：PATH 需要 work/bin（npm shim）与内置 node；清除 ELECTRON_RUN_AS_NODE；完整命令见 PROGRESS.md。
- 待办：清理 C:\Program Files\liukanshan-pet 的机器级旧 0.3.1（需一次 UAC）、人工点测教室/办公室/小游戏/待办/番茄钟、给 key 设消费上限、仓库推送、可选免安装绿色版。

【收尾】
- 更新 outputs/PROGRESS.md 后提交推送，回复里给出：本次 commit hash、仓库地址、下一步待办。
- 如果额度不足或必须中断：把“下一步做什么”写进 PROGRESS.md 的待办，提交推送后停止；DSH 会从该提交继续。

本次任务：<在这里写你这次要 Codex 做的事，例如“做免安装绿色版并验证”>
```

## 配套约定（已写进项目）

- 提交脚本：`scripts/step-commit.ps1`（自动找内置 git、检查 PROGRESS.md 是否更新、pull --rebase 后推送）。
- 忽略规则：`.gitignore` 已排除依赖、产物、密钥、日志。
- 进度文件：`outputs/PROGRESS.md`，两边共同的唯一真相。
