# HAZ Print Station — remove it from this laptop. (Switch the laptop off in Settings → Printing too.)
$Task    = 'HAZ Print Station'
$DataDir = Join-Path $env:LOCALAPPDATA 'HazPrintStation'

Stop-ScheduledTask -TaskName $Task -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName $Task -Confirm:$false -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like '*HazPrintStation*print-station.ps1*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 1
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $DataDir
Write-Host '  HAZ Print Station removed. Sleep settings were left as they are.' -ForegroundColor Green
Read-Host '  Press Enter to close'
