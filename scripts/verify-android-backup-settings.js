'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const main = path.join(__dirname, '..', 'android', 'app', 'src', 'main');
const manifest = fs.readFileSync(path.join(main, 'AndroidManifest.xml'), 'utf8');
const application = manifest.match(/<application\\b[^>]*>/);
assert.ok(application, 'AndroidManifest.xml must contain an application element.');

function attribute(name) {
  const match = application[0].match(new RegExp('android:' + name + '="([^"]+)"'));
  return match ? match[1] : null;
}

assert.equal(attribute('allowBackup'), 'false', 'Android OS backup must be disabled.');
assert.equal(attribute('fullBackupContent'), '@xml/medstock_backup_rules');
assert.equal(attribute('dataExtractionRules'), '@xml/medstock_data_extraction_rules');

const xmlDir = path.join(main, 'res', 'xml');
const full = fs.readFileSync(path.join(xmlDir, 'medstock_backup_rules.xml'), 'utf8');
const extraction = fs.readFileSync(path.join(xmlDir, 'medstock_data_extraction_rules.xml'), 'utf8');
const domains = ['root', 'file', 'database', 'sharedpref', 'external'];

assert.ok(full.includes('<full-backup-content'));
for (const domain of domains) {
  assert.ok(full.includes('<exclude domain="' + domain + '" path="."'), 'Full backup must exclude ' + domain + '.');
}
assert.ok(extraction.includes('<cloud-backup'));
assert.ok(extraction.includes('<device-transfer'));
for (const domain of domains) {
  assert.ok(extraction.includes('<exclude domain="' + domain + '" path="."'), 'Cloud/device transfer must exclude ' + domain + '.');
}
process.stdout.write('PASS Android manifest disables backup and excludes app data from cloud backup and device transfer.\\n');
