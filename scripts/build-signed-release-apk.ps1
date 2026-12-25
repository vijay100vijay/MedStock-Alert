$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

function ConvertFrom-SecureInput([Security.SecureString]$Secure) {
  $Ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Secure)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($Ptr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Ptr) }
}

Write-Host 'MedStock Alert - signed Android RELEASE APK'
Write-Host 'Build command: Gradle assembleRelease (not assembleDebug).'
Write-Host 'Keystore and passwords remain on this computer and are never uploaded to GitHub.'
$KeystoreInput = Read-Host 'Full path to your existing .jks/.keystore file'
if (-not (Test-Path -LiteralPath $KeystoreInput -PathType Leaf)) {
  Write-Host ''
  Write-Host 'No keystore exists at that path.'
  Write-Host 'For a never-published app, create a key locally with:'
  Write-Host 'keytool -genkeypair -v -keystore "$HOME\medstock-upload-key.jks" -alias medstock-upload -keyalg RSA -keysize 4096 -validity 10000'
  Write-Host 'For an app already registered in Play Console, use its existing upload key or complete an upload-key reset in Play Console first.'
  Write-Host 'Back up the key and passwords securely. Do not upload them or send them in chat.'
  exit 2
}

$Keystore = (Resolve-Path -LiteralPath $KeystoreInput).Path
$Alias = Read-Host 'Keystore key alias'
$StoreSecure = Read-Host 'Keystore password' -AsSecureString
$KeySecure = Read-Host 'Key password (may be the same)' -AsSecureString
$StorePassword = ConvertFrom-SecureInput $StoreSecure
$KeyPassword = ConvertFrom-SecureInput $KeySecure
$ExpectedCert = $null

try {
  if (-not (Get-Command keytool -ErrorAction SilentlyContinue)) {
    throw 'keytool was not found. Install a JDK and ensure its bin folder is on PATH.'
  }
  if (-not (Get-Command java -ErrorAction SilentlyContinue)) {
    throw 'java was not found. Install JDK 21 and ensure its bin folder is on PATH.'
  }

  npm ci
  if ($LASTEXITCODE -ne 0) { throw 'npm ci failed.' }
  npm run install:browser-libraries
  if ($LASTEXITCODE -ne 0) { throw 'Pinned browser library installation failed.' }
  npm run build:vendor-libs
  if ($LASTEXITCODE -ne 0) { throw 'Bundled browser library generation failed.' }
  npm run build:native-bridge
  if ($LASTEXITCODE -ne 0) { throw 'Native bridge build failed.' }

  # Restore the project's required offline tour media without copying any secrets.
  $MediaDir = Join-Path $Root 'media'
  New-Item -ItemType Directory -Force -Path $MediaDir | Out-Null
  $TourVideo = Join-Path $MediaDir 'medstock-app-tour.mp4'
  $TourPoster = Join-Path $MediaDir 'medstock-app-tour-poster.png'
  if (-not (Test-Path $TourVideo) -or -not (Test-Path $TourPoster)) {
    if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
      throw 'The offline tour assets are absent. Install GitHub CLI, run gh auth login, then retry.'
    }
    gh release download medstock-tour-v3.9.9 --repo vijay100vijay/MedStock-Alert --dir $MediaDir --pattern medstock-app-tour.mp4 --pattern medstock-app-tour-poster.png
    if ($LASTEXITCODE -ne 0) { throw 'Could not restore the offline tour assets. Check gh auth status.' }
  }
  foreach ($TourAsset in @($TourVideo,$TourPoster)) {
    if (-not (Test-Path $TourAsset) -or (Get-Item $TourAsset).Length -lt 10000) {
      throw "Required offline tour asset is missing or incomplete: $TourAsset"
    }
  }
  foreach ($Destination in @('www/media','public/media')) {
    $Directory = Join-Path $Root $Destination
    New-Item -ItemType Directory -Force -Path $Directory | Out-Null
    Copy-Item -Force $TourVideo,$TourPoster -Destination $Directory
  }

  if (-not (Test-Path (Join-Path $Root 'android/app/build.gradle'))) {
    npx cap add android
    if ($LASTEXITCODE -ne 0) { throw 'Capacitor Android project generation failed.' }
  }
  npx cap sync android
  if ($LASTEXITCODE -ne 0) { throw 'Capacitor Android sync failed.' }
  node scripts/add-android-resources.js
  if ($LASTEXITCODE -ne 0) { throw 'Android resource generation failed.' }
  node scripts/preflight.js
  if ($LASTEXITCODE -ne 0) { throw 'Preflight checks failed.' }
  npm run test:logic
  if ($LASTEXITCODE -ne 0) { throw 'Regression tests failed.' }

  # Temporarily expose credentials only as process environment variables for Gradle.
  $env:MEDSTOCK_KEYSTORE_FILE = $Keystore
  $env:ANDROID_KEYSTORE_PASSWORD = $StorePassword
  $env:ANDROID_KEY_ALIAS = $Alias
  $env:ANDROID_KEY_PASSWORD = $KeyPassword
  $env:MEDSTOCK_VERSION_CODE = [string]([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())
  $env:MEDSTOCK_VERSION_NAME = [string](node -p "require('./package.json').version")
  if ($LASTEXITCODE -ne 0) { throw 'Could not read package version.' }

  # Export the public cert for later fingerprint comparison. The password is passed
  # via an environment-variable indirection, not as a command-line argument.
  $env:KEYTOOL_STOREPASS = $StorePassword
  $ExpectedCert = Join-Path $env:TEMP ('medstock-release-cert-' + [guid]::NewGuid().ToString('N') + '.der')
  & keytool -exportcert -keystore $Keystore -alias $Alias -storepass:env KEYTOOL_STOREPASS -file $ExpectedCert
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $ExpectedCert)) {
    throw 'Could not export the public certificate from the selected keystore. Check its password and alias.'
  }
  $ExpectedFingerprint = (Get-FileHash -LiteralPath $ExpectedCert -Algorithm SHA256).Hash.ToLowerInvariant()

  node scripts/configure-android-release-signing.js
  if ($LASTEXITCODE -ne 0) { throw 'Release signing configuration failed.' }

  $Apk = Join-Path $Root 'android/app/build/outputs/apk/release/app-release.apk'
  if (Test-Path -LiteralPath $Apk) { Remove-Item -Force -LiteralPath $Apk }
  $BuildStarted = Get-Date
  Push-Location (Join-Path $Root 'android')
  try {
    .\gradlew.bat assembleRelease
    if ($LASTEXITCODE -ne 0) { throw 'Gradle assembleRelease failed.' }
  } finally {
    Pop-Location
  }

  if (-not (Test-Path -LiteralPath $Apk -PathType Leaf)) { throw 'Gradle did not create app-release.apk.' }
  if ((Get-Item -LiteralPath $Apk).LastWriteTimeUtc -lt $BuildStarted.ToUniversalTime()) {
    throw 'The release APK is older than this build; refusing to report a stale artifact as successful.'
  }

  $Sdk = $env:ANDROID_SDK_ROOT
  if (-not $Sdk) { $Sdk = $env:ANDROID_HOME }
  if (-not $Sdk) { throw 'Set ANDROID_SDK_ROOT or ANDROID_HOME to the installed Android SDK.' }

  $Analyzer = (Get-Command apkanalyzer.bat -ErrorAction SilentlyContinue).Source
  if (-not $Analyzer) {
    $Candidates = Get-ChildItem (Join-Path $Sdk 'cmdline-tools') -Filter apkanalyzer.bat -Recurse -ErrorAction SilentlyContinue
    if ($Candidates.Count -gt 0) { $Analyzer = ($Candidates | Sort-Object FullName -Descending | Select-Object -First 1).FullName }
  }
  if (-not $Analyzer) { throw 'apkanalyzer.bat not found. Install Android SDK Command-line Tools.' }

  $Signer = (Get-Command apksigner.bat -ErrorAction SilentlyContinue).Source
  if (-not $Signer) {
    $Candidates = Get-ChildItem (Join-Path $Sdk 'build-tools') -Filter apksigner.bat -Recurse -ErrorAction SilentlyContinue
    if ($Candidates.Count -gt 0) { $Signer = ($Candidates | Sort-Object FullName -Descending | Select-Object -First 1).FullName }
  }
  if (-not $Signer) { throw 'apksigner.bat not found. Install Android SDK Build-Tools.' }

  # Check the final, built APK manifest—not just the Gradle source.
  $Debuggable = & $Analyzer manifest debuggable $Apk
  if ($LASTEXITCODE -ne 0 -or "$Debuggable".Trim().ToLowerInvariant() -ne 'false') {
    throw "Release APK debuggable flag must be false. apkanalyzer returned: $Debuggable"
  }
  $ApplicationId = & $Analyzer manifest application-id $Apk
  if ($LASTEXITCODE -ne 0 -or "$ApplicationId".Trim() -ne 'com.medstock.alert') {
    throw "Unexpected APK application ID: $ApplicationId"
  }

  # Verify the APK cryptographic signature and compare the signer with your own key.
  $Signature = & $Signer verify --verbose --print-certs $Apk 2>&1
  if ($LASTEXITCODE -ne 0) { throw "apksigner verification failed: $Signature" }
  if ("$Signature" -match 'CN=Android Debug') { throw 'APK is signed with the Android Debug certificate.' }
  $SignerFingerprints = [regex]::Matches("$Signature", '(?im)^\s*Signer #\d+ certificate SHA-256 digest:\s*([0-9a-f:]+)\s*$')
  if ($SignerFingerprints.Count -ne 1) {
    throw 'Could not uniquely identify the release APK signing certificate in apksigner output.'
  }
  $ActualFingerprint = $SignerFingerprints[0].Groups[1].Value.Replace(':','').ToLowerInvariant()
  if ($ActualFingerprint -ne $ExpectedFingerprint) {
    throw 'APK signing certificate does not match the keystore selected for this build.'
  }

  # Confirm both local browser libraries are inside the Android APK.
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $Zip = [IO.Compression.ZipFile]::OpenRead($Apk)
  try {
    $Names = @($Zip.Entries | ForEach-Object { $_.FullName })
    foreach ($Asset in @('assets/public/vendor/supabase.js','assets/public/vendor/xlsx.full.min.js')) {
      if ($Names -notcontains $Asset) { throw "APK is missing bundled asset $Asset" }
    }
  } finally {
    $Zip.Dispose()
  }

  Write-Host ''
  Write-Host 'SIGNED RELEASE APK VERIFIED'
  Write-Host "APK: $Apk"
  Write-Host "Application ID: $ApplicationId"
  Write-Host "debuggable: $Debuggable"
  Write-Host "Keystore certificate SHA-256: $ActualFingerprint"
  Write-Host 'apksigner: cryptographic verification successful; local keystore fingerprint matches.'
  Write-Host 'Bundled Supabase and SheetJS assets: present.'
} finally {
  Remove-Item Env:MEDSTOCK_KEYSTORE_FILE -ErrorAction SilentlyContinue
  Remove-Item Env:ANDROID_KEYSTORE_PASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:ANDROID_KEY_ALIAS -ErrorAction SilentlyContinue
  Remove-Item Env:ANDROID_KEY_PASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:MEDSTOCK_VERSION_CODE -ErrorAction SilentlyContinue
  Remove-Item Env:MEDSTOCK_VERSION_NAME -ErrorAction SilentlyContinue
  Remove-Item Env:KEYTOOL_STOREPASS -ErrorAction SilentlyContinue
  $StorePassword = $null
  $KeyPassword = $null
  $StoreSecure = $null
  $KeySecure = $null
  if ($ExpectedCert -and (Test-Path -LiteralPath $ExpectedCert)) {
    Remove-Item -Force -LiteralPath $ExpectedCert
  }
}
