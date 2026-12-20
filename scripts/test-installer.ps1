# Installs the app, opens it the way Resolve does, and uninstalls it again.
# It changes the current user's login items and Resolve folders, so it only runs in CI.
$ErrorActionPreference = 'Stop'
if (-not $env:CI) { throw 'This test is for CI machines only.' }

$fusion = "$env:APPDATA\Blackmagic Design\DaVinci Resolve\Support\Fusion"
$prefs = "$fusion\Profiles\Default\Fusion.prefs"
$script = "$fusion\Scripts\Utility\MCSounds Importer.lua"
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'

function Wait-For([string]$what, [scriptblock]$condition) {
    $deadline = (Get-Date).AddSeconds(60)
    while (-not (& $condition)) {
        if ((Get-Date) -gt $deadline) { throw "Timed out waiting for: $what" }
        Start-Sleep -Milliseconds 200
    }
    Write-Host "ok: $what"
}
function Get-App { Get-Process 'MCSounds Importer' -ErrorAction SilentlyContinue }
function Get-LoginItem { (Get-Item $runKey).GetValue('MCSounds Importer') }
function Test-PanelOpen { [bool](Get-App | Where-Object MainWindowTitle -eq 'MCSounds Importer') }

# A computer with Resolve, and a user who said yes to opening the panel from it.
New-Item (Split-Path $prefs) -ItemType Directory -Force | Out-Null
Set-Content $prefs '{ }'
$data = "$env:APPDATA\McVinci Studio\mcsounds-importer"
New-Item $data -ItemType Directory -Force | Out-Null
Set-Content "$data\state.json" '{ "settings": { "openFromResolve": true } }'

Start-Process dist\MCSounds-Importer-Setup.exe '/S' -Wait
$exe = (Get-ChildItem "$env:LOCALAPPDATA\Programs" -Recurse -Filter 'MCSounds Importer.exe').FullName
if (-not $exe) { throw 'The app was not installed.' }
Write-Host "ok: installed to $exe"

Start-Process $exe '--background'
Wait-For 'menu entry in Resolve' { Test-Path $script }
Wait-For 'login item' { Get-LoginItem }
Write-Host "    $(Get-LoginItem)"
Start-Sleep 3
if (Test-PanelOpen) { throw 'The panel opened before anyone asked for it.' }
$memory = (Get-App | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB
Write-Host ("ok: waiting in the background, using {0:N0} MB" -f $memory)

$now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
Set-Content $prefs "{ Global = { McVinciStudio = { OpenMCSounds = `"$now 1.5`" } } }"
Wait-For 'panel opened from Resolve' { Test-PanelOpen }

Get-App | Stop-Process -Force
Start-Process (Join-Path (Split-Path $exe) 'Uninstall MCSounds Importer.exe') '/S'
Wait-For 'app removed' { -not (Test-Path $exe) }
Wait-For 'menu entry removed' { -not (Test-Path $script) }
Wait-For 'login item removed' { -not (Get-LoginItem) }
