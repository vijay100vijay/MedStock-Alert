# MedStock Alert 3.10.9 — two-phone release test matrix

**Build:** 3.10.9; Android versionCode must be at least 3.  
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
| 7 | Fresh install; then install 3.10.8, add demo batches, and update over it to 3.10.9 without uninstalling | Both installs launch. Existing batches, quantities and organisation linkage remain unchanged after update. Record before/after counts. | NOT TESTED | NOT TESTED |
| 8 | Email login, Google login, wrong password, and cancel Google OAuth | Correct credentials work; wrong password is rejected; cancelling Google sign-in returns safely without creating a session or bypassing authentication. | NOT TESTED | NOT TESTED |
| 9 | Enrol authenticator; test current correct, wrong and expired TOTP codes | Correct current code succeeds; incorrect and expired codes are rejected. Never record/share QR secrets or codes. | NOT TESTED | NOT TESTED |
| 10 | Sign in on phone A, then sign in on phone B; attempt a protected server operation using A's old session | Server rejects A's revoked/old session. A UI-only logout is not sufficient. Save redacted server response/log evidence. | NOT TESTED | NOT TESTED |
| 11 | Schedule a demo expiry notification, close the app, then restart the phone | Notification delivers with the app closed and after reboot. Record time, permission and battery settings; note Android may delay delivery. | NOT TESTED | NOT TESTED |
| 12 | Enable airplane mode; import and export a test Excel workbook; play tour video | Excel import/export works offline against local data. Video, captions and chapter navigation work without network. | NOT TESTED | NOT TESTED |
| 13 | Test returns, negative restore, expired-stock dispatch block, PIN, Android Back and account deletion | Return balance is correct; invalid negative restore is rejected; expired stock cannot be dispatched; PIN/Back preserve protection; disposable test account is deleted server-side. | NOT TESTED | NOT TESTED |
| 14 | Create and restore a backup containing exactly 5,000 demo batches | All 5,000 records restore with matching IDs, quantities and expiry dates; no duplicates or losses. Record counts before/after. | NOT TESTED | NOT TESTED |

## Core install and UI checks on both phones

| ID | Check | Expected result | Phone A | Phone B |
|---|---|---|---|---|
| D01 | Fresh launch | No crash, blank page or clipped first-run prompt. | NOT TESTED | NOT TESTED |
| D02 | Privacy Policy and Terms | Both pages open and remain readable/scrollable. | NOT TESTED | NOT TESTED |
| D03 | Dashboard, inventory and settings | No clipped controls, labels or unintended horizontal overflow. | NOT TESTED | NOT TESTED |
| D04 | Quick, Full and Watch tour | Long tour text scrolls; controls remain visible; video and captions load. | NOT TESTED | NOT TESTED |
| D05 | Keyboard and Android Back | Focused field remains visible; Back closes safe overlays without bypassing login/PIN. | NOT TESTED | NOT TESTED |
| D06 | Dark theme and large font | Text wraps and is readable; important actions are not hidden or clipped. | NOT TESTED | NOT TESTED |

## Evidence and bug log

Use redacted names such as `phone-A-08-email-login.png`, `phone-B-10-old-session-rejected.txt`, and `phone-A-14-restore-count.png`. Exclude email addresses, organisation IDs, passwords, PINs, TOTP values, QR secrets and non-demo inventory.

| Test ID / device | PASS / FAIL | Evidence filename | Reproduction notes | Severity |
|---|---|---|---|---|
| __________________ | __________________ | __________________ | __________________ | __________________ |
| __________________ | __________________ | __________________ | __________________ | __________________ |

**Completion rule:** Source tests and CI do not replace physical-phone testing. A test remains NOT TESTED until run on the named phone and evidence is reviewed.
