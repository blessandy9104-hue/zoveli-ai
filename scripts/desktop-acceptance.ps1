<#
.SYNOPSIS
  Acceptance test for the packaged Zoveli desktop installer.

.DESCRIPTION
  Installs the NSIS package silently, starts the installed app in headless
  smoke mode, verifies the bundled mathcore sidecar through /api/run, then
  uninstalls and proves the vault survives. Refuses to run when a Zoveli
  desktop install already exists, so it cannot overwrite a user install.

.PARAMETER Installer
  Path to zoveli-*-windows-*-desktop-setup.exe.

.PARAMETER Port
  Loopback port used by the smoke server. Default 3099.

.PARAMETER ExpectedVersion
  Expected app version. Defaults to the version in the installer filename.

.PARAMETER KeepInstalled
  Skip the uninstall step (for manual UI inspection).

.EXAMPLE
  powershell -NoProfile -File scripts/desktop-acceptance.ps1 -Installer .\release\desktop\zoveli-0.1.7-windows-x64-desktop-setup.exe
#>
param(
  [Parameter(Mandatory = $true)][string]$Installer,
  [string]$ExpectedVersion = '',
  [int]$Port = 3099,
  [switch]$KeepInstalled
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function Write-Step([string]$Message) {
  Write-Host "[step] $Message"
}

function Assert([bool]$Condition, [string]$Message) {
  if (-not $Condition) { throw $Message }
}

$installerPath = (Resolve-Path -LiteralPath $Installer).Path
if (-not $ExpectedVersion -and $installerPath -match 'zoveli-(\d+\.\d+\.\d+)-windows-') {
  $ExpectedVersion = $Matches[1]
}
Assert ($ExpectedVersion -match '^\d+\.\d+\.\d+$') 'could not determine the expected version; pass -ExpectedVersion'
$installDir = Join-Path $env:LOCALAPPDATA 'Programs\Zoveli'
$appExe = Join-Path $installDir 'Zoveli.exe'
$uninstaller = Join-Path $installDir 'Uninstall Zoveli.exe'
$stateDir = Join-Path $env:USERPROFILE '.zoveli'
$marker = Join-Path $stateDir 'desktop-acceptance-marker.txt'
$report = Join-Path $env:TEMP ("zoveli-desktop-acceptance-{0}.json" -f $PID)

Assert (-not (Test-Path -LiteralPath $installDir)) "refusing to overwrite existing install at $installDir"
Assert (Test-Path -LiteralPath $installerPath) "installer not found: $installerPath"

$stateExisted = Test-Path -LiteralPath $stateDir
if (-not $stateExisted) { New-Item -ItemType Directory -Path $stateDir -Force | Out-Null }
Set-Content -LiteralPath $marker -Value 'keep me' -Encoding ASCII
$serverProc = $null

try {
  Write-Step "install $installerPath"
  $install = Start-Process -FilePath $installerPath -ArgumentList '/S' -PassThru -Wait
  Assert ($install.ExitCode -eq 0) "installer exited with $($install.ExitCode)"
  Assert (Test-Path -LiteralPath $appExe) 'installed Zoveli.exe is missing'
  Assert (Test-Path -LiteralPath $uninstaller) 'uninstaller is missing'
  Assert (Test-Path -LiteralPath (Join-Path $installDir 'resources\mathcore\mathcore-mcp.exe')) 'bundled mathcore sidecar is missing'
  Assert (Test-Path -LiteralPath (Join-Path $installDir 'resources\trusted_kb')) 'bundled trusted_kb is missing'

  Write-Step 'headless app smoke'
  $env:ZOVELI_DESKTOP_SMOKE = '1'
  $env:ZOVELI_DESKTOP_PORT = [string]$Port
  $env:ZOVELI_DESKTOP_SMOKE_REPORT = $report
  $smoke = Start-Process -FilePath $appExe -PassThru -Wait
  Assert ($smoke.ExitCode -eq 0) "desktop smoke exited with $($smoke.ExitCode)"
  Assert (Test-Path -LiteralPath $report) 'desktop smoke did not write a report'
  $smokeReport = Get-Content -LiteralPath $report -Raw | ConvertFrom-Json
  Assert ([bool]$smokeReport.ok) "desktop smoke failed: $($smokeReport.detail)"
  Assert ([string]$smokeReport.version -eq $ExpectedVersion) "unexpected app version: $($smokeReport.version), expected $ExpectedVersion"
  Remove-Item Env:ZOVELI_DESKTOP_SMOKE, Env:ZOVELI_DESKTOP_SMOKE_REPORT -ErrorAction SilentlyContinue

  Write-Step 'bundled math verification'
  $server = Join-Path $installDir 'resources\app\bundle\server.cjs'
  $mathcore = Join-Path $installDir 'resources\mathcore\mathcore-mcp.exe'
  $env:ELECTRON_RUN_AS_NODE = '1'
  $env:PORT = [string]$Port
  $env:MATHCORE_MCP_COMMAND = $mathcore
  $env:MATHCORE_TRUSTED_KB = Join-Path $installDir 'resources\trusted_kb'
  $serverProc = Start-Process -FilePath $appExe -ArgumentList $server -PassThru
  $ready = $false
  for ($attempt = 1; $attempt -le 60; $attempt++) {
    try {
      $health = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 2
      if ($health.ok) { $ready = $true; break }
    } catch {
      Start-Sleep -Milliseconds 500
    }
  }
  Assert $ready 'installed server did not become healthy'
  $body = '{"tool":"mathcore_compute","args":{"expression":"17*23"}}'
  $run = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/run" -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 90
  if (-not [bool]$run.ok) {
    $detail = if ($run.PSObject.Properties.Name -contains 'error') { $run.error } else { 'unknown error' }
    throw "mathcore tool failed: $detail"
  }
  $result = $run.result | ConvertFrom-Json
  Assert ([bool]$result.all_verified) 'mathcore result was not verified'
  Assert ([string]$result.results[0].value -eq '391') "unexpected math result: $($result.results[0].value)"
  Stop-Process -Id $serverProc.Id -Force -ErrorAction SilentlyContinue
  Remove-Item Env:ELECTRON_RUN_AS_NODE, Env:PORT, Env:MATHCORE_MCP_COMMAND, Env:MATHCORE_TRUSTED_KB -ErrorAction SilentlyContinue

  if (-not $KeepInstalled) {
    Write-Step 'silent uninstall'
    $uninstall = Start-Process -FilePath $uninstaller -ArgumentList '/S' -PassThru -Wait
    Assert ($uninstall.ExitCode -eq 0) "uninstaller exited with $($uninstall.ExitCode)"
    for ($attempt = 1; $attempt -le 30 -and (Test-Path -LiteralPath $appExe); $attempt++) {
      Start-Sleep -Milliseconds 500
    }
    Assert (-not (Test-Path -LiteralPath $appExe)) 'uninstall left Zoveli.exe behind'
    Assert (Test-Path -LiteralPath $marker) 'uninstall deleted the vault marker'
  }

  Write-Step 'PASS'
  [pscustomobject]@{
    ok = $true
    installer = $installerPath
    version = [string]$smokeReport.version
    port = $Port
    math = '17*23=391 VERIFIED'
    vaultPreserved = (Test-Path -LiteralPath $marker)
    installed = (Test-Path -LiteralPath $appExe)
  } | ConvertTo-Json
} finally {
  if ($null -ne $serverProc) {
    Stop-Process -Id $serverProc.Id -Force -ErrorAction SilentlyContinue
  }
  if (-not $KeepInstalled -and (Test-Path -LiteralPath $uninstaller)) {
    Start-Process -FilePath $uninstaller -ArgumentList '/S' -Wait -ErrorAction SilentlyContinue
  }
  if (-not $stateExisted) {
    Remove-Item -LiteralPath $stateDir -Recurse -Force -ErrorAction SilentlyContinue
  } else {
    Remove-Item -LiteralPath $marker -Force -ErrorAction SilentlyContinue
  }
  Remove-Item -LiteralPath $report -Force -ErrorAction SilentlyContinue
  Remove-Item Env:ZOVELI_DESKTOP_SMOKE, Env:ZOVELI_DESKTOP_SMOKE_REPORT, Env:ELECTRON_RUN_AS_NODE, Env:PORT, Env:MATHCORE_MCP_COMMAND, Env:MATHCORE_TRUSTED_KB -ErrorAction SilentlyContinue
}
