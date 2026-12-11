# Runs G-Risk in the background on a Windows server: starts at boot, restarts if it stops.
# 1. Run the setup first:  node scripts\setup.mjs   (or double-click setup.bat)
# 2. Open PowerShell with "Run as administrator", go to the G-Risk folder, and run:
#      powershell -ExecutionPolicy Bypass -File .\deploy\install-windows-service.ps1
# Run it again after changing g-risk.env: it restarts G-Risk with the new settings.
# Remove G-Risk from the server (your data folder is kept):
#      powershell -ExecutionPolicy Bypass -File .\deploy\install-windows-service.ps1 -Uninstall
param(
  [switch]$Uninstall,
  [switch]$NoFirewall,
  [string]$TaskName = 'G-Risk',
  [string]$Account = 'NT AUTHORITY\NETWORK SERVICE'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$firewallRule = 'G-Risk'

function Stop-GRisk {
  # The task runs node.exe directly, so stopping the task stops G-Risk.
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
  }
}

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  Write-Host ''
  Write-Host '  This script must run as administrator: right-click PowerShell, choose "Run as administrator",'
  Write-Host "  go to $root and run the same command again."
  Write-Host ''
  exit 1
}

if ($Uninstall) {
  Stop-GRisk
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false }
  Get-NetFirewallRule -DisplayName $firewallRule -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  Write-Host ''
  Write-Host '  G-Risk no longer runs in the background, and its firewall rule is removed.'
  Write-Host "  Your data is still in $root\data. Delete the G-Risk folder yourself if you no longer need it."
  Write-Host ''
  exit 0
}

# ---------- checks ----------
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { throw 'Node.js 22.13 or newer is required. Install the LTS version from https://nodejs.org, then open a new PowerShell window and run this script again.' }
$version = [version](& $node -p 'process.versions.node')
if ($version -lt [version]'22.13.0') { throw "Node.js $version is too old: install 22.13 or newer (LTS) from https://nodejs.org." }
Write-Host "  Node.js $version found at $node"

# Node.js under a user profile (for example installed with nvm) cannot be run by the service account.
if ($node -like "$env:USERPROFILE*") {
  throw "Node.js is installed inside your user profile ($node), where the service account cannot run it. Install Node.js for all users with the installer from https://nodejs.org."
}

$envFile = Join-Path $root 'g-risk.env'
if (-not (Test-Path $envFile)) {
  Write-Host ''
  Write-Host '  There is no g-risk.env yet. Run the setup first, then this script again:'
  Write-Host '      node scripts\setup.mjs'
  Write-Host ''
  exit 1
}

# Read the settings G-Risk will use.
$settings = @{}
foreach ($line in Get-Content $envFile) {
  if ($line -match '^\s*([A-Z_]+)\s*=\s*(.*?)\s*$') { $settings[$Matches[1]] = $Matches[2].Trim('"', "'") }
}
$port = if ($settings['GRISK_PORT']) { [int]$settings['GRISK_PORT'] } else { 4380 }
$hostSetting = if ($settings['GRISK_HOST']) { $settings['GRISK_HOST'] } else { '127.0.0.1' }
$httpsOn = [bool]($settings['GRISK_TLS_PFX'] -or ($settings['GRISK_TLS_CERT'] -and $settings['GRISK_TLS_KEY']))
$dataSetting = if ($settings['GRISK_DATA']) { $settings['GRISK_DATA'] } else { 'data' }
$data = if ([IO.Path]::IsPathRooted($dataSetting)) { $dataSetting } else { Join-Path $root $dataSetting }
$logSetting = if ($settings['GRISK_LOG']) { $settings['GRISK_LOG'] } else { $null }

Push-Location $root
& $node scripts/setup.mjs --check
$checkFailed = $LASTEXITCODE -ne 0
Pop-Location

Stop-GRisk
if ($checkFailed) {
  Write-Host '  Fix the problems above (or run "node scripts\setup.mjs" again), then run this script again.'
  exit 1
}

# ---------- permissions: the service account reads the program and writes only the data folder ----------
New-Item -ItemType Directory -Force $data | Out-Null
icacls $root /grant "${Account}:(OI)(CI)RX" /T /C /Q | Out-Null
icacls $data /grant "${Account}:(OI)(CI)M" /T /C /Q | Out-Null
Write-Host "  $Account may read $root and write $data"

# ---------- scheduled task ----------
# Messages go to the file named by GRISK_LOG in g-risk.env (the setup sets data\g-risk.log).
$action = New-ScheduledTaskAction -Execute $node -Argument '--env-file-if-exists=g-risk.env server.js' -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtStartup
$taskSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $Account -LogonType ServiceAccount -RunLevel Limited
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $taskSettings -Principal $principal -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName
Write-Host "  Registered the scheduled task '$TaskName' (starts at boot, restarts if it stops)"

# ---------- firewall ----------
$shared = @('127.0.0.1', 'localhost', '::1') -notcontains $hostSetting
Get-NetFirewallRule -DisplayName $firewallRule -ErrorAction SilentlyContinue | Remove-NetFirewallRule
if ($shared -and -not $NoFirewall) {
  New-NetFirewallRule -DisplayName $firewallRule -Direction Inbound -Protocol TCP -LocalPort $port -Action Allow -Profile Domain, Private | Out-Null
  Write-Host "  Opened TCP port $port in Windows Defender Firewall for domain and private networks"
}

# ---------- did it start? ----------
$scheme = if ($httpsOn) { 'https' } else { 'http' }
$healthy = $false
for ($i = 0; $i -lt 30 -and -not $healthy; $i++) {
  Start-Sleep -Seconds 1
  # Ask Node.js rather than PowerShell, which may refuse a temporary (self-signed) certificate.
  & $node -e "require('$scheme').get('${scheme}://127.0.0.1:$port/api/health',{rejectUnauthorized:false},r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))" 2>$null
  $healthy = $LASTEXITCODE -eq 0
}

$logFile = if ($logSetting) { if ([IO.Path]::IsPathRooted($logSetting)) { $logSetting } else { Join-Path $root $logSetting } } else { $null }
Write-Host ''
if ($healthy) {
  $url = if ($settings['GRISK_PUBLIC_URL']) { $settings['GRISK_PUBLIC_URL'] } else { "${scheme}://localhost:$port" }
  Write-Host "  G-Risk is running. Open $url"
  $codeFile = Join-Path $data 'setup-code.txt'
  if (Test-Path $codeFile) {
    Write-Host "  First sign-in: the page asks for this one-time setup code: $((Get-Content $codeFile -TotalCount 1).Trim())"
  }
} else {
  Write-Host '  G-Risk did not answer within 30 seconds.'
  if ($logFile -and (Test-Path $logFile)) {
    Write-Host "  Last lines of $($logFile):"
    Get-Content $logFile -Tail 15 | ForEach-Object { Write-Host "    $_" }
  } else {
    Write-Host '  To see the error, stop the task and start G-Risk by hand in this folder:'
    Write-Host "      Stop-ScheduledTask -TaskName $TaskName; node --env-file-if-exists=g-risk.env server.js"
  }
  exit 1
}
Write-Host ''
