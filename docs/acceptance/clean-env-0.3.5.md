# 干净环境点测报告 · 0.3.5

- 日期：2026-12-05
- 被测对象：`Liukanshan-Setup-0.3.5-x64.exe` 的 `win-unpacked` 产物（与安装后文件一致）
- 环境：全新目录 `work/clean-env/pkg`（无 node_modules、无开发依赖）+ 全新用户数据目录（无历史 `chat.env`、`todos.json`）
- 方法：Electron CDP 自动化（仓库自带 `final-check.js` 10 项 + 自建场景脚本），配合截图人工核对

## 结果

| 项目 | 结果 | 说明 |
|---|---|---|
| 启动 + 3D 角色窗口 | 通过 | |
| 入场（门开 → 3D Walk → 右下角） | 通过 | |
| 3D Idle 姿态/位置 | 通过 | yaw=-45，位置 (836,228) |
| 点击身体 | 通过 | tap → curious、气泡、聊天打开 |
| 透明区点击穿透 | 通过 | clickThrough=true |
| 拖拽 | 通过 | 脚底锚点不漂 |
| 右键动作（跳跃 + 2D GIF 回切） | 通过 | 两端 360° |
| 进入情景模式退场 | 通过 | |
| **教室场景加载** | **通过** | 3D 教室、学生、黑板、按钮齐全（截图 02-classroom） |
| **办公室直达**（不经过教室） | **通过** | 菜单/托盘选办公室，场景直接加载 `?scene=office` |
| **教室 ↔ 办公室切换** | **通过** | 教室「去办公室」→ 办公室「回到教室」 |
| **场景内回到桌面** | **通过** | 右上角按钮/Esc，宠物回到桌面 |
| 控制台 error/warn | 通过 | renderer + main 均 0 error |
| 待办提醒 / 番茄钟 / 小游戏点击流程 | **未自动化** | 需要人工点测，脚本未覆盖 |
| e2e 第 8 项（加载未完成就返回再入场） | 失败（测试时序） | 真实「回到桌面」路径已单独验证通过 |

## 本轮发现并修复的缺陷

1. **world 静态服务 404 崩溃**：请求不存在的文件时回退 `index.html` 也缺失，`createReadStream` 抛未捕获异常，导致主进程崩溃。已改为 404 安全返回并对流错误兜底。
2. **加载途中关闭场景窗的异常**：`loadURL` 被取消时抛错，且窗口已销毁后仍调用 `maximize()` 触发空引用。已按“主动关闭即忽略取消”处理，并加窗口存活判断。
3. **教室构建未同步**：重新构建 `classroom/dist` 后打包仍使用 `pet/classroom/dist` 旧副本，导致新按钮未进包。已在构建流程中明确“先同步再打包”。

## 复现命令

```powershell
# 干净目录（用打包产物，不带 node_modules）
robocopy outputs\desktop-installer\win-unpacked work\clean-env\pkg /E
# 验收
node work\clean-env\pkg\scripts\final-check.js
node work\clean-env\pkg\scripts\switch-test.js   # 教室 ↔ 办公室
node work\clean-env\pkg\scripts\direct-office.js # 直进办公室
node work\clean-env\pkg\scripts\exit-test.js     # 回到桌面
```

## 建议

- 演示前人工过一遍：待办提醒、番茄钟、五子棋、你画我猜、猜拳。
- 安装包未签名，首次运行需在 SmartScreen 选“仍要运行”。
