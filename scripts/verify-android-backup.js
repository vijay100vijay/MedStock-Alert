'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const domains = [
  'root',
  'file',
  'database',
  'sharedpref',
  'external',
  'device_root',
  'device_file',
  'device_database',
  'device_sharedpref'
];

function fail(message) {
  throw new Error(message);
}

function read(file) {
  if (!fs.existsSync(file)) fail('Required Android backup file is missing: ' + path.relative(root, file));
  return fs.readFileSync(file, 'utf8');
}

function applicationTag(manifest, label) {
  const match = /<application\b[^>]*>/s.exec(manifest);
  if (!match) fail(label + ': application element was not found.');
  return match[0];
}

function attribute(tag, name, label) {
  const match = new RegExp('android:' + name + '="([^"]*)"').exec(tag);
  if (!match) fail(label + ': android:' + name + ' is missing.');
  return match[1];
}

function verifyManifest(manifest, label, allowCompiledResourceIds = false) {
  const tag = applicationTag(manifest, label);
  const allowBackup = attribute(tag, 'allowBackup', label);
  const legacy = attribute(tag, 'fullBackupContent', label);
  const extraction = attribute(tag, 'dataExtractionRules', label);

  if (allowBackup !== 'false') fail(label + ': android:allowBackup must be false, found ' + allowBackup + '.');
  const compiledResource = /^@ref\\/0x[0-9a-f]+$/i;
  if (legacy !== '@xml/backup_rules' && !legacy.endsWith('backup_rules') &&
      !(allowCompiledResourceIds && compiledResource.test(legacy))) {
    fail(label + ': android:fullBackupContent must reference @xml/backup_rules, found ' + legacy + '.');
  }
  if (extraction !== '@xml/data_extraction_rules' && !extraction.endsWith('data_extraction_rules') &&
      !(allowCompiledResourceIds && compiledResource.test(extraction))) {
    fail(label + ': android:dataExtractionRules must reference @xml/data_extraction_rules, found ' + extraction + '.');
  }
  console.log('PASS ' + label + ': allowBackup=false and both backup-rule resources are merged.');
}

function verifyLegacyRules(xml) {
  if (!/<full-backup-content\b/.test(xml)) fail('Legacy backup rules have the wrong root element.');
  for (const domain of domains) {
    const pattern = new RegExp('<exclude\\s+domain=["\\x27]' + domain + '["\\x27]\\s+path=["\\x27]\\.["\\x27]\\s*/>');
    if (!pattern.test(xml)) fail('Legacy backup rules do not exclude the entire ' + domain + ' domain.');
  }
  if (/<include\b/.test(xml)) fail('Legacy backup rules must not include app data.');
  console.log('PASS Android 11 and older: legacy rules exclude every app-data domain.');
}

function verifyExtractionRules(xml, label) {
  if (!/<data-extraction-rules\b/.test(xml)) fail(label + ' has the wrong root element.');
  const cloud = /<cloud-backup\b[^>]*>([\s\S]*?)<\/cloud-backup>/.exec(xml);
  const transfer = /<device-transfer\b[^>]*>([\s\S]*?)<\/device-transfer>/.exec(xml);
  if (!cloud) fail(label + ' is missing the cloud-backup section.');
  if (!transfer) fail(label + ' is missing the device-transfer section.');

  for (const [name, section] of [['cloud-backup', cloud[1]], ['device-transfer', transfer[1]]]) {
    for (const domain of domains) {
      const pattern = new RegExp('<exclude\\s+domain=["\\x27]' + domain + '["\\x27]\\s+path=["\\x27]\\.["\\x27]\\s*/>');
      if (!pattern.test(section)) fail(label + ': ' + name + ' does not exclude the entire ' + domain + ' domain.');
    }
    if (/<include\b/.test(section)) fail(label + ': ' + name + ' must not include app data.');
  }
  console.log('PASS Android 12 and newer: cloud and device-transfer rules exclude all app-data domains.');
}

function walkFiles(directory, result = []) {
  if (!fs.existsSync(directory)) return result;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) walkFiles(full, result);
    else if (entry.isFile()) result.push(full);
  }
  return result;
}

function verifyMergedManifest(variant) {
  const intermediates = path.join(root, 'android', 'app', 'build', 'intermediates');
  const candidates = walkFiles(intermediates).filter(file => {
    const normalized = file.replace(/\\/g, '/');
    return /\/merged_manifests?\//.test(normalized) &&
      normalized.split('/').includes(variant) &&
      path.basename(file) === 'AndroidManifest.xml';
  });

  if (candidates.length === 0) {
    fail('No merged ' + variant + ' AndroidManifest.xml was found after Gradle manifest processing.');
  }

  for (const file of candidates) {
    verifyManifest(read(file), 'Merged ' + variant + ' manifest (' + path.relative(root, file) + ')');
  }
}

function findApkAnalyzer(sdk) {
  const fromPath = (process.env.PATH || '').split(path.delimiter)
    .map(dir => path.join(dir, process.platform === 'win32' ? 'apkanalyzer.bat' : 'apkanalyzer'))
    .find(file => fs.existsSync(file));
  if (fromPath) return fromPath;
  const commandLineTools = path.join(sdk, 'cmdline-tools');
  for (const file of walkFiles(commandLineTools)) {
    if (path.basename(file) === 'apkanalyzer') return file;
  }
  fail('apkanalyzer was not found in PATH or Android SDK command-line tools.');
}

function findAapt(sdk) {
  const buildTools = path.join(sdk, 'build-tools');
  if (!fs.existsSync(buildTools)) fail('Android SDK build-tools directory is missing.');
  const versions = fs.readdirSync(buildTools, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .reverse();
  for (const version of versions) {
    const file = path.join(buildTools, version, process.platform === 'win32' ? 'aapt.exe' : 'aapt');
    if (fs.existsSync(file)) return file;
  }
  fail('aapt was not found in Android SDK build-tools.');
}

function run(command, args) {
  try {
    return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    const detail = error.stderr ? String(error.stderr) : error.message;
    fail(path.basename(command) + ' failed: ' + detail);
  }
}

function verifyApk(apk) {
  if (!fs.existsSync(apk)) fail('APK does not exist: ' + apk);
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (!sdk) fail('ANDROID_HOME or ANDROID_SDK_ROOT is required for APK resource verification.');
  const analyzer = findApkAnalyzer(sdk);
  const aapt = findAapt(sdk);

  const printedManifest = run(analyzer, ['manifest', 'print', apk]);
  verifyManifest(printedManifest, 'Built APK manifest', true);

  const manifestTag = applicationTag(printedManifest, 'Built APK manifest');
  const legacyReference = attribute(manifestTag, 'fullBackupContent', 'Built APK manifest');
  const extractionReference = attribute(manifestTag, 'dataExtractionRules', 'Built APK manifest');
  const resourceTable = run(aapt, ['dump', 'resources', apk]);
  function verifyCompiledReference(reference, resourceName) {
    const id = /^@ref\\/(0x[0-9a-f]+)$/i.exec(reference);
    if (!id) {
      if (reference === '@xml/' + resourceName) return;
      fail('Built APK manifest has an unexpected resource reference for ' + resourceName + ': ' + reference);
    }
    const entries = resourceTable.split(/(?=resource 0x[0-9a-f]+)/i);
    const matchingEntry = entries.find(entry =>
      entry.toLowerCase().includes('resource ' + id[1].toLowerCase()) &&
      entry.includes(':xml/' + resourceName)
    );
    if (!matchingEntry) {
      fail('Built APK manifest resource ID ' + id[1] + ' does not resolve to @xml/' + resourceName + '.');
    }
  }
  verifyCompiledReference(legacyReference, 'backup_rules');
  verifyCompiledReference(extractionReference, 'data_extraction_rules');

  const legacy = run(aapt, ['dump', 'xmltree', apk, 'res/xml/backup_rules.xml']);
  const extraction = run(aapt, ['dump', 'xmltree', apk, 'res/xml/data_extraction_rules.xml']);

  for (const domain of domains) {
    const domainText = new RegExp('android:domain[^\\n]*["\\x27]' + domain + '["\\x27]');
    if (!domainText.test(legacy)) fail('Built APK legacy backup resource does not contain ' + domain + '.');
    const occurrences = (extraction.match(new RegExp('android:domain[^\\n]*["\\x27]' + domain + '["\\x27]', 'g')) || []).length;
    if (occurrences < 2) fail('Built APK extraction resource must exclude ' + domain + ' in cloud-backup and device-transfer.');
  }
  if (!/data-extraction-rules/.test(extraction) ||
      !/cloud-backup/.test(extraction) ||
      !/device-transfer/.test(extraction)) {
    fail('Built APK data extraction rules are incomplete.');
  }
  console.log('PASS Built APK contains compiled legacy and Android 12+ backup exclusion resources.');
}

function main() {
  const args = process.argv.slice(2);
  let variant = 'debug';
  let apk = null;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--variant' && args[i + 1]) variant = args[++i];
    else if (args[i] === '--apk' && args[i + 1]) apk = path.resolve(args[++i]);
    else fail('Usage: node scripts/verify-android-backup.js [--variant debug|release] [--apk path]');
  }
  if (!['debug', 'release'].includes(variant)) fail('Variant must be debug or release.');

  const appMain = path.join(root, 'android', 'app', 'src', 'main');
  verifyManifest(read(path.join(appMain, 'AndroidManifest.xml')), 'Generated source manifest');
  verifyLegacyRules(read(path.join(appMain, 'res', 'xml', 'backup_rules.xml')));
  verifyExtractionRules(read(path.join(appMain, 'res', 'xml', 'data_extraction_rules.xml')), 'Source data extraction rules');
  verifyMergedManifest(variant);
  if (apk) verifyApk(apk);
  else console.log('APK-level checks not requested.');
}

try {
  main();
} catch (error) {
  console.error('Android backup verification failed: ' + (error.message || error));
  process.exitCode = 1;
}
