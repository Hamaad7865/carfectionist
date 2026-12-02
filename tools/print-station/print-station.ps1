# HAZ Print Station — prints documents sent from the tablet ("Print on laptop") on this
# laptop's printer.
#
# It asks the web app every few seconds whether anything is waiting. When something is, it
# downloads the document's PDF, prints it silently through SumatraPDF, and reports back
# "printed" or "failed" so the tablet can show it. It runs in the background from a Scheduled
# Task (see install.ps1), so it keeps working while the laptop is locked. It does NOT work while
# the laptop is asleep — install.ps1 stops it from sleeping on mains power.
#
# Settings live in %LOCALAPPDATA%\HazPrintStation\config.json; the station key in it is
# encrypted with Windows DPAPI, readable only by this Windows user on this laptop.

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.Net.Http

$Here    = Split-Path -Parent $MyInvocation.MyCommand.Path
$DataDir = if ($env:HAZ_PRINT_STATION_DIR) { $env:HAZ_PRINT_STATION_DIR } else { Join-Path $env:LOCALAPPDATA 'HazPrintStation' }
$Config  = Join-Path $DataDir 'config.json'
$LogFile = Join-Path $DataDir 'print-station.log'
$Sumatra = Join-Path $Here 'SumatraPDF.exe'

New-Item -ItemType Directory -Force -Path $DataDir | Out-Null

function Write-Log([string]$msg) {
    $line = '{0:yyyy-MM-dd HH:mm:ss}  {1}' -f (Get-Date), $msg
    try {
        if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -gt 1MB) {
            Move-Item -Force $LogFile "$LogFile.old"
        }
        Add-Content -Path $LogFile -Value $line -Encoding UTF8
    } catch { }
}

# Only one copy at a time: a second start (logon + manual run) exits quietly.
$mutex = New-Object System.Threading.Mutex($false, 'Local\HazPrintStation')
if (-not $mutex.WaitOne(0)) { exit 0 }

if (-not (Test-Path $Config))  { Write-Log 'No config — run install.ps1 first.'; exit 1 }
if (-not (Test-Path $Sumatra)) { Write-Log "SumatraPDF.exe is missing from $Here"; exit 1 }

$cfg = Get-Content $Config -Raw | ConvertFrom-Json
$BaseUrl = ($cfg.url).TrimEnd('/')
# Installs from 2026-12-02 saved this address for the tyre centre, but it was never set up
# (no DNS record) — every request failed. The same server answers on app.hazsoftware.com.
if ($BaseUrl -eq 'https://tyrecentre.hazsoftware.com') { $BaseUrl = 'https://app.hazsoftware.com' }
$Key = [Runtime.InteropServices.Marshal]::PtrToStringBSTR(
    [Runtime.InteropServices.Marshal]::SecureStringToBSTR(($cfg.key | ConvertTo-SecureString)))

function Get-PrinterName {
    if ($cfg.printer) { return [string]$cfg.printer }
    $p = Get-CimInstance Win32_Printer -Filter 'Default=TRUE' -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($p) { return [string]$p.Name }
    return ''
}

$http = New-Object System.Net.Http.HttpClient
$http.Timeout = [TimeSpan]::FromSeconds(90)   # the server renders the PDF on the way out
$http.DefaultRequestHeaders.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue('Bearer', $Key)
$http.DefaultRequestHeaders.UserAgent.ParseAdd('HazPrintStation/1.0')

# Reports that could not be delivered yet. Until the server hears "printed", it would put the job
# back on the queue after 3 minutes and the invoice would print twice — so a report is never
# dropped: it is retried before every next ask.
$script:Unreported = New-Object System.Collections.ArrayList

function Try-Report($item) {
    # A fresh body per attempt: .NET Framework's HttpClient disposes the content after one send.
    $body = @{ status = $item.status }
    if ($item.error) { $body.error = $item.error.Substring(0, [Math]::Min(290, $item.error.Length)) }
    $content = New-Object System.Net.Http.StringContent(($body | ConvertTo-Json -Compress), [Text.Encoding]::UTF8, 'application/json')
    try {
        $r = $http.PostAsync("$BaseUrl/api/print-station/jobs/$($item.jobId)", $content).GetAwaiter().GetResult()
        # 4xx = the server will never accept it (job re-queued, key revoked): stop retrying.
        return ([int]$r.StatusCode -lt 500)
    } catch { return $false }
}

function Send-Result([string]$jobId, [string]$status, [string]$err) {
    $item = @{ jobId = $jobId; status = $status; error = $err }
    for ($i = 0; $i -lt 3; $i++) {
        if (Try-Report $item) { return }
        Start-Sleep -Seconds (2 * ($i + 1))
    }
    Write-Log "Could not report job $jobId as $status yet — will keep trying."
    [void]$script:Unreported.Add($item)
}

function Flush-Unreported {
    foreach ($item in @($script:Unreported)) {
        if (Try-Report $item) { $script:Unreported.Remove($item); Write-Log "Reported job $($item.jobId) as $($item.status) (late)." }
        else { return $false }
    }
    return $true
}

function Invoke-PrintJob($resp) {
    $jobId  = ($resp.Headers.GetValues('X-Print-Job-Id') | Select-Object -First 1)
    $copies = [int]($resp.Headers.GetValues('X-Print-Copies') | Select-Object -First 1)
    $number = ($resp.Headers.GetValues('X-Document-Number') | Select-Object -First 1)
    if ($copies -lt 1 -or $copies -gt 5) { $copies = 1 }

    $pdf = Join-Path $env:TEMP ("haz-print-{0}.pdf" -f $jobId)
    try {
        $bytes = $resp.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
        [IO.File]::WriteAllBytes($pdf, $bytes)

        $printer = Get-PrinterName
        if (-not $printer) { throw 'No printer is set and Windows has no default printer.' }

        # "Microsoft Print to PDF" always asks where to save — a window nobody can answer in the
        # background, so it would hang for 2 minutes and fail. Save the PDF to a folder instead
        # (handy for trying the setup without a real printer).
        if ($printer -eq 'Microsoft Print to PDF') {
            $dir = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'HAZ Print Station'
            New-Item -ItemType Directory -Force -Path $dir | Out-Null
            $safe = ($number -replace '[^\w\-]', '_')
            $out = Join-Path $dir ('{0} {1:yyyy-MM-dd HHmmss}.pdf' -f $safe, (Get-Date))
            Copy-Item -Force $pdf $out
            Write-Log "Saved $number as a PDF: $out"
            Send-Result $jobId 'printed' $null
            return
        }
        # The other "printers" that only ever ask for a file name.
        if ($printer -match '^(Microsoft XPS Document Writer|OneNote|Fax)') {
            throw "'$printer' asks for a file name, so it cannot print in the background — choose the real printer: run the setup on the laptop again."
        }

        $argList = @('-print-to', "`"$printer`"", '-print-settings', "`"fit,${copies}x`"", '-silent', '-exit-when-done', "`"$pdf`"")
        $p = Start-Process -FilePath $Sumatra -ArgumentList $argList -PassThru -WindowStyle Hidden
        if (-not $p.WaitForExit(120000)) { try { $p.Kill() } catch { }; throw 'The printer did not take the job within 2 minutes.' }
        if ($p.ExitCode -ne 0) {
            Write-Log "SumatraPDF exit code $($p.ExitCode) on '$printer'"
            $known = Get-CimInstance Win32_Printer -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq $printer }
            if (-not $known) { throw "The laptop has no printer called '$printer' — run the setup on the laptop again." }
            throw 'The laptop''s printer refused it — check it is switched on, has paper and is not paused.'
        }

        Write-Log "Printed $number ($copies cop$(if ($copies -eq 1) {'y'} else {'ies'})) on $printer"
        Send-Result $jobId 'printed' $null
    } catch {
        Write-Log "FAILED $number : $($_.Exception.Message)"
        Send-Result $jobId 'failed' $_.Exception.Message
    } finally {
        Remove-Item -Force -ErrorAction SilentlyContinue $pdf
    }
}

Write-Log "Started. Server $BaseUrl, printer '$(Get-PrinterName)'."

$lastWork = Get-Date
$lastErrorLogged = [datetime]::MinValue
while ($true) {
    $delay = 3
    try {
        # Never take new work while an old print's result is still unsaid.
        if ($script:Unreported.Count -gt 0 -and -not (Flush-Unreported)) { Start-Sleep -Seconds 10; continue }
        $req =New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Get, "$BaseUrl/api/print-station/next")
        $printer = Get-PrinterName
        if ($printer) { $req.Headers.Add('X-Printer-Name', $printer) }
        $resp = $http.SendAsync($req).GetAwaiter().GetResult()
        $code = [int]$resp.StatusCode
        if ($code -eq 200) {
            Invoke-PrintJob $resp
            $lastWork = Get-Date
            $delay = 0   # there may be more waiting
        } elseif ($code -eq 204) {
            # Nothing waiting. Ask every 3 s for 10 minutes after the last print, then every 8 s.
            if (((Get-Date) - $lastWork).TotalMinutes -gt 10) { $delay = 8 }
        } elseif ($code -eq 401) {
            Write-Log 'The server refused this laptop''s key (switched off in Settings → Printing?). Waiting 5 minutes.'
            $delay = 300
        } else {
            if (((Get-Date) - $lastErrorLogged).TotalMinutes -gt 5) { Write-Log "Server answered HTTP $code"; $lastErrorLogged = Get-Date }
            $delay = 15
        }
        $resp.Dispose()
    } catch {
        # No network, server down, laptop just woke up... keep trying, log at most every 5 min.
        if (((Get-Date) - $lastErrorLogged).TotalMinutes -gt 5) { Write-Log "Cannot reach the server: $($_.Exception.Message)"; $lastErrorLogged = Get-Date }
        $delay = 15
    }
    if ($delay -gt 0) { Start-Sleep -Seconds $delay }
}
