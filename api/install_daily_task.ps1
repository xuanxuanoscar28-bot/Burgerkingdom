$ErrorActionPreference = 'Stop'
$phpPath = Join-Path $env:SystemDrive 'xampp\php\php.exe'
$workerPath = Join-Path $PSScriptRoot 'generate_daily_reports.php'
$runnerPath = Join-Path $PSScriptRoot 'run_daily_reports.ps1'
$taskName = 'Burger Kingdom Daily Sales Reports'

if (-not (Test-Path $phpPath) -or -not (Test-Path $workerPath) -or -not (Test-Path $runnerPath)) {
    throw 'XAMPP PHP or the report worker files could not be found.'
}
if ([TimeZoneInfo]::Local.BaseUtcOffset.TotalHours -ne 8) {
    throw 'Set the Windows time zone to UTC+08:00 (Kuala Lumpur/Singapore) before installing the midnight task.'
}

$action = New-ScheduledTaskAction `
    -Execute (Join-Path $PSHOME 'powershell.exe') `
    -Argument ('-NoProfile -ExecutionPolicy Bypass -File "' + $runnerPath + '"') `
    -WorkingDirectory $PSScriptRoot
$firstRunAt = (Get-Date).Date.AddDays(1)
$triggers = @(
    (New-ScheduledTaskTrigger -Daily -At $firstRunAt),
    (New-ScheduledTaskTrigger -AtStartup)
)
$settings = New-ScheduledTaskSettingsSet `
    -StartWhenAvailable `
    -MultipleInstances IgnoreNew `
    -RestartCount 3 `
    -RestartInterval (New-TimeSpan -Minutes 5)
$principal = New-ScheduledTaskPrincipal `
    -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) `
    -LogonType Interactive `
    -RunLevel Limited

Register-ScheduledTask `
    -TaskName $taskName `
    -Action $action `
    -Trigger $triggers `
    -Settings $settings `
    -Principal $principal `
    -Description 'Creates missing Burger Kingdom daily sales reports from MySQL.' `
    -Force | Out-Null

Write-Output "Installed '$taskName' for midnight and Windows startup."
Write-Output 'The task runs for the current Windows user; sign in after boot if Windows was off.'
