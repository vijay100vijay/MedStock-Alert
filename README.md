# MedStock Alert

**Version:** 3.9.4

MedStock Alert is a local-first, batch-wise pharmacy inventory and expiry management app. It tracks products, batches, stock movements, low-stock levels, expiry reminders, discarded stock, equipment care, reports and backups.

## Run on Windows

1. Install Node.js 18 or newer to run the local Windows app. Use Node.js 24 or newer when building the Android APK.
2. Download or clone this repository.
3. Run `START-MEDSTOCK.bat`.
4. Open `http://localhost:4173` if it does not open automatically.

On first start, the launcher installs the pinned app dependencies and builds the optional native-notification bridge. The Windows web app continues to use browser notifications.

## Android APK

The GitHub Actions workflow builds a debug APK from the `www/` app bundle. Open **Actions → Build MedStock Alert Android APK**, choose the latest successful run, and download the `MedStock-Alert-debug-APK` artifact. The artifact ZIP contains `app-debug.apk`.

This debug APK is for testing and is not a signed Play Store release.

## Notifications

- In-app reminders are shown in the notification centre.
- Browser notifications require browser permission and the app running.
- Android local expiry reminders can be scheduled on the device from **Settings → Device notifications**. They use selected batch reminder days and are scheduled for 9:00 AM local device time. Android permission is required; battery-saving modes may delay inexact notifications.
- Local device reminders are not server push. New cloud changes are scheduled after the app next opens and syncs.
- Automatic email and WhatsApp delivery needs the corresponding verified provider credentials, templates and recipient permissions.

## Cloud workspace

Sign in with the configured Supabase project, then create or join an organisation to enable cloud inventory sync. Cloud workspace access is protected by database Row Level Security. Test with non-production inventory first.

Never put Supabase service-role keys, WhatsApp tokens or mail-provider secrets in browser code.

## App tour and help

Use **Watch tour** in the header or **Settings → App learning centre** for the narrated chapter-based walkthrough. The tour uses on-device text-to-speech where supported and does not change inventory data.

See [CHANGELOG_V3.9.4.txt](CHANGELOG_V3.9.4.txt) for recent improvements and limitations.
