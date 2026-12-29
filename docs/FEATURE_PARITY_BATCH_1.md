# MedStock Alert APK feature parity — batch 1

Branch: `repair/v3.16.0-feature-parity`  
Base: current `main` source, version 3.16.0  
Scope: comparison items 8, 7, 10, 1 and 2.

## Completed / confirmed

1. **Certificates remain local-first.** Certificate add, renew and delete operations use the local workspace save path. They do not require an organisation role or organisation membership.
2. **Equipment local workflow.** Adding equipment no longer requires Google sign-in, organisation creation or an organisation role. Equipment records include an optional Size field. A Renew action updates calibration, maintenance or warranty dates and appends a local renewal-history record.
3. **Password-protected backup.** New JSON backups use PBKDF2-SHA-256 (310,000 iterations) to derive an AES-256-GCM key. A random salt and IV are generated for each backup. The password is confirmed before export and is never stored by the app. Restore decrypts and authenticates the envelope before passing its data to the existing backup validator. Older unencrypted JSON backups remain restorable.
4. **Combined alerts.** The existing Notification centre already combines the stock expiry watchlist, low-stock alerts, equipment due/overdue dates and certificate due/expired dates. This was verified rather than duplicated.
5. **Sidebar shortcuts.** The existing sidebar already links to the main workspace pages and exposes the Notification centre unread-count badge. This was verified rather than duplicated.

## Safety and compatibility

- Existing local records and legacy equipment/product records remain supported.
- Equipment and certificate local saves bypass organisation-role cloud-write restrictions and persist to the device workspace.
- The encrypted backup password is not recoverable. Users must keep it separately from the exported file.
- Restore still validates all payload sections and rolls back if the device cannot persist the restored state.
- Existing plaintext JSON backups remain supported for backwards compatibility.
- App version remains 3.16.0; package ID and Android version code are unchanged in this batch.

## Regression checks

Passed:
- `scripts/feature-parity-regression-tests.js`
- `scripts/certificate-regression-tests.js`
- `scripts/google-only-local-workspace-regression-tests.js`
- `scripts/app-regression-tests.js`
- `scripts/source-sync-regression-tests.js`
- `scripts/build-input-validation-regression-tests.js`
- `scripts/preflight.js` (warning: installed Node.js is v22; Capacitor 9 Android builds require Node.js 24+)

The legacy large-fixture `backup-restore-regression-tests.js` started and printed its first two passes but the process was terminated by the current execution environment before completion. It is not marked fully passed. The new encrypted-backup test independently verifies successful round-trip, wrong-password rejection and tamper rejection.

## Not yet done

No APK has been built or installed in this batch. Physical Android-device tests are still required, especially encrypted backup creation and restore on a second device, equipment renewals, and local certificate/equipment saves while signed out or using a restricted organisation role.
