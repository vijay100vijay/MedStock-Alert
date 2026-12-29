# MedStock Alert – Google Play production release setup

## What is already in the repository

- The debug APK workflow remains for device testing.
- The Play Store AAB workflow is .github/workflows/android-release-aab.yml.
- The workflow refuses to build unless all four Android signing secrets exist.
- The keystore is decoded only on the GitHub runner and is never committed.
- The generated Gradle project is checked for the supported Capacitor 9 Android API target.
- The release workflow creates a monotonically increasing version code and uploads a signed .aab artifact. It does not publish automatically to Google Play.

## Create the upload key on a trusted Windows computer

Install a current Java JDK and open PowerShell in a private folder outside the repository. Choose a strong password and keep it in a password manager.

Run:

    keytool -genkeypair -v -keystore medstock-upload-key.jks -keyalg RSA -keysize 4096 -validity 10000 -alias medstock-upload

Store the JKS file and its passwords in at least two secure backup locations. Losing the upload key can complicate future updates. Never upload the JKS file into GitHub or the public repository.

Convert it to Base64 for a GitHub Actions secret:

    [Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\medstock-upload-key.jks")) | Set-Clipboard

In the private GitHub repository, open Settings → Secrets and variables → Actions → New repository secret and add:

- ANDROID_KEYSTORE_BASE64: clipboard contents from the Base64 command.
- ANDROID_KEYSTORE_PASSWORD: the keystore password.
- ANDROID_KEY_ALIAS: medstock-upload.
- ANDROID_KEY_PASSWORD: the key password (it may be the same, if chosen that way).

Do not paste these values into a chat, issue, commit, workflow YAML, or source file.

## Generate the signed bundle

1. Open the private repository → Actions.
2. Select Build MedStock Alert signed Play Store AAB.
3. Choose Run workflow.
4. Check that the build passes SDK verification, regression tests, dependency audit, signing, and AAB signature verification.
5. Download the MedStock-Alert-Play-Store-AAB artifact.
6. Upload the signed .aab in Play Console after completing the app listing and declarations.

The app must be registered in Play Console under the same package/application ID for all future releases. Do not change the package ID or lose the upload key after the first Play upload.

## Before submission

- Publish the public HTTPS privacy-policy and account-deletion URLs.
- Add the exact external deletion page URL to Supabase Auth's redirect URL allow-list.
- Add both URLs in Play Console.
- Complete the Data safety and account-deletion questions accurately.
- Verify the developer name and privacy contact details match the Play listing.
- Complete applicable internal/closed testing requirements.
- Test OAuth, barcode scanning, Android notifications, app deletion, restore, and offline behavior on physical devices.

The production workflow is intentionally manual and protected. A successful debug build is not a Play Store release.
## Android notification and reminder timing

MedStock requests the standard Android notification permission on first use where the operating system requires it. Expiry reminders use inexact, idle-aware scheduling (`allowWhileIdle`) and do not request `SCHEDULE_EXACT_ALARM` or `USE_EXACT_ALARM`. Do not declare the special Alarms & reminders permission for this implementation. Android may delay inexact reminders because of Doze, battery saver, and manufacturer background limits; the app explains the option to set MedStock battery use to Unrestricted. Test the native Allow / Don't allow prompt, later re-enablement from Settings, denied/system-disabled states, app-closed delivery, and reboot behaviour on physical Android devices.
