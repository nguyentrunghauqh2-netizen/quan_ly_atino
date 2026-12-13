@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
call "%~dp0PYTHON_ATINO.bat"
if errorlevel 1 goto :end
echo Mo http://127.0.0.1:5000 sau khi website khoi dong.
"%ATINO_PYTHON%" app.py
:end
pause
