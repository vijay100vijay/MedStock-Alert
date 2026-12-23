MEDSTOCK ALERT – UPDATED VERSION 3.8.2
===================================

WHAT THIS VERSION INCLUDES
- Business inventory dashboard for medicines, medical instruments, equipment, consumables and laboratory supplies.
- Add product/batch form where EXPIRY DATE and QUANTITY (minimum 1) are required. Product name, category, brand, manufacturer, generic name, batch/lot, serial number, MFG date, unit, price, supplier, warehouse, equipment dates and notes can be left blank.
- Each batch is tracked separately.
- Per-batch reminder toggles for 1, 7, 30, 45 and 90 days before expiry, plus optional custom day offsets (e.g. 9 days). WhatsApp automation sends only on the selected threshold date.
- Expiry watchlist filters: all, 1 day, 7 days, 1 month, 3 months, 6 months and expired.
- Expiry watchlist sorting: nearest expiry, farthest expiry and product name A–Z.
- Manage Batch shows current available quantity, quantity being removed and live estimated balance after the transaction.
- Stock received, dispatched, returned, discarded, damaged and adjustment transactions.
- Discard and damaged-removal records appear in Discarded History with removal type, quantity, reason, date/time, previous balance, after-balance, warehouse and operator.
- Discard reason options include expired, damaged, recalled, contamination/sterility compromised, temperature excursion, broken seal/packaging, quality defect, obsolete/discontinued, stock correction and Other with custom text.
- Discarded History filters by reason and date range, searches product/batch/reason/employee, and sorts by newest, oldest or product name.
- Full step-by-step in-app tour.
- Delete sample data only, separate from permanent local-data deletion.
- Full Excel workbook import/export (.xlsx) in Settings & backup. Loads SheetJS from a CDN, so an internet connection is needed the first time.
- Dedicated Discarded History Excel export, including discard date/time, product, batch, removal type, quantity, reason, before/after balance, warehouse, operator and reference. The export follows the current discarded-history filters.
- Dedicated Live inventory Excel export, with one row per batch, product details, batch dates, current quantity, stock unit, supplier, warehouse, status and reminder preferences.
- Dedicated Live inventory Excel import. It updates matching batches and adds new batches. Quantity changes are recorded as stock adjustment movements. Rows missing an expiry date or with negative quantities are skipped. Batches absent from the import file are not deleted.
- JSON backup and restore, inventory CSV export and stock movement export.
- Permanent delete all local app data with typed confirmation.
- Equipment warranty, calibration and maintenance tracking.
- WhatsApp exact-day threshold alerts: 1, 7, 30, 45, 90 days and custom offsets; each selected batch threshold is sent once on its due date.
- One end-of-day WhatsApp daily report per opted-in recipient. Full-detail mode sends one approved document-template message with a UTF-8 TXT attachment containing every batch-level stock record, pending and reviewed alerts, low/expired/near-expiry batches, today’s stock movements and today’s discard details. Optional summary-only mode is available.
- Preview full daily WhatsApp report in Settings before sending.
- Browser notification permission and in-app reminder history.
- Responsive layout and basic offline PWA caching.

HOW TO START ON WINDOWS 10
1. Extract this ZIP to a folder, e.g. Desktop\MedStock-Alert.
2. Ensure Node.js is installed and available in PATH.
3. Double-click START-MEDSTOCK.bat.
4. The browser should open at http://localhost:4173.
5. Keep the black command window open while using the app.
6. Stop the local server with Ctrl+C in the black command window.

IMPORTANT STORAGE AND DELETION NOTES
- This is a local-first prototype. Data is stored in this browser on this computer.
- “Delete sample data only” removes demo/sample records that are marked as sample data and preserves other records/settings.
- “Permanently delete all local app data” removes the app's data from this browser on this device after you type DELETE. It is not an online account deletion because this prototype does not yet have a cloud login/account system.
- Downloaded backups and records in other browsers/devices are not deleted by this control.

IMPORTANT ALERT LIMITATION
- In-app reminder history is generated when the browser app is opened/refreshed or Refresh checks is used.
- WhatsApp threshold alerts and the end-of-day report are checked by the local Node server from the last saved inventory snapshot, even if the browser tab is closed. The PC, internet and START-MEDSTOCK server must remain running at the relevant time.
- If the PC is powered off, sleeping, offline or the server is stopped, local scheduled WhatsApp messages cannot be sent. For unattended production operation, deploy the scheduler on a secured always-on cloud backend. Browser notifications remain best-effort.

EXCEL
- Full-workbook Excel import/export is available in Settings & backup > Excel import & export. It can merge or replace local records; use Replace carefully and download a backup first.
- Dedicated live-stock Excel import/export is available directly on Live inventory.
- Dedicated discarded-history Excel export is available on Discarded history and follows the current filters.
- SheetJS is loaded from a CDN when the Excel feature is used; internet is required on first use.


SIGN UP / LOG IN / LOG OUT (SUPABASE AUTHENTICATION) – V3.6
- The header provides Sign up, Log in and Log out. Log out appears when a Supabase session is active.
- To enable authentication, create a Supabase project, then open Settings & backup and enter the Project URL and publishable key (or anon public key). Never enter a service-role secret in this browser app.
- Available methods: email/password sign-up; email/password login; Google OAuth login/sign-up; email magic-link login for existing accounts; and forgot-password email recovery.
- Google OAuth requires enabling the Google provider in Supabase Authentication > Providers and supplying the OAuth client credentials from Google Cloud Console. Follow the redirect/callback URI shown by Supabase. Add http://localhost:4173 under Supabase Authentication > URL Configuration > Redirect URLs.
- Magic links, sign-up confirmation and password reset emails depend on Supabase email delivery. Its default sender is restricted; configure custom SMTP for real external users.
- Password recovery returns to the app and opens a Set a new password form.
- Log out clears the authenticated Supabase session but does not delete local stock records.
- IMPORTANT: this release authenticates the user account only. Inventory records are still stored locally in the current browser/device. It does NOT yet sync products, batches or stock history to Supabase, and it is not yet a secure multi-company cloud inventory system. Do not use the login screen as proof that cloud data isolation is implemented.

EMAIL AND WHATSAPP ALERT SHARING
- Settings now includes email and WhatsApp recipient settings and enable switches.
- The Expiry alerts history now provides Email and WhatsApp actions for each batch alert.
- Manual Email opens a pre-filled mailto draft; manual WhatsApp opens a wa.me chat. The user must review and press Send.
- Automated email uses Brevo when the local browser app creates an enabled expiry reminder. Automated WhatsApp uses the local Node scheduler: exact selected expiry thresholds are sent once, and one consolidated daily report is sent per configured recipient.
- The WhatsApp daily report defaults to one document-template message with a full TXT attachment. Preview it in Settings before sending. The attachment contains complete batch-level stock, pending and reviewed alerts, low/expired/near-expiry stock, today's movements and today's discard details.
- Local background sending is not cloud-hosted: the Windows PC, internet and START-MEDSTOCK server must be running at the send time. The latest browser inventory snapshot must have synced.
- Unlimited automated free email and WhatsApp delivery is not available. Email providers impose quotas. Official WhatsApp Business Platform API messaging is chargeable in India; it also requires a Meta business setup, approved templates for business-initiated messages, recipient consent, server-side credentials and a backend scheduler.
- Do not place SMTP passwords, Meta access tokens, WhatsApp phone number IDs or service-role keys in the browser app. A server-side integration is required for automation.

BACKUP
Use Settings & backup > Download full backup (JSON) regularly.

PROJECT FILES
index.html           Main application
server.js            Small local Node.js web server (no npm packages needed)
START-MEDSTOCK.bat   Windows one-click launcher
manifest.webmanifest PWA metadata
service-worker.js    Basic offline caching (cache updated for this release)
icon.svg             App icon


LIVE STOCK EXCEL
- Open Live inventory and choose Export live stock Excel to download all batch records, including zero-balance rows.
- Choose Import live stock Excel to add new batches and update matching existing batches.
- Matching uses Batch ID when present, otherwise Product + Batch Number + Expiry Date.
- Current Quantity is the desired stock balance. If it changes, the app records an adjustment movement with the import filename as reference.
- Import does not delete batches missing from the workbook. Download a full JSON backup before large imports.

DISCARDED HISTORY EXCEL
- Open Discarded history and choose Export discarded history Excel.
- The export includes a formatted Discard Date column and an exact ISO date/time column.
- The export respects the active search, reason and date filters. Reset filters first to export all discard records.


BREVO EMAIL DELIVERY + IN-APP NOTIFICATION CENTRE (V3.5.1)
- A Notification centre is available from the sidebar and bell button. It lists unread/read reminders and lets staff open each full message, view its batch details, check Brevo email status, mark it read and retry failed emails.
- New expiry reminder events are saved as in-app notifications. If Brevo auto-send is enabled, the local app attempts to email the configured recipients when it creates each new reminder event.
- Settings > Brevo automated email delivery: enter an API key, verified sender email and sender name; save; enter a test recipient and send a test email. Configure comma-separated destination recipients under Email & WhatsApp notifications.
- Brevo API key is submitted to the local Node server and saved in the Windows user app-data folder (%APPDATA%\MedStockAlert\brevo-config.json), outside the public project files. The browser does not store or read the key. Keep this Windows user account private; the file is not encrypted.
- Server-side integration uses the official Brevo transactional email endpoint POST https://api.brevo.com/v3/smtp/email and the api-key request header. The sender email/domain must be verified in Brevo.
- Brevo Free currently includes 300 email sends per day; provider limits can change. See https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan.
- Brevo auto-email and in-app reminder creation happen when the local browser app checks expiry reminders. The WhatsApp scheduler is separate and checks the last synced snapshot every 30 seconds, including when the browser tab is closed, provided the PC and local server stay running. This version does NOT provide cloud inventory sync or a cloud-hosted scheduler.
- This is a local, single-computer integration. Do not expose port 4173 to the internet or use this local API server as a production/shared company mail server. For production, move secrets and scheduled sending to a secured cloud backend.
- Manual WhatsApp draft links remain available. The official Meta WhatsApp Cloud API handles exact-day threshold alerts and one consolidated daily inventory report; it is independent of Brevo.

BREVO SENDER DISPLAY NAME
Automated email requests always set the From display name to MedStock Alert. Brevo is used only as the transport provider. Configure a sender email address that has been verified in Brevo.


WHATSAPP CLOUD API + DAILY REPORT (V3.7)

WHAT THIS ADDS
- Official Meta WhatsApp Cloud API integration through the local Node server. Meta access token and Phone Number ID are stored under %APPDATA%\MedStockAlert\whatsapp-config.json, outside the web app folder. The token is not stored in browser localStorage or returned to the UI. The file is not encrypted; protect your Windows login and do not share the computer profile.
- Per-batch expiry threshold WhatsApp alerts are sent once on the selected threshold date (1, 7, 30, 45, 90 days, plus optional custom day offsets such as 9). The app does not send a repeated daily message for the same threshold. Only active batches with positive current quantity are considered.
- One consolidated end-of-day WhatsApp report is scheduled at the selected Asia/Kolkata time (default 18:00). Full-detail mode (default) sends a single approved document-template message with a TXT attachment containing every batch-level stock row, pending and reviewed alerts, low/expired/near-expiry batches, all stock movements today, all discarded/damaged records today with reason and date/time, and equipment dates due within 30 days. Summary-only mode remains optional.
- The scheduler reads the latest app state snapshot saved by the browser to the local server. The computer, local MedStock server and internet connection must be running at the send time. If the PC is switched off, asleep, offline or the server is stopped for the whole day, no local scheduled message can be sent. For unattended production operation, deploy the scheduler on an always-on secured cloud backend.
- The daily schedule retries failed recipient sends up to three times, at intervals of at least 30 minutes. Successful recipients are not sent the same daily report again that day. Expiry alerts also have per-batch/per-threshold/per-recipient deduplication. Full TXT attachment mode requires Node.js 18 or later.

META SETUP REQUIRED BEFORE ANY AUTOMATIC WHATSAPP SEND
1. Create a Meta developer app and add the WhatsApp product at https://developers.facebook.com/apps/.
2. Set up a WhatsApp Business Account and register the sending business phone number. Obtain the numeric Phone Number ID.
3. Create a System User access token with the required WhatsApp Business Messaging permission. Use a production token appropriate to your business, not a temporary test token.
4. In WhatsApp Manager, submit a business display name that accurately represents your product and request approval for “MedStock Alert”. The display name shown to recipients is controlled by Meta and the WhatsApp Business phone number; the MedStock application cannot force it to appear if Meta has not approved it. The message body itself begins with “MedStock Alert”.
5. Get explicit opt-in from every recipient before sending these business messages.
6. Create and get approval for these Utility templates in WhatsApp Manager, in the language configured in MedStock:
   a) Template name: medstock_expiry_alert
      Body: MedStock Alert expiry notice for {{1}}: Product {{2}}, batch {{3}}, expires {{4}}, available stock {{5}}, {{6}} days remaining. Please review.
      Variables in order: organisation, product name, batch number, expiry date, quantity with unit, remaining days.
   b) Recommended full-detail template: medstock_daily_report_document
      Header format: DOCUMENT
      Body: MedStock Alert daily inventory report for {{1}}. The attached text file contains complete batch-level stock, pending and completed alerts, expiry reminders, low stock, stock movements and disposal details.
      Variable {{1}}: report date and organisation name. The TXT file is attached in this one message.
   c) Optional summary-only template: medstock_daily_report
      Body: Daily report: {{1}}
      Variable {{1}}: compact summary text. Select Summary-only mode in Settings if using this template.
7. In MedStock Settings & backup > WhatsApp Business API automation, enter the Meta access token, Phone Number ID, API version, recipient numbers (country code + number), template names/languages, confirm opt-in, and choose the daily send time. Keep Full details mode selected and enter medstock_daily_report_document as the daily template. Save settings. Use “Preview full daily report” to inspect the attachment, then “Send test WhatsApp report” to test the approved document template.
8. Open the app/dashboard so its current records sync to the local server snapshot. Keep the PC, internet and START-MEDSTOCK server running through the configured end-of-day time.

WHATSAPP RULES / LIMITS
- WhatsApp Business Platform pricing applies; this is not an unlimited-free API. Meta requires approved message templates to initiate a business conversation or message outside the 24-hour customer-service window. Only reply freely inside the active 24-hour window. Follow WhatsApp Business policy and applicable recipient opt-in requirements.
- A successful API response means Meta accepted the message request; it is not proof that the recipient received or read it. This local version does not yet include delivery-status webhooks.
- Template names and language codes must exactly match approved templates in WhatsApp Manager. If a template is pending, rejected or named differently, the send will fail and the error will appear in Settings status/console; scheduled sends are retried up to three times.
- For true 24/7 scheduled delivery, use a cloud-hosted scheduler and secured server-side secrets. Do not expose port 4173 to the public internet.

CUSTOM EXPIRY REMINDER DAY
- In Add product & batch, an optional field “Additional custom reminder days” accepts comma-separated values, e.g. 9, 20. The alert is generated/sent on the selected day offset only. Values must be whole numbers from 1 to 365. The standard 1/7/30/45/90 switches remain available.

WHATSAPP CLOUD API DAILY REPORT – IMPORTANT
- See WHATSAPP_API_SETUP.txt for setup steps, template text, recipient consent and troubleshooting.
- When enabled, the local server sends one consolidated report per day to each configured opted-in recipient at the chosen India-time schedule. Full details are attached as one TXT document in that same WhatsApp message, so the report is not split across multiple messages.
- WhatsApp threshold alerts fire only on the selected exact day offsets (1/7/30/45/90 and custom offsets), with per-batch/per-threshold/per-recipient duplicate protection.
- This is a local scheduler, not an always-on cloud service. Keep the Windows computer awake, online and START-MEDSTOCK.bat running. A browser tab can be closed after the latest snapshot has synced.
- “MedStock Alert” appears in the message body. The WhatsApp sender display name itself must be approved by Meta for the sending business phone number. WhatsApp API usage is not unlimited-free; recipient opt-in and approved templates are required.


VERSION 3.7.1 – CONSOLIDATED DAILY WHATSAPP REPORT
- Daily WhatsApp report now balances the limited one-message space across pending alerts, reviewed/done alerts, near-expiry batches and today's disposals, while retaining organisation, stock-by-unit totals, low-stock/expired counts and stock movement totals.
- The message is capped below 1,024 characters to fit the approved WhatsApp template body. It lists priority rows and remaining record counts; it cannot display an unlimited batch-by-batch inventory in one WhatsApp message.
- Configure at most 20 opted-in recipient numbers in this local prototype. Each receives their own one-message report (not a group message).
- See WHATSAPP_API_SETUP.txt for Meta account, sender display name, template approval and daily schedule setup.


VERSION 3.8.2 – EMAIL OTP SIGN-IN
- Added a “Sign in with email OTP” option on the Log in modal. The user enters the registered email, requests a one-time code, enters the six-digit code, and verifies it using Supabase Auth.
- OTP resend is supported and remains subject to Supabase rate limits/cooldown. The app uses shouldCreateUser:false for sign-in OTP, so the OTP login flow does not create an unknown account.
- Configure the Supabase Magic Link / OTP email template to include {{ .Token }} to deliver a numeric code instead of only a magic link. See ACCOUNT_AND_NOTIFICATION_SETUP.txt.
- This is email OTP, not SMS OTP. SMS/phone OTP requires an SMS provider and may cost money.
- Supabase authentication does not mean inventory is cloud-synchronised. Stock records remain local to the browser until a separate secure cloud-sync and organisation-level RLS implementation is completed.
