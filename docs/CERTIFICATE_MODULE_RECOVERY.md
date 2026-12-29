# Certificate module restoration

Restored from the embedded web application in `MedStock-Alert-3_16_0-digest-debug.apk` uploaded on 29 December 2026. The earlier APK included a Certificate sidebar page that was missing from the current 3.16.0 source.

The page tracks Scheme and Equipment certificates, issue dates, renewal intervals (6, 12, 24, 36 or 60 months), manually entered expiry dates, renewal history, delete/renew actions, category filtering and expiry status. Records are stored in the same app state and included in full JSON backups, Excel export and Excel import. The Expiry alerts page also shows certificates that are expired or due within 90 days.

This module is for record keeping. It does not independently validate certificate authenticity or determine regulatory renewal requirements.
