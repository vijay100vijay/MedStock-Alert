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
  npm run test:logic
  if ($LASTEXITCODE -ne 0) { throw 'Regression tests failed; Android release build stopped.' }
  npm install --no-save --package-lock=false @supabase/supabase-js@2.121.0 https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz playwright@1.58.2
  if ($LASTEXITCODE -ne 0) { throw 'Pinned browser and responsive-test library installation failed.' }
  npx playwright install chromium
  if ($LASTEXITCODE -ne 0) { throw 'Playwright Chromium installation failed.' }
  npm run build:vendor-libs
  if ($LASTEXITCODE -ne 0) { throw 'Bundled browser library generation failed.' }
  npm run build:native-bridge
  if ($LASTEXITCODE -ne 0) { throw 'Native bridge build failed.' }

  # Restore the versioned source media to a temporary folder and compress it
  # once, at the same 720p/AAC settings as CI. This avoids recompressing an
  # already-compressed local copy and never removes the tour feature.
  if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
    throw 'Install GitHub CLI and run gh auth login to restore the versioned offline tour assets.'
  }
  if (-not (Get-Command ffmpeg -ErrorAction SilentlyContinue) -or -not (Get-Command ffprobe -ErrorAction SilentlyContinue)) {
    throw 'Install FFmpeg (ffmpeg and ffprobe) and add its bin folder to PATH before building the signed APK.'
  }
  $TourWorkDir = Join-Path $env:TEMP ('medstock-release-media-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $TourWorkDir | Out-Null
  gh release download medstock-tour-v3.9.9 --repo vijay100vijay/MedStock-Alert --dir $TourWorkDir --pattern medstock-app-tour.mp4 --pattern medstock-app-tour-poster.png
  if ($LASTEXITCODE -ne 0) { throw 'Could not restore the offline tour assets. Check gh auth status.' }
  $TourVideoSource = Join-Path $TourWorkDir 'medstock-app-tour.mp4'
  $TourPoster = Join-Path $TourWorkDir 'medstock-app-tour-poster.png'
  $TourCompressed = Join-Path $TourWorkDir 'medstock-app-tour-compressed.mp4'
  foreach ($TourAsset in @($TourVideoSource,$TourPoster)) {
    if (-not (Test-Path $TourAsset) -or (Get-Item $TourAsset).Length -lt 10000) {
      throw "Required offline tour asset is missing or incomplete: $TourAsset"
    }
  }
  $TourOriginalBytes = (Get-Item $TourVideoSource).Length
  & ffmpeg -hide_banner -loglevel error -y -i $TourVideoSource -map 0:v:0 -map '0:a?' -c:v libx264 -preset medium -crf 26 -pix_fmt yuv420p -c:a aac -b:a 128k -movflags +faststart $TourCompressed
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $TourCompressed)) { throw 'Tour video compression failed.' }
  $TourCompressedBytes = (Get-Item $TourCompressed).Length
  if ($TourCompressedBytes -ge $TourOriginalBytes) { throw 'Compressed tour video is not smaller than its versioned source.' }
  $TourDimensions = (& ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=s=x:p=0 $TourCompressed).Trim()
  $TourAudioCodec = (& ffprobe -v error -select_streams a:0 -show_entries stream=codec_name -of default=noprint_wrappers=1:nokey=1 $TourCompressed).Trim()
  if ($LASTEXITCODE -ne 0 -or $TourDimensions -ne '1280x720' -or $TourAudioCodec -ne 'aac') {
    throw "Tour video integrity check failed. Dimensions=$TourDimensions, audio=$TourAudioCodec"
  }
  foreach ($Destination in @('www/media','public/media')) {
    $Directory = Join-Path $Root $Destination
    New-Item -ItemType Directory -Force -Path $Directory | Out-Null
    Copy-Item -Force $TourCompressed -Destination (Join-Path $Directory 'medstock-app-tour.mp4')
    Copy-Item -Force $TourPoster -Destination $Directory
  }
  $TourSavedBytes = $TourOriginalBytes - $TourCompressedBytes
  $TourSavedPercent = [math]::Round(($TourSavedBytes / $TourOriginalBytes) * 100, 1)
  Write-Host ("Tour video: {0:N0} -> {1:N0} bytes (saved {2:N0} bytes / {3}%)" -f $TourOriginalBytes,$TourCompressedBytes,$TourSavedBytes,$TourSavedPercent)

  if (-not (Test-Path (Join-Path $Root 'android/app/build.gradle'))) {
    npx cap add android
    if ($LASTEXITCODE -ne 0) { throw 'Capacitor Android project generation failed.' }
  }
  npx cap sync android
  if ($LASTEXITCODE -ne 0) { throw 'Capacitor Android sync failed.' }
  node scripts/configure-android-version.js
  if ($LASTEXITCODE -ne 0) { throw 'Android versionCode/versionName configuration failed.' }
  node scripts/configure-android-abis.js
  if ($LASTEXITCODE -ne 0) { throw 'Release-only ABI configuration failed.' }
  node scripts/android-abi-regression-tests.js
  if ($LASTEXITCODE -ne 0) { throw 'Android ABI regression tests failed.' }
  node scripts/check-android-sdk.js
  if ($LASTEXITCODE -ne 0) { throw 'Android SDK target verification failed.' }
  node scripts/add-android-resources.js
  if ($LASTEXITCODE -ne 0) { throw 'Android resource generation failed.' }
  node scripts/preflight.js
  if ($LASTEXITCODE -ne 0) { throw 'Preflight checks failed.' }
  npm run test:logic
  if ($LASTEXITCODE -ne 0) { throw 'Regression tests failed.' }
  node scripts/tour-asset-regression-tests.js
  if ($LASTEXITCODE -ne 0) { throw 'Tour asset regression tests failed.' }
  node scripts/issue-21-responsive-tests.js
  if ($LASTEXITCODE -ne 0) { throw 'Responsive header tests failed.' }
  node scripts/issue-37-font-size-tests.js
  if ($LASTEXITCODE -ne 0) { throw 'Font-size scaling tests failed.' }
  node scripts/issue-70-notification-banner-tests.js
  if ($LASTEXITCODE -ne 0) { throw 'Notification banner tests failed.' }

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
  node scripts/verify-android-apk-abis.js $Apk release
  if ($LASTEXITCODE -ne 0) { throw 'Release APK ABI verification failed; emulator ABIs must not be present.' }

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
    foreach ($Asset in @(
      'assets/public/vendor/supabase.js',
      'assets/public/vendor/xlsx.full.min.js',
      'assets/public/media/medstock-app-tour.mp4',
      'assets/public/media/medstock-app-tour-poster.png',
      'assets/public/delete-account.html',
      'assets/public/privacy.html'
    )) {
      if ($Names -notcontains $Asset) { throw "APK is missing bundled asset $Asset" }
    }
    $IndexEntry = $Zip.GetEntry('assets/public/index.html')
    if (-not $IndexEntry) { throw 'APK is missing the bundled application index.' }
    $IndexPath = Join-Path $env:TEMP ('medstock-release-index-' + [guid]::NewGuid().ToString('N') + '.html')
    [IO.Compression.ZipFileExtensions]::ExtractToFile($IndexEntry,$IndexPath,$true)
    try {
      $IndexHtml = Get-Content -LiteralPath $IndexPath -Raw
      foreach ($Marker in @('authGoogle','signInWithOAuth','importExcel','readAsArrayBuffer')) {
        if (-not $IndexHtml.Contains($Marker)) { throw "APK is missing required Google sign-in or Excel import code: $Marker" }
      }
    } finally {
      Remove-Item -Force -LiteralPath $IndexPath -ErrorAction SilentlyContinue
    }
    $LargestEntries = @($Zip.Entries | Where-Object { -not $_.FullName.EndsWith('/') } | Sort-Object Length -Descending | Select-Object -First 15)
    Write-Host ''
    Write-Host 'Largest signed APK entries (uncompressed bytes / compressed bytes):'
    foreach ($Entry in $LargestEntries) {
      Write-Host ('{0,12:N0} / {1,12:N0}  {2}' -f $Entry.Length,$Entry.CompressedLength,$Entry.FullName)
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
  if ($TourWorkDir -and (Test-Path -LiteralPath $TourWorkDir)) {
    Remove-Item -Recurse -Force -LiteralPath $TourWorkDir
  }
}
