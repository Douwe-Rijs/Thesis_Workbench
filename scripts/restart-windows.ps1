param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$serverPath = Join-Path $projectRoot 'server.py'
$servers = Get-CimInstance Win32_Process | Where-Object {
    $_.Name -match '^python(?:w|3(?:\.\d+)?)?\.exe$' -and
    $_.CommandLine -and
    $_.CommandLine.IndexOf($serverPath, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -and
    $_.CommandLine -match '--port\s+8768(?:\s|$)'
}
foreach ($server in $servers) {
    Write-Host "Restarting Thesis Workbench service $($server.ProcessId)"
    Stop-Process -Id $server.ProcessId -ErrorAction Stop
}
& "$PSScriptRoot\start-windows.ps1" -NoBrowser:$NoBrowser
