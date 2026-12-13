@echo off
setlocal
pushd "%~dp0" || exit /b 1

set "ATINO_RESET_PYTHON=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
set "SQL_DATABASE=ATINO_TIEU_LUAN_17BANG"
if not exist "%ATINO_RESET_PYTHON%" (
    echo Khong tim thay Python cua ATINO tren may nay.
    pause
    popd
    exit /b 1
)
if not exist local_setup.py (
    echo Khong tim thay local_setup.py. Hay de file BAT cung thu muc voi cong cu.
    pause
    popd
    exit /b 1
)

title Dat lai mat khau quan ly ATINO
echo Chon 1 de dat lai mat khau tai khoan quan ly NV001.
echo Mat khau se khong hien thi khi nhap.
"%ATINO_RESET_PYTHON%" -B -c "import runpy, sys; sys.path.insert(0, r'.deps'); runpy.run_path('local_setup.py', run_name='__main__')"
set "ATINO_RESET_RESULT=%ERRORLEVEL%"
if not "%ATINO_RESET_RESULT%"=="0" echo Cong cu dung voi ma loi %ATINO_RESET_RESULT%.
pause
popd
exit /b %ATINO_RESET_RESULT%
