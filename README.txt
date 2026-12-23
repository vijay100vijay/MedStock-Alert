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
