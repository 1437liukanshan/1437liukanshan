# 一步一提交：commit + push，供 Codex 与 DSH 共用
# 用法：powershell -ExecutionPolicy Bypass -File scripts\step-commit.ps1 -Message "step: 修复托盘图标 (2026-12-05 0.3.2)"
param(
    [Parameter(Mandatory = $true)][string]$Message
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

# 优先用 Codex 内置 git，其次 PATH 里的 git
$candidates = @(
    "$env:USERPROFILE\.cache\codex-runtimes\codex-primary-runtime\dependencies\native\git\ucrt64\bin\git.exe",
    "$env:ProgramFiles\Git\cmd\git.exe"
)
$git = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $git) { $git = (Get-Command git -ErrorAction SilentlyContinue).Source }
if (-not $git) { throw "找不到 git.exe，请安装 Git 或确认 Codex 运行时路径。" }

if (-not (Test-Path (Join-Path $root '.git'))) {
    throw "当前目录不是 git 仓库：$root。请先 clone 远程仓库或执行 git init。"
}

& $git add -A
$staged = & $git diff --cached --name-only
if (-not $staged) {
    Write-Host "没有需要提交的改动。"
    exit 0
}

$progressChanged = $staged -match 'outputs/PROGRESS\.md$'
if (-not $progressChanged) {
    Write-Warning "本次提交没有更新 outputs/PROGRESS.md。按约定，每一步都应更新进度（最后更新/里程碑/待办）。"
}

& $git commit -m $Message
if ($LASTEXITCODE -ne 0) { throw "git commit 失败。" }

$hasRemote = (& $git remote) -contains 'origin'
if (-not $hasRemote) {
    Write-Warning "没有配置 origin，已仅提交到本地。配置后执行：git push -u origin HEAD"
    exit 0
}

& $git pull --rebase --autostash
if ($LASTEXITCODE -ne 0) { throw "git pull --rebase 失败，请先解决冲突再推送。" }

& $git push
if ($LASTEXITCODE -ne 0) { throw "git push 失败，检查网络与凭据。" }

Write-Host "已提交并推送：$Message"
Write-Host ("commit: " + (& $git rev-parse --short HEAD))
