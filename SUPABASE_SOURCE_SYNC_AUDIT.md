# MedStock Alert — Supabase / GitHub source audit

Audit date: 28 December 2026
Repository branch: `repair/v3.10.7-sequential`
Supabase project: `xvsagsfuejuzfkkysdgv` (MedStock-Alert, EU West)
Application version: 3.13.0

## Source synchronization completed

- Recovered SQL from the active database's `supabase_migrations.schema_migrations` table and created one canonical file for each of its 35 applied versions.
- Preserved nine previous migration source variants under `supabase/migration-drafts/previous-source-files/`; these are outside the executable migrations directory.
- Added the missing deployed `medstock-scheduler` Edge Function source (live version 9).
- Added `supabase/config.toml` with the live JWT-verification choices for all four deployed Edge Functions.
- Verified that the tracked `device-approval`, `delete-account` and `medstock-crash-report` function sources match the deployed contents.
- Incremented service-worker cache v16 to v17 in root, public and Capacitor web mirrors.
- Fixed first-time privacy acceptance so it continues to account sign-in, while saved sessions and OAuth callbacks do not display a duplicate welcome screen.
- Added regression coverage for migration history, scheduler source/configuration, app mirrors and service-worker cache synchronization.

No production database migrations or Edge Functions were changed or redeployed by this source synchronization.

## Items still requiring attention outside GitHub

Latest Supabase project checks returned these warnings:

1. **Leaked Password Protection is disabled.** Enable it in Supabase Auth security settings. This is a dashboard setting, not a source file.
2. **`public.create_organization_demo_alert(uuid)` is SECURITY DEFINER and executable by authenticated users.** Its function body checks that the caller is an active organisation Owner, and the current app HTML does not call it. Review whether the RPC should remain available; revoke authenticated execute if it is not a supported feature.
3. **RLS-enabled tables with no user policies** include device approval/session, crash-report and invite tables. These are currently designed for server-side/service-role access; do not add broad client policies just to silence the linter.
4. **Three foreign-key index suggestions** affect organisation audit/member tables. Review query patterns before adding indexes.
5. **Eight unused-index suggestions** were reported on the new project. They may simply be indexes not used yet; do not drop them solely from a fresh usage snapshot.

## Verification limitations

GitHub Actions was triggered by the source commits but jobs failed before starting any steps. GitHub returned no step logs or source-ZIP artifact, so the automated test suite and ZIP artifact are **not** marked as passed/generated. The source consistency checks are recorded in `scripts/source-sync-regression-tests.js`; rerun Actions after resolving the runner/workflow startup issue.

The supplied APK's HTML bundle reports `MEDSTOCK_APP_VERSION='3.10.7'` even though its filename identifies it as 3.13.0. The repository app/package identity is aligned to 3.13.0; the APK itself was not modified or rebuilt.

The APK's `forgotAppPin()` reset path calls a cache-clearing routine that explicitly warns local phone stock will be deleted. That destructive reset was not copied into the source. A safe PIN recovery process needs separate account re-verification and data-preservation design.

Vaccine-specific cold-chain functions (temperature logs/excursions, VVM and open-vial handling) were not found in the inspected APK or current app source. They remain a product-development gap, not an omitted source upload.
