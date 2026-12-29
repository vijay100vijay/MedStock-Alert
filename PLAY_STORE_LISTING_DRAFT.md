# MedStock Alert 3.13.0 — Play Store listing and submission draft

**Status:** Draft for Play Console entry. Not yet submitted or approved. Keep the listing consistent with the actual signed AAB and public website.

## Store listing

**App name:** MedStock Alert

**Short description (under 80 characters):**
Manage medicine batches, stock movements and expiry alerts.

**Full description:**

MedStock Alert helps pharmacies and authorised healthcare teams manage medicine inventory by batch and monitor expiry dates.

Record products, manufacturers, batch or lot numbers, quantities, suppliers and expiry dates. Review stock levels, upcoming expiry alerts, stock movements, returns and discarded-stock history. Keep equipment-care records and review inventory reports.

Import or export inventory using Excel files. Create local backups and restore records when needed. Optional organisation access supports shared cloud records when users sign in and their organisation is configured. Device reminders depend on Android notification permissions and system settings.

MedStock Alert is an administrative inventory tool. It does not provide medical advice or diagnosis, prescribe or dispense medicines, assess whether a medicine is safe or suitable for use, or replace product labelling, professional judgement, storage procedures or regulatory controls.

Use the app for inventory records only. Do not enter patient names, prescriptions, diagnoses or other patient-identifiable health information.

Local inventory and exported files are not encrypted by the nine-digit app PIN. The PIN is stored as a salted PBKDF2-derived hash (180,000 iterations); it is a device screen lock, not data encryption. Cloud features require the appropriate account and organisation configuration.

## Screenshot capture plan

Capture real screenshots from the final signed 3.13.0 build on physical Android phones. Use demo/test records only, with no real names, email addresses, organisation identifiers, patient information, or live inventory.

| Order | Screen to capture | Suggested caption |
|---|---|---|
| 1 | Dashboard | Review inventory and expiry at a glance |
| 2 | Batch-wise inventory | Find products, batches and quantities |
| 3 | Batch details / stock action | Review batch information before recording a movement |
| 4 | Returns / stock history | Trace receipts, issues, returns and adjustments |
| 5 | Expiry alerts | Identify batches that need review |
| 6 | Discarded history | Keep a record of removed stock |
| 7 | Reports | Review stock summaries and trends |
| 8 | Settings / backup controls | Manage reminders, app lock and backups |

Do not create simulated screenshots or use a debug build as final evidence. Confirm the actual Play Console screenshot sizes and device requirements before upload. Screenshots have not yet been captured or reviewed.

## App access / reviewer account

Create a dedicated reviewer account and non-production demo organisation. Populate it only with sample inventory. Do not use a personal or production account.

- Keep the reviewer account active for the whole review.
- Provide the exact sign-in steps and credentials in Play Console's App access instructions.
- If the reviewer flow requires authenticator verification, provide a dedicated test-only TOTP enrollment method/secret through the secure Play Console instructions. Never weaken MFA, disable server checks, or include production credentials.
- Confirm that the reviewer can reach the dashboard, demo inventory, alerts, reports and account deletion.
- Do not submit until the test login has been verified on a clean device and any required access instructions are complete.

No reviewer test account has been created or tested.

## Other Play Console sections

- **Privacy Policy URL:** add the final public HTTPS /privacy.html URL after Cloudflare Pages deployment and signed-out testing.
- **Account deletion URL:** add the final public HTTPS /delete-account.html URL after signed-out testing proves that a user can initiate deletion without reinstalling the app.
- **Support email:** replace [MY EMAIL] with the developer's confirmed, monitored support address in the listing and legal pages. This placeholder is not a valid contact address.
- **Data safety:** review PLAY_STORE_DATA_SAFETY_DRAFT.md against the final AAB, transitive SDKs and production settings. This draft is not a submitted declaration.
- **Content rating:** complete the Play Console/IARC questionnaire based on the actual released app. No rating result has been generated here.
- **Health apps declaration:** complete the mandatory form in Play Console. If the final app remains limited to administrative stock/inventory functions and does not provide a health feature or access health data for non-health features, assess the “My app doesn’t provide any health features” response; do not choose it without reviewing the final build and current declaration options.
- **Permissions declarations:** review notification, camera/barcode and any other manifest permissions. Keep answers aligned to the final merged manifest; do not claim exact-alarm functionality if the app uses inexact reminders.
- **Testing track:** check the developer account type and creation date. The closed-test requirement applies to personal developer accounts created after 13 November 2023; see the release setup guide.

## Release gate

Do not submit the listing or request production publication until the signed AAB has passed build verification, the two-phone tests are recorded, the public links work without login, the support email is confirmed, the reviewer test account works, and all Play Console declarations match the shipped build.
