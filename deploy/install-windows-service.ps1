# Runs CYPHER-Risk in the background on a Windows server: starts at boot, restarts if it stops.
# 1. Run the setup first:  node scripts\setup.mjs   (or double-click setup.bat)
# 2. Open PowerShell with "Run as administrator", go to the CYPHER-Risk folder, and run:
#      powershell -ExecutionPolicy Bypass -File .\deploy\install-windows-service.ps1
# Run it again after changing cypher-risk.env: it restarts CYPHER-Risk with the new settings.
# Remove CYPHER-Risk from the server (your data folder is kept):
#      powershell -ExecutionPolicy Bypass -File .\deploy\install-windows-service.ps1 -Uninstall
param(
  [switch]$Uninstall,
  [switch]$NoFirewall,
  [string]$TaskName = 'CYPHER-Risk',
  [string]$Account = ''
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$firewallRule = 'CYPHER-Risk'
# The task and the firewall rule had this name before version 0.2. They are replaced when the task runs from this folder.
$oldName = 'G-Risk'
$oldTask = Get-ScheduledTask -TaskName $oldName -ErrorAction SilentlyContinue | Where-Object { $_.Actions[0].WorkingDirectory -and $_.Actions[0].WorkingDirectory.TrimEnd('\') -eq $root.TrimEnd('\') }
# The built-in Network Service account, under its name in the language of this Windows.
if (-not $Account) { $Account = ([Security.Principal.SecurityIdentifier]'S-1-5-20').Translate([Security.Principal.NTAccount]).Value }

function Stop-CypherRisk {
  # The task runs node.exe directly, so stopping the task stops CYPHER-Risk.
  $names = @($TaskName)
  if ($oldTask) { $names += $oldName }
  foreach ($name in $names) {
    if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) {
      Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
      Start-Sleep -Seconds 2
    }
  }
}
function Remove-OldService {
  if (-not $oldTask) { return }
  Unregister-ScheduledTask -TaskName $oldName -Confirm:$false -ErrorAction SilentlyContinue
  Get-NetFirewallRule -DisplayName $oldName -ErrorAction SilentlyContinue | Remove-NetFirewallRule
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
  Stop-CypherRisk
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false }
  Get-NetFirewallRule -DisplayName $firewallRule -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  Remove-OldService
  Write-Host ''
  Write-Host '  CYPHER-Risk no longer runs in the background, and its firewall rule is removed.'
  Write-Host "  Your data is still in $root\data. Delete the CYPHER-Risk folder yourself if you no longer need it."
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

$envFile = Join-Path $root 'cypher-risk.env'
if (-not (Test-Path $envFile) -and -not (Test-Path (Join-Path $root 'g-risk.env'))) {
  Write-Host ''
  Write-Host '  There is no cypher-risk.env yet. Run the setup first, then this script again:'
  Write-Host '      node scripts\setup.mjs'
  Write-Host ''
  exit 1
}

# Settings written before version 0.2 get their new names; the values do not change.
Push-Location $root
& $node scripts/setup.mjs --upgrade
$upgradeFailed = $LASTEXITCODE -ne 0
Pop-Location
if ($upgradeFailed) { throw 'The settings file could not be renamed. See the message above.' }

# Read the settings CYPHER-Risk will use.
$settings = @{}
foreach ($line in Get-Content $envFile) {
  if ($line -match '^\s*([A-Z_]+)\s*=\s*(.*?)\s*$') { $settings[$Matches[1]] = $Matches[2].Trim('"', "'") }
}
$port = if ($settings['CYPHER_RISK_PORT']) { [int]$settings['CYPHER_RISK_PORT'] } else { 4380 }
$hostSetting = if ($settings['CYPHER_RISK_HOST']) { $settings['CYPHER_RISK_HOST'] } else { '127.0.0.1' }
$httpsOn = [bool]($settings['CYPHER_RISK_TLS_PFX'] -or ($settings['CYPHER_RISK_TLS_CERT'] -and $settings['CYPHER_RISK_TLS_KEY']))
$dataSetting = if ($settings['CYPHER_RISK_DATA']) { $settings['CYPHER_RISK_DATA'] } else { 'data' }
$data = if ([IO.Path]::IsPathRooted($dataSetting)) { $dataSetting } else { Join-Path $root $dataSetting }
$logSetting = if ($settings['CYPHER_RISK_LOG']) { $settings['CYPHER_RISK_LOG'] } else { $null }

Push-Location $root
& $node scripts/setup.mjs --check
$checkFailed = $LASTEXITCODE -ne 0
Pop-Location

Stop-CypherRisk
if ($checkFailed) {
  Write-Host '  Fix the problems above (or run "node scripts\setup.mjs" again), then run this script again.'
  exit 1
}

# ---------- permissions ----------
# A folder created in C:\ can be changed by every account of the computer. CYPHER-Risk's folder holds its passwords,
# keys and data, so only administrators, Windows, you and the service account keep access. The service account
# reads the program and writes only the data folder.
function Protect-CypherRiskFolder([string]$Folder, [string]$ServiceRight) {
  $me = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  icacls $Folder /reset /Q | Out-Null
  # Files first lose the rights they were given one by one, then the folder stops inheriting from its parent.
  if (Get-ChildItem -LiteralPath $Folder -Force) {
    icacls "$Folder\*" /reset /T /C /Q | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not set the permissions inside $Folder. Close the programs that use it, then run this script again." }
  }
  icacls $Folder /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' "*${me}:(OI)(CI)F" "${Account}:(OI)(CI)$ServiceRight" /Q | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Could not set the permissions of $Folder." }
}
# A data folder set to a place that already holds other files is left alone: closing it could lock people out.
if (-not $data.StartsWith($root, 'OrdinalIgnoreCase') -and (Test-Path $data) -and (Get-ChildItem -LiteralPath $data -Force) -and -not (Test-Path (Join-Path $data 'cypher-risk.db')) -and -not (Test-Path (Join-Path $data 'g-risk.db'))) {
  $others = Get-ChildItem -LiteralPath $data -Force | Where-Object { $_.Name -notin 'cypher-risk.log', 'setup-code.txt' }
  if ($others) { throw "The data folder $data holds files that are not CYPHER-Risk's. Choose an empty folder with CYPHER_RISK_DATA in cypher-risk.env." }
}
New-Item -ItemType Directory -Force $data | Out-Null
Protect-CypherRiskFolder $root 'RX'
Protect-CypherRiskFolder $data 'M'
Write-Host "  Only administrators, you and $Account can open $root; $Account writes only $data"

# ---------- scheduled task ----------
# Messages go to the file named by CYPHER_RISK_LOG in cypher-risk.env (the setup sets data\cypher-risk.log).
$action = New-ScheduledTaskAction -Execute $node -Argument '--env-file-if-exists=cypher-risk.env server.js' -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtStartup
$taskSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $Account -LogonType ServiceAccount -RunLevel Limited
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $taskSettings -Principal $principal -Force | Out-Null
Remove-OldService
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
  $url = if ($settings['CYPHER_RISK_PUBLIC_URL']) { $settings['CYPHER_RISK_PUBLIC_URL'] } else { "${scheme}://localhost:$port" }
  Write-Host "  CYPHER-Risk is running. Open $url"
  $codeFile = Join-Path $data 'setup-code.txt'
  if (Test-Path $codeFile) {
    Write-Host "  First sign-in: the page asks for this one-time setup code: $((Get-Content $codeFile -TotalCount 1).Trim())"
  }
} else {
  Write-Host '  CYPHER-Risk did not answer within 30 seconds.'
  if ($logFile -and (Test-Path $logFile)) {
    Write-Host "  Last lines of $($logFile):"
    Get-Content $logFile -Tail 15 | ForEach-Object { Write-Host "    $_" }
  } else {
    Write-Host '  To see the error, stop the task and start CYPHER-Risk by hand in this folder:'
    Write-Host "      Stop-ScheduledTask -TaskName $TaskName; node --env-file-if-exists=cypher-risk.env server.js"
  }
  exit 1
}
Write-Host ''
