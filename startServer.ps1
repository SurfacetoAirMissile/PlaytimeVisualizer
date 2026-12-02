$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
    Write-Host "Node.js is required to run Playtime Visualizer."
    Read-Host "Press Enter to close"
    exit 1
}

function Stop-ServerProcess {
    param([System.Diagnostics.Process] $ServerProcess)

    if ($ServerProcess -and -not $ServerProcess.HasExited) {
        $ServerProcess.Kill()
        $ServerProcess.WaitForExit()
    }
}

$quitRequested = $false
Write-Host "Playtime Visualizer launcher"
Write-Host "Press R to restart the server or Q to quit."

while (-not $quitRequested) {
    $server = Start-Process `
        -FilePath $node.Source `
        -ArgumentList "server.js" `
        -WorkingDirectory $PSScriptRoot `
        -NoNewWindow `
        -PassThru

Write-Host "Starting Playtime Visualizer at http://127.0.0.1:8000"
    $restartRequested = $false

    while (-not $server.HasExited) {
        if ([Console]::KeyAvailable) {
            $key = [Console]::ReadKey($true).Key
            if ($key -eq [System.ConsoleKey]::R) {
                $restartRequested = $true
                break
            }
            if ($key -eq [System.ConsoleKey]::Q) {
                $quitRequested = $true
                break
            }
        }

        Start-Sleep -Milliseconds 100
    }

    if ($restartRequested -or $quitRequested) {
        Stop-ServerProcess $server
        if ($restartRequested) {
            Write-Host "Restarting server..."
            continue
        }
        break
    }

    Write-Host "Server stopped with exit code $($server.ExitCode)."
    Write-Host "Press R to restart or Q to quit."
    do {
        $key = [Console]::ReadKey($true).Key
    } until ($key -eq [System.ConsoleKey]::R -or $key -eq [System.ConsoleKey]::Q)

    if ($key -eq [System.ConsoleKey]::R) {
        continue
    }

    $quitRequested = $true
}

Write-Host "Launcher closed."
