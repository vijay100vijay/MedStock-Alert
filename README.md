# MedStock Alert

**Version:** 3.10.7

> **Current 3.16.0 source:** The maintained 3.16.0 project source is on branch `repair/v3.10.7-sequential`. Switch to that branch to browse the current files. From the Actions tab, run **MedStock Alert 3.16.0 source archive (no APK)** to validate and package that branch's source. This source archive workflow does not build an APK. The main branch is an older 3.10.x snapshot and is not the current 3.16.0 source.


MedStock Alert is a batch-wise pharmacy inventory and expiry-management app. It tracks products, batches, stock movements, low-stock levels, expiry reminders, discarded stock, equipment care, reports and backups.

## Run on Windows

1. Install Node.js 24 or newer for the current Capacitor 9 build.
2. Download or clone this repository.
3. Double-click `START-MEDSTOCK.bat`.
4. Open `http://localhost:4173` if it does not open automatically.

The local server serves the desktop app only. Automated email and WhatsApp provider APIs and background message automation have been removed; manual sharing opens the user's installed apps.

## Android Google OAuth redirect setup

The current Android project uses the native callback URI `com.medstock.alert://login-callback` (matching `capacitor.config.json` appId `com.medstock.alert`). Add that exact URI under **Supabase Dashboard → Authentication → URL Configuration → Redirect URLs** before testing Google sign-in. The APK shown in the December 26 audit requested the older URI `com.medstock.alert.audit://login-callback`; add that legacy URI temporarily only if that older APK still needs to be supported.

The Supabase Auth logs show successful Google provider authentication and a successful Auth callback response. The `http://localhost:4173/` value in those log entries is the HTTP `Referer`; it is not, by itself, proof of the final redirect destination. To make Android return to the installed app, the exact native URI `com.medstock.alert://login-callback` must be present in the production Supabase project's **Authentication → URL Configuration → Redirect URLs** allow-list. The app verifies that it requests this URI, but only Supabase Auth's allow-list decides whether it accepts the redirect. A matching `redirect_to` in the app-generated authorization URL does not prove the server accepted it.

For production, the Site URL should be the real hosted HTTPS MedStock site, not `http://localhost:4173`. The native callback still needs its own exact Redirect URLs entry. Do not add the Android custom-scheme URI as Google's provider callback.

In Google Cloud OAuth client settings, keep the authorised redirect URI as the Supabase callback:
`https://xvsagsfuejuzfkkysdgv.supabase.co/auth/v1/callback`.

## Account access

- MedStock supports Google OAuth and verified email/password accounts.
- Organisation membership and role permissions control cloud inventory access.
- Local inventory remains on the device; cloud sync requires Google sign-in and an organisation workspace.
- Settings contains **Delete my MedStock account**, a privacy-policy link, and a link to the external account deletion page.
- The external page supports Google OAuth and email/password sign-in and requests deletion through the deployed `delete-account` Edge Function. Google OAuth requires the exact hosted deletion-page URL in the Supabase Authentication redirect allow-list; email/password sign-in does not use that redirect. If a user owns an organisation with other members, ownership is transferred. An organisation with no other members is deleted with its shared records.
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
