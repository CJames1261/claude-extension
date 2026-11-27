# Installs Workflow Progress into VS Code for the current Windows user.
# Run from the repo:  powershell -ExecutionPolicy Bypass -File ".\workflow-progress\install.ps1"
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:USERPROFILE '.vscode\extensions'
# Reuse an existing install folder so VS Code never loads two copies.
$existing = Get-ChildItem $root -Directory -Filter 'local.workflow-progress*' -ErrorAction SilentlyContinue | Select-Object -First 1
$dst = if ($existing) { $existing.FullName } else { Join-Path $root 'local.workflow-progress' }
New-Item -ItemType Directory -Force -Path $dst | Out-Null
foreach ($f in 'extension.js', 'package.json', 'README.md') {
  Copy-Item (Join-Path $PSScriptRoot $f) $dst -Force
}
New-Item -ItemType Directory -Force -Path (Join-Path $dst 'images') | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'images\activity.svg') (Join-Path $dst 'images') -Force
$v = (Get-Content (Join-Path $dst 'package.json') -Raw | ConvertFrom-Json).version
Write-Host "Installed Workflow Progress $v to $dst"
Write-Host 'In each VS Code window, run "Developer: Reload Window" to start it.'
