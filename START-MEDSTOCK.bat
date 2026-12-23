@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed or is not available in PATH.
  echo Install Node.js from https://nodejs.org/ and try again.
  pause
  exit /b 1
)
if not exist media mkdir media
if not exist "media\medstock-app-tour.mp4" (
  echo Downloading the MedStock narrated app tour for offline playback...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Invoke-WebRequest -Uri 'https://github.com/vijay100vijay/MedStock-Alert/releases/download/medstock-tour-v3.9.5/medstock-app-tour.mp4' -OutFile 'media\medstock-app-tour.mp4' -UseBasicParsing } catch { Write-Host 'Tour download skipped. The app will still run.' }"
)
if not exist "media\medstock-app-tour-poster.png" (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Invoke-WebRequest -Uri 'https://github.com/vijay100vijay/MedStock-Alert/releases/download/medstock-tour-v3.9.5/medstock-app-tour-poster.png' -OutFile 'media\medstock-app-tour-poster.png' -UseBasicParsing } catch { }"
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
