param(
  [string]$ApiBaseUrl = $env:API_BASE_URL,
  [string]$ApkPath = $env:APK_PATH,
  [string]$Version = $env:RELEASE_VERSION,
  [string]$Title = $env:RELEASE_TITLE,
  [string]$Changelog = $env:RELEASE_CHANGELOG,
  [string]$ChannelId = $env:RELEASE_CHANNEL_ID,
  [switch]$Force,
  [switch]$Publish,
  [string]$AccessToken = $env:ADMIN_ACCESS_TOKEN,
  [string]$AdminEmail = $env:SMOKE_ADMIN_EMAIL,
  [string]$AdminPassword = $env:SMOKE_ADMIN_PASSWORD
)

$ErrorActionPreference = 'Stop'

if (-not $ApiBaseUrl) { $ApiBaseUrl = 'http://localhost:4000/api/v1' }
$ApiBaseUrl = $ApiBaseUrl.TrimEnd('/')

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot '..')
$appJsonPath = Join-Path $repoRoot 'apps/mobile/app.json'
$appJson = Get-Content -Encoding UTF8 -Raw -Path $appJsonPath | ConvertFrom-Json

if (-not $Version) { $Version = [string]$appJson.expo.version }
if (-not $Title) { $Title = "ComfyRemote Android $Version" }
if (-not $Changelog) { $Changelog = 'Please fill in the release changelog before publishing.' }
if (-not $ApkPath) {
  $ApkPath = Join-Path $repoRoot 'ComfyRemote-release.apk'
}

$apk = Resolve-Path -Path $ApkPath -ErrorAction Stop
$file = Get-Item -LiteralPath $apk
if ($file.Extension.ToLowerInvariant() -ne '.apk') {
  throw "Artifact must be an APK file: $($file.FullName)"
}

function ConvertTo-Hashtable {
  param([object]$Object)
  $out = @{}
  if ($null -eq $Object) { return $out }
  foreach ($prop in $Object.PSObject.Properties) {
    $out[$prop.Name] = [string]$prop.Value
  }
  return $out
}

function Invoke-Api {
  param(
    [Parameter(Mandatory = $true)][string]$Method,
    [Parameter(Mandatory = $true)][string]$Path,
    [object]$Body,
    [switch]$Anonymous
  )

  $headers = @{ 'Content-Type' = 'application/json' }
  if (-not $Anonymous -and $AccessToken) {
    $headers.Authorization = "Bearer $AccessToken"
  }

  $params = @{
    Method = $Method
    Uri = "$ApiBaseUrl$Path"
    Headers = $headers
    TimeoutSec = 60
  }
  if ($null -ne $Body) {
    $params.Body = ($Body | ConvertTo-Json -Depth 20)
  }

  try {
    $res = Invoke-RestMethod @params
  } catch {
    $status = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 0 }
    throw "API $Method $Path failed. Status=$status Message=$($_.Exception.Message)"
  }

  if ($res.PSObject.Properties.Name -contains 'success') {
    if (-not $res.success) {
      throw "API $Method $Path failed. Code=$($res.error.code) Message=$($res.error.message)"
    }
    return $res.data
  }
  return $res
}

if (-not $AccessToken) {
  if (-not $AdminEmail -or -not $AdminPassword) {
    throw 'Set ADMIN_ACCESS_TOKEN, or set SMOKE_ADMIN_EMAIL and SMOKE_ADMIN_PASSWORD.'
  }
  $session = Invoke-Api -Method POST -Path '/auth/login' -Anonymous -Body @{
    email = $AdminEmail
    password = $AdminPassword
  }
  $AccessToken = [string]$session.session.accessToken
}

Write-Host "Creating Android release $Version..."
$releaseBody = @{
  version = $Version
  platform = 'ANDROID'
  title = $Title
  changelog = $Changelog
  isForced = [bool]$Force
}
if ($ChannelId) { $releaseBody.channelId = $ChannelId }

$release = Invoke-Api -Method POST -Path '/releases' -Body $releaseBody

Write-Host "Requesting artifact upload ticket..."
$ticket = Invoke-Api -Method POST -Path "/releases/$($release.id)/artifacts/presign" -Body @{
  filename = $file.Name
  mimeType = 'application/vnd.android.package-archive'
  sizeBytes = [int64]$file.Length
}

Write-Host "Uploading APK artifact..."
$putHeaders = ConvertTo-Hashtable $ticket.headers
$curl = Get-Command curl.exe -ErrorAction SilentlyContinue
if ($curl) {
  $contentType = if ($putHeaders.ContainsKey('Content-Type')) {
    $putHeaders['Content-Type']
  } else {
    'application/vnd.android.package-archive'
  }
  & curl.exe -f -L -X PUT -H "Content-Type: $contentType" --upload-file "$($file.FullName)" "$($ticket.uploadUrl)"
  if ($LASTEXITCODE -ne 0) {
    throw "curl upload failed with exit code $LASTEXITCODE"
  }
} else {
  Invoke-WebRequest `
    -Uri $ticket.uploadUrl `
    -Method Put `
    -InFile $file.FullName `
    -Headers $putHeaders `
    -ContentType 'application/vnd.android.package-archive' `
    -TimeoutSec 600 | Out-Null
}

$checksum = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()

Write-Host "Confirming artifact..."
$artifact = Invoke-Api -Method POST -Path "/releases/$($release.id)/artifacts/confirm" -Body @{
  filename = $file.Name
  storageKey = $ticket.storageKey
  mimeType = 'application/vnd.android.package-archive'
  sizeBytes = [int64]$file.Length
  checksum = $checksum
}

if ($Publish) {
  Write-Host "Publishing release..."
  $release = Invoke-Api -Method POST -Path "/releases/$($release.id)/publish"
}

Write-Host "Release ready."
Write-Host "ReleaseId: $($release.id)"
Write-Host "Version: $($release.version)"
Write-Host "Status: $($release.status)"
Write-Host "ArtifactId: $($artifact.id)"
Write-Host "Checksum: $checksum"
