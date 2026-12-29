@echo off
rem Double-click to start Kinema Studio and open it in the default browser.
title Kinema Studio
cd /d "%~dp0"
set "URL=http://127.0.0.1:8420"

if not exist ".venv\Scripts\python.exe" goto novenv

rem Already running? Then just open it.
powershell -NoProfile -Command "try { $null = Invoke-RestMethod '%URL%/api/engines' -TimeoutSec 5; exit 0 } catch { exit 1 }"
if not errorlevel 1 goto running

echo Starting Kinema Studio at %URL%
echo Keep this window open. Close it to stop the studio.
rem Open the browser once the server answers.
start "" /b powershell -NoProfile -Command "for ($i = 0; $i -lt 120; $i++) { try { $null = Invoke-RestMethod '%URL%/api/engines' -TimeoutSec 5; Start-Process '%URL%'; break } catch { Start-Sleep 1 } }"
".venv\Scripts\python.exe" -m kinema.studio.app
echo.
echo The studio has stopped.
pause
exit /b

:running
echo Kinema Studio is already running. Opening %URL%
start "" "%URL%"
exit /b

:novenv
echo The .venv folder is missing. In this folder, run:
echo   python -m venv .venv
echo   .venv\Scripts\python -m pip install -e ".[hosted]"
pause
exit /b 1
