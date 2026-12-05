# 一步一发布：把工作区源码同步进仓库、更新进度并推送到 GitHub
# 用法：powershell -ExecutionPolicy Bypass -File scripts\publish-step.ps1 -Message "step: 修复xxx [dsh]"
param(
    [Parameter(Mandatory = $true)][string]$Message
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$repo = Join-Path $root 'repo'
$git = "$env:USERPROFILE\.cache\codex-runtimes\codex-primary-runtime\dependencies\native\git\ucrt64\bin\git.exe"
if (-not (Test-Path $git)) { $git = (Get-Command git).Source }
if (-not (Test-Path $repo)) { throw "仓库目录不存在：$repo" }

# 1) 同步源码（排除依赖、构建产物、密钥、评审截图）
robocopy "$root\work\desktop-build\pet" "$repo\desktop\pet" /MIR /NFL /NDL /NJH /NJS /XD node_modules dist classroom runtime .git /XF chat.env .env | Out-Null
robocopy "$root\work\desktop-build\classroom" "$repo\desktop\classroom" /MIR /NFL /NDL /NJH /NJS /XD node_modules dist art-source reviews "交接补充" .git /XF chat.env .env | Out-Null

# 2) 同步文档
Copy-Item "$root\outputs\PROGRESS.md" "$repo\docs\PROGRESS.md" -Force
Copy-Item "$root\outputs\product-requirements.md" "$repo\docs\product-requirements.md" -Force
Copy-Item "$root\outputs\desktop-preview-status.md" "$repo\docs\desktop-preview-status.md" -Force

# 3) 提交并推送
Push-Location $repo
try {
    & $git add -A
    $staged = & $git diff --cached --name-only
    if (-not $staged) { Write-Host '没有改动，跳过提交。'; return }

    if (-not ($staged -match 'docs/PROGRESS\.md$')) {
        Write-Warning '本次没有更新 docs/PROGRESS.md，按约定每步都应更新进度。'
    }

    & $git commit -m $Message
    if ($LASTEXITCODE -ne 0) { throw 'git commit 失败' }

    & $git pull --rebase --autostash origin integrate/0.3.2
    if ($LASTEXITCODE -ne 0) { throw 'git pull --rebase 失败，先解决冲突' }

    & $git push origin HEAD
    if ($LASTEXITCODE -ne 0) { throw 'git push 失败' }

    $hash = (& $git rev-parse --short HEAD)
    Write-Host "已发布：$Message"
    Write-Host "commit: $hash"
} finally {
    Pop-Location
}
