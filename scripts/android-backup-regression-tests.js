'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { configureBackupProtection } = require('./add-android-resources');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'medstock-android-backup-'));
try {
  const appMain = path.join(root, 'app', 'src', 'main');
  fs.mkdirSync(appMain, { recursive: true });
  const xmlDir = path.join(appMain, 'res', 'xml');
  fs.mkdirSync(xmlDir, { recursive: true });
  // Match the production setup order: tracked Android XML templates are copied
  // into the generated app before the manifest backup attributes are applied.
  for (const name of ['backup_rules.xml', 'data_extraction_rules.xml']) {
    fs.copyFileSync(path.join(__dirname, '..', 'android-resources', 'xml', name), path.join(xmlDir, name));
  }
  const original = '<?xml version="1.0"?><manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:allowBackup="true" android:label="MedStock"></application></manifest>';
  let configured = configureBackupProtection(original, appMain);
  assert.ok(configured.includes('android:allowBackup="false"'));
  assert.ok(configured.includes('android:fullBackupContent="@xml/backup_rules"'));
  assert.ok(configured.includes('android:dataExtractionRules="@xml/data_extraction_rules"'));
  const legacy = fs.readFileSync(path.join(xmlDir, 'backup_rules.xml'), 'utf8');
  const extraction = fs.readFileSync(path.join(xmlDir, 'data_extraction_rules.xml'), 'utf8');
  for (const domain of ['root', 'file', 'database', 'sharedpref', 'external']) {
    assert.ok(legacy.includes('<exclude domain="' + domain + '" path="." />'));
    assert.ok(extraction.includes('<exclude domain="' + domain + '" path="." />'));
  }
  assert.ok(extraction.includes('<cloud-backup>') && extraction.includes('</cloud-backup>'));
  assert.ok(extraction.includes('<device-transfer>') && extraction.includes('</device-transfer>'));
  configured = configureBackupProtection(configured, appMain);
  assert.equal(configured.split('android:allowBackup=').length - 1, 1);
  assert.equal(configured.split('android:dataExtractionRules=').length - 1, 1);
  assert.equal(fs.readFileSync(path.join(xmlDir, 'backup_rules.xml'), 'utf8'), legacy);
  assert.equal(fs.readFileSync(path.join(xmlDir, 'data_extraction_rules.xml'), 'utf8'), extraction);
  console.log('PASS  Android backup disabled, extraction exclusions applied, generator idempotent');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
