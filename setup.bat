@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
title DownBurst - Setup
color 0A

set "DB_DIR=%~dp0"
set "BIN_DIR=%DB_DIR%bin"
set "PY_DIR=%BIN_DIR%\python"
set "DB_PYTHON_EXE=%PY_DIR%\python.exe"
set "DB_PYTHONW_EXE=%PY_DIR%\pythonw.exe"
set "DB_ARIA2_EXE=%BIN_DIR%\aria2c.exe"
set "DB_TRAY_PY=%DB_DIR%downburst_tray.py"
set "DB_VBS=%DB_DIR%DownBurst.vbs"

cls
echo.
echo  DownBurst - Setup
echo  =========================================================
echo  Downloads and bundles all required tools.
echo  After this, the tool works offline on any Windows PC.
echo  =========================================================
echo.

:: -- Create required folders ---------------------------------------------------
if not exist "%BIN_DIR%"    mkdir "%BIN_DIR%"
if not exist "%PY_DIR%"     mkdir "%PY_DIR%"
if not exist "%DB_DIR%logs" mkdir "%DB_DIR%logs"
if not exist "%DB_DIR%js"   mkdir "%DB_DIR%js"

:: -- [1/4] aria2c -------------------------------------------------------------
echo  [1/4] Checking aria2...
if exist "%DB_ARIA2_EXE%" (
    echo        aria2c.exe: Already bundled. Skipping.
    goto :ARIA2_OK
)
echo        Downloading aria2...
set "ARIA2_ZIP=%TEMP%\aria2.zip"
set "ARIA2_URL=https://github.com/aria2/aria2/releases/download/release-1.37.0/aria2-1.37.0-win-64bit-build1.zip"
powershell.exe -NoProfile -Command "Invoke-WebRequest -Uri '%ARIA2_URL%' -OutFile '%ARIA2_ZIP%' -UseBasicParsing"
if not exist "%ARIA2_ZIP%" (
    echo  [ERROR] Failed to download aria2. Check internet connection.
    pause & exit /b 1
)
powershell.exe -NoProfile -Command "Expand-Archive -Path '%ARIA2_ZIP%' -DestinationPath '%TEMP%\aria2_ex' -Force"
for /r "%TEMP%\aria2_ex" %%f in (aria2c.exe) do copy "%%f" "%DB_ARIA2_EXE%" >nul
del "%ARIA2_ZIP%" >nul 2>&1
rmdir /s /q "%TEMP%\aria2_ex" >nul 2>&1
:ARIA2_OK
if not exist "%DB_ARIA2_EXE%" (
    echo  [ERROR] aria2c.exe not found after download.
    pause & exit /b 1
)
echo        aria2c.exe: OK

:: -- [2/4] Python embeddable ---------------------------------------------------
echo  [2/4] Checking Python...
if exist "%DB_PYTHON_EXE%" (
    echo        python.exe: Already bundled. Skipping.
    goto :PYTHON_OK
)
echo        Downloading Python embeddable...
set "PY_ZIP=%TEMP%\python-embed.zip"
set "PY_URL=https://www.python.org/ftp/python/3.12.9/python-3.12.9-embed-amd64.zip"
powershell.exe -NoProfile -Command "Invoke-WebRequest -Uri '%PY_URL%' -OutFile '%PY_ZIP%' -UseBasicParsing"
if not exist "%PY_ZIP%" (
    echo  [ERROR] Failed to download Python. Check internet connection.
    pause & exit /b 1
)
powershell.exe -NoProfile -Command "Expand-Archive -Path '%PY_ZIP%' -DestinationPath '%PY_DIR%' -Force"
del "%PY_ZIP%" >nul 2>&1

:: Enable pip: uncomment 'import site' in the ._pth file
for %%f in ("%PY_DIR%\python*._pth") do (
    powershell.exe -NoProfile -Command "(Get-Content '%%f') -replace '#import site','import site' | Set-Content '%%f'"
)
echo        Installing pip...
powershell.exe -NoProfile -Command "Invoke-WebRequest -Uri 'https://bootstrap.pypa.io/get-pip.py' -OutFile '%PY_DIR%\get-pip.py' -UseBasicParsing"
"%DB_PYTHON_EXE%" "%PY_DIR%\get-pip.py" --quiet
del "%PY_DIR%\get-pip.py" >nul 2>&1

:PYTHON_OK
if not exist "%DB_PYTHON_EXE%" (
    echo  [ERROR] python.exe not found after download.
    pause & exit /b 1
)
echo        python.exe: OK

:: -- [3/4] Python packages -----------------------------------------------------
echo  [3/4] Installing packages (pystray, pillow)...
"%DB_PYTHON_EXE%" -m pip install pystray pillow --quiet
if !errorlevel! NEQ 0 (
    echo  [ERROR] Failed to install packages.
    pause & exit /b 1
)
echo        pystray + pillow: OK

:: -- [4/4] Register Windows startup -------------------------------------------
echo  [4/4] Registering Windows startup...
set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
if exist "!STARTUP_DIR!\DownBurst.vbs" del /f "!STARTUP_DIR!\DownBurst.vbs" >nul 2>&1
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "DownBurst" /f >nul 2>&1
reg add    "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "DownBurst" /t REG_SZ /d "wscript.exe \"!DB_VBS!\"" /f >nul 2>&1
if !errorlevel! == 0 (
    echo        Startup: Registered
) else (
    echo        [WARNING] Could not register startup ^(run install_startup.bat manually^).
)

:: -- Launch --------------------------------------------------------------------
echo.
echo  =========================================================
echo   Setup complete. Launching DownBurst...
echo  =========================================================
echo.

taskkill /F /IM aria2c.exe  >nul 2>&1
taskkill /F /IM pythonw.exe >nul 2>&1

:: Launch tray detached (pythonw = no console window)
start "" "%DB_PYTHONW_EXE%" "%DB_TRAY_PY%"

:: Poll until HTTP server is ready (max 15 seconds)
echo  Waiting for DownBurst to start...
set "DB_READY=0"
for /L %%i in (1,1,30) do (
    if "!DB_READY!"=="1" goto :BROWSER_OPEN
    powershell.exe -NoProfile -Command ^
        "try { Invoke-WebRequest 'http://localhost:8080/' -UseBasicParsing -TimeoutSec 1 | Out-Null; exit 0 } catch { exit 1 }" >nul 2>&1
    if !errorlevel! == 0 set "DB_READY=1"
    ping -n 2 127.0.0.1 >nul
)
:BROWSER_OPEN
start "" "http://localhost:8080/index.html"

:: Show tip then close
echo.
echo  Tip: To launch DownBurst manually, double-click DownBurst.vbs
echo       (not downburst_tray.py directly)
echo.
ping -n 4 127.0.0.1 >nul

:: exit (not exit /b) closes the CMD window itself
exit 0
