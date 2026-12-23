# MedStock Alert

**Version:** 3.9.5

MedStock Alert is a local-first, batch-wise pharmacy inventory and expiry-management app. It tracks products, batches, stock movements, low-stock levels, expiry reminders, discarded stock, equipment care, reports and backups.

## Run on Windows

1. Install Node.js 18 or newer for the local app.
2. Download or clone this repository.
3. Double-click `START-MEDSTOCK.bat`.
4. Open `http://localhost:4173` if it does not open automatically.

The launcher installs pinned dependencies when needed and prepares the native-notification bridge. Keep the Windows server running for local Brevo and WhatsApp automation.

## Google-only account access

- MedStock sign-in offers Google OAuth only.
- Email/password, email OTP, email magic links and password-reset login flows have been removed from the application.
- The database checks Google provider metadata and applies organisation-level Row Level Security.
- Organisation membership and role permissions control cloud inventory access.
- Local inventory mode remains available on the device; cloud sync requires Google sign-in and an organisation workspace.

The connected Supabase project still has a dashboard-level Email provider setting that must be disabled manually under **Authentication → Sign In / Providers → Email** if you want to turn off the provider globally. The app and database already reject non-Google account use for organisation data. Confirm Google OAuth credentials and redirect URLs in Supabase and Google Cloud before testing production access.

## Android APK and device notifications

The GitHub Actions workflow builds a debug APK from the `www/` app bundle. Open **Actions → Build MedStock Alert Android APK**, choose the latest successful run, and download the `MedStock-Alert-debug-APK` artifact.

Android local expiry reminders can be enabled in **Settings → Device notifications**. Selected reminder dates are scheduled on the phone for 9:00 AM local device time. Grant Android notification permission. Battery-saving modes can delay inexact reminders; local reminders are not server push and do not fetch new cloud changes while the app is closed.

This debug APK is for testing and is not a signed Play Store release. Test Google OAuth, lock-screen notifications, app-closed reminders and device reboot behavior on a physical Android phone before relying on it.

## App tour video

Use **Watch tour** in the header or **Settings → App learning centre** to play the narrated MP4 product walkthrough. It contains eight chapters with jump controls. The Android/web build workflow generates the MP4 and publishes it as a GitHub release asset and a separate Actions artifact.

## Cloud workspace and notifications

Sign in with Google, create or join an organisation, and use the cloud inventory workspace. Cloud email and WhatsApp sending still require verified provider credentials, approved templates, recipient consent and live testing. An API acceptance response is not proof of delivery.

Never put Supabase service-role keys, WhatsApp access tokens, mail-provider secrets or signing keystores in browser code or a public repository.

## Cloudflare Pages

The static web bundle is in `public/`. Use that folder as the Cloudflare Pages build output directory and upload only its contents for a direct upload. The `public/_headers` file adds basic browser security headers. The app tour MP4 is hosted as a GitHub release asset.

See `CHANGELOG_V3.9.5.txt` and `CLOUDFLARE_PAGES_DEPLOY.txt` for release and deployment details.
