param(
  [string]$ApiBaseUrl = $env:API_BASE_URL,
  [string]$UserEmail = $env:SMOKE_USER_EMAIL,
  [string]$UserPassword = $env:SMOKE_USER_PASSWORD,
  [string]$AdminEmail = $env:SMOKE_ADMIN_EMAIL,
  [string]$AdminPassword = $env:SMOKE_ADMIN_PASSWORD
)

$ErrorActionPreference = 'Stop'

if (-not $ApiBaseUrl) { $ApiBaseUrl = 'http://localhost:4000/api/v1' }
if (-not $UserEmail) { $UserEmail = 'smoke-user@example.com' }
if (-not $UserPassword) { $UserPassword = 'smokeuser123' }
if (-not $AdminEmail) { throw 'Set SMOKE_ADMIN_EMAIL before running admin permission smoke tests.' }
if (-not $AdminPassword) { throw 'Set SMOKE_ADMIN_PASSWORD before running admin permission smoke tests.' }

$ApiBaseUrl = $ApiBaseUrl.TrimEnd('/')

function Invoke-Json {
  param(
    [Parameter(Mandatory = $true)][string]$Method,
    [Parameter(Mandatory = $true)][string]$Path,
    [object]$Body,
    [string]$Token
  )

  $headers = @{ 'Content-Type' = 'application/json' }
  if ($Token) { $headers.Authorization = "Bearer $Token" }

  $params = @{
    Method = $Method
    Uri = "$ApiBaseUrl$Path"
    Headers = $headers
    TimeoutSec = 20
  }
  if ($null -ne $Body) {
    $params.Body = ($Body | ConvertTo-Json -Depth 20)
  }

  try {
    $response = Invoke-RestMethod @params
    return @{ Status = 200; Body = $response }
  } catch {
    $status = 0
    if ($_.Exception.Response) {
      $status = [int]$_.Exception.Response.StatusCode
    }
    return @{ Status = $status; Error = $_.Exception.Message }
  }
}

function Login {
  param(
    [Parameter(Mandatory = $true)][string]$Email,
    [Parameter(Mandatory = $true)][string]$Password
  )

  $result = Invoke-Json -Method POST -Path '/auth/login' -Body @{
    email = $Email
    password = $Password
  }

  if ($result.Status -ne 200 -or -not $result.Body.success) {
    throw "Login failed for $Email. Status=$($result.Status) Error=$($result.Error)"
  }

  return $result.Body.data.session.accessToken
}

function Login-OrRegisterUser {
  param(
    [Parameter(Mandatory = $true)][string]$Email,
    [Parameter(Mandatory = $true)][string]$Password
  )

  try {
    return Login -Email $Email -Password $Password
  } catch {
    Write-Host "[INFO] Smoke user login failed; trying registration."
    $result = Invoke-Json -Method POST -Path '/auth/register' -Body @{
      email = $Email
      password = $Password
      displayName = 'Smoke User'
    }
    if ((200, 201) -notcontains $result.Status -or -not $result.Body.success) {
      throw "Smoke user registration failed for $Email. Status=$($result.Status) Error=$($result.Error)"
    }
    return $result.Body.data.session.accessToken
  }
}

function Assert-Status {
  param(
    [Parameter(Mandatory = $true)][string]$Label,
    [Parameter(Mandatory = $true)][int]$Actual,
    [Parameter(Mandatory = $true)][int[]]$Expected
  )

  if ($Expected -notcontains $Actual) {
    throw "$Label expected [$($Expected -join ', ')] but got $Actual"
  }
  Write-Host "[PASS] $Label -> $Actual"
}

Write-Host "ComfyRemote admin permission smoke test"
Write-Host "API: $ApiBaseUrl"

$health = Invoke-Json -Method GET -Path '/health'
Assert-Status -Label 'GET /health' -Actual $health.Status -Expected @(200)

$userToken = Login-OrRegisterUser -Email $UserEmail -Password $UserPassword
$adminToken = Login -Email $AdminEmail -Password $AdminPassword

$adminPaths = @(
  @{ Method = 'GET'; Path = '/admin/users'; Label = 'GET /admin/users' },
  @{ Method = 'GET'; Path = '/admin/jobs'; Label = 'GET /admin/jobs' },
  @{ Method = 'GET'; Path = '/admin/audit-logs'; Label = 'GET /admin/audit-logs' },
  @{ Method = 'GET'; Path = '/admin/stats'; Label = 'GET /admin/stats' },
  @{ Method = 'GET'; Path = '/releases'; Label = 'GET /releases' },
  @{ Method = 'GET'; Path = '/releases/channels'; Label = 'GET /releases/channels' }
)

foreach ($entry in $adminPaths) {
  $userResult = Invoke-Json -Method $entry.Method -Path $entry.Path -Token $userToken
  Assert-Status -Label "USER $($entry.Label)" -Actual $userResult.Status -Expected @(403)
}

foreach ($entry in $adminPaths) {
  $adminResult = Invoke-Json -Method $entry.Method -Path $entry.Path -Token $adminToken
  Assert-Status -Label "ADMIN $($entry.Label)" -Actual $adminResult.Status -Expected @(200)
}

Write-Host "[PASS] Admin permission smoke test completed."
