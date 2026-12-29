# Google-only login and local-first MedStock workspace

The MedStock Android app offers Google OAuth as its only sign-in method. Email/password sign-in and email OTP are not part of the app interface.

After Google sign-in, first-use setup asks for a profile name and a nine-digit device PIN. The profile name is shown in the sidebar and can be edited there. The PIN is stored as a salted PBKDF2 hash with a slow verification work factor; the plaintext PIN is never stored. The PIN is an app screen lock, not encryption for local inventory or exported backups.

Inventory, batches, movements, discarded stock, expiry alerts, equipment dates and certificates remain stored on the device. Normal Google sign-out clears only the session and active organisation pointer; it must not delete local stock or backups. Explicit account deletion remains a separate, server-confirmed action and clears local app data only after the server confirms deletion.

The sidebar contains a single Notification Centre. It combines new and reviewed medicine-expiry alerts, low-stock alerts, equipment-care due dates, certificate expiry/review dates and shared team-alert actions when an organisation workspace is active. Android device reminders remain separately controlled by notification permission and reminder-stage settings.

The simplified Settings page retains light/dark theme, font size, low-stock threshold, default expiry reminders, Android reminder permission, nine-digit PIN management, privacy and account deletion, guided tours, support, JSON backup/restore, Excel import/export, sample-data tools and the explicit local-data deletion control. Obsolete organisation/staff administration and manual email/WhatsApp delivery controls are not shown there.

## Important security and data notes

- Keep a current JSON backup before changing phones, restoring data or using the Replace import mode.
- The PIN prevents casual access to the app screen but does not encrypt local data.
- Android notification permission and device battery optimisation can affect reminder delivery.
- Review expired medicine before dispatch; the app must continue to block expired-stock dispatch.
