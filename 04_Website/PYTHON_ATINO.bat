@echo off
set "ATINO_PYTHON=%~dp0.venv\Scripts\python.exe"
if exist "%ATINO_PYTHON%" exit /b 0
set "ATINO_PYTHON=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
if exist "%ATINO_PYTHON%" if exist "%~dp0.deps\flask\__init__.py" (
  set "PYTHONPATH=%~dp0.deps"
  exit /b 0
)
echo Cai Python 3.10+ va chay cac lenh sau trong thu muc website:
echo py -3 -m venv .venv
echo .venv\Scripts\python.exe -m pip install -r requirements.txt
exit /b 1
