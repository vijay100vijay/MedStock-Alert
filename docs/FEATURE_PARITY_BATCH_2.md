# MedStock Alert — reference APK parity batch 2

Reference: uploaded MedStock Alert 3.16.0 debug reference APK.  
Repair branch: `repair/v3.16.0-feature-parity`  
App version remains 3.16.0 (versionCode 13); package remains `com.medstock.alert`.

## Five items from the original comparison checklist

1. **Reminder setup**
   - Settings reminder-help popup offers separate Alarms & reminders and Battery settings actions.
   - Android exact-alarm access is checked before exact scheduling. Exact alarms are used only when Android reports `exact_alarm: granted`; otherwise reminders safely remain inexact.
   - The manifest requests user-controlled `SCHEDULE_EXACT_ALARM`, not `USE_EXACT_ALARM`.
2. **Reminder on/off and asset catch-up**
   - Settings now has a single global on/off switch for stock, certificate and equipment reminders.
   - Reminder preferences and the enabled/disabled state persist locally.
   - Equipment expiry, calibration, maintenance and warranty dates, plus certificate expiry, are included in device reminder planning.
   - Missed and overdue certificate/equipment reminders use the same catch-up and overdue paths as stock reminders. Duplicate catch-up entries are suppressed.
3. **Certificate and Equipment Excel import/export**
   - Each page has its own XLSX export and XLSX import controls.
   - Import merges records: matching IDs or identifying fields update existing records; new rows are added; records absent from the workbook are not deleted.
   - Invalid rows are skipped with row numbers and reasons. Import is local-first and saved as one transaction.
   - Certificate renewal history and equipment care dates/history are preserved as JSON fields in the workbook.
4. **Sorting**
   - Certificate sorting by its existing date/name options remains available.
   - Equipment sorting now supports name, size, expiry date (nearest/farthest), calibration, maintenance and warranty.
5. **Optional MRP per unit**
   - Add Stock accepts an optional non-negative MRP per unit.
   - MRP is stored on the batch, displayed in inventory, and included in CSV/XLSX exports and imports.
   - Older import files without an MRP column preserve an existing batch's MRP; blank values in files that include the column can clear it.
   - Backup validation rejects invalid or negative MRP values.

## Additional parity work retained in this branch

- Local-first add-stock form and a remembered Close choice on the welcome screen.
- Equipment Size, Manufacturing date and Expiry date fields, Edit/Renew/Delete actions and expiry alerts.
- Persistent certificate/equipment alert history and duplicate suppression.
- Certificate and equipment local-save behaviour from batch 1.

## Regression verification

Passed in GitHub Actions:
- App, PIN setup and source-sync regression tests.
- Feature-parity tests, including MRP, Excel import/export, sorting, reminder toggle/catch-up and encrypted backup round-trip.
- Native notification and reminder-settings regression tests.
- Certificate and Google-only local-workspace regression tests.
- Expired-stock confirmation, sample-data and issue 13–15 regression tests.

The full `test:logic` job was later interrupted by a GitHub runner shutdown during the long backup-restore suite. This is recorded as interrupted, not as a full-suite pass. Physical Android testing is still required for exact-alarm settings, reminder delivery after permission grant, Excel import/export on device and MRP entry.

## APK workflow

The debug APK workflow checks out the selected branch (`github.ref`) when manually dispatched; it does not build intermediate APKs on every repair commit. Dispatch from `repair/v3.16.0-feature-parity` when the requested batches are complete. Before a Play Store release, review the `SCHEDULE_EXACT_ALARM` special-access use against current Play policy.
