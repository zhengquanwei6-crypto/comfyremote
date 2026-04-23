param(
  [string]$Target,
  [int]$Port = 22,
  [string]$RemoteDir = '/opt/comfyremote',
  [string]$ApkPath,
  [switch]$SkipTypecheck,
  [switch]$AllowPasswordPrompt
)

$ErrorActionPreference = 'Stop'
$repoRoot = Resolve-Path (Join-Path $PSScriptRoot '..')
Set-Location $repoRoot

function Step($Message) {
  Write-Host ""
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

function Require-Command($Name) {
  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
    throw "Required command not found: $Name"
  }
}

Step 'checking local toolchain'
Require-Command node
Require-Command pnpm
Require-Command git
if ($Target) { Require-Command ssh }
Write-Host "node: $((node --version).Trim())"
Write-Host "pnpm: $((pnpm --version).Trim())"

Step 'checking version alignment'
$rootPackage = Get-Content -Encoding UTF8 -Raw -Path 'package.json' | ConvertFrom-Json
$mobileApp = Get-Content -Encoding UTF8 -Raw -Path 'apps/mobile/app.json' | ConvertFrom-Json
if ([string]$rootPackage.version -ne [string]$mobileApp.expo.version) {
  throw "Root package version ($($rootPackage.version)) does not match mobile app version ($($mobileApp.expo.version))."
}
Write-Host "version: $($rootPackage.version)"
Write-Host "android versionCode: $($mobileApp.expo.android.versionCode)"

Step 'checking tracked sensitive/build artifacts'
$tracked = git ls-files
$blocked = $tracked | Where-Object {
  $_ -match '(^|/)(token|assetid|login|ticket|complete|put-response)\.json$' -or
  $_ -match '(^|/)token\.txt$' -or
  $_ -match '\.(apk|aab|zip|tar|tar\.gz|conf)$' -or
  ($_ -match '(^|/)\.env(\.|$)' -and $_ -notmatch '(^|/)\.env(\.[^/]+)?\.example$') -or
  $_ -match '(clash|mihomo|wireguard|vpn)'
}
if ($blocked) {
  $blocked | ForEach-Object { Write-Host "blocked tracked file: $_" -ForegroundColor Yellow }
  throw 'Remove sensitive/build artifacts from Git tracking before deployment.'
}
Write-Host 'tracked artifact check passed'

if ($ApkPath) {
  Step 'checking APK artifact'
  $apk = Get-Item -LiteralPath (Resolve-Path $ApkPath)
  if ($apk.Extension.ToLowerInvariant() -ne '.apk') {
    throw "APK path is not an .apk file: $($apk.FullName)"
  }
  Write-Host "apk: $($apk.FullName)"
  Write-Host "size: $([math]::Round($apk.Length / 1MB, 2)) MB"
  Write-Host "sha256: $((Get-FileHash -LiteralPath $apk.FullName -Algorithm SHA256).Hash.ToLowerInvariant())"
}

if (-not $SkipTypecheck) {
  Step 'running local typecheck gates'
  Invoke-NativeCommand -FilePath 'pnpm' -Arguments @('exec', 'tsc', '-p', 'packages/shared/tsconfig.json', '--noEmit', '--incremental', 'false')
  Invoke-NativeCommand -FilePath 'pnpm' -Arguments @('exec', 'tsc', '-p', 'packages/shared/tsconfig.json', '--incremental', 'false')
  Invoke-NativeCommand -FilePath 'pnpm' -Arguments @('exec', 'tsc', '-p', 'apps/api/tsconfig.json', '--noEmit', '--incremental', 'false')
  Invoke-NativeCommand -FilePath 'pnpm' -Arguments @('exec', 'tsc', '-p', 'apps/mobile/tsconfig.json', '--noEmit', '--incremental', 'false')
  Invoke-NativeCommand -FilePath 'pnpm' -Arguments @('--filter', '@comfyremote/web', 'exec', 'tsc', '--noEmit', '--incremental', 'false')
}

if ($Target) {
  Step "checking remote host $Target"
  $batchMode = if ($AllowPasswordPrompt) { 'no' } else { 'yes' }
  $remoteCheck = @"
set -e
test -d '$RemoteDir'
cd '$RemoteDir'
docker --version >/dev/null
docker compose version >/dev/null
test -f deploy/docker-compose.prod.yml
test -f deploy/.env.prod
docker compose -f deploy/docker-compose.prod.yml config -q
curl -fsS http://localhost:4000/api/v1/health >/dev/null || true
echo REMOTE_PREFLIGHT_OK
"@
  Invoke-NativeCommand -FilePath 'ssh' -Arguments @('-o', "BatchMode=$batchMode", '-p', "$Port", $Target, $remoteCheck) -FailureMessage "Remote preflight failed for $Target."
}

Step 'preflight complete'
