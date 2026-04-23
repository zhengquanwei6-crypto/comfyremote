param(
  [Parameter(Mandatory = $true)]
  [string]$Target,
  [int]$Port = 22,
  [string]$RemoteDir = '/opt/comfyremote',
  [string]$ApkPath,
  [switch]$SkipReleaseVerify,
  [switch]$SkipTypecheck,
  [switch]$SkipRemoteBackup,
  [switch]$AllowPasswordPrompt
)

$ErrorActionPreference = 'Stop'
$repoRoot = Resolve-Path (Join-Path $PSScriptRoot '../..')
Set-Location $repoRoot

function Step($Message) {
  Write-Host ''
  Write-Host ">>> $Message" -ForegroundColor Green
}

function Invoke-NativeCommand {
  param(
    [Parameter(Mandatory = $true)][string]$FilePath,
    [string[]]$Arguments = @(),
    [string]$FailureMessage
  )

  & $FilePath @Arguments
  if ($LASTEXITCODE -ne 0) {
    if (-not $FailureMessage) {
      $FailureMessage = "$FilePath failed with exit code $LASTEXITCODE."
    }
    throw $FailureMessage
  }
}

function Invoke-PowerShellScript {
  param(
    [Parameter(Mandatory = $true)][string]$ScriptPath,
    [string[]]$Arguments = @()
  )

  $scriptArgs = @('-ExecutionPolicy', 'Bypass', '-File', $ScriptPath) + $Arguments
  Invoke-NativeCommand -FilePath 'powershell' -Arguments $scriptArgs -FailureMessage "PowerShell script failed: $ScriptPath"
}

function New-SshOptionArray {
  $batchMode = if ($AllowPasswordPrompt) { 'no' } else { 'yes' }
  return @('-o', "BatchMode=$batchMode", '-p', "$Port")
}

if (-not $SkipReleaseVerify) {
  Step 'running unified local release verification'
  Invoke-PowerShellScript -ScriptPath (Join-Path $repoRoot 'scripts/verify-release.ps1')
}

Step 'running VPS preflight'
$preflightArgs = @(
  '-Target', $Target,
  '-Port', "$Port",
  '-RemoteDir', $RemoteDir
)
if ($ApkPath) { $preflightArgs += @('-ApkPath', $ApkPath) }
if ($SkipTypecheck -or -not $SkipReleaseVerify) { $preflightArgs += '-SkipTypecheck' }
if ($AllowPasswordPrompt) { $preflightArgs += '-AllowPasswordPrompt' }
Invoke-PowerShellScript -ScriptPath (Join-Path $repoRoot 'scripts/vps-preflight.ps1') -Arguments $preflightArgs

if (-not (Get-Command bash -ErrorAction SilentlyContinue)) {
  throw 'bash is required because the deploy sync step uses the POSIX rsync wrapper.'
}

Step 'syncing repository to VPS'
$env:REMOTE_DIR = $RemoteDir
Invoke-NativeCommand -FilePath 'bash' -Arguments @('deploy/scripts/rsync-to-vps.sh', $Target, "$Port") -FailureMessage 'Repository sync to VPS failed.'

$sshOptions = New-SshOptionArray

if (-not $SkipRemoteBackup) {
  Step 'creating remote backup manifest'
  Invoke-NativeCommand -FilePath 'ssh' -Arguments ($sshOptions + @($Target, "cd '$RemoteDir' && bash deploy/scripts/backup-stack.sh")) -FailureMessage 'Remote backup step failed.'
}

Step 'running remote deploy'
Invoke-NativeCommand -FilePath 'ssh' -Arguments ($sshOptions + @($Target, "cd '$RemoteDir' && bash deploy/scripts/deploy.sh")) -FailureMessage 'Remote deploy step failed.'

Write-Host ''
Write-Host 'Deployment command completed. Verify /api/v1/health, release page, and mobile update check before notifying testers.' -ForegroundColor Green
