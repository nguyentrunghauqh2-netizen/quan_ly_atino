@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
call "%~dp0..\PYTHON_ATINO.bat"
if errorlevel 1 goto :end
echo Mo http://127.0.0.1:5001 sau khi may chu khoi dong.
"%ATINO_PYTHON%" -B server.py
:end
pause
