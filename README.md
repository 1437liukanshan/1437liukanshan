# 刘看山桌宠 · 黑客松作品

一个住在你电脑桌面上的刘看山：从门里走出来、陪在右下角，可以聊天，也能进到「高中教室」和「共享办公室」两个平行世界，里面有同事、小游戏和摸鱼日常。

> 本项目是参赛创作，刘看山形象版权归知乎所有，仅用于非商业的比赛演示。

![校园场景](docs/screenshots/classroom.jpg)

## 功能

- **桌面陪伴**：门开 → 3D 刘看山走到右下角待机；可点击、拖拽、右键互动，透明区不挡桌面。
- **两个平行场景**：右键菜单或托盘可直接进入「教室」或「办公室」，不必先经过教室；场景内也能互相切换。
- **教室纸条**：刘看山会写纸条扔到你桌上，可以展开看、写回信，也可以点「扔回去」把纸团扔回给他，他会接住并回一句。
- **办公室小游戏**：
  - 老板来了 · 摸鱼打地鼠：点掉摸鱼行为，老板路过前全部收起，3 条命。
  - 收拾工位：90 秒把 16 件物品分进抽屉 / 柜子 / 垃圾桶。
- **分场景聊天**：校园=同学、办公室=同组同事、公园=散步的朋友、桌面=室友；同一人格，不同处境和语气，刻意去 AI 味（短句、不列点、不复述、不说客服话）。
- **待办与番茄钟**：桌面右键菜单可用。
- **聊天记录**：按场景隔离，滚动保留 24 小时。

![办公室小游戏](docs/screenshots/office-games.jpg)

## 安装（Windows 10/11 x64）

1. 打开 [v0.4.1-final Release](https://github.com/1437liukanshan/1437liukanshan/releases/tag/v0.4.1-final)，下载 `刘看山桌宠-final-v0.4.1.zip`（Release 附件实际文件名 `Liukanshan-final-v0.4.1.zip`）。
2. 解压到任意文件夹。
3. 双击 `启动看山.bat` 即可运行。

免安装；不需要 `npm install`，也不需要 `electron .`。首次运行会在解压目录自动创建 `profile`。
成品包 SHA256：`f16ed1167acb9ebdbf7e4d13f38be586af0a9245a1b2b13fc0c39504a0012d64`。

## 仓库结构

```
desktop/pet/        Electron 桌宠：3D 角色、门、走位、待办、聊天运行时
desktop/classroom/  React + three.js 的教室 / 办公室场景与小游戏
docs/               进度、需求、验收、安装说明、截图
scripts/            一步一发布脚本（publish-step.ps1）
src/ public/ test/  早期聊天模块（Node 服务 + 测试）
```

## 本地开发

```powershell
# 桌宠
cd desktop/pet && npm install && npm start

# 教室 / 办公室（Vite）
cd desktop/classroom && npm install && npm run dev

# 打包 Windows 安装包（先构建 classroom 并同步到 pet/classroom/dist）
cd desktop/pet && npm run build:win
```

注意：`desktop/pet/classroom/dist` 是教室的构建产物，打包前需要先构建并同步；`chat.env`（模型密钥）不进仓库。

## 已知限制

- 安装包未做代码签名。
- 聊天依赖网络与演示用密钥，密钥有消费上限，比赛结束后会撤销。
- 教室里的猜拳/五子棋/你画我猜仍建议现场人工点测。
