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

The APK's launcher and round-icon artwork are tracked under `android-resources/mipmap-xxxhdpi/` as WebP assets. Editable Android vector XML recreates the blue shield, medical cross and red bell for adaptive icons. The startup screen is source-controlled as a resolution-independent gradient layer-list and matching vector brand mark. `scripts/add-android-resources.js` copies these resources into the generated Android project after Capacitor sync. The web favicon `icon.svg` remains separate. Density-specific splash PNG variants are not stored; the source splash drawable scales at runtime.

## Not proven by the APK

An APK cannot restore the original Android Gradle project, original editable icon artwork, Git history, Supabase migrations/config, Edge Function source, local secrets, Play signing key, or external account settings. Those must come from their original source systems and should not be guessed from compiled output.

No APK/AAB was built or signed during this audit.
