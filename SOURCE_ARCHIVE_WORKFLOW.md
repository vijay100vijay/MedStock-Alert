# MedStock Alert 3.16.0 source archive workflow

The current editable 3.16.0 project is maintained on branch `repair/v3.10.7-sequential`.

## Run it from GitHub Actions

1. Open the repository's **Actions** tab.
2. Choose **MedStock Alert 3.16.0 source archive (no APK)**.
3. Select **Run workflow**.

This default-branch entry calls the reusable source-only workflow stored on `repair/v3.10.7-sequential`. That workflow explicitly checks out the repair branch, runs the source validation/regression suite and dependency audit, and packages the tracked project into the `MedStock-Alert-source` artifact. It does not compile, sign, or upload an APK or AAB.

The source artifact retention is configured for 14 days. Download it from the completed workflow run's **Artifacts** section.

## Browse the editable project directly

Switch the repository branch selector to `repair/v3.10.7-sequential`. The root `index.html`, `scripts/`, `android-resources/`, `supabase/`, package manifests, tests, and Android/Capacitor build configuration are the editable source. The main branch remains an older 3.10.x snapshot and is not the current 3.16.0 source.

The APK source-recovery audit is in `APK_3.16.0_SOURCE_ALIGNMENT_AUDIT.md`; the detailed source map is in `docs/APK_3.16.0_RECOVERY_INVENTORY.md`.
