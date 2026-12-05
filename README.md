# 刘看山桌宠 · final v0.4.1 成品源码

成品包从 [v0.4.1-final Release](https://github.com/1437liukanshan/1437liukanshan/releases/tag/v0.4.1-final) 下载 zip（附件实际文件名 `Liukanshan-final-v0.4.1.zip`，显示名 `刘看山桌宠-final-v0.4.1.zip`）。

## 三步运行

1. 下载 zip。
2. 解压到任意文件夹。
3. 双击 `启动看山.bat`。

免安装；不需要 `npm install`，也不需要 `electron .`。首次运行会在解压目录自动创建 `profile`。
桌宠大小菜单提供 50% / 100%（默认）/ 125% / 150% 四档。

成品包 SHA256：`f16ed1167acb9ebdbf7e4d13f38be586af0a9245a1b2b13fc0c39504a0012d64`

## 本分支内容

- `resources/app/`：与成品 zip 内 `resources/app` 逐字节一致（108 个文件）。
- `启动看山.bat`：v0.4.1 修复后的启动脚本（v0.4.0 的引号内通配符不展开问题已修）。
- 不含 188MB 的 `刘看山.exe`，请从 Release 下载成品包。

回滚：分支 `lks-final-source` 的 commit `5a73c10d1f76d8559530b6ece4b4867df0b1b75e` 完整保留。
