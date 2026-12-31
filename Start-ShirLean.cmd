@echo off
setlocal
cd /d "%~dp0"
if exist ".venv\Scripts\python.exe" (
    ".venv\Scripts\python.exe" scripts\launch_workbench.py --shirlean
) else (
    uv run python scripts\launch_workbench.py --shirlean
)
if errorlevel 1 pause
