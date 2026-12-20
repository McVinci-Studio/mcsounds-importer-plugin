# Copies the plugin into DaVinci Resolve's plugin folder on Windows.
param(
    [string]$Destination = "$env:ProgramData\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins"
)
$ErrorActionPreference = 'Stop'

$id = 'com.mcvincistudio.mcsoundsimporter'
# In the release download the plugin folder sits next to this script. In the repository it is one level up.
$source = Join-Path $PSScriptRoot $id
if (-not (Test-Path $source)) { $source = Split-Path -Parent $PSScriptRoot }
if (-not (Test-Path (Join-Path $source 'manifest.xml'))) {
    throw 'The plugin files are missing. Unpack the whole ZIP first, then run the installer again.'
}
$target = Join-Path $Destination $id

if (Test-Path $target) { Remove-Item $target -Recurse -Force }
New-Item $target -ItemType Directory -Force | Out-Null
foreach ($item in 'manifest.xml', 'package.json', 'main.js', 'preload.js', 'lib', 'ui', 'assets') {
    Copy-Item (Join-Path $source $item) $target -Recurse
}

Write-Host "Installed to $target"
Write-Host 'Restart DaVinci Resolve Studio, then open Workspace > Workflow Integrations > MCSounds Importer.'
