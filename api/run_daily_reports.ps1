$ErrorActionPreference = 'Stop'
$phpPath = Join-Path $env:SystemDrive 'xampp\php\php.exe'
$workerPath = Join-Path $PSScriptRoot 'generate_daily_reports.php'

if (-not (Test-Path $phpPath)) {
    throw "PHP CLI was not found at $phpPath."
}

$mysqlReady = $false
for ($attempt = 0; $attempt -lt 30; $attempt++) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $client.Connect('127.0.0.1', 3306)
        $mysqlReady = $true
        break
    } catch {
        Start-Sleep -Seconds 10
    } finally {
        $client.Dispose()
    }
}
if (-not $mysqlReady) {
    throw 'MySQL did not become available within five minutes.'
}

& $phpPath $workerPath
if ($LASTEXITCODE -ne 0) {
    throw "Daily report generation exited with code $LASTEXITCODE."
}
