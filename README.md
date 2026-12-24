# MedStock Alert

**Version:** 3.10.8

MedStock Alert is a healthcare inventory and expiry-management app for doctors, private medical practices, clinics, nursing homes, hospitals, pharmacies, diagnostic/pathology laboratories, dental and eye-care centres, blood banks and other healthcare facilities. It tracks medicines, vaccines, clinical supplies, consumables, reusable equipment, product batches, stock movements, low-stock levels, expiry reminders, discarded stock, equipment care, reports and backups.

## Account access and first-time setup

- Sign in with Google, or use the email/password option for the same MedStock account when Google sign-in is unavailable.
- Email/password registration and password recovery use Supabase Auth's configured account-email flow.
- If an account has a Google identity linked, it must complete TOTP authenticator two-factor verification, including when the user signs in with that account's linked email and password.
- Authenticator setup uses a QR code and a six-digit time-based code from Google Authenticator, Microsoft Authenticator or another compatible authenticator app.
- MedStock does not send new-device approval emails or SMS and does not use Resend for device approval.
- Only one trusted device session per account may access cloud inventory at a time. A newly verified device replaces and revokes the previous trusted session.
- On the first successful sign-in on a device, the user must create a nine-digit app PIN. Returning app openings use that PIN while the saved account session remains valid. Signing out, reinstalling the app, clearing app data, or losing/revoking the saved session requires account sign-in and the applicable security checks again.
- Existing six-digit PINs must be verified before the user upgrades to nine digits. The PIN cannot be removed from Settings; changing it requires the current PIN.
- The PIN is a local screen lock only. It does not encrypt local inventory or exported backups.

## Organisation and cloud inventory

- First-time registration collects the organisation name, user's name, registered account email, phone number and organisation type.
- The first registered user becomes the organisation owner.
- The existing Supabase project is hosted in EU West (Ireland).
- Organisation membership and role permissions control cloud inventory access.
- Inventory changes synchronise to the organisation workspace with optimistic version checks to avoid silently overwriting newer cloud data.
- Owners and administrators can invite authorised team members and assign roles.
- The browser app uses only the Supabase publishable key. Service-role/secret keys must remain in the Supabase function environment.

## Tutorials and appearance

- Quick Tour gives a short introduction.
- Full Tour explains the main screens and buttons step by step.
- Watch Tour Video plays a recorded walkthrough with slow English narration. The Android workflow records actual app screens, generates narration and bundles the MP4 and poster into the web and Android app assets.
- Light/dark colour themes and four font sizes are available in Settings and can be changed later.

## Notifications

- MedStock explains notification benefits before opening the operating-system permission request.
- It does not schedule an automatic six-second test notification. Expiry reminders are scheduled only after the user enables notifications.
- Email and WhatsApp sharing actions open a pre-filled draft in the user's installed app; the user reviews and sends it. These manual sharing actions are separate from account sign-in and authenticator security.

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

The GitHub Actions workflow **Build MedStock Alert debug APK** runs preflight checks, medicine and data-safety regression tests, auth/TOTP/PIN regression tests, records the narrated tour, builds the Android debug APK and uploads the `MedStock-Alert-debug-APK` artifact.

A debug APK is for internal device testing only. It is not the file to upload to Google Play. Before production, test Google OAuth, the linked email/password fallback, authenticator enrollment and verification, Android deep-link return, the nine-digit app lock, reminders, barcode scanning, cloud synchronisation, data backup/restore and account deletion on physical Android devices.

## Google Play production release

A Play Store release requires a production-signed Android App Bundle (.aab), a persistent securely backed-up upload key, a monotonically increasing version code, Play Console registration, Data safety declarations, content rating, app access instructions, screenshots, listing details and completion of any applicable testing tracks.

Capacitor 9 targets Android API 37. Keep Capacitor and Android SDK configuration aligned with Google Play's current target requirement rather than manually lowering the target SDK.

The signed AAB workflow requires GitHub Actions secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. Never commit a keystore or its password.

## Security notes

- Supabase Auth manages account credentials and TOTP factors. Do not store service-role keys, signing keystores or provider credentials in client code or the repository.
- The nine-digit PIN is a screen lock, not encryption of the local database or exported backups.
- Exported files and email/messages already delivered cannot be remotely recalled.
