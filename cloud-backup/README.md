# Cloud backup test setup

This implementation is designed to remain on the `cloud-backup-test` branch until all checks pass.

## Automatic backup flow

1. The app saves inventory locally first.
2. After each successful save, Google sign-in, and app resume, it queues an encrypted snapshot upload. It also rechecks while the app remains in the foreground.
3. The app stores only the latest encrypted snapshot pointer and its SHA-256/size/time/time-zone metadata in Supabase.
4. A Supabase Cron job checks every 15 minutes. For each user, it calculates that user's local calendar date and creates at most one immutable daily archive when a newer verified snapshot exists than the latest archived snapshot.
5. A daily archive is inserted and re-downloaded/hash-verified before retention pruning. The latest 30 successful daily archives are retained.

No manual backup button is required. The app must have been used online at least once since the previous archived snapshot for the server to have a newer snapshot to archive. If the app is inactive or uninstalled, the last valid archive is preserved; missing days do not create duplicate copies.

The Cron job is configured on the Auth-Test Supabase project only. Supabase Free projects can pause after a prolonged period of inactivity, so this scheduler is not a substitute for an independent paid availability guarantee.

## Current storage fallback

If all R2 environment values are absent, the app uses the private Supabase Storage bucket. If only some R2 values are set, R2 operations fail closed. It must never silently route a partially configured R2 account to a different bucket.

## Optional Cloudflare R2 setup

A real Cloudflare account and bucket are required. Do not use a fake account. The account owner must complete any identity, email, or payment-method checks requested by Cloudflare. Choose the R2 Standard storage class; do not enable paid overages.

1. Create a private R2 bucket, for example `medstock-alert-backups`.
2. Create an R2 API token restricted to Object Read & Write for this one bucket.
3. In the Supabase Auth-Test project, add these Edge Function secrets (do not put them in the APK or GitHub):
   - `R2_ACCOUNT_ID`
   - `R2_ACCESS_KEY_ID`
   - `R2_SECRET_ACCESS_KEY`
   - `R2_BUCKET_NAME`
4. Configure the bucket CORS rule using `cloud-backup/r2-cors.json`.
5. Verify a signed PUT, GET, and DELETE against a disposable test object before moving any real user backups to R2.

The secret values are intentionally not stored in this repository. R2 is not connected until the bucket and the four secrets are configured in the test project.

## Free-storage sizing

The R2 Free allowance is finite. Thirty thousand retained versions (1,000 users × 30 daily versions) reach 10 GB only when the average stored snapshot is about 333 KB. A safer 8 GB planning target gives about 266 KB per snapshot. Real data sizes, object versions, failed-upload retries, and provider accounting can change the actual amount. The code does not truncate a backup to fit: when storage is full, the newest backup fails safely and existing valid backups remain.

## Android timing limitation

The daily archive is made by the server-side Cron job, not an Android alarm. The Cron job checks every 15 minutes and uses the stored IANA time zone, so the archive is usually created shortly after local midnight. This avoids the unreliable promise of an exact 00:00 Android execution while the app is suspended. A latest snapshot cannot include edits that were never uploaded before the app was closed or uninstalled.
