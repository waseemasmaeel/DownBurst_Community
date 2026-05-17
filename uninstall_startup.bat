@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
title DownBurst - Remove Startup

echo.
echo  DownBurst - Remove from Windows Startup
echo  =========================================================
echo.

:: Remove registry entry
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "DownBurst" /f >nul 2>&1

:: Remove legacy startup folder entry if it still exists
set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
if exist "!STARTUP_DIR!\DownBurst.vbs" del /f "!STARTUP_DIR!\DownBurst.vbs" >nul 2>&1

:: Stop all running DownBurst processes
taskkill /F /IM aria2c.exe  >nul 2>&1
taskkill /F /IM pythonw.exe >nul 2>&1
taskkill /F /IM python.exe  >nul 2>&1

echo  [OK] DownBurst removed from startup and stopped.
echo.
pause
