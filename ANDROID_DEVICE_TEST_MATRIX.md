# MedStock Alert — Android multi-phone compatibility test

**App/source version:** 3.10.8 (repaired source based on 3.10.7; includes tour, FAQ and password-strength updates)  
**Test data:** Sample/demo records only. Do not use real patient, medicine or organisation inventory during this test.  
**Current status:** Hardware testing not yet performed. Fill in every device and result field during a physical-device test.

## Source inspection (not a device test)

| Item | Source finding | Result |
|---|---|---|
| Responsive layout | CSS contains responsive breakpoints at 1100px, 760px, 720px and 620px. | Source check: PASS |
| App text size | Settings offers Small, Medium, Large and Extra large. Extra large applies a 1.25 CSS scale. | Source check: PASS |
| Dark theme | Settings can select dark theme; dark CSS variables and component styles are present. | Source check: PASS |
| Viewport handling | Viewport metadata uses device width and initial scale 1; the app also listens to visualViewport changes for keyboard and tour positioning. | Source check: PASS |
| Actual Android SDK / generated Gradle config | Android platform files are generated during Capacitor setup and are not present in the repository tree inspected. The SDK checker expects Capacitor 9 to use compile/target SDK 37, but the generated project was not available to verify here. | NOT TESTED |
| Physical phone compatibility | No connected physical phones or Android emulator sessions are available in this workflow. | NOT TESTED |

## Required device matrix

Use three actual Android phones with different Android versions and meaningfully different display sizes. Record the real values from Android Settings → About phone and Display. Do not invent or substitute device details.

| Device | Phone model | Android version / API | Screen size / resolution | Width (dp), if known | System font size | Test result |
|---|---|---|---|---|---|---|
| A — compact / oldest available supported OS | __________________ | __________________ | __________________ | __________________ | Large | NOT TESTED |
| B — medium / middle OS version | __________________ | __________________ | __________________ | __________________ | Large | NOT TESTED |
| C — large / newest available OS | __________________ | __________________ | __________________ | __________________ | Large | NOT TESTED |

On **each** phone, set MedStock Settings → App font size to **Extra large** and Colour theme to **Dark**. Also set Android's system font size to Large. If Android offers display size scaling, record its selected value. Restore the device's original accessibility settings after the test.

## Test cases — perform on each device

Use sample data only. Before starting, make sure you can restore or clear the sample data without touching real records.

| ID | Test | Expected result | A | B | C |
|---|---|---|---|---|---|
| D01 | Install and cold-launch the same test build | App opens without crash, blank screen or clipped startup prompt. | NOT TESTED | NOT TESTED | NOT TESTED |
| D02 | Accept Privacy Policy and Terms | Text is readable at large font; both actions remain visible and usable. | NOT TESTED | NOT TESTED | NOT TESTED |
| D03 | Notification permission prompt | Prompt and follow-up instructions fit the screen; allow and deny paths remain usable. | NOT TESTED | NOT TESTED | NOT TESTED |
| D04 | First-run tour invitation | Start tour and Skip are visible; tour offer appears only at the intended first-run point. | NOT TESTED | NOT TESTED | NOT TESTED |
| D05 | Quick, Full and Watch tours | Buttons are tappable; highlighted targets are not covered; tour card never exceeds 30% of visible height; chapters can be selected. | NOT TESTED | NOT TESTED | NOT TESTED |
| D06 | Dashboard and horizontal/vertical navigation | No controls are clipped; navigation can be reached without accidental page movement. | NOT TESTED | NOT TESTED | NOT TESTED |
| D07 | Inventory search and sample batch details | Text, filters, tables and actions remain readable and usable; no unintended horizontal overflow. | NOT TESTED | NOT TESTED | NOT TESTED |
| D08 | Settings and FAQ search | Search field, expandable answers, settings forms and buttons remain visible and usable. | NOT TESTED | NOT TESTED | NOT TESTED |
| D09 | Dialogs with keyboard open | Focused fields and submit controls remain visible when the Android keyboard opens. | NOT TESTED | NOT TESTED | NOT TESTED |
| D10 | Android Back | Closes the current safe overlay or returns to Dashboard as designed; does not bypass PIN or sign-in protection. | NOT TESTED | NOT TESTED | NOT TESTED |
| D11 | PIN lock and incorrect attempts | PIN input is legible; lock and verification behavior works; no PIN appears in screenshots or logs. | NOT TESTED | NOT TESTED | NOT TESTED |
| D12 | Dark theme | Text, controls, status labels, dialogs and tour panels have readable contrast; state is not conveyed by colour alone. | NOT TESTED | NOT TESTED | NOT TESTED |
| D13 | Large text / extra-large app font | Long labels wrap; buttons remain tappable; content can scroll; no important text is cut off. | NOT TESTED | NOT TESTED | NOT TESTED |
| D14 | Notification delivery after app restart | Scheduled sample reminder appears at the intended time after restart, subject to Android notification permission and battery settings. | NOT TESTED | NOT TESTED | NOT TESTED |

## Evidence and bug record

For each phone, save screenshots with names such as:

- `device-A-D02-privacy.png`
- `device-A-D05-tour.png`
- `device-A-D08-faq.png`
- `device-A-D12-dark-theme.png`
- Repeat with the actual device letter and test ID.

Before sharing screenshots, hide email addresses, names, organisation details, QR setup secrets, authenticator codes, PINs and any non-sample inventory.

| Device / test ID | PASS / FAIL | Screenshot filename | Steps to reproduce / notes | Severity |
|---|---|---|---|---|
| __________________ | __________________ | __________________ | __________________ | __________________ |
| __________________ | __________________ | __________________ | __________________ | __________________ |
| __________________ | __________________ | __________________ | __________________ | __________________ |

## Completion rule

Do not mark Item 3 PASS until all three physical phones have recorded models, Android versions and screen sizes; every D01–D14 case has a result; failures have reproduction notes; and screenshots are reviewed. A missing phone, missing screenshot or unperformed case remains NOT TESTED. Do not use a production inventory account for this compatibility exercise.
