# MedStock Alert – Google Play Data safety working draft

**Status: Draft for review, not a completed Play Console declaration.** The Play Console owner must answer the Data safety form based on the final shipped build, enabled features, live provider configuration, and any additional SDK behavior. Do not submit this draft without checking every item.

## Data categories the shipped app appears to handle

| Data category | Examples in MedStock | How it is used |
|---|---|---|
| Personal info | Google account email, account identifier, and basic display name when supplied by Google | Sign-in, account identification, and organisation access |
| Contact info | Notification recipient email addresses and WhatsApp phone numbers entered by an organisation user | User-configured email and WhatsApp delivery |
| Other user-generated / app data | Product names, manufacturers, batch numbers, manufacturing/expiry dates, quantities, prices, suppliers, warehouses, stock movements, discarded-stock history, equipment records, organisation names and memberships | Core inventory, expiry management, stock history, reporting, access control |
| App activity / operational records | Expiry alert state, reminder preferences, notification delivery attempts/results, organisation invitations and app settings | Reminders, sync, administration and delivery status |
| App performance / diagnostics (optional) | App version, platform, operating-system major version, fixed app-section label, event category, timestamp and Supabase account identifier | Troubleshooting JavaScript runtime errors when the user opts in; maximum 10 reports per account per day; deleted after 30 days |
| App information created by the user | JSON/XLSX exports and locally stored inventory | User-requested backup/export and offline use |

The app is not designed to collect patient names, prescriptions, diagnoses, or patient-identifiable health information. Users should not enter patient data into inventory fields.

## Local data vs cloud data

- Local inventory is stored in browser/device app storage. Local mode does not automatically upload inventory to Supabase.
- The optional local desktop server keeps Brevo and WhatsApp configuration, a local inventory snapshot for the WhatsApp scheduler, and delivery-ledger state in the current computer user's MedStock app-data directory. It binds to 127.0.0.1.
- When a user signs in and joins or creates an organisation, selected inventory, membership, invitation, alert/notification and sync records are stored in the MedStock Supabase project (EU West / Ireland).
- JSON/XLSX backup files are generated only when users request an export; those files are saved/shared by the device and may then be stored outside MedStock.
- Optional crash diagnostics are sent only after a user enables the Settings toggle and only while signed in. Disabling the toggle stops future reports. Reports contain no stack trace, error message, medicine/inventory fields, passwords, authenticator codes or app PINs.

## Service providers and sharing

- **Google:** authentication and identity.
- **Supabase:** authentication, cloud database, access control, and server-side functions.
- **Mailjet:** optional cloud expiry reminder email delivery. Relevant reminder content and recipient email addresses are sent when cloud email delivery is configured.
- **Brevo:** optional local desktop email delivery. Relevant reminder content and recipient email addresses are sent when configured by the local operator.
- **Meta WhatsApp Business Platform:** optional WhatsApp alerts/reports. Recipient phone numbers and approved template/document content are sent when the organisation/local operator enables WhatsApp sending and confirms appropriate recipient opt-in.

MedStock does not intentionally sell user data and does not include an advertising SDK or general app analytics SDK in its declared package dependencies. It includes optional first-party crash diagnostics (off by default) implemented through the existing Supabase backend. The diagnostic function receives only an allow-listed event category, app version, platform, OS major version and app-section label; it does not receive raw error text, stack traces, inventory data or credentials. Supabase processes and stores the report with the account identifier for a maximum of 30 days. Confirm this against the final build and provider configuration before submission.

## Security and encryption statements

- Cloud service connections use HTTPS/TLS.
- Local browser inventory and exported backup files are not encrypted by the six-digit app PIN. The PIN is a screen lock, not database encryption.
- Desktop provider configuration files are stored outside the repository in the local app-data directory with restrictive file permissions where supported by the OS. Do not describe those files as encrypted.
- The app uses Supabase organisation-level Row Level Security for cloud data. Verify all RLS policies and role access in the final production project.

## Deletion and retention

- Optional crash reports are automatically deleted after 30 days. Turning diagnostics off stops future reporting but does not immediately erase reports already sent; deleting the associated account cascades to its crash reports.

- Users can request account deletion in the app or through the external public account-deletion webpage.
- Account deletion removes the authenticated Google account and account-specific memberships, notification rows and invitations. Organisations owned by the deleting user are transferred to another existing member when possible; an organisation with no other members is deleted with its associated cloud records.
- Another device must reconnect and verify the revoked session before its cached local inventory, PIN and pending notifications can be cleared. Offline devices cannot be remotely reached.
- User-exported files and email/WhatsApp messages already delivered cannot be remotely recalled. Providers may retain protected backups/security logs according to their policies.

### Suggested Play Console mapping for optional crash diagnostics

Only answer these items as collected for the final release if the diagnostics toggle and production function are included in that build:

- **App info and performance → Crash logs / Diagnostics:** collected optionally after the user enables the Settings toggle; used for app troubleshooting.
- **Personal info → User IDs:** the Supabase account UUID is attached to each report for per-account rate limiting and account-deletion cleanup.
- **Collection condition:** reports are sent only when the toggle is on and the user is signed in. The default is off.
- **Service provider:** reports are processed and stored by the existing MedStock Supabase backend; do not describe them as public or sold.
- **Encryption in transit:** reports use HTTPS/TLS.
- **Retention:** reports are automatically deleted after 30 days; deleting the associated account cascades to its reports.
- **Not included:** raw crash messages, stack traces, passwords, authenticator codes, app PINs, product names, batch numbers, quantities, suppliers, inventory records, patient information and device identifiers.
- **Important limitation:** the current implementation captures JavaScript runtime errors and unhandled promise rejections, not native Android process crashes.

## Before completing Play Console

1. Verify the final APK/AAB manifest, SDK list, and all third-party SDKs (including transitive dependencies).
2. Test account deletion with a separate Google test account and a non-production organisation.
3. Verify Mailjet, Brevo and Meta WhatsApp are actually configured for the release; remove statements for any provider that is not included or used.
4. Confirm Google OAuth, Supabase, provider privacy terms and the app's actual region/hosting configuration.
5. Insert the real developer/privacy contact details into the published policy and Play listing.
6. Enter the privacy-policy URL and external account-deletion URL in Play Console.
7. Answer all Play Console questions about collection, sharing, processing, encryption in transit, account deletion and data retention accurately. The exact answers may differ for local-only vs cloud-enabled use, so consider every feature shipped in the app.

This document is an internal engineering draft and does not replace legal review or the Play Console's official Data safety questionnaire.