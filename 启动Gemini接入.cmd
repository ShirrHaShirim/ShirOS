@echo off
chcp 65001 >nul
cd /d "%~dp0"
if /i "%~1"=="--check" goto check
"%~dp0.venv\Scripts\python.exe" "%~dp0scripts\gemini_mcp.py" start
if errorlevel 1 (
    echo 启动失败，请查看 .local\gemini-remote 中的日志。
) else (
    echo 请把上面的 MCP URL 粘贴到 Gemini 的 MCP 服务器网址中。
)
pause
exit /b

:check
"%~dp0.venv\Scripts\python.exe" "%~dp0scripts\gemini_mcp.py" status
exit /b %errorlevel%
