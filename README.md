# MedStock Alert

**Version:** 3.16.0

MedStock Alert is a batch-wise pharmacy inventory and expiry-management app. It tracks products, batches, stock movements, low-stock levels, expiry reminders, discarded stock, equipment care, certificates for schemes and equipment, reports and backups.

## Android APK and source alignment — 3.16.0

The inspected APK manifest identifies `com.medstock.alert`, versionName `3.16.0`, versionCode `13`, and target SDK `37`. Its packaged application HTML still declares `MEDSTOCK_APP_VERSION='3.10.7'`. The tracked repository contains later authentication, device-PIN, inventory-safety and regression-test work, so the APK's older HTML was not copied over the editable source. The canonical `index.html` and its `public/` and `www/` mirrors now report 3.16.0; all three service-worker copies use cache generation `medstock-alert-v21`, matching the uploaded APK. Android builds default to versionCode 13. The APK's privacy and account-deletion pages also differ from the current tracked legal source, so those pages were preserved rather than overwritten. The generated Android wrapper and compiled native bridge remain build outputs; their editable inputs are the tracked Capacitor configuration and `scripts/` sources. Android WebView zoom is enabled to match the APK. The APK audit recovered the branded Android launcher artwork as tracked WebP assets and editable adaptive-icon/splash vector resources under `android-resources/`; `scripts/add-android-resources.js` installs them during Capacitor Android builds. The custom `MedStockSettingsPlugin` Java source template, Android backup/data-extraction XML and notification-icon vector are also tracked as separate files under `android-resources/`, not hidden only inside the resource-generation script.


## Measured APK similarity

The original APK-to-source comparison is documented in [`APK_SIMILARITY_AND_SOURCE_COVERAGE.md`](APK_SIMILARITY_AND_SOURCE_COVERAGE.md). The measured file-count match is 62.5% (including a semantically equivalent Capacitor config); the remaining differences are deliberate 3.16.0 improvements over the APK's embedded 3.10.7 app page and older legal pages. Source coverage and generated dependency handling are documented separately.

## Certificate tracking

Version 3.16.0 restores the Certificate page from the previously uploaded MedStock-Alert-3_16_0-digest-debug.apk reference. It tracks Scheme and Equipment certificates, issue dates, selectable 6/12/24/36/60-month renewal periods or manual expiry dates, expiry status, renewal history, and delete/renew actions. Expired certificates and certificates due within 90 days are surfaced in the Expiry alerts page. Certificate records are included in JSON backup/restore and the Certificates worksheet in Excel import/export. The feature is a record-keeping aid and does not verify certificate authenticity or determine regulatory renewal requirements. See docs/CERTIFICATE_MODULE_RECOVERY.md.

## Run on Windows

1. Install Node.js 24 or newer for the current Capacitor 9 build.
2. Download or clone this repository.
3. Double-click `START-MEDSTOCK.bat`.
4. Open `http://localhost:4173` if it does not open automatically.

The local-first app uses optional Google sign-in, a personal device profile and a 4–12 digit PIN. All inventory, certificates, equipment and stock history stay on this device. Organisation setup, invitations, staff directory/history, team alerts, DEMO alerts, cloud inventory sync and cloud backup-person features are disabled. Medicine expiry, low-stock, equipment and certificate alerts are gathered in one local Notification Centre. The app does not provide outbound email or WhatsApp messaging.

## Android Google OAuth redirect setup

The current Android project uses the native callback URI `com.medstock.alert://login-callback` (matching `capacitor.config.json` appId `com.medstock.alert`). Add that exact URI under **Supabase Dashboard → Authentication → URL Configuration → Redirect URLs** before testing Google sign-in. The APK shown in the December 26 audit requested the older URI `com.medstock.alert.audit://login-callback`; add that legacy URI temporarily only if that older APK still needs to be supported.

The Supabase Auth logs show successful Google provider authentication and a successful Auth callback response. The `http://localhost:4173/` value in those log entries is the HTTP `Referer`; it is not, by itself, proof of the final redirect destination. To make Android return to the installed app, the exact native URI `com.medstock.alert://login-callback` must be present in the production Supabase project's **Authentication → URL Configuration → Redirect URLs** allow-list. The app verifies that it requests this URI, but only Supabase Auth's allow-list decides whether it accepts the redirect. A matching `redirect_to` in the app-generated authorization URL does not prove the server accepted it.

For production, the Site URL should be the real hosted HTTPS MedStock site, not `http://localhost:4173`. The native callback still needs its own exact Redirect URLs entry. Do not add the Android custom-scheme URI as Google's provider callback.

In Google Cloud OAuth client settings, keep the authorised redirect URI as the Supabase callback:
`https://xvsagsfuejuzfkkysdgv.supabase.co/auth/v1/callback`.

## Account access

- The Android app offers Google OAuth only; email/password sign-in and email OTP controls are removed from the app.
- Google sign-in is used for account access only. Inventory, certificates and equipment remain local; organisation membership, invitations, shared inventory and cloud sync are disabled.
- Settings contains **Delete my MedStock account**, a privacy-policy link, and a link to the external account deletion page.
- The external page supports Google OAuth and email/password sign-in and requests deletion through the deployed `delete-account` Edge Function. Google OAuth requires the exact hosted deletion-page URL in the Supabase Authentication redirect allow-list; email/password sign-in does not use that redirect. If a user owns an organisation with other members, ownership is transferred. An organisation with no other members is deleted with its shared records.
- Existing devices may retain offline local copies and files already exported by users; remote account deletion cannot recall those files or messages already delivered.

## Privacy policy and external deletion page

The static hosting output is `public/`. Publish both:
- `https://YOUR-HOST/privacy.html`
- `https://YOUR-HOST/delete-account.html`

After the exact hosting domain is known, add the external deletion page URL to Supabase **Authentication → URL Configuration → Redirect URLs**. The exact URL is used as the OAuth redirect. Enter the privacy URL and external deletion URL in Play Console. Update the policy's contact information to match the developer support contact used in the Play listing before public release.

## Source ZIP validation

The `main` branch is the canonical current source. The GitHub Actions workflow **MedStock Alert 3.16.0 source archive (no APK)** checks out `main` directly, restores and prepares the offline Watch Tour media, builds the bundled browser libraries and native bridge, runs preflight and regression checks, generates the Capacitor Android project, and packages the complete source tree as a downloadable ZIP artifact. The source artifact is retained for 14 days. GitHub Actions run the regression scripts in six parallel groups using `npm run test:logic:parallel`; `npm run test:logic` remains available as the sequential local-development command. This source-only workflow does not compile or sign an APK/AAB. The Android project is generated by Capacitor during the build and is not committed as generated build output. The 3.16.0 APK-to-source inventory is documented in `docs/APK_3.16.0_RECOVERY_INVENTORY.md`.

The signed release APK/AAB workflow is **manual only** and requires the explicit `build_release_artifacts=yes` input. It does not run on source commits. Keep using **MedStock Alert 3.16.0 source archive (no APK)** for source validation and ZIP packaging. Do not approve signed release artifacts until you explicitly decide to start a Play release.

## Supabase source and deployment

The `supabase/migrations/` directory tracks the 36 migrations currently recorded by the active MedStock Supabase project. The deployed scheduled worker source is in `supabase/functions/medstock-scheduler/`, and `supabase/config.toml` records the live JWT-verification settings for all four deployed Edge Functions. See `SUPABASE_SOURCE_SYNC_AUDIT.md` for the source-sync details and remaining Supabase dashboard advisories.

## Google Play production release

A Play Store release requires a production-signed Android App Bundle (.aab), a persistent, securely backed-up upload key, a monotonically increasing version code, Play Console registration, Data safety declarations, content rating, app access instructions, screenshots, listing details, and completion of any applicable testing tracks.

Capacitor 9 targets Android API 37. This is above the current Google Play target requirement of API 36 for new apps and updates from 31 August 2026. Keep Capacitor and Android SDK configuration aligned rather than manually lowering the target SDK.

Do not commit a keystore, key password, or Supabase service-role key. MedStock does not require email-provider or WhatsApp-provider API credentials. This project signs release APKs locally with `npm run android:build:release`; signing keys and passwords are not stored in GitHub Actions or the repository.

## Notifications and reminders

The single Notification Centre brings together medicine expiry, low-stock, equipment-care and certificate alerts. Android device reminders can be enabled or disabled in **Settings → Expiry reminders**. Default medicine reminder stages are 1, 3, 7, 30, 45 and 90 days before expiry; each batch can retain its own reminder choices. Grouped notifications show a short summary and, when expanded, up to eight individual records with names and due-date details. Expired medicine notices warn **Do not use or dispatch it**.

Android permission is requested before scheduled device reminders are enabled. If permission is denied, reminders remain off until the user chooses **Allow** in Settings. When Android has permanently denied the prompt, the app opens its notification settings so the user can enable permission there. Exact scheduling is used only when Android grants the user-controlled **Alarms & reminders** access; otherwise reminders use inexact scheduling and Android may delay delivery. Battery saver, manufacturer policies and notification settings can also affect delivery, so the app does not guarantee an exact arrival time.

The app does not provide manual or automated email or WhatsApp messaging from within the app. Users may export records and separately share them using their own device apps; those apps handle the shared content under their own terms and privacy notices.

The Supabase project is in EU West (Ireland); choose a different regional architecture before production if India-only data residency is required.

## Security notes

- Local inventory uses browser/device storage. The mandatory 4–12 digit app PIN is a device screen lock, not encryption of the inventory database or exported backups. It is stored as a salted PBKDF2-derived hash.
- Never put Supabase service-role/secret keys or signing keystores in browser code, source control, GitHub uploads, or chat.
- To build a locally signed release APK without uploading signing material, run `npm run android:build:release` from Windows PowerShell. The script asks for your local keystore path, key alias, and passwords through interactive prompts, then passes credentials to Gradle only through temporary process environment variables. It verifies the final APK signature and certificate fingerprint, checks that x86/x86_64 are absent, and confirms the Google sign-in, Excel import, and offline tour assets are bundled.
- If you do not yet have an upload key and the app has never been published, create one locally with `keytool -genkeypair -v -keystore "$HOME\medstock-upload-key.jks" -alias medstock-upload -keyalg RSA -keysize 4096 -validity 10000`. Back it up in secure offline storage. For an app already registered in Play Console, use its existing upload key or follow Play Console's upload-key reset process; do not create a replacement casually.
- 
The current 3.16.0 local-only source disables the previous cloud team inbox, DEMO alerts, team action acknowledgements, backup-person assignment, staff audit view and organisation-scoped Realtime. Phase 1–3 local-only regression tests verify those features remain disabled.
