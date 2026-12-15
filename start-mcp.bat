@echo off
cd /d "%~dp0"
where python >nul 2>nul || (echo Python tidak dijumpai. Pasang dari python.org & pause & exit /b 1)
start "" http://localhost:6765
python server.py 6765
pause
