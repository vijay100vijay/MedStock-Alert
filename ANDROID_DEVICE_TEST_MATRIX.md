# MedStock Alert 3.16.0 — two-phone release test matrix

**Build:** 3.16.0; Android versionCode: 13. Verify the final generated Android build retains this release identity.  
**Data:** Demo/test data only. Never use real patient, medicine or organisation inventory.  
**Status:** No physical-device tests are marked PASS until they are run and evidence is reviewed.

## Record both phones

| Device | Phone model | Android version / API | Screen size / resolution | Width (dp), if known | System font size |
|---|---|---|---|---|---|
| A — older / compact | __________________ | __________________ | __________________ | __________________ | Large |
| B — newer / larger | __________________ | __________________ | __________________ | __________________ | Large |

On each device, use Extra large app font and Dark theme in MedStock Settings, and Large Android system font. Restore the original accessibility settings after testing.

## Release acceptance tests

| No. | Test procedure | Expected result / required proof | Phone A | Phone B |
|---|---|---|---|---|
| 7 | Fresh install 3.16.0, then update from the currently deployed previous release without uninstalling | Both installs launch. Existing batches, quantities and organisation linkage remain unchanged after update. Record the actual installed versions and before/after counts. | NOT TESTED | NOT TESTED |
| 8 | Email login, Google login, wrong password, and cancel Google OAuth | Correct credentials work; wrong password is rejected; cancelling Google sign-in returns safely without creating a session or bypassing authentication. | NOT TESTED | NOT TESTED |
| 9 | Enrol authenticator; test current correct, wrong and expired TOTP codes | Correct current code succeeds; incorrect and expired codes are rejected. Never record/share QR secrets or codes. | NOT TESTED | NOT TESTED |
| 10 | Sign in on phone A, then sign in on phone B; attempt a protected server operation using A's old session | Server rejects A's revoked/old session. A UI-only logout is not sufficient. Save redacted server response/log evidence. | NOT TESTED | NOT TESTED |
| 11 | Schedule a demo expiry notification, close the app, then restart the phone | Notification delivers with the app closed and after reboot. Record time, permission and battery settings; note Android may delay delivery. | NOT TESTED | NOT TESTED |
| 12 | Enable airplane mode; import and export a test Excel workbook; play tour video | Excel import/export works offline against local data. Video, captions and chapter navigation work without network. | NOT TESTED | NOT TESTED |
| 13 | Test returns, negative restore, expired-stock dispatch block, PIN, Android Back and account deletion | Return balance is correct; invalid negative restore is rejected; expired stock cannot be dispatched; PIN/Back preserve protection; disposable test account is deleted server-side. | NOT TESTED | NOT TESTED |
| 14 | Create and restore a backup containing exactly 5,000 demo batches | All 5,000 records restore with matching IDs, quantities and expiry dates; no duplicates or losses. Record counts before/after. | NOT TESTED | NOT TESTED |
| 15 | Fresh install: accept privacy terms and observe Android notification permission on first use | On Android 13+, verify native Allow / Don't allow prompt appears once. Allow enables reminders and schedules future demo expiry alerts; Don't allow keeps reminders off. Restart must not repeatedly prompt. | NOT TESTED | NOT TESTED |
| 16 | After denying notification permission, open Settings → Expiry reminders → Allow; test permanent denial and app-level notifications disabled | Android may show the permission prompt again when permitted, or MedStock opens its app notification settings after permanent denial. Returning to the app refreshes state; reminders enable only after OS permission is granted. On Android 12 and earlier, verify system notification state rather than expecting a runtime prompt. | NOT TESTED | NOT TESTED |

## Core install and UI checks on both phones

| ID | Check | Expected result | Phone A | Phone B |
|---|---|---|---|---|
| D01 | Fresh launch | No crash, blank page or clipped first-run prompt. | NOT TESTED | NOT TESTED |
| D02 | Privacy Policy and Terms | Both pages open and remain readable/scrollable. | NOT TESTED | NOT TESTED |
| D03 | Dashboard, inventory and settings | No clipped controls, labels or unintended horizontal overflow. | NOT TESTED | NOT TESTED |
| D04 | Quick, Full and Watch tour | Long tour text scrolls; controls remain visible; video and captions load. | NOT TESTED | NOT TESTED |
| D05 | Keyboard and Android Back | Focused field remains visible; Back closes safe overlays without bypassing login/PIN. | NOT TESTED | NOT TESTED |
| D06 | Dark theme and large font | Text wraps and is readable; important actions are not hidden or clipped. | NOT TESTED | NOT TESTED |
| D07 | First-run notification prompt and later Settings recovery | Native permission choices work, denied permission does not cause repeat prompts, and Settings can restore notifications after OS permission is granted. | NOT TESTED | NOT TESTED |

## Evidence and bug log

Use redacted names such as `phone-A-08-email-login.png`, `phone-B-10-old-session-rejected.txt`, and `phone-A-14-restore-count.png`. Exclude email addresses, organisation IDs, passwords, PINs, TOTP values, QR secrets and non-demo inventory.

| Test ID / device | PASS / FAIL | Evidence filename | Reproduction notes | Severity |
|---|---|---|---|---|
| __________________ | __________________ | __________________ | __________________ | __________________ |
| __________________ | __________________ | __________________ | __________________ | __________________ |

**Completion rule:** Source tests and CI do not replace physical-phone testing. A test remains NOT TESTED until run on the named phone and evidence is reviewed.
