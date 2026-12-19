@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 최신 자동 업데이트 내역을 확인하는 중...
git pull --rebase --autostash origin main
echo.
start "" http://127.0.0.1:4321
node editor\server.js
pause
