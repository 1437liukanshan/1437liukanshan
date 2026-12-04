@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ==========================================
echo  刘看山桌面桌宠 - 启动
echo ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 没有找到 Node.js。
  echo 请先安装 Node.js 20 或更新版本：https://nodejs.org/
  echo.
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [错误] 没有找到 npm，请重新安装 Node.js。
  echo.
  pause
  exit /b 1
)

if not exist "node_modules\electron" (
  echo 首次运行，正在安装依赖...
  echo 如果卡住，可先设置：
  echo   set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
  echo.
  call npm install
  if errorlevel 1 (
    echo.
    echo [错误] 依赖安装失败，请检查网络后重试。
    pause
    exit /b 1
  )
)

echo.
echo 正在启动桌宠...
echo 关闭这个命令行窗口不会退出桌宠；请用托盘退出。
call npm start -- --force-device-scale-factor=1
if errorlevel 1 (
  echo.
  echo [错误] 启动失败。
  pause
)
