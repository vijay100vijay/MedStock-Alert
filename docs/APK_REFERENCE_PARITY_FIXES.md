# MedStock Alert — reference APK parity fixes

This source-only repair pass addresses the remaining differences identified by comparing the current v3.16.0 APK with the supplied reference APK.

## Changes

- Kept Google OAuth as the app sign-in method, but removed the extra cloud-organisation and cloud-role gates from local stock and equipment entry. Local inventory remains device-first; cloud organisation setup is not required to record stock or equipment locally.
- Restored equipment `size`, `mfgDate` and `expiryDate` while retaining model, manufacturer, serial number, location, warranty, calibration and maintenance details. Existing legacy fields are read and displayed without destructive migration.
- Added equipment Edit, Renew and Delete actions. Renewals update the active expiry date and retain a renewal-history entry. Deleting equipment does not erase saved notification history.
- Extended saved in-app alerts to include equipment expiry/care events and certificate expiry events. Notification Centre uses saved record type, name and event instead of treating every alert as a medicine batch.
- Added item-level multi-line detail to grouped Android notifications using the Local Notifications `largeBody` field, including missed-reminder catch-up notifications.

## Android reminder timing decision

The app continues using idle-aware **inexact** Android notifications. It does not add `SCHEDULE_EXACT_ALARM` or `USE_EXACT_ALARM`. Exact-alarm access is not pre-granted to most new Android 14+ installs and Google Play restricts `USE_EXACT_ALARM` to qualifying core alarm/timer/calendar use cases. MedStock's reminders are important but are not a dedicated alarm-clock or calendar function. Settings explains that battery/idle restrictions can delay delivery and retains the battery-settings recovery shortcut.

## Validation

- `npm run test:logic` — full source regression suite.
- `node scripts/preflight.js` — source mirrors, Capacitor config, pinned dependencies and client-secret scan.
- No APK or AAB is built or signed by this source-only repair.
- Physical Android testing is still required for OAuth, equipment CRUD, notifications, Doze behaviour and upgrade-with-data-preserved.
