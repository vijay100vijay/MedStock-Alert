'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const script = path.join(__dirname, 'configure-android-version.js');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'medstock-android-version-'));
const gradleFile = path.join(temp, 'build.gradle');

function fixture() {
  return [
    'plugins { id "com.android.application" }',
    'android {',
    '    namespace "com.medstock.alert"',
    '    defaultConfig {',
    '        applicationId "com.medstock.alert"',
    '        minSdk 23',
    '        targetSdk 37',
    '        versionCode 1',
    '        versionName "1.0.0"',
    '    }',
    '    buildTypes {',
    '        debug { debuggable true }',
    '        release { minifyEnabled false }',
    '    }',
    '}',
    ''
  ].join('\n');
}

function run(env = {}) {
  return spawnSync(process.execPath, [script, gradleFile], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, MEDSTOCK_VERSION_CODE: '', MEDSTOCK_VERSION_NAME: '', ...env }
  });
}

try {
  fs.writeFileSync(gradleFile, fixture(), 'utf8');
  const result = run();
  assert.equal(result.status, 0, 'Default Android version setup failed: ' + (result.stderr || result.stdout));
  let generated = fs.readFileSync(gradleFile, 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  assert.equal(pkg.version, '3.13.0');
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  assert.match(generated, /versionCode 10\b/);
  assert.ok(generated.includes('versionName "' + pkg.version + '"'));
  assert.match(generated, /debuggable true/);
  assert.match(generated, /minifyEnabled false/);

  const override = run({ MEDSTOCK_VERSION_CODE: '234567', MEDSTOCK_VERSION_NAME: '3.13.0-rc1' });
  assert.equal(override.status, 0, 'Release version override failed: ' + (override.stderr || override.stdout));
  generated = fs.readFileSync(gradleFile, 'utf8');
  assert.match(generated, /versionCode 234567\b/);
  assert.ok(generated.includes('versionName "3.13.0-rc1"'));

  const invalid = run({ MEDSTOCK_VERSION_CODE: '9' });
  assert.notEqual(invalid.status, 0, 'Previous maximum version code 9 must be rejected.');

  process.stdout.write('PASS Android version configuration uses versionCode 10 above previous maximum 9, matching package versionName, and validated release overrides.\n');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
