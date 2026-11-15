@echo off
rem Double-click to start WebWatch on Windows, then open http://localhost:8000
cd /d "%~dp0"
if not exist node_modules (
  echo Installing dependencies, this happens once...
  call npm install || goto :error
)
if not exist server\dist\main.js (
  echo Building WebWatch...
  call npm run build || goto :error
)
start "" http://localhost:8000
call npm start
goto :eof
:error
echo Something went wrong. Make sure Node.js 22.13 or newer is installed: https://nodejs.org
pause
