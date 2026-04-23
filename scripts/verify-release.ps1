param(
  [string]$ApiBaseUrl = $env:API_BASE_URL,
  [switch]$SkipSharedBuild,
  [switch]$SkipWebBuild,
  [switch]$SkipAdminSmoke,
  [string]$AdminEmail = $env:SMOKE_ADMIN_EMAIL,
  [string]$AdminPassword = $env:SMOKE_ADMIN_PASSWORD,
  [string]$UserEmail = $env:SMOKE_USER_EMAIL,
  [string]$UserPassword = $env:SMOKE_USER_PASSWORD
)

$ErrorActionPreference = 'Stop'
$repoRoot = Resolve-Path (Join-Path $PSScriptRoot '..')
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

function Resolve-TscCommand {
  $local = Join-Path $repoRoot 'node_modules\.bin\tsc.CMD'
  if (Test-Path $local) { return $local }
  return $null
}

function Invoke-Typecheck {
  param(
    [Parameter(Mandatory = $true)][string]$Project
  )

  $tsc = Resolve-TscCommand
  if (-not $tsc) {
    Invoke-NativeCommand -FilePath 'pnpm' -Arguments @('exec', 'tsc', '-p', $Project, '--noEmit', '--incremental', 'false') -FailureMessage "Typecheck failed for $Project."
    return
  }

  Invoke-NativeCommand -FilePath $tsc -Arguments @('-p', $Project, '--noEmit', '--incremental', 'false') -FailureMessage "Typecheck failed for $Project."
}

if (-not $ApiBaseUrl) { $ApiBaseUrl = 'http://localhost:4000/api/v1' }
$ApiBaseUrl = $ApiBaseUrl.TrimEnd('/')

Step 'checking repository hygiene'
Invoke-NativeCommand -FilePath 'git' -Arguments @('diff', '--check') -FailureMessage 'Repository hygiene check failed.'

Step 'running typecheck gates'
Invoke-Typecheck -Project 'packages/shared/tsconfig.json'

if (-not $SkipSharedBuild) {
  Step 'building shared package'
  Invoke-NativeCommand -FilePath 'pnpm' -Arguments @('exec', 'tsc', '-p', 'packages/shared/tsconfig.json', '--incremental', 'false') -FailureMessage 'Shared package build failed.'
}

Step 'running application typecheck gates'
Invoke-Typecheck -Project 'apps/api/tsconfig.json'
Invoke-Typecheck -Project 'apps/mobile/tsconfig.json'
Invoke-Typecheck -Project 'apps/web/tsconfig.json'

Step 'validating Prisma schema'
Invoke-NativeCommand -FilePath 'pnpm' -Arguments @('exec', 'prisma', 'validate', '--schema=apps/api/prisma/schema.prisma') -FailureMessage 'Prisma schema validation failed.'

if (-not $SkipWebBuild) {
  Step 'building web production bundle'
  Invoke-NativeCommand -FilePath 'pnpm' -Arguments @('--filter', '@comfyremote/web', 'exec', 'next', 'build') -FailureMessage 'Web production build failed.'
}

if (-not $SkipAdminSmoke) {
  if ($AdminEmail -and $AdminPassword) {
    Step 'running admin permission smoke test'
    $env:API_BASE_URL = $ApiBaseUrl
    if ($UserEmail) { $env:SMOKE_USER_EMAIL = $UserEmail }
    if ($UserPassword) { $env:SMOKE_USER_PASSWORD = $UserPassword }
    $env:SMOKE_ADMIN_EMAIL = $AdminEmail
    $env:SMOKE_ADMIN_PASSWORD = $AdminPassword
    & (Join-Path $repoRoot 'scripts/smoke-admin-permissions.ps1')
    if (-not $?) {
      throw 'Admin permission smoke test failed.'
    }
  } else {
    Write-Host '[INFO] Skipping admin permission smoke test because SMOKE_ADMIN_EMAIL / SMOKE_ADMIN_PASSWORD are not set.' -ForegroundColor Yellow
  }
}

Step 'release verification complete'
