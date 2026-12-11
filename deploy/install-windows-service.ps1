# Runs G-Risk in the background on a Windows server: starts at boot, restarts if it stops.
# Run in an elevated PowerShell (Run as administrator) from the G-Risk folder:
#   powershell -ExecutionPolicy Bypass -File .\deploy\install-windows-service.ps1
# Remove it later with:  Unregister-ScheduledTask -TaskName G-Risk -Confirm:$false
param(
  [string]$TaskName = 'G-Risk',
  [string]$Account = 'NT AUTHORITY\NETWORK SERVICE'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { throw 'Node.js 22.13 or newer is required. Install the LTS version from https://nodejs.org first.' }

$version = (& $node -p 'process.versions.node')
Write-Host "Node.js $version found at $node"
if (-not (Test-Path "$root\g-risk.env")) {
  Copy-Item "$root\g-risk.env.example" "$root\g-risk.env"
  Write-Host 'Created g-risk.env from the example. Edit it (GRISK_HOST, GRISK_PUBLIC_URL, certificates) and re-run this script.'
}

# The service account needs to write the data folder.
$data = Join-Path $root 'data'
New-Item -ItemType Directory -Force $data | Out-Null
icacls $data /grant "${Account}:(OI)(CI)M" | Out-Null

$action = New-ScheduledTaskAction -Execute $node -Argument '--env-file-if-exists=g-risk.env server.js' -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
$principal = New-ScheduledTaskPrincipal -UserId $Account -LogonType ServiceAccount -RunLevel Limited
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName
Write-Host "G-Risk is installed as the scheduled task '$TaskName' and is starting."
Write-Host 'If people on other computers must reach it, allow the port in Windows Defender Firewall, for example:'
Write-Host '  New-NetFirewallRule -DisplayName "G-Risk" -Direction Inbound -Protocol TCP -LocalPort 4380 -Action Allow -Profile Domain'
