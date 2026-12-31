@echo off
rem Start the local MusicBrainz gateway (one global rate limit + shared cache).
rem Usage: scripts\start_mb_gateway.cmd [rate]
setlocal
cd /d "D:\Shir OS"
set RATE=%~1
if "%RATE%"=="" set RATE=0.5
start "" "D:\Shir OS\.venv\Scripts\pythonw.exe" "D:\Shir OS\scripts\mb_gateway.py" --port 8765 --rate %RATE%
timeout /t 2 >nul
powershell -NoProfile -Command "try { (Invoke-WebRequest -Uri http://127.0.0.1:8765/_health -UseBasicParsing -TimeoutSec 5).Content } catch { 'gateway not reachable' }"
endlocal

