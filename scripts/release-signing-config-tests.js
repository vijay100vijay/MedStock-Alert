'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const androidDir = path.join(root, 'android');
const appDir = path.join(androidDir, 'app');
const gradleFile = path.join(appDir, 'build.gradle');
const scriptFile = path.join(__dirname, 'configure-android-release-signing.js');
const hadAndroidDir = fs.existsSync(androidDir);
const hadAppDir = fs.existsSync(appDir);
const originalGradle = fs.existsSync(gradleFile) ? fs.readFileSync(gradleFile, 'utf8') : null;
const fakeKeystore = path.join(os.tmpdir(), 'medstock-release-signing-test-' + process.pid + '.jks');

function gradleFixture(withSigningConfig) {
  return [
    'plugins { id "com.android.application" }',
    'android {',
    '    namespace "com.medstock.alert"',
    '    compileSdk 37',
    '    defaultConfig {',
    '        applicationId "com.medstock.alert"',
    '        minSdk 23',
    '        targetSdk 37',
    '        versionCode 1',
    '        versionName "1.0.0"',
    '    }',
    withSigningConfig ? [
      '    signingConfigs {',
      '        release {',
      '            storeFile file("old-upload-key.jks")',
      '            storePassword "old-password"',
      '            keyAlias "old-alias"',
      '            keyPassword "old-key-password"',
      '        }',
      '    }'
    ].join('\n') : '',
    '    buildTypes {',
    '        release {',
    '            minifyEnabled false',
    '            debuggable true',
    '            signingConfig signingConfigs.debug',
    '        }',
    '        debug {',
    '            debuggable true',
    '        }',
    '    }',
    '}',
    ''
  ].filter(Boolean).join('\n');
}

function runFixture(withSigningConfig) {
  fs.writeFileSync(gradleFile, gradleFixture(withSigningConfig), 'utf8');
  fs.writeFileSync(fakeKeystore, 'test-only-not-a-real-keystore');
  const env = {
    ...process.env,
    MEDSTOCK_KEYSTORE_FILE: fakeKeystore,
    ANDROID_KEYSTORE_PASSWORD: 'test-store-password',
    ANDROID_KEY_ALIAS: 'test-upload-alias',
    ANDROID_KEY_PASSWORD: 'test-key-password',
    MEDSTOCK_VERSION_CODE: '1900000000',
    MEDSTOCK_VERSION_NAME: '3.10.6-test'
  };
  const result = spawnSync(process.execPath, [scriptFile], { cwd: root, env, encoding: 'utf8' });
  assert.equal(result.status, 0, 'Release Gradle configuration failed: ' + (result.stderr || result.stdout));
  const generated = fs.readFileSync(gradleFile, 'utf8');
  const releaseStart = generated.indexOf('release {', generated.indexOf('buildTypes'));
  const releaseEnd = generated.indexOf('\n        }', releaseStart);
  assert.ok(releaseStart >= 0 && releaseEnd > releaseStart, 'Generated release block must exist.');
  const release = generated.slice(releaseStart, releaseEnd);
  const debugStart = generated.indexOf('debug {', generated.indexOf('buildTypes'));
  const debugEnd = generated.indexOf('\n        }', debugStart);
  const debug = generated.slice(debugStart, debugEnd);
  assert.match(generated, /versionCode 1900000000/);
  assert.match(generated, /versionName "3\.10\.6-test"/);
  assert.match(generated, /storeFile file\(System\.getenv\("MEDSTOCK_KEYSTORE_FILE"\)\)/);
  assert.match(generated, /storePassword System\.getenv\("ANDROID_KEYSTORE_PASSWORD"\)/);
  assert.match(generated, /keyAlias System\.getenv\("ANDROID_KEY_ALIAS"\)/);
  assert.match(generated, /keyPassword System\.getenv\("ANDROID_KEY_PASSWORD"\)/);
  assert.match(release, /signingConfig signingConfigs\.release/);
  assert.match(release, /debuggable false/);
  assert.doesNotMatch(release, /debuggable true/);
  assert.doesNotMatch(release, /signingConfig signingConfigs\.debug/);
  assert.match(debug, /debuggable true/);
  assert.doesNotMatch(generated, /test-store-password|test-key-password|test-upload-alias/);
}

const releaseWorkflow=fs.readFileSync(path.join(root,'.github','workflows','android-release-aab.yml'),'utf8');
assert.match(releaseWorkflow,/export MEDSTOCK_VERSION_CODE=\$\(\(1000 \+ GITHUB_RUN_NUMBER\)\)/,'Release builds must generate a version code greater than 13.');
assert.match(releaseWorkflow,/test "\$VERSION_CODE" -gt 13/,'Release APK verification must reject version codes 13 and below.');
assert.match(releaseWorkflow,/AAB_DEBUGGABLE=.*dump manifest/,'Release AAB manifest must be inspected with bundletool.');
assert.match(releaseWorkflow,/test "\$AAB_DEBUGGABLE" = "false"/,'Release AAB must be verified as non-debuggable.');
assert.ok(releaseWorkflow.includes('keytool -printcert -jarfile "$AAB" > aab-certificate.txt'),'Release AAB certificate details must be read from the signed bundle.');
assert.ok(releaseWorkflow.includes('AAB_CERT="$(awk ') && releaseWorkflow.includes('aab-certificate.txt'),'Release AAB signer fingerprint must be extracted from the bundle certificate details.');

const androidResourceSource=fs.readFileSync(path.join(__dirname,'add-android-resources.js'),'utf8');
assert.ok(androidResourceSource.includes('android.webkit.WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);'),'WebView debugging must be enabled only for debug builds and disabled in release.');

try {
  fs.mkdirSync(appDir, { recursive: true });
  runFixture(false);
  runFixture(true);
  process.stdout.write('PASS  Release Gradle config uses a local signing key and debuggable=false; debug remains unchanged.\n');
} finally {
  if (originalGradle !== null) fs.writeFileSync(gradleFile, originalGradle, 'utf8');
  else if (fs.existsSync(gradleFile)) fs.unlinkSync(gradleFile);
  if (!hadAppDir && fs.existsSync(appDir)) {
    try { fs.rmdirSync(appDir); } catch {}
  }
  if (!hadAndroidDir && fs.existsSync(androidDir)) {
    try { fs.rmdirSync(androidDir); } catch {}
  }
  if (fs.existsSync(fakeKeystore)) fs.unlinkSync(fakeKeystore);
}
