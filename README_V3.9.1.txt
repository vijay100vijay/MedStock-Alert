MEDSTOCK ALERT V3.9.3

This version includes scheduler reliability improvements and a local preflight check.

Changes:
- Timezone-aware daily report activity dates (default Asia/Kolkata).
- Daily full report includes pending and reviewed cloud in-app notifications.
- Same-day daily report recovery after a scheduler interruption.
- Compare-and-set retry claims to reduce duplicate concurrent retry attempts.
- Pinned @supabase/supabase-js to 2.121.0.
- Added `npm run preflight` for local static verification.

Run:
1. Install Node.js 18 or later for the local MedStock server.
2. Extract the package.
3. Run `npm run preflight` to verify local project consistency.
4. Run `START-MEDSTOCK.bat` to open the local application.

Cloud deployment remains account-specific: apply the SQL migration, deploy the Edge Function,
set provider secrets, register Cron/Vault and test real provider delivery in the correct project.
Read DEPLOYMENT_STATUS_AND_REQUIRED_ITEMS_V3.9.3.txt before production setup.
