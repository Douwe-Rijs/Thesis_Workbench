param([int]$Port = 8768, [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$deskUrl = "http://127.0.0.1:$Port"
function Test-Desk {
    try {
        $health = Invoke-RestMethod -Uri "$deskUrl/api/health" -TimeoutSec 2
        return ($health.ok -eq $true -and $health.version -eq '1.0' -and @($health.features) -contains 'obsidian-vault')
    } catch { return $false }
}
if (-not (Test-Desk)) {
    # Upgrade only this project's native service when an older instance
    # still owns the port. Other Python services are left alone.
    $serverPath = Join-Path $projectRoot 'server.py'
    $portPattern = '--port\s+' + [regex]::Escape("$Port") + '(?:\s|$)'
    $previous = Get-CimInstance Win32_Process | Where-Object {
        $_.Name -match '^python(?:w|3(?:\.\d+)?)?\.exe$' -and
        $_.CommandLine -and
        $_.CommandLine.IndexOf($serverPath, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -and
        $_.CommandLine -match $portPattern
    }
    foreach ($service in $previous) {
        Write-Host "Updating Thesis Workbench service $($service.ProcessId)"
        Stop-Process -Id $service.ProcessId -ErrorAction Stop
    }
    $nativePython = $null
    $pyLauncher = Get-Command py.exe -ErrorAction SilentlyContinue
    if ($pyLauncher) {
        try {
            & $pyLauncher.Source -3 -c "import sys; assert sys.version_info >= (3, 10)" 2>$null
            if ($LASTEXITCODE -eq 0) { $nativePython = $pyLauncher.Source }
        } catch {}
    }
    if ($nativePython) {
        Start-Process -FilePath $nativePython -ArgumentList @('-3', "`"$projectRoot\server.py`"", '--port', "$Port") -WorkingDirectory $projectRoot
    } else {
        $wsl = Get-Command wsl.exe -ErrorAction SilentlyContinue
        if (-not $wsl) { throw 'Install Python 3.10+ (python.org with the py launcher) or enable WSL, then run this launcher again.' }
        $linuxPath = (& $wsl.Source wslpath -u $projectRoot).Trim()
        if (-not $linuxPath) { throw 'Could not locate this project in WSL.' }
        Start-Process -FilePath $wsl.Source -ArgumentList @('python3', "`"$linuxPath/server.py`"", '--port', "$Port") -WorkingDirectory $projectRoot
    }
    $deadline = (Get-Date).AddSeconds(30)
    while ((Get-Date) -lt $deadline -and -not (Test-Desk)) { Start-Sleep -Milliseconds 500 }
}
if (-not (Test-Desk)) { throw "The thesis desk did not start. Check the server window for errors or a port conflict on $Port." }
if (-not $NoBrowser) { Start-Process $deskUrl }
Write-Host "Your thesis desk is running at $deskUrl"
Write-Host 'The server window must stay open while you work. Closing it stops the app; saved work remains on disk.'
