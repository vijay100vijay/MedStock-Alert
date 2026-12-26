# MedStock Alert

**Version:** 3.10.7

MedStock Alert is a batch-wise pharmacy inventory and expiry-management app. It tracks products, batches, stock movements, low-stock levels, expiry reminders, discarded stock, equipment care, reports and backups.

## Run on Windows

1. Install Node.js 24 or newer for the current Capacitor 9 build.
2. Download or clone this repository.
3. Double-click `START-MEDSTOCK.bat`.
4. Open `http://localhost:4173` if it does not open automatically.

The local server serves the desktop app only. Automated email and WhatsApp provider APIs and background message automation have been removed; manual sharing opens the user's installed apps.

## Isolated test-clone authentication setup

This branch builds **MedStock Alert Test** with Android package ID `com.medstock.alert.test`. It is connected by default to the separate Supabase test project `arginrgfbqfygtvshhfv`; it must not be pointed at production.

Before testing email sign-up and email verification, add this exact URI to the test project's **Supabase Dashboard → Authentication → URL Configuration → Redirect URLs**:

`com.medstock.alert.test://login-callback`

The app requests this URI for email verification and password recovery on Android. The Auth server must allow-list it; checking the redirect in app code does not prove that the server accepted it. Use a dedicated test email address and test-only inventory.

Google OAuth is a separate test: configure a distinct Google OAuth client for the test Supabase project, with this Supabase callback URI in Google Cloud:

`https://arginrgfbqfygtvshhfv.supabase.co/auth/v1/callback`

Do not reuse the production Google OAuth client credentials. The test clone retains authenticator verification for Google-linked accounts and the single-active-device approval check.

## Authentication and cloud-data security

- Email/password accounts must verify their email before sign-in.
- Google-linked accounts must complete authenticator verification before cloud inventory access.
- The device-approval service activates only the current approved session; replacing a device revokes the previous session.
- The test Supabase project is separate and starts without production users, organisations, or inventory.
- Use only synthetic test data in this clone.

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

Do not commit a keystore, key password, or Supabase service-role key. MedStock does not require email-provider or WhatsApp-provider API credentials. This project signs release APKs locally with `npm run android:build:release`; signing keys and passwords are not stored in GitHub Actions or the repository.

## Notifications and manual message sharing

Expiry alerts and device notifications are separate from message sharing. Email and WhatsApp actions open a pre-filled draft in the user's installed app; the user reviews and sends it. MedStock does not call email or WhatsApp provider APIs, store provider tokens, send scheduled messages, or confirm message delivery. See `MANUAL_MESSAGE_SHARING.txt` for the manual workflow.

The Supabase project is in EU West (Ireland); choose a different regional architecture before production if India-only data residency is required.

## Security notes

- Local inventory uses browser/device storage. The optional six-digit app PIN is a screen lock, not encryption of the inventory database or exported backups.
- Never put Supabase service-role/secret keys or signing keystores in browser code, source control, GitHub uploads, or chat.
- To build a locally signed release APK without uploading signing material, run `npm run android:build:release` from Windows PowerShell. The script asks for your local keystore path, key alias, and passwords through interactive prompts, then passes credentials to Gradle only through temporary process environment variables. It verifies the final APK signature and certificate fingerprint, checks that x86/x86_64 are absent, and confirms the Google sign-in, Excel import, and offline tour assets are bundled.
- If you do not yet have an upload key and the app has never been published, create one locally with `keytool -genkeypair -v -keystore "$HOME\medstock-upload-key.jks" -alias medstock-upload -keyalg RSA -keysize 4096 -validity 10000`. Back it up in secure offline storage. For an app already registered in Play Console, use its existing upload key or follow Play Console's upload-key reset process; do not create a replacement casually.
- Manual message drafts are not sent by MedStock; review the recipient and content in your own email or messaging application before sending.


## Isolated authentication test clone

This branch builds a separate Android package named **MedStock Alert Test** (`com.medstock.alert.test`) with its own deep-link scheme (`com.medstock.alert.test://login-callback`). It is intended for isolated validation only. Do not connect it to the production Supabase project or production inventory; configure a dedicated test Supabase project before real sign-up/sign-in tests. Add the test callback URI to that test project's Auth redirect allow-list and configure its own Google OAuth credentials. The production `main` branch and production package identifier are unchanged.
