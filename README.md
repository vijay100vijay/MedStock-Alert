# MedStock Alert

**Version:** 3.10.4

MedStock Alert is a batch-wise pharmacy inventory and expiry-management app. It tracks products, batches, stock movements, low-stock levels, expiry reminders, discarded stock, equipment care, reports and backups.

## Run on Windows

1. Install Node.js 24 or newer for the current Capacitor 9 build.
2. Download or clone this repository.
3. Double-click `START-MEDSTOCK.bat`.
4. Open `http://localhost:4173` if it does not open automatically.

The local server serves the desktop app only. Automated email and WhatsApp provider APIs and background message automation have been removed; manual sharing opens the user's installed apps.

## Google-only account access

- MedStock uses Google OAuth only.
- Organisation membership and role permissions control cloud inventory access.
- Local inventory remains on the device; cloud sync requires Google sign-in and an organisation workspace.
- Settings contains **Delete my MedStock account**, a privacy-policy link, and a link to the external account deletion page.
- The external page signs in with Google and requests deletion through the deployed `delete-account` Edge Function. If a user owns an organisation with other members, ownership is transferred. An organisation with no other members is deleted with its shared records.
- Existing devices may retain offline local copies and files already exported by users; remote account deletion cannot recall those files or messages already delivered.

## Privacy policy and external deletion page

The static hosting output is `public/`. Publish both:
- `https://YOUR-HOST/privacy.html`
- `https://YOUR-HOST/delete-account.html`

After the exact hosting domain is known, add the external deletion page URL to Supabase **Authentication → URL Configuration → Redirect URLs**. The exact URL is used as the OAuth redirect. Enter the privacy URL and external deletion URL in Play Console. Update the policy's contact information to match the developer support contact used in the Play listing before public release.

## Android testing build

The GitHub Actions workflow **Build MedStock Alert Android APK** builds a debug APK from the `www/` bundle. Download the latest successful `MedStock-Alert-debug-APK` artifact from Actions.

A debug APK is for internal device testing only. It is not the file to upload to Google Play. Before release, test Google OAuth, native deep-link return, reminders, barcode scanning, data backup/restore, local app-lock behavior, and account deletion on physical Android devices.

## Google Play production release

A Play Store release requires a production-signed Android App Bundle (.aab), a persistent, securely backed-up upload key, a monotonically increasing version code, Play Console registration, Data safety declarations, content rating, app access instructions, screenshots, listing details, and completion of any applicable testing tracks.

Capacitor 9 targets Android API 37. This is above the current Google Play target requirement of API 36 for new apps and updates from 31 August 2026. Keep Capacitor and Android SDK configuration aligned rather than manually lowering the target SDK.

Do not commit a keystore, key password, service-role key, WhatsApp token, Mailjet secret, or other provider credentials. GitHub Actions secrets are the appropriate location for release signing credentials once the developer creates and securely backs up the upload key.

## Cloud workspace and notifications

Cloud email and WhatsApp delivery require verified provider credentials, approved templates, recipient consent and live delivery tests. A provider API acceptance response is not proof that a recipient received the message. The Supabase project is in EU West (Ireland); choose a different regional architecture before production if India-only data residency is required.

## Security notes

- Local inventory uses browser/device storage. The optional six-digit app PIN is a screen lock, not encryption of the inventory database or exported backups.
- Never put Supabase service-role/secret keys, WhatsApp access tokens, Mailjet secrets or signing keystores in browser code or a public repository.
- Do not enable notification sending until provider secrets, sender approvals, recipient addresses and WhatsApp opt-in have been checked with test recipients.
