# MedStock Alert 3.16.0 APK → source alignment audit

Audit reference: uploaded `MedStock-Alert-3_16_0-digest-debug.apk`
SHA-256: `56d6ce8834aa4415d119ef7a91b7307ee4cf8ba4e6acfa5dbee4fcac0c34a579`

## APK identity and contents

- Android application ID: `com.medstock.alert`
- Android `versionName`: `3.16.0`
- Android `versionCode`: `13`
- Target SDK: `37`
- APK contains 573 ZIP entries and is a debug APK.
- Native libraries include `arm64-v8a`, `armeabi-v7a`, `x86` and `x86_64` variants. This is consistent with a debug APK intended for device/emulator testing; it is not evidence that emulator ABIs belong in the Play release.

## Findings reconciled in the repair branch

- `package.json`, both package-lock version fields, README and source diagnostics now use `3.16.0`.
- Default Android version code is `13`.
- Root, `public/` and `www/` application HTML mirrors report `MEDSTOCK_APP_VERSION='3.16.0'`.
- Root, `public/` and `www/` service workers use `medstock-alert-v21`, as does the APK.
- APK Capacitor config includes `android.zoomEnabled: true`; the repair branch now retains that option and tests it.
- The APK plugin registry lists Local Notifications, Filesystem, Share, App, Browser and ML Kit Barcode Scanner; matching dependencies are present in `package.json`.
- `terms.html` is identical to the APK copy.
- The APK's `native-bridge.js`, `display-features.js`, Supabase JS and SheetJS are generated/bundled build outputs. Their editable inputs and build scripts are tracked; the generated bundles should be recreated during the build rather than maintained as hand-edited source files.

## Important older web bundle inside the APK

Although the APK manifest says 3.16.0, `assets/public/index.html` declares `MEDSTOCK_APP_VERSION='3.10.7'`. The bundled page contains an unsafe Forgot PIN path that warns it will delete phone stock and then clears the local cache. It also contains an empty first-run organisation-setup stub. The current repository app has newer security/onboarding work and should not be overwritten with this older bundled HTML.

The APK copy of `privacy.html` and `delete-account.html` differs from the tracked source versions. Those files describe legacy desktop/provider behaviour that is not an accurate substitute for the current app's legal disclosures. They were therefore preserved. Re-review the legal text against the actual production feature set before a public Play release.

## Android branding resources restored

The editable launcher and round-icon artwork is tracked under `android-resources/mipmap-xxxhdpi/` as WebP assets. Editable Android vector XML recreates the blue shield, medical cross and red bell for adaptive icons. The startup screen is source-controlled as a resolution-independent gradient layer-list and matching vector brand mark. `scripts/add-android-resources.js` installs these files into the generated Android project after Capacitor sync. The Android notification small-icon vector is tracked at `android-resources/drawable/ic_stat_medstock.xml`. The web favicon `icon.svg` remains separate. The APK also contains density-specific generated launcher/splash PNG outputs; the repository keeps the scalable source resources and regenerates build resources rather than storing every generated density output as independent hand-edited files.



## APK DEX / native-code inventory

The supplied APK contains 14 DEX files. A class-definition scan found only the app package's generated `R` resource classes and `com.medstock.alert.MainActivity`; no MedStock business-logic Java/Kotlin class is present in the DEX set. The JavaScript application and app logic are bundled in `assets/public/index.html`. The APK's Capacitor plugin registry lists the six pinned plugins in `package.json`; the barcode-scanning native libraries and ML Kit `.tflite` models are dependency/runtime payloads, not MedStock-authored source. The current repair branch also tracks a separate `MedStockSettingsPlugin` template for its newer Android notification-settings integration; that custom class was not found in the supplied 3.16.0 APK and must not be described as an original class recovered from this APK.

## Native Android source files made explicit

The custom `MedStockSettingsPlugin` Java implementation is now a standalone tracked template at `android-resources/java/MedStockSettingsPlugin.java.template`. The Android resource installer substitutes the generated package name and copies it into Capacitor's generated Java package. Android backup exclusion XML, device-transfer exclusion XML and notification-icon vector XML are also tracked as editable files under `android-resources/`, rather than being embedded only as strings in the generator script. Capacitor's own framework/plugin Java and Kotlin classes remain third-party generated dependencies and are restored through pinned npm/Gradle dependencies.

## Not proven by the APK

An APK cannot restore the original Android Gradle project, original editable icon artwork, Git history, Supabase migrations/config, Edge Function source, local secrets, Play signing key, or external account settings. Those must come from their original source systems and should not be guessed from compiled output.

No APK/AAB was built or signed during this audit.


## Complete APK asset follow-up audit

A second pass compared every app-facing APK asset against the repair-branch source and the build-generation scripts. The APK checksum was independently rechecked: `56d6ce8834aa4415d119ef7a91b7307ee4cf8ba4e6acfa5dbee4fcac0c34a579`.

| APK content | Source-repository result | Decision |
|---|---|---|
| `assets/public/terms.html` | Byte-identical to tracked `terms.html` | Already present |
| `assets/public/manifest.webmanifest` | Byte-identical to tracked manifest | Already present |
| `assets/public/icon.svg` | Byte-identical to tracked icon | Already present |
| `assets/public/service-worker.js` | Byte-identical to tracked service worker (cache v21) | Already present |
| `assets/capacitor.config.json` | Same parsed configuration as tracked root config, including `zoomEnabled: true` | Already present |
| `assets/public/index.html` | APK copy is 412,349 bytes and declares app version 3.10.7; tracked 3.16.0 source is newer | Do not copy older bundle |
| `assets/public/privacy.html` and `delete-account.html` | Differ from the newer tracked legal pages and contain legacy behaviour/content | Do not overwrite current pages |
| `assets/public/native-bridge.js` | Generated bridge bundle produced by `scripts/build-native-bridge.js` from `scripts/native-bridge-entry.js` | Generator and editable entry source already tracked |
| `assets/native-bridge.js` and `assets/display-features.js` | Capacitor-generated runtime bridge/polyfill, not MedStock-authored modules | Recreated by Capacitor build; do not add generated copies |
| `assets/public/vendor/supabase.js` and `xlsx.full.min.js` | Rebuilt by `scripts/build-vendor-libs.js` from pinned package dependencies | Builder and dependency versions already tracked |
| ML Kit `.tflite` models and ABI `.so` libraries | Runtime binaries supplied by the barcode-scanning dependencies | Keep as dependency/build outputs, not source |
| Capacitor plugin registry, Cordova zero-byte stubs, DEX files and standard AndroidX resources | Generated by the native build/dependency toolchain | Not editable first-party source |

The repository also already tracks the recovered launcher artwork and adaptive-icon/splash source resources under `android-resources/`. The custom Android notification-settings plugin and Android manifest/resource generation logic are represented in `scripts/add-android-resources.js`; the Android Gradle project is intentionally generated by Capacitor and is not stored as a second, compiled project copy.

**Result:** No additional first-party JavaScript, HTML, TypeScript, Kotlin or Java source file was identified in this APK that is missing from the repair branch. An APK contains compiled DEX/native binaries rather than the original editable Android project; decompiling and committing those binaries would not restore the original source. No APK, DEX, native library, generated vendor bundle, signing material or older app page was added to the source tree.


## Branch reconciliation after the APK asset audit

A later comparison found that the default `main` branch contained additional organisation collaboration work not yet present in the repair snapshot. The repair source now includes those Phase 1–3 capabilities: shared team inbox, Owner-only DEMO alerts, Seen/action acknowledgements, backup-person assignment, manager-only staff directory/audit view and organisation-scoped Supabase Realtime refresh. The matching Phase 1/2 migrations and scheduled Edge Function were already present on the repair branch; the branch's existing migration filenames are preserved because their SQL content matches. The three Phase 1–3 regression suites are now part of `npm run test:logic`.

These collaboration features were merged from GitHub's newer `main` source; they were not recovered from the uploaded APK. The APK still embeds an older 3.10.7 web page. The maintained source remains version 3.16.0 and retains its newer PIN, notification, data-recovery and Android configuration fixes. A fresh build from this merged source is still required before claiming binary or runtime identity with the uploaded APK.


## Measured APK-to-repository similarity (file-count method)

Reference APK: `MedStock-Alert-3_16_0-digest-debug.apk` (SHA-256 `56d6ce8834aa4415d119ef7a91b7307ee4cf8ba4e6acfa5dbee4fcac0c34a579`).

The comparison unit is the eight first-party web/config source files embedded in the APK: app HTML, privacy page, account-deletion page, terms page, icon, web manifest, service worker and Capacitor config.

| Match type | Files | Result |
|---|---:|---:|
| Byte-identical | 4 of 8 | 50.0% |
| Semantically equivalent configuration | 1 of 8 | 12.5% |
| Intentionally newer/different source | 3 of 8 | 37.5% |
| **Byte or semantic file match** | **5 of 8** | **62.5%** |

The four byte-identical files are the terms page, icon, manifest and service worker. The Capacitor config has the same parsed values (app ID/name, web directory, zoom setting and notification icon settings) but is formatted differently. The three different files are the main application HTML, privacy page and account-deletion page. The APK's main HTML declares version 3.10.7, while both GitHub branches now keep the safer and more recent 3.16.0 source; legal pages were also updated rather than replaced with the APK's legacy copies.

This 62.5% is a **file-count similarity metric only**, not a measure of visual or behavioural similarity and not a claim that 62.5% of the app's code is present. The generated Capacitor bridge, plugin registry, display-features polyfill, vendor bundles, ML Kit models, native libraries, DEX and Android resources are excluded from this authored-source comparison; their editable inputs, pinned dependencies and generators are tracked.

**Editable-source coverage is a separate result:** every identifiable MedStock-owned module from the APK is represented by current editable source or a documented build generator. This is not the same as byte-for-byte matching the APK. Strict 100% app equivalence cannot be claimed while retaining the newer 3.16.0 source. It would require either downgrading the app/legal pages to the old 3.10.7 bundle (which would remove later security and collaboration work) or building a new APK from the current 3.16.0 GitHub source and comparing that new APK. No APK was built in this task.
