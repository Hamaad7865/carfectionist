# HAZ Print Station — set up this laptop to print what the tablet sends.
# Run it by double-clicking "Install.cmd", signed in as the Windows user that uses the printer.
# No administrator rights needed. Safe to run again (to change the printer or the key).

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Src     = Split-Path -Parent $MyInvocation.MyCommand.Path
$DataDir = Join-Path $env:LOCALAPPDATA 'HazPrintStation'
$AppDir  = Join-Path $DataDir 'app'
$Config  = Join-Path $DataDir 'config.json'
$Task    = 'HAZ Print Station'
$DefaultUrl = 'https://app-carfectionist.com'

function Say([string]$t, [string]$c = 'Gray') { Write-Host $t -ForegroundColor $c }

Say ''
Say '  HAZ Print Station — setup' 'Cyan'
Say '  Prints documents sent from the tablet ("Print on laptop") on this laptop''s printer.'
Say ''

foreach ($f in 'print-station.ps1', 'SumatraPDF.exe') {
    if (-not (Test-Path (Join-Path $Src $f))) { Say "  $f is missing next to this script. Copy the whole folder and try again." 'Red'; Read-Host '  Press Enter to close'; exit 1 }
}

# 1. Stop a running copy so its files can be replaced.
Stop-ScheduledTask -TaskName $Task -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like '*HazPrintStation*print-station.ps1*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

# 2. Copy the program to a fixed place, so this folder can be deleted afterwards.
New-Item -ItemType Directory -Force -Path $AppDir | Out-Null
Copy-Item -Force (Join-Path $Src 'print-station.ps1'), (Join-Path $Src 'SumatraPDF.exe') $AppDir
Get-ChildItem $AppDir | Unblock-File

$old = $null
if (Test-Path $Config) { $old = Get-Content $Config -Raw | ConvertFrom-Json }

# 3. Web address.
$def = if ($old.url -and $old.url -ne 'https://tyrecentre.hazsoftware.com') { $old.url } else { $DefaultUrl }
$url = Read-Host "  Web address of the back office [$def] (Carfectionist or tyre centre — either works, Enter is fine)"
if (-not $url) { $url = $def }
$url = $url.Trim().TrimEnd('/')
if ($url -notmatch '^https?://') { $url = "https://$url" }

# 4. Station key (from Settings -> Printing -> Add a laptop).
$secure = $null
while ($true) {
    $prompt = if ($old.key) { '  Laptop key from Settings → Printing (Enter = keep the current one)' } else { '  Laptop key from Settings → Printing (paste it, then Enter)' }
    $s = Read-Host $prompt -AsSecureString
    $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
    if (-not $plain -and $old.key) {
        $secure = $old.key | ConvertTo-SecureString
        $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
    }
    $plain = "$plain".Trim()
    if (-not $plain.StartsWith('ps_')) { Say '  That is not a laptop key (it starts with ps_). Copy it again from Settings → Printing.' 'Yellow'; continue }

    try {
        $r = Invoke-RestMethod -Uri "$url/api/print-station/ping" -Headers @{ Authorization = "Bearer $plain" } -UseBasicParsing -TimeoutSec 30
        Say "  Connected: this laptop is '$($r.station)' for $($r.shop)." 'Green'
        # The key says which shop this is; use that shop's own address (the tyre centre has its own).
        # Only ever move to an address that answers from THIS laptop: the one typed has just
        # worked, so a suggestion that cannot be reached is ignored rather than saved.
        $suggested = if ($r.webUrl -match '^https://') { ([string]$r.webUrl).TrimEnd('/') } else { $null }
        if ($suggested -and $suggested -ne $url) {
            try {
                $null = Invoke-RestMethod -Uri "$suggested/api/print-station/ping" -Headers @{ Authorization = "Bearer $plain" } -UseBasicParsing -TimeoutSec 15
                $url = $suggested
            } catch { }
        }
        $secure = ConvertTo-SecureString $plain -AsPlainText -Force
        break
    } catch {
        $code = $_.Exception.Response.StatusCode.value__
        if ($code -eq 401) { Say '  The server does not know that key (or it was switched off). Add the laptop again in Settings → Printing.' 'Yellow' }
        else { Say "  Could not reach $url ($($_.Exception.Message)). Check the internet and the address." 'Yellow' }
        $again = Read-Host '  Try again? [Y/n]'
        if ($again -match '^[nN]') { exit 1 }
    }
}

# 5. Printer.
$printers = @(Get-CimInstance Win32_Printer | Sort-Object -Property @{ Expression = 'Default'; Descending = $true }, Name)
if ($printers.Count -eq 0) { Say '  Windows has no printer installed. Install the printer first, then run this again.' 'Red'; Read-Host '  Press Enter to close'; exit 1 }
Say ''
Say '  Printers on this laptop:'
for ($i = 0; $i -lt $printers.Count; $i++) {
    $tag = if ($printers[$i].Default) { '  (Windows default)' } else { '' }
    Say ("   {0}. {1}{2}" -f ($i + 1), $printers[$i].Name, $tag)
}
$pick = Read-Host '  Which one prints the documents? Number [1]'
if (-not $pick) { $pick = '1' }
$idx = [int]$pick - 1
if ($idx -lt 0 -or $idx -ge $printers.Count) { $idx = 0 }
$printer = $printers[$idx].Name
Say "  Will print on: $printer" 'Green'

# 6. Save settings (the key encrypted for this Windows user only).
@{ url = $url; printer = $printer; key = ($secure | ConvertFrom-SecureString) } |
    ConvertTo-Json | Set-Content -Path $Config -Encoding UTF8

# 7. Start with Windows, keep running while locked, restart if it ever stops.
$ps     = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
$script = Join-Path $AppDir 'print-station.ps1'
$action   = New-ScheduledTaskAction -Execute $ps -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`""
$trigger  = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $Task -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
Start-ScheduledTask -TaskName $Task
Say '  Printing program installed and running.' 'Green'

# 8. A sleeping laptop cannot print.
Say ''
$sleep = Read-Host '  Stop this laptop from going to sleep while it is plugged in? (needed to print while nobody uses it) [Y/n]'
if ($sleep -notmatch '^[nN]') {
    powercfg /change standby-timeout-ac 0 | Out-Null
    powercfg /change hibernate-timeout-ac 0 | Out-Null
    Say '  Done: it will not sleep on mains power. The screen can still turn off and lock.' 'Green'
    $lid = Read-Host '  Keep printing with the lid CLOSED while plugged in? [Y/n]'
    if ($lid -notmatch '^[nN]') {
        # Lid close on mains power: "Do nothing" (0).
        powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0 2>$null | Out-Null
        powercfg /setactive SCHEME_CURRENT 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) { Say '  Done: closing the lid on mains power no longer puts it to sleep.' 'Green' }
        else { Say '  Could not change the lid setting here — set it in Control Panel → Power Options → "Choose what closing the lid does" → Plugged in: Do nothing.' 'Yellow' }
    }
}

Say ''
Say '  All set. Test it: on the tablet open an invoice and tap "Print on laptop".' 'Cyan'
Say "  The log is in $DataDir\print-station.log"
Say ''
Read-Host '  Press Enter to close'
