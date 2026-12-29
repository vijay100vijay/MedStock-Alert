# APK match reference branch

This branch was created separately from `main` so the current 3.16.0 source remains untouched.

Target APK: `MedStock-Alert-3_16_0-digest-debug.apk`
APK SHA-256: `56d6ce8834aa4415d119ef7a91b7307ee4cf8ba4e6acfa5dbee4fcac0c34a579`
Android package version: 3.16.0
Embedded web application version: 3.10.7

## Important version mismatch

The APK's Android package is version 3.16.0, but its embedded web bundle identifies itself as 3.10.7. Copying that bundle over the current source would be a rollback, not a 100% matching update.

This branch is a safe starting point for APK comparison. A compiled APK does not contain the original full editable source project; DEX bytecode, native shared libraries, generated runtime bundles, and ML Kit models cannot be converted back into the exact original source.

The extracted APK asset reference archive is provided separately in this conversation. Review it before manually merging any files. The `main` branch is intentionally not overwritten.