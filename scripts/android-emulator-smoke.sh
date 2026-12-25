#!/usr/bin/env bash
set -euo pipefail

APK="android/app/build/outputs/apk/debug/app-debug.apk"
PACKAGE_ID="com.medstock.alert.audit"
SCREENSHOT="medstock-stage1-emulator.png"

test -s "$APK"
echo "Installing built APK: $APK"
adb install -r "$APK"

echo "Resetting emulator app data for a clean first-launch check."
adb shell pm clear "$PACKAGE_ID" >/dev/null
adb logcat -c

launch_app() {
  adb shell monkey -p "$PACKAGE_ID" -c android.intent.category.LAUNCHER 1 >/dev/null
  for attempt in $(seq 1 30); do
    PID="$(adb shell pidof "$PACKAGE_ID" 2>/dev/null | tr -d '\r' || true)"
    if [ -n "$PID" ]; then
      echo "App process started: $PID"
      return 0
    fi
    sleep 2
  done
  echo "FAIL: app process did not start after launch." >&2
  adb logcat -d -t 500 || true
  return 1
}

launch_app
sleep 12

PID="$(adb shell pidof "$PACKAGE_ID" 2>/dev/null | tr -d '\r' || true)"
test -n "$PID" || { echo "FAIL: app process exited after launch."; exit 1; }

RESUMED="$(adb shell dumpsys activity activities | grep -E 'mResumedActivity|topResumedActivity' | grep "$PACKAGE_ID" || true)"
if [ -z "$RESUMED" ]; then
  echo "FAIL: MedStock is not the resumed foreground activity."
  adb shell dumpsys activity activities | tail -n 80 || true
  exit 1
fi
echo "PASS: MedStock is running in the foreground."
echo "$RESUMED"

if adb logcat -d -s AndroidRuntime:E | grep -E 'FATAL EXCEPTION|Process: com\.medstock\.alert\.audit' >/tmp/medstock-fatal-log.txt; then
  echo "FAIL: Android runtime recorded a fatal exception."
  cat /tmp/medstock-fatal-log.txt
  exit 1
fi
echo "PASS: No AndroidRuntime fatal exception was recorded during first launch."

adb shell screencap -p /sdcard/medstock-stage1-emulator.png
adb pull /sdcard/medstock-stage1-emulator.png "$SCREENSHOT" >/dev/null
test -s "$SCREENSHOT"

echo "Testing cold relaunch."
adb shell am force-stop "$PACKAGE_ID"
sleep 2
adb logcat -c
launch_app
sleep 8
PID="$(adb shell pidof "$PACKAGE_ID" 2>/dev/null | tr -d '\r' || true)"
test -n "$PID" || { echo "FAIL: app did not survive cold relaunch."; exit 1; }
if adb logcat -d -s AndroidRuntime:E | grep -E 'FATAL EXCEPTION|Process: com\.medstock\.alert\.audit' >/tmp/medstock-relaunch-fatal.txt; then
  echo "FAIL: Android runtime recorded a fatal exception during cold relaunch."
  cat /tmp/medstock-relaunch-fatal.txt
  exit 1
fi

echo "PASS: APK installed, first launch, foreground state and cold relaunch completed on Android API 35 x86_64 emulator."
