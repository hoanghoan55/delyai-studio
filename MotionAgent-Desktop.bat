@echo off
chcp 65001 >nul
title Motion Agent Studio - Desktop Launcher
echo ============================================================================
echo   MOTION AGENT STUDIO - DESKTOP EDITION
echo   Dang khoi dong cua so Desktop Studio (GPU Hardware Acceleration)...
echo ============================================================================

if not "%DESKTOP_SERVER_URL%"=="" (
  set "APP_URL=%DESKTOP_SERVER_URL%/?desktop=1"
) else (
  set "APP_URL=http://localhost:3134/?desktop=1"
)
set ELECTRON_RUN_AS_NODE=

:: Neu da cai Electron trong node_modules thi mo bang Electron
if exist "%~dp0node_modules\electron\dist\electron.exe" (
  taskkill /F /IM electron.exe >nul 2>nul
  start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0desktop\main.cjs"
  exit /b 0
)

:: Neu chua cai Electron, mo ngay cua so Native Desktop App (Frameless App Mode) bang Edge/Chrome
where msedge >nul 2>nul
if %errorlevel%==0 (
  start "" msedge --app="%APP_URL%" --window-size=1540,940 --enable-gpu-rasterization --enable-zero-copy --ignore-gpu-blocklist
  exit /b 0
)

where chrome >nul 2>nul
if %errorlevel%==0 (
  start "" chrome --app="%APP_URL%" --window-size=1540,940 --enable-gpu-rasterization --enable-zero-copy --ignore-gpu-blocklist
  exit /b 0
)

start "" "%APP_URL%"
