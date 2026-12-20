# Copies the plugin into DaVinci Resolve's plugin folder on Windows.
param(
    [string]$Destination = "$env:ProgramData\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins"
)
$ErrorActionPreference = 'Stop'

$source = Split-Path -Parent $PSScriptRoot
$target = Join-Path $Destination 'com.mcvincistudio.mcsoundsimporter'

if (Test-Path $target) { Remove-Item $target -Recurse -Force }
New-Item $target -ItemType Directory -Force | Out-Null
foreach ($item in 'manifest.xml', 'package.json', 'main.js', 'preload.js', 'lib', 'ui', 'assets') {
    Copy-Item (Join-Path $source $item) $target -Recurse
}

Write-Host "Installed to $target"
Write-Host 'Restart DaVinci Resolve Studio, then open Workspace > Workflow Integrations > MCSounds Importer.'
