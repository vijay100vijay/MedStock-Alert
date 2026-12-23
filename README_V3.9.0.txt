MEDSTOCK ALERT V3.9.0 – CLOUD-READY PROJECT PACKAGE

This is a deployable source package, not an already-live cloud service or final signed APK.
It extends the existing MedStock local app with a Supabase organisation workspace, versioned
cloud inventory snapshots, RLS SQL migration, a scheduled notification Edge Function,
Cloudflare Pages static assets, Capacitor wrapper files and a GitHub Actions debug-APK workflow.

START HERE: read START_HERE_V3.9.0.txt. For exact Windows steps read
DEPLOY_CLOUD_BACKEND_WINDOWS.txt. For Brevo/WhatsApp secrets read
EDGE_FUNCTION_SECRETS.example.txt and WHATSAPP_API_SETUP.txt.

Important limitations:
- You must create and configure your own Supabase, Brevo, Meta WhatsApp and GitHub accounts.
- No external API keys, passwords, WhatsApp templates or sender verification are included.
- Cloud database migration, Edge Function deploy, cron registration and real delivery tests
  only happen after you perform the account steps in the guides.
- The cloud inventory is currently a version-checked JSON snapshot per organisation (8 MB cap),
  not a high-scale relational record-by-record system. Back up often and test conflict handling.
- The GitHub workflow builds a debug APK only. It is not a signed Play Store release.
- Android deep links/OAuth inside the packaged app need additional configuration and testing.
- This is not a validated pharmaceutical regulatory system. Use controlled records only after
  your organisation has tested accuracy, permissions, backup, audit and recovery procedures.

Do not commit secrets, .env files, Meta tokens, Brevo keys, Supabase secret keys or Android
keystore files. Never paste credentials or OTPs into chat.
