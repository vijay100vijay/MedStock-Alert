# MedStock Alert — reference APK parity batch 2

Reference: `MedStock-Alert-3_16_0-digest-debug.apk` (uploaded reference SHA-256: `56d6ce8834aa4415d119ef7a91b7307ee4cf8ba4e6acfa5dbee4fcac0c34a579`).  
Repair branch: `repair/v3.16.0-feature-parity`  
App version remains 3.16.0 (versionCode 13); package remains `com.medstock.alert`.

## Five requested parity areas

1. **Local-first stock entry and welcome close option**
   - Add-stock form opens without Google sign-in, organisation creation or organisation-role gates.
   - New stock and opening movement are persisted through the device-local save path.
   - Welcome screen has an explicit Close action; dismissal is remembered on this device.
   - The form itself has no Google/organisation gate for local use. Existing organisation staff-role restrictions remain in place for the organisation workspace.
2. **Legacy equipment fields**
   - Equipment records now accept and display Size, Manufacturing date and Expiry date alongside the newer location, warranty, calibration and maintenance fields.
   - Existing records retain their stored values; no destructive migration or field renaming is performed.
   - Equipment expiry is included in due panels and native reminder planning.
3. **Equipment row actions**
   - Equipment records have Edit, Renew and Delete actions.
   - Edit preserves existing renewal history and record identity.
   - Delete asks for confirmation and removes the selected local equipment record only.
   - Renewal supports expiry, calibration, maintenance and warranty dates and appends renewal history.
4. **Persistent equipment and certificate alert history**
   - Certificate expiry and equipment expiry/calibration/maintenance/warranty stages generate local read/unread alert records.
   - Duplicate alert stages are suppressed by record, event, stage and date.
   - Notification Centre, full-message view and expiry reminder history identify the correct record and event instead of labelling every alert as a medicine batch.
   - Mark-read actions persist locally.
5. **Exact Android alarm support**
   - Android build manifest includes user-controlled `SCHEDULE_EXACT_ALARM` special access; it does not request `USE_EXACT_ALARM`.
   - The app checks the Capacitor Local Notifications `checkExactNotificationSetting()` result before scheduling.
   - Exact scheduling is used only when Android reports `exact_alarm: granted`; otherwise it safely falls back to inexact reminders.
   - Settings provides an explicit Alarms & reminders setup action. No exact-alarm settings screen is opened automatically during app startup.

## Preserved behaviour

- Google OAuth remains Google-only.
- Device PIN remains 4–9 digits with salted PBKDF2/SHA-256.
- Existing notification permission flow and notification tap routing remain.
- Certificate/equipment records remain local-first.
- Password-protected backup from batch 1 remains AES-256-GCM with PBKDF2-SHA-256; old unencrypted JSON restore remains supported.
- Existing app mirrors `index.html`, `public/index.html` and `www/index.html` are kept byte-identical.

## Verification

Added/updated regression coverage:
- `scripts/feature-parity-regression-tests.js`: local-first stock form, equipment fields/actions, asset alert stages, exact-alarm permission detection, encrypted backup round-trip and mirror identity.
- `scripts/native-notification-regression-tests.js`: exact permission status display and explicit user-only settings flow.
- `scripts/native-notification-regression-tests.js`: exact permission status display and explicit user-only settings flow.
- `scripts/add-android-resources.js`: manifest permission generation.

The batch-specific feature-parity, native-notification, certificate, app, PIN, source-sync and stock/equipment regression checks passed in GitHub Actions. The full workflow was later interrupted by a GitHub runner shutdown during the long backup-restore suite, so the entire `test:logic` run is not marked fully green. Physical Android testing is still required for Alarms & reminders settings, exact scheduling after permission grant, equipment edit/delete/renew and local stock entry while signed out.

## APK workflow

The debug APK workflow now checks out the selected branch (`github.ref`) when manually dispatched. It is not configured to build intermediate APKs for every repair-branch commit. Dispatch it from `repair/v3.16.0-feature-parity` after the requested repair batches are complete. Before a Play Store release, review the `SCHEDULE_EXACT_ALARM` special-access use against current Play policy; this build does not request the more restricted `USE_EXACT_ALARM` permission.
