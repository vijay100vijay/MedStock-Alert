# MedStock Alert 3.16.0 source archive workflow

The current editable MedStock Alert 3.16.0 project is maintained on both `main` and `repair/v3.10.7-sequential`. The source-only workflow packages the repair branch to keep its tested source selection explicit.

## Run it from GitHub Actions

1. Open the repository's **Actions** tab.
2. Choose **MedStock Alert 3.16.0 source archive (no APK)**.
3. Select **Run workflow**.

This default-branch entry calls the reusable source-only workflow stored on `repair/v3.10.7-sequential`. That workflow checks out the integrated 3.16.0 source, runs the regression suite and dependency audit, and packages the tracked project into the `MedStock-Alert-source` artifact. It does not compile, sign, or upload an APK or AAB.

The source artifact retention is configured for 14 days. Download it from the completed workflow run's **Artifacts** section.

## Browse the editable project directly

The default `main` branch and `repair/v3.10.7-sequential` now contain the same integrated 3.16.0 app source, including the organisation team inbox, Owner-only DEMO alerts, staff/audit view, backup-person assignment, Realtime updates and Phase 1–3 regression tests. The default branch also retains this workflow launcher and guide.

The APK source-recovery audit is in `APK_3.16.0_SOURCE_ALIGNMENT_AUDIT.md`; the detailed source map is in `docs/APK_3.16.0_RECOVERY_INVENTORY.md`.
