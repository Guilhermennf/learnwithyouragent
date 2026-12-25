@echo off
rem Windows: double-click this file to start the app.
title Learn With Your Agent
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   The app needs Node.js, a free program. Its download page opens now.
  echo   Install it with the standard choices. Then open this file again.
  echo.
  if "%~1"=="" start "" "https://nodejs.org/en/download"
  if "%~1"=="" pause
  exit /b 1
)
node scripts\start.js %*
if errorlevel 1 if "%~1"=="" pause
