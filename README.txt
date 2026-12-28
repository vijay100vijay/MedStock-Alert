ARCHIVED HISTORICAL SNAPSHOT — NOT THE CURRENT RELEASE GUIDE

This file points to v3.9.3/v3.9.5 setup notes. It is not the active project README.

The current MedStock Alert source is v3.13.0. For present-day code, deployment, authentication, security and test status, use README.md, SUPABASE_SOURCE_SYNC_AUDIT.md, ANDROID_DEVICE_TEST_MATRIX.md and PLAY_STORE_RELEASE_SETUP.md. Do not treat statements or setup steps below as current without rechecking them.

--- HISTORICAL CONTENT BELOW ---

MEDSTOCK ALERT V3.9.3

Start with START_HERE_V3.9.3.txt.
Live backend status: DEPLOYMENT_STATUS_AND_REQUIRED_ITEMS_V3.9.3.txt.
Latest changes: CHANGELOG_V3.9.3.txt.

The connected Supabase project has seven RLS-protected tables, a deployed scheduler Edge Function, an encrypted Vault scheduler secret and an active one-minute Cron job. A direct scheduler test returned HTTP 200 and scheduled runs are succeeding.

Still required before production use:
- Sign in and create an organisation; add non-sensitive test stock to verify cloud sync and conflict handling.
- Trigger a test expiry reminder to verify the cloud notification inbox.
- Configure SMTP/OTP and Google OAuth if those login methods are needed.
- Add Brevo and Meta WhatsApp credentials, approved templates and opted-in recipients before enabling automatic messages.
- Build and test the Android APK as the final step.

Never put secret keys, provider tokens, passwords, OTPs or Android signing keys in the app, repository, or chat.
