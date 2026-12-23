@echo off
title Build Qat
powershell -NoProfile -ExecutionPolicy Bypass -Command "Set-Location -LiteralPath '%~dp0'; if (-not (Test-Path 'node_modules')) { npm install; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } }; npm run dist; exit $LASTEXITCODE"
if %errorlevel% neq 0 (
  echo.
  echo Build failed with exit code %errorlevel%.
  pause
  exit /b %errorlevel%
)
echo.
echo Build finished! Check the dist\ folder.
pause
