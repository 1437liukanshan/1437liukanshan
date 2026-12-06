@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set "LKS_PORTABLE_PROFILE=%~dp0profile"
start "" "%~dp0刘看山.exe"
