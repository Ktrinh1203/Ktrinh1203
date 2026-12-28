@echo off
setlocal EnableExtensions

set "ROOT_DIR=%~dp0"
if "%ROOT_DIR:~-1%"=="\" set "ROOT_DIR=%ROOT_DIR:~0,-1%"
set "PS1_FILE=%ROOT_DIR%\scripts\neurolink-launcher.ps1"

set "HAS_ACTION=0"
set "HAS_NOPAUSE=0"
for %%A in (%*) do (
    if /I "%%~A"=="-Action" set "HAS_ACTION=1"
    if /I "%%~A"=="-NoPause" set "HAS_NOPAUSE=1"
)

set "PS_EXE=powershell.exe"
where powershell.exe >nul 2>&1
if errorlevel 1 (
    if exist "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" (
        set "PS_EXE=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
    ) else (
        echo [ERR] Windows PowerShell ^(powershell.exe^) was not found on this machine.
        if "%HAS_NOPAUSE%"=="0" pause
        exit /b 1
    )
)

if not exist "%PS1_FILE%" (
    echo [ERR] Missing launcher script: "%PS1_FILE%"
    if "%HAS_NOPAUSE%"=="0" pause
    exit /b 1
)

if "%HAS_ACTION%"=="1" (
    "%PS_EXE%" -NoProfile -ExecutionPolicy Bypass -File "%PS1_FILE%" %*
) else (
    "%PS_EXE%" -NoProfile -ExecutionPolicy Bypass -File "%PS1_FILE%" -Action Menu %*
)
set "RC=%ERRORLEVEL%"

if not "%RC%"=="0" (
    if "%HAS_NOPAUSE%"=="0" (
        echo.
        echo [ERR] NeuroLink Launcher exited with code %RC%.
        pause
    )
)

exit /b %RC%
