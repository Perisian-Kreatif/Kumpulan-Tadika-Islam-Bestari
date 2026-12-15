@echo off
cd /d "%~dp0"
if not exist .git (git init & git branch -M main & echo Sila jalankan: git remote add origin URL-REPO & pause & exit /b 1)
set "MSG=%~1"
if "%MSG%"=="" set "MSG=Kemas kini laman Bestari"
where node >nul 2>nul && (node push.js "%MSG%") || (git add -A & git commit -m "%MSG%" & git push origin HEAD)
pause
