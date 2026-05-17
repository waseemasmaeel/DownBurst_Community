@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
title DownBurst - Install Startup

set "DB_DIR=%~dp0"
set "DB_VBS=!DB_DIR!DownBurst.vbs"

echo.
echo  DownBurst - Register Windows Startup
echo  =========================================================
echo.

if not exist "!DB_VBS!" (
    echo  [ERROR] DownBurst.vbs not found.
    echo  Make sure you are running this from the DownBurst folder.
    pause & exit /b 1
)

:: Remove any legacy startup folder entry
set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
if exist "!STARTUP_DIR!\DownBurst.vbs" del /f "!STARTUP_DIR!\DownBurst.vbs" >nul 2>&1

:: Remove existing registry entry before re-adding
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "DownBurst" /f >nul 2>&1

:: Register (silent launch via wscript — no console window at startup)
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "DownBurst" /t REG_SZ /d "wscript.exe \"!DB_VBS!\"" /f >nul 2>&1

if !errorlevel! == 0 (
    echo  [OK] DownBurst will now start automatically with Windows.
) else (
    echo  [ERROR] Could not write to registry.
    echo  Try running this file as Administrator.
)

echo.
pause
