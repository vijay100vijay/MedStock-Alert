# APK similarity and source coverage

Reference APK: `MedStock-Alert-3_16_0-digest-debug.apk`  
SHA-256: `56d6ce8834aa4415d119ef7a91b7307ee4cf8ba4e6acfa5dbee4fcac0c34a579`

## Measured file-level result

The eight first-party web/config files embedded in the APK were compared with the canonical source files in GitHub.

- 4/8 files are byte-identical: terms, icon, manifest and service worker.
- 1/8 is semantically identical but formatted differently: Capacitor configuration.
- 3/8 are intentionally different: main app HTML, privacy and account-deletion pages.
- File-count similarity including semantic config: **62.5%**.
- Strict byte-identical file match: **50.0%**.

This is not a whole-app visual or behavioural similarity score.

## Why not 100%?

The APK Android manifest says 3.16.0, but its embedded `assets/public/index.html` declares `MEDSTOCK_APP_VERSION='3.10.7'`. The GitHub source now carries the newer 3.16.0 app, including later app-lock, device security, data recovery and organisation collaboration work. The APK's privacy and account-deletion pages are also legacy copies.

Replacing the current source with those older files would reduce the maintained app and remove later fixes. The repository therefore keeps 3.16.0 as its current source and documents the mismatch rather than pretending the older payload is identical.

## Source coverage

The identifiable MedStock-owned logic is represented by editable source. Capacitor bridges, plugin registries, vendor JavaScript, ML Kit models, native libraries, DEX and generated Android resources are build outputs/dependencies; their source inputs, pinned dependency versions and generation steps are tracked. A source-alignment regression test now checks HTML/legal/service-worker mirrors, app version, Capacitor configuration, required plugin dependencies, pinned vendor versions, and native resource templates.

## What would establish 100% app equivalence?

Build a new APK from the GitHub 3.16.0 source, then compare its extracted app assets, configuration, plugin registry and runtime behaviour. That is a new-build verification task, not something that can be proven by copying files out of the older APK. No APK was built by this source-only update.
