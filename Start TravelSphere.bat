@echo off
rem TravelSphere - starts the backend (API) and the frontend (website) in this window and opens the browser.
rem Close this window to stop TravelSphere.  Options: -WebPort 5174  -ApiPort 3001  -NoBrowser  -CheckOnly
title TravelSphere
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start.ps1" %*
if errorlevel 1 (
  echo.
  pause
)
