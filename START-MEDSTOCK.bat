@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed or is not available in PATH.
  echo Install Node.js from https://nodejs.org/ and try again.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing MedStock dependencies for the first run...
  call npm install
  if errorlevel 1 (
    echo Dependency installation failed. Check your internet connection and try again.
    pause
    exit /b 1
  )
)
call npm run build:native-bridge
if errorlevel 1 (
  echo Could not prepare the optional Android notification bridge.
  echo You can still use MedStock in your browser; Android builds need the dependencies installed correctly.
  pause
  exit /b 1
)
start "MedStock Alert" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:4173"
node server.js
pause
