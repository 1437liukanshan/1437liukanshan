# 从 GitHub 运行桌宠

这不是“浏览器里打开就能跑”的网页，而是 Electron 桌面应用。  
从 GitHub clone 后，按下面任一方式运行。

## 方式 A：双击启动（Windows）

1. 安装 Node.js 20 或更新版本：https://nodejs.org/
2. 克隆仓库并进入本目录：

```bash
cd handoff/oliver1234789/project
```

3. 双击：

```text
启动看山.bat
```

首次会自动执行 `npm install`，然后启动桌宠。  
之后直接双击同一个 bat 即可。

> 启动脚本会额外传 `--force-device-scale-factor=1`，避免 Windows 125%/150% 缩放把窗口和门坐标拉偏。

## 方式 B：命令行

```bash
cd handoff/oliver1234789/project
npm install
npm start -- --force-device-scale-factor=1
```

## 运行要求

- Windows 10/11 x64
- Node.js 20+
- 首次安装需要网络下载 Electron
- 不需要安装 Python、浏览器插件或数据库

## 常见问题

### `npm install` 下载 Electron 很慢

先执行：

```bat
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
```

再重新双击 `启动看山.bat`。

### 双击 bat 闪退

在文件夹地址栏输入 `cmd` 回车，然后执行：

```bat
启动看山.bat
```

看具体报错。

### 不要从仓库根目录运行

仓库根目录的 `npm start` 是团队聊天服务，不是桌宠。  
必须进入：

```text
handoff/oliver1234789/project
```

### 不要同时开多个解压/克隆目录

多个实例会让托盘、门、桌宠坐标互相覆盖。
