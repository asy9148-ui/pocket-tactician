@echo off
node -e "require('node:sqlite')" >nul 2>nul
if errorlevel 1 (
  echo Pocket Tactician requires Node.js 22.13 or later.
  pause
  exit /b 1
)
node --env-file-if-exists="%~dp0.env" "%~dp0server.mjs" --open-admin
if errorlevel 1 pause
