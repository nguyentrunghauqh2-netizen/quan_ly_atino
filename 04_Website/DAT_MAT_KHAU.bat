@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
call "%~dp0PYTHON_ATINO.bat"
if errorlevel 1 goto :end
"%ATINO_PYTHON%" local_setup.py
:end
pause
