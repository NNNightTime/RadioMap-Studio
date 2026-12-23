@echo off
cd /d "%~dp0"
set "PY=python"
if exist "%~dp0.venv\Scripts\python.exe" set "PY=%~dp0.venv\Scripts\python.exe"
if exist "%~dp0python.local.cmd" call "%~dp0python.local.cmd"
"%PY%" -c "import flask, numpy, PIL, onnxruntime" >nul 2>&1
if errorlevel 1 (
  echo Offline demo - install requirements.txt for local models.
  start "" "%~dp0index.html"
  exit /b
)
start "" "http://127.0.0.1:8765"
"%PY%" app.py
pause
