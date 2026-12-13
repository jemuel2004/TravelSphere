<#
.SYNOPSIS
  Stops TravelSphere: the API (backend) and the website (frontend).

.DESCRIPTION
  Easiest: double-click "Stop TravelSphere.bat" (closing the "TravelSphere" window works too).
  Works no matter how TravelSphere was started (Start TravelSphere.bat or npm run dev). Only TravelSphere is
  stopped - other programs that happen to use the same ports are never touched.

.PARAMETER ApiPort
  Port of the API. Default: PORT in backend\.env, otherwise 3000.
.PARAMETER WebPort
  Port of the website. Default: 5173.
#>
param(
  [int]$ApiPort = 0,
  [int]$WebPort = 5173
)

$ErrorActionPreference = 'Continue'
. (Join-Path $PSScriptRoot 'common.ps1')
if (-not $ApiPort) { $ApiPort = Get-ApiPort }

$result = Stop-TravelSphere $ApiPort $WebPort
Write-Host ''
if ($result.StillBusy.Count -gt 0) {
  Write-Host "  TravelSphere could not be stopped completely (port $($result.StillBusy -join ', ') is still in use)." -ForegroundColor Yellow
  exit 1
}
if ($result.Stopped -gt 0) {
  Write-Host '  TravelSphere has stopped.' -ForegroundColor Green
} else {
  Write-Host '  TravelSphere is not running.' -ForegroundColor Green
}
exit 0
