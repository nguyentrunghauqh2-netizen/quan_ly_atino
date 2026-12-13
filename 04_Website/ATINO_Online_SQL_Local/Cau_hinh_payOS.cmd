@echo off
setlocal
cd /d "%~dp0"
call "%~dp0..\PYTHON_ATINO.bat"
if errorlevel 1 exit /b 1
"%ATINO_PYTHON%" -B payos_setup.py
if errorlevel 1 pause
