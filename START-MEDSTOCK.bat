@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed or is not available in PATH.
  echo Install Node.js LTS from https://nodejs.org/ and try again.
  pause
  exit /b 1
)
node -e "if(Number(process.versions.node.split('.')[0])<18)process.exit(1)" >nul 2>nul
if errorlevel 1 (
  echo MedStock WhatsApp document reports require Node.js 18 or later.
  echo Install the latest Node.js LTS from https://nodejs.org/ and try again.
  pause
  exit /b 1
)
start "MedStock Alert" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:4173"
node server.js
pause
