@echo off
rem Windows: double-click this file to start the app.
title Learn With Your Agent
cd /d "%~dp0"
if exist app\scripts\start.js cd app
if not exist scripts\start.js (
  echo.
  echo   This file is still inside the ZIP. Close this window, click the ZIP with the
  echo   right mouse button and choose "Extract all". Then open "start" in the new folder.
  echo.
  if "%~1"=="" pause
  exit /b 1
)
rem The app that people download has its own Node.js inside. A copy of the code uses the one of the computer.
set "node=node"
if exist node\node.exe set "node=node\node.exe"
if "%node%"=="node" where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   The app needs Node.js, a free program. Its download page opens now.
  echo   Install it with the standard choices. Then open this file again.
  echo.
  if "%~1"=="" start "" "https://nodejs.org/en/download"
  if "%~1"=="" pause
  exit /b 1
)
"%node%" scripts\start.js %*
set "code=%errorlevel%"
if %code% geq 1 if "%~1"=="" pause
exit /b %code%
