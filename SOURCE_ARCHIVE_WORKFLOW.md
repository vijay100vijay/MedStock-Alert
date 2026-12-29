# MedStock Alert 3.16.0 source archive workflow

The current editable project is maintained on the main branch. The source-only archive workflow checks out that branch directly, validates it and uploads a source ZIP. It does not call the older repair branch and does not compile, sign or upload an APK/AAB.

## Run it from GitHub Actions

1. Open the repository's **Actions** tab.
2. Choose **MedStock Alert 3.16.0 source archive (no APK)**.
3. Select **Run workflow** and choose the main branch.

The workflow also runs automatically when app source, scripts, Android resources, Supabase files, documentation, package manifests or the source workflow itself changes on main. It installs the locked Node dependencies and pinned browser libraries, builds the local vendor and native bridge assets, runs preflight checks and the complete logic regression suite, then packages the tracked current source tree into the MedStock-Alert-v3.16.0-source artifact.

The source artifact is retained for 14 days. Download it from the completed workflow run's **Artifacts** section. This source-only workflow never creates an APK or AAB.

## Browse the editable project directly

The main branch is the canonical current source. The complete source includes the root application, byte-identical public/index.html and www/index.html mirrors, Capacitor configuration, Android resource templates, native bridge sources, Supabase migrations and Edge Functions, documentation, tests and GitHub Actions workflows.
