# MedStock Alert

**Version:** 3.10.7

MedStock Alert is a batch-wise pharmacy and medical-business inventory and expiry-management app. It tracks products, batches, stock movements, low-stock levels, expiry reminders, discarded stock, equipment care, reports and backups.

## Account access and first-time setup

- Sign in using Google or a verified email address and password.
- Email/password sign-up requires email verification when enabled in Supabase Auth.
- A new sign-in session must be approved from the account email before organisation inventory can be accessed.
- The approval email has separate Approve and Deny links. Each link is single-use and expires after 20 minutes.
- After approval, first-time users create an organisation workspace by entering the organisation name, user name, registered email, phone number and organisation type.
- An additional nine-digit app PIN can lock the app on the device. The PIN is a screen lock only; it does not encrypt local inventory or backups.

## Cloud organisation inventory

- MedStock uses the existing Supabase project in EU West (Ireland).
- Organisation membership and role permissions control cloud inventory access.
- Inventory changes are synchronised to the selected organisation workspace with optimistic version checks to avoid silently overwriting newer cloud data.
- Users can invite authorised team members and assign roles.
- The browser app uses only the Supabase publishable key. Service-role/secret keys must remain in the Supabase function environment.

## Tutorials and appearance

- Quick Tour gives a short introduction.
- Full Tour explains the main screens and buttons step by step.
- Watch Tour Video plays a recorded walkthrough with slower English narration.
- Light/dark colour themes and font-size controls are available in Settings.

## Notifications

- MedStock explains notification benefits before opening the operating-system permission request.
- It does not schedule an automatic six-second test notification. Expiry reminders are scheduled only after the user enables notifications.
- Email and WhatsApp sharing actions open a pre-filled draft in the user's installed app; the user reviews and sends it.

## Privacy policy and external account deletion

The static hosting output is `public/`. Publish:
- `https://YOUR-HOST/privacy.html`
- `https://YOUR-HOST/delete-account.html`

After the exact hosting domain is known, add the external deletion page URL to Supabase **Authentication → URL Configuration → Redirect URLs**. Enter the privacy and external account-deletion URLs in Play Console. Update the privacy policy contact information to match the support contact used in the Play listing before public release.

## Run on Windows

1. Install Node.js 24 or newer for the current Capacitor 9 build.
2. Download or clone this repository.
3. Double-click `START-MEDSTOCK.bat`.
4. Open `http://localhost:4173` if it does not open automatically.

The local server serves the desktop app. Automated email/WhatsApp expiry messaging has been removed; manual sharing opens the user's installed applications.

## Android testing build

The GitHub Actions workflow **Build MedStock Alert debug APK** runs preflight checks, regression tests, records the narrated tour, builds the Android debug APK and uploads the `MedStock-Alert-debug-APK` artifact.

A debug APK is for internal device testing only. It is not the file to upload to Google Play. Before production, test Google OAuth and email verification, trusted-device approval email delivery, Android deep-link return, reminders, barcode scanning, cloud synchronisation, data backup/restore and account deletion on physical Android devices.

## Device-approval email setup required

The server-side device-approval workflow is deployed, but email delivery requires the service operator to configure these Supabase Edge Function secrets:

- `RESEND_API_KEY`
- `DEVICE_APPROVAL_FROM` (a sender address on a verified Resend domain, for example `MedStock Alert <security@your-verified-domain>`)

Until these secrets are configured, the app will explain that device-approval email delivery is not configured and will keep the new session blocked. Do not bypass that gate for production.

## Google Play production release

A Play Store release requires a production-signed Android App Bundle (.aab), a persistent securely backed-up upload key, a monotonically increasing version code, Play Console registration, Data safety declarations, content rating, app access instructions, screenshots, listing details and completion of any applicable testing tracks.

Capacitor 9 targets Android API 37. Keep Capacitor and Android SDK configuration aligned with Google Play's current target requirement rather than manually lowering the target SDK.

The signed AAB workflow requires GitHub Actions secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. Never commit a keystore or its password.

## Security notes

- Local inventory uses browser/device storage. The nine-digit PIN is a screen lock, not encryption of the local database or exported backups.
- Do not store service-role keys, signing keystores or provider credentials in client code or the repository.
- Exported files and email/messages already delivered cannot be remotely recalled.
