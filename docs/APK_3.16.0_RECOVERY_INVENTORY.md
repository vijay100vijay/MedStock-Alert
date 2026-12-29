# MedStock Alert 3.16.0 APK source-recovery inventory

This inventory records the exact uploaded APK and where its editable source lives in this repository. It is deliberately not a claim that an APK can be converted back into the original Gradle project or original authoring files.

## Exact APK checked

- File: `MedStock-Alert-3_16_0-digest-debug.apk`
- SHA-256: `56d6ce8834aa4415d119ef7a91b7307ee4cf8ba4e6acfa5dbee4fcac0c34a579`
- ZIP entries: 573
- Android application ID: `com.medstock.alert`
- Android version name/code: `3.16.0` / `13`
- Target SDK: `37`

## Editable first-party source in GitHub

| App component | Canonical editable source |
|---|---|
| Main application UI and application logic | `index.html` |
| Web/Capacitor mirrored app entry points | `public/index.html`, `www/index.html` |
| Native Capacitor plugin bridge inputs | `scripts/native-bridge-entry.js`, `scripts/build-native-bridge.js` |
| Capacitor app identity and WebView options | `capacitor.config.json` |
| Plugin and pinned dependency definitions | `package.json`, `package-lock.json` |
| Vendor bundle generation | `scripts/build-vendor-libs.js` |
| Android app resources and branding source | `android-resources/**`, `scripts/add-android-resources.js` |
| Custom native Android notification settings plugin | `android-resources/java/MedStockSettingsPlugin.java.template` |
| Android backup/data-extraction rules and notification icon | `android-resources/xml/**`, `android-resources/drawable/ic_stat_medstock.xml` |
| Android version and ABI configuration | `scripts/configure-android-version.js`, `scripts/configure-android-abis.js` |
| Legal and external account pages | `privacy.html`, `delete-account.html`, `terms.html` and their `public/` / `www/` mirrors |
| Backend functions and database schema history | `supabase/functions/**`, `supabase/migrations/**` |
| Build, validation and regression coverage | `scripts/**`, `.github/workflows/**` |

The repository keeps one canonical app HTML file and verifies that its `public/` and `www/` mirrors match it. Vendor JavaScript and the generated native bridge are rebuilt from the pinned npm dependencies and editable bridge entry source; they are build outputs, not the original authoring files. The MedStock-owned Java notification-settings plugin, backup/data-extraction XML and notification small-icon vector are now separate tracked source files; the Capacitor setup script copies them into the generated Android project.

## APK payload findings

| APK entry | SHA-256 | Source handling |
|---|---|---|
| `assets/capacitor.config.json` | `99cbc5ed0d636b6045e85fd4163065a5d9c6603a5869181c0df0f0383460444b` | Parsed settings are represented by root `capacitor.config.json`. |
| `assets/public/index.html` | `5027d08e9a10c3ccc93d41bb2631cd9dbf8834ca6cd78ced9afd4cbebdcaba74` | APK bundle declares app version 3.10.7. It is older than the canonical 3.16.0 editable source and must not overwrite it. |
| `assets/public/privacy.html` | `3386e750216c731e136eb71659cbfec687059ecb12440c9cd5c430b9d1b2bf9c` | Legacy packaged page differs from the current legal source; preserve the current source. |
| `assets/public/delete-account.html` | `ad03b695bf482f8b1ae4e784542be82377fb007784e2bb0c42408e1cb53941b7` | Legacy packaged page differs from current source; preserve the current source. |
| `assets/public/terms.html` | `29424ae41cf50a143bb9c5b357299abc5d4af00e226f338fda2a081c79c06e35` | Already represented by tracked terms source. |
| `assets/public/service-worker.js` | `4259180fdc9ab2d04b577f5d9097e81ab1d9569baa116cf4428b8501aead43bf` | Cache generation v21 is represented by tracked service-worker source. |
| `assets/public/icon.svg` | `012546dce5b6ea6192993b16094addd7a183c6c91cffcc4742ee5e25d7715d82` | Already represented by tracked icon source. |
| `assets/public/manifest.webmanifest` | `40f103feb2e5c891357087a5a4c86649041e2f2d7fb1e94f07b2153e6984a214` | Already represented by tracked web manifest. |
| `assets/public/native-bridge.js` | `05fcac25bf21fb3d43e34a88841a8d1f4f02d654e1e479bff2368deb9b83b918` | Generated from the tracked native bridge entry and build script. |
| `assets/public/vendor/supabase.js` | `5476ec810ed4e97522aea554794b8218e89b4cefc6e1dcf6402c363efb959818` | Generated from pinned `@supabase/supabase-js` dependency. |
| `assets/public/vendor/xlsx.full.min.js` | `cc015130aa8521e7f088f88898eba949ccdcbfb38df0bd129b44b7273c3a6f41` | Generated from pinned SheetJS dependency. |

## DEX and native runtime inventory

The uploaded APK has 14 DEX files. The app package contributes generated `R` resource classes and the standard `com.medstock.alert.MainActivity`; the business/application logic is the bundled web app. No separate app-authored Java/Kotlin business-logic class was found in DEX. The current repair branch's `MedStockSettingsPlugin.java.template` belongs to the newer source tree and was not found as a class in this APK. The six Capacitor plugins listed by the APK are represented by pinned dependencies in `package.json`; ML Kit `.so` libraries and `.tflite` models are dependency-provided runtime files.

## Compiled APK contents are not editable source

The APK also contains DEX bytecode, a compiled Android manifest and resource table, AndroidX/Capacitor/plugin classes, ABI-specific native libraries, and ML Kit model files. These are generated or third-party runtime artifacts. Decompiling DEX can produce approximations, not the original Java/Kotlin source, comments, Gradle project, or Git history. The editable Capacitor configuration, plugin dependencies, Android resource sources, scripts, web source and backend source are already tracked in this branch.

No signing keys, passwords, service-role secrets, or local account credentials are copied from an APK or added to GitHub.

## GitHub Actions source archive

Use the repair branch `repair/v3.10.7-sequential` with the workflow `Validate and package MedStock Alert source ZIP only`. The resulting artifact is named `MedStock-Alert-source`. It validates the tracked source and packages the source tree; it does not build or upload an APK. The artifact retention configured by the workflow is 14 days.

## Result

The APK was checked against the repair branch. No missing first-party editable JavaScript, HTML, TypeScript, Kotlin, or Java source was identified that could be restored from this binary. The current 3.16.0 source is retained as the canonical project; the older HTML and legal-page copies inside the APK are not substituted for it. See `APK_3.16.0_SOURCE_ALIGNMENT_AUDIT.md` and `CHANGELOG_V3.16.0.txt` for the full reconciliation notes.


## GitHub branch reconciliation and current source scope

The repair branch has been reconciled with the collaboration features that were present on the repository's newer `main` branch but missing from the earlier repair snapshot. Current editable source includes shared team inbox, Owner-only DEMO alerts, action acknowledgements, backup-person assignment, protected manager staff/audit view and organisation-scoped Realtime updates. Matching migrations and the scheduled Edge Function were already tracked. Three dedicated regression scripts now run through `npm run test:logic`.

This section records source completeness across GitHub branches. It does not assert that these collaboration features were present in the uploaded APK; the embedded APK HTML is older and a build from the merged source would be a newer app.
