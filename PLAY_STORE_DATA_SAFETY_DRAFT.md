# MedStock Alert 3.13.0 — Google Play Data safety working draft

**Status: Draft only.** The Play Console owner must complete the form against the final signed AAB, every enabled app path, third-party SDKs and live backend configuration. This file is not a completed declaration or legal advice.

## Current data handling to verify against the final build

| Data / category | Examples | Purpose / handling |
|---|---|---|
| Personal information | Email address and account identifier used for sign-in; Google-provided display name when available | Authentication, account identification and organisation access |
| User-generated / app data | Product and medicine names, manufacturers, batch/lot numbers, manufacturing/expiry dates, quantities, prices, suppliers, warehouses, stock movements, discarded-stock history, equipment records, organisation names and memberships | Local inventory, optional cloud organisation sync, expiry management, reporting and access control |
| App activity / preferences | Alert state, reminder preferences, notification settings, organisation invitations and app settings | App operation, reminders, organisation administration and sync |
| Optional diagnostics | App version, platform, OS major version, fixed event category, fixed app-screen label, server timestamp and authenticated account identifier | Troubleshooting JavaScript errors only after the user enables diagnostics; the server allow-lists fields, rate-limits reports to 10/account/day and retains them for 30 days |
| Exported files | JSON/XLSX backups created at the user's request | User-controlled backup/export; saved or shared through the device |

The current app is an administrative inventory tool, not a patient-record system. Do not enter patient names, prescriptions, diagnoses or other patient-identifiable health information into inventory fields. Confirm whether the final app's use and claims require any additional Health declaration or policy classification.

## Local storage, cloud storage and sharing

- Local inventory is stored on the device and is not automatically uploaded just because the app is installed.
- When a user signs in and joins or creates an organisation, selected inventory and organisation records may be stored in the MedStock Supabase project for shared access.
- User-requested JSON/XLSX exports are saved/shared by the device and may then be stored outside MedStock.
- Email and WhatsApp actions open a pre-filled draft in the user's chosen app; the user reviews and sends it. The MedStock client does not send these drafts through provider APIs.
- Optional crash diagnostics are off by default and require the user to enable the Settings option while signed in. Only the fixed allow-listed fields are sent; raw error text, stack traces, passwords, reset tokens, TOTP codes, app PINs, medicine names, batch numbers, quantities, supplier details, inventory rows, patient data, email addresses and device identifiers are excluded.
- Android device notifications are optional. On supported Android versions the operating system presents the notification permission prompt; users can deny permission and later enable notifications from MedStock Settings or Android app settings. Verify the final manifest and Play Console permission disclosures against the signed AAB.
- Google provides OAuth identity; Supabase provides authentication, cloud database, access control and server functions. Confirm the hosting region and every SDK/provider included in the final AAB.

## Security, retention and deletion

- Cloud connections use HTTPS/TLS. Verify the final transport settings.
- The local nine-digit app PIN is a device screen lock, not encryption of local inventory or exported backup files. It is stored as a salted PBKDF2-derived hash (180,000 iterations). Do not claim those files are encrypted by the PIN.
- Organisation RLS and server-side role checks protect cloud records; verify current production policies and release backend configuration before submission.
- Optional diagnostics are automatically deleted after 30 days; account deletion also removes the account's crash reports.
- Users can request account deletion in the app and through the externally hosted deletion page. Deletion handles account-specific memberships/invitations and transfers or removes organisation records according to membership rules. Separate local/offline copies and user-exported files cannot be remotely recalled.
- Do not describe locally stored data as cloud-synchronised unless the user has signed in and joined/created a cloud organisation.

## Possible Play Console mapping — verify each field

- **Personal info / User IDs:** account email/identifier collected for authentication; diagnostics include the server-derived account identifier when the user has enabled reporting.
- **App info and performance / Diagnostics:** optional JavaScript runtime and unhandled-promise reports; not native Android process crash reporting.
- **App activity / other app interactions:** only include categories that the final SDK and app actually collect.
- **Data sharing:** disclose Google and Supabase service-provider processing; do not claim data is never shared if cloud services receive it.
- **Encryption in transit:** verify HTTPS/TLS for all network transfers.
- **Deletion:** disclose in-app and external account deletion paths and limitations for offline/exported copies.
- **Collection controls:** diagnostics are user opt-in and off by default.

## Required checks before submission

1. Inspect the final AAB's manifest, transitive SDK list and network behaviour.
2. Test account deletion with a disposable Google/email test account and a non-production organisation.
3. Confirm the exact Supabase hosting region, policies, diagnostics toggle and 30-day cleanup.
4. Add the real developer/support contact details to the published Privacy Policy and Play listing.
5. Publish and open the actual public HTTPS Privacy Policy and account-deletion pages in a signed-out browser.
6. Complete Data safety, App access, content rating, Health apps declaration, permissions declarations and listing in Play Console using the final shipped behaviour.

Do not submit this draft unchanged.
