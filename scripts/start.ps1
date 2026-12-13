<#
.SYNOPSIS
  Starts TravelSphere: the API (backend) and the website (frontend) together, in one window.

.DESCRIPTION
  Easiest: double-click "Start TravelSphere.bat" in the project folder.
  The first time, it installs the packages, creates backend\.env (asking for your PostgreSQL password) and sets up
  the database with the starter data. Every time, it applies new database updates, starts both parts and opens the
  browser. Close the window to stop TravelSphere (or double-click "Stop TravelSphere.bat").

.PARAMETER ApiPort
  Port of the API. Default: PORT in backend\.env, otherwise 3000.
.PARAMETER WebPort
  Port of the website. Default: 5173.
.PARAMETER NoBrowser
  Do not open the browser.
.PARAMETER CheckOnly
  Run the checks and the preparation (packages, settings, database) without starting TravelSphere.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\start.ps1 -WebPort 5174
#>
param(
  [int]$ApiPort = 0,
  [int]$WebPort = 5173,
  [switch]$NoBrowser,
  [switch]$CheckOnly
)

$ErrorActionPreference = 'Continue'
. (Join-Path $PSScriptRoot 'common.ps1')
Set-Location $Root
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
try { $Host.UI.RawUI.WindowTitle = 'TravelSphere' } catch { }
if (-not $ApiPort) { $ApiPort = Get-ApiPort }
$web = "http://localhost:$WebPort"
# Questions are asked only in a console window (not when the input is redirected, e.g. in automation).
$interactive = [Environment]::UserInteractive -and -not [Console]::IsInputRedirected

function Write-Step([string]$Text) { Write-Host ''; Write-Host "> $Text" -ForegroundColor Cyan }
function Write-Ok([string]$Text) { Write-Host "  OK  $Text" -ForegroundColor Green }
function Write-Note([string]$Text) { Write-Host "  $Text" -ForegroundColor Yellow }
function Stop-WithError([string]$Text, [string[]]$Details = @()) {
  Write-Host ''
  Write-Host "  !! $Text" -ForegroundColor Red
  foreach ($d in $Details) { Write-Host "     $d" -ForegroundColor Yellow }
  Write-Host ''
  exit 1
}

# Runs a command through cmd so that its messages (also the error output) come back as text.
function Invoke-Captured([string]$Command) {
  $output = cmd /c "$Command 2>&1"
  return @{ Code = $LASTEXITCODE; Lines = @($output | ForEach-Object { "$_" }) }
}

# Asks for the PostgreSQL password (hidden while typing) and saves it in backend\.env.
function Request-DbPassword {
  $user = Get-EnvSetting 'DB_USER' 'postgres'
  Write-Host "  Type the password of the PostgreSQL user `"$user`" - the one you use in pgAdmin 4."
  Write-Host '  (Nothing appears while you type. Press Enter when done.)'
  $secure = Read-Host '  PostgreSQL password' -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
  if (-not (Set-EnvSecret 'DB_PASSWORD' $plain)) {
    Stop-WithError 'This password cannot be saved automatically.' @('Open backend\.env in a text editor and type it after DB_PASSWORD=')
  }
  Write-Ok 'Password saved in backend\.env'
}

# Starts the local PostgreSQL Windows service after asking (Windows asks for permission). $true when it runs.
function Start-PostgresService {
  $service = @(Get-Service -Name 'postgresql*' -ErrorAction SilentlyContinue | Where-Object { $_.Status -ne 'Running' }) | Select-Object -First 1
  if (-not $service) { return $false }
  Write-Note "The PostgreSQL service ($($service.Name)) is not running."
  if ((Read-Host '  Start it now? Windows will ask for permission. [Y/n]') -match '^\s*n') { return $false }
  try {
    Start-Process powershell.exe -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList "-NoProfile -Command Start-Service -Name '$($service.Name)'"
  } catch {
    return $false
  }
  return (Get-Service -Name $service.Name).Status -eq 'Running'
}

Write-Host ''
Write-Host '  TravelSphere - Philippine Tourism GIS' -ForegroundColor Green
Write-Host "  $Root" -ForegroundColor DarkGray

# 1. Node.js -------------------------------------------------------------------------------------------------
Write-Step 'Checking Node.js'
if (-not (Get-Command node -ErrorAction SilentlyContinue) -or -not (Get-Command npm -ErrorAction SilentlyContinue)) {
  Stop-WithError 'Node.js is not installed.' @('Install the LTS version from https://nodejs.org (it includes npm), then run this again.')
}
$nodeVersion = [version]((& node -p 'process.versions.node') | Select-Object -First 1).Trim()
if ($nodeVersion -lt [version]'22.22.0') {
  Stop-WithError "Node.js $nodeVersion is too old." @('TravelSphere needs Node.js 22.22 or newer: https://nodejs.org')
}
Write-Ok "Node.js $nodeVersion"

# 2. Already running? ----------------------------------------------------------------------------------------
$apiUp = Test-PortOpen $ApiPort
$webUp = Test-PortOpen $WebPort
if ($apiUp -or $webUp) {
  $apiOurs = $apiUp -and (Test-TravelSphereApi $ApiPort)
  $webOurs = $webUp -and (Test-TravelSphereWeb $WebPort)
  if ($apiOurs -and $webOurs) {
    Write-Host ''
    Write-Host "  TravelSphere is already running: $web" -ForegroundColor Green
    if (-not $NoBrowser -and -not $CheckOnly) { Start-Process $web }
    exit 0
  }
  if ($apiUp -and -not $apiOurs) {
    Stop-WithError "Port $ApiPort (API) is used by another program." @('Close that program, or use another port:  Start TravelSphere.bat -ApiPort 3001')
  }
  if ($webUp -and -not $webOurs) {
    Stop-WithError "Port $WebPort (website) is used by another program." @('Close that program, or use another port:  Start TravelSphere.bat -WebPort 5174')
  }
  # Only half of an earlier run is left, e.g. the website after the API was closed.
  if ($CheckOnly) { Stop-WithError 'Part of an earlier TravelSphere run is still running.' @('Run "Stop TravelSphere.bat", then start again.') }
  Write-Note 'Part of an earlier TravelSphere run is still running - stopping it first.'
  $leftover = Stop-TravelSphere $ApiPort $WebPort
  if ($leftover.StillBusy.Count -gt 0) { Stop-WithError 'The earlier run could not be stopped.' @('Close its window, or run "Stop TravelSphere.bat".') }
}

# 3. Packages ------------------------------------------------------------------------------------------------
Write-Step 'Checking packages'
$lock = Join-Path $Root 'package-lock.json'
$installed = Join-Path $Root 'node_modules\.package-lock.json'
$needInstall = -not (Test-Path $installed)
if (-not $needInstall -and (Test-Path $lock)) { $needInstall = (Get-Item $lock).LastWriteTime -gt (Get-Item $installed).LastWriteTime }
if ($needInstall) {
  Write-Host '  Installing packages (first run, or the project was updated). This can take a few minutes...'
  & npm install --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { Stop-WithError 'Installing the packages failed (see the messages above).' @('Check your internet connection, then run this again.') }
  # Mark the install as current (npm may write package-lock.json after its own copy).
  if (Test-Path $installed) { (Get-Item $installed).LastWriteTime = Get-Date }
}
Write-Ok 'Packages installed'

# 4. Settings ------------------------------------------------------------------------------------------------
Write-Step 'Checking settings (backend\.env)'
if (-not (Test-Path $EnvFile)) {
  Copy-Item (Join-Path $Root 'backend\.env.example') $EnvFile
  Write-Note 'Created backend\.env - your local settings (it stays on this computer and is never committed).'
  if ($interactive) { Request-DbPassword }
}
Write-Ok 'backend\.env'

# 5. Database ------------------------------------------------------------------------------------------------
Write-Step 'Checking the database (PostgreSQL)'
$firstTime = $false
$pending = 0
$passwordTries = 0
$serviceTried = $false
while ($true) {
  $status = Invoke-Captured 'npm run db:status'
  if ($status.Code -eq 0) {
    $migrations = @($status.Lines | Where-Object { $_ -match '^\s+\S+\s+\d{3}_[\w-]+' })
    $pending = @($migrations | Where-Object { $_ -match '\spending\s*$' }).Count
    $firstTime = $migrations.Count -gt 0 -and $pending -eq $migrations.Count
    break
  }
  $text = $status.Lines -join "`n"
  if ($text -match 'does not exist yet') { $firstTime = $true; break }
  if ($interactive -and $passwordTries -lt 3 -and $text -match 'rejected the password|requires a password') {
    $passwordTries++
    Write-Note 'PostgreSQL did not accept the password in backend\.env.'
    Request-DbPassword
    continue
  }
  if ($interactive -and -not $serviceTried -and $text -match 'Cannot reach PostgreSQL at (localhost|127\.0\.0\.1|::1):') {
    $serviceTried = $true
    if (Start-PostgresService) { continue }
  }
  $mark = [string][char]0x2716
  $problem = @($status.Lines | Where-Object { $_.Contains($mark) } | ForEach-Object { $_.Replace($mark, '').Trim() })
  if ($problem.Count -eq 0) { $problem = @($status.Lines | Where-Object { $_ -match '\S' -and $_ -notmatch '^\s*(npm |>)' } | Select-Object -Last 3) }
  Stop-WithError 'TravelSphere cannot use the database.' ($problem + @('', 'Step-by-step help: README.md, section "Getting started"'))
}
if ($firstTime) {
  Write-Note 'Setting up the TravelSphere database for the first time...'
  & npm run db:setup
  if ($LASTEXITCODE -ne 0) { Stop-WithError 'The database setup failed (see the messages above).' @('Step-by-step help: README.md, section "Getting started"') }
  Write-Host ''
  Write-Note 'IMPORTANT: copy the administrator email and password shown above. The password is shown only once.'
  if ($interactive -and -not $CheckOnly) { $null = Read-Host '  Press Enter to start TravelSphere' }
} elseif ($pending -gt 0) {
  Write-Host "  Applying $pending database update(s)..."
  & npm run db:migrate
  if ($LASTEXITCODE -ne 0) { Stop-WithError 'The database update failed (see the messages above).' }
}
Write-Ok 'Database ready'

if ($CheckOnly) {
  Write-Host ''
  Write-Host '  Everything is ready. Start TravelSphere with "Start TravelSphere.bat".' -ForegroundColor Green
  exit 0
}

# 6. Start ---------------------------------------------------------------------------------------------------
Write-Host ''
Write-Host '  Starting TravelSphere...' -ForegroundColor Green
Write-Host "    Public site   $web"
Write-Host "    Admin Panel   $web/admin"
Write-Host "    API           http://localhost:$ApiPort"
Write-Host '  Keep this window open while you use TravelSphere. Close it to stop TravelSphere.' -ForegroundColor DarkGray
Write-Host ''

if (-not $NoBrowser) {
  # Opens the browser once the API and the website both answer. Both are asked directly (not through the
  # website's proxy), so the window shows no connection errors while the API is still starting.
  $null = Start-Job -ArgumentList "http://localhost:$ApiPort/api/health", $web -ScriptBlock {
    param($apiHealth, $site)
    $deadline = (Get-Date).AddMinutes(3)
    foreach ($url in @($apiHealth, $site)) {
      while ($true) {
        try { $null = Invoke-WebRequest -UseBasicParsing $url -TimeoutSec 3; break } catch { }
        if ((Get-Date) -gt $deadline) { return }
        Start-Sleep -Milliseconds 700
      }
    }
    Start-Process $site
  }
}

$env:PORT = "$ApiPort"
$env:API_PROXY_TARGET = "http://localhost:$ApiPort"
& (Join-Path $Root 'node_modules\.bin\concurrently.cmd') --names 'api,web' --prefix-colors 'green,cyan' --kill-others-on-fail 'npm run dev -w backend' "npm run dev -w frontend -- --port $WebPort --strictPort"
$code = $LASTEXITCODE
Get-Job | Remove-Job -Force
Write-Host ''
if ($code -ne 0) {
  Write-Note 'TravelSphere has stopped (see the messages above).'
  exit 1
}
Write-Host '  TravelSphere has stopped.' -ForegroundColor Yellow
exit 0
