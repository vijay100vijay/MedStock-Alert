'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { installBrandingResources } = require('./add-android-resources');

const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const json = name => JSON.parse(read(name));

const appHtml = ['index.html', 'public/index.html', 'www/index.html'].map(read);
assert.ok(appHtml.every(value => value === appHtml[0]), 'Root/public/www app HTML must remain byte-identical.');
assert.ok(appHtml[0].includes("MEDSTOCK_APP_VERSION='3.16.0'"), 'Canonical app HTML must declare 3.16.0.');
assert.ok(!appHtml[0].includes("MEDSTOCK_APP_VERSION='3.10.7'"), 'Do not restore the obsolete APK-embedded 3.10.7 app page.');

for (const name of ['privacy.html', 'delete-account.html', 'terms.html', 'icon.svg', 'manifest.webmanifest', 'service-worker.js']) {
  const copies = [name, 'public/' + name, 'www/' + name].map(read);
  assert.ok(copies.every(value => value === copies[0]), 'Root/public/www copies must match for ' + name + '.');
}
assert.ok(read('service-worker.js').includes("medstock-alert-v24"), 'Service-worker cache version must remain synchronised with the updated app source.');

const capacitor = json('capacitor.config.json');
assert.equal(capacitor.appId, 'com.medstock.alert');
assert.equal(capacitor.appName, 'MedStock Alert');
assert.equal(capacitor.webDir, 'www');
assert.equal(capacitor.android.zoomEnabled, true, 'Capacitor zoom configuration must match the inspected APK.');

const pkg = json('package.json');
for (const dependency of [
  '@capacitor/local-notifications',
  '@capacitor/filesystem',
  '@capacitor/share',
  '@capacitor/app',
  '@capacitor/browser',
  '@capacitor-mlkit/barcode-scanning'
]) assert.ok(pkg.dependencies[dependency], 'Missing APK plugin dependency: ' + dependency);

assert.ok(read('scripts/build-native-bridge.js').includes('native-bridge-entry.js'), 'Native bridge must be reproducible from its editable entry source.');
assert.ok(read('scripts/build-vendor-libs.js').includes("supabasePackage.version !== '2.121.0'"), 'Supabase browser library version must remain pinned.');
assert.ok(read('scripts/build-vendor-libs.js').includes("xlsxPackage.version !== '0.20.3'"), 'SheetJS browser library version must remain pinned.');
assert.ok(pkg.scripts['android:sync'].includes('build:vendor-libs') && pkg.scripts['android:sync'].includes('build:native-bridge') && pkg.scripts['android:sync'].includes('cap sync android'), 'Android sync must regenerate the native bridge, vendor libraries and Capacitor assets.');
for (const resource of [
  'android-resources/java/MedStockSettingsPlugin.java.template',
  'android-resources/drawable/ic_stat_medstock.xml',
  'android-resources/xml/backup_rules.xml',
  'android-resources/xml/data_extraction_rules.xml'
]) assert.ok(fs.existsSync(path.join(root, resource)), 'Missing editable Android resource source: ' + resource);

const audit = read('APK_3.16.0_SOURCE_ALIGNMENT_AUDIT.md');
assert.ok(audit.includes('62.5%'), 'APK similarity report must state the measured file-level comparison.');
assert.ok(audit.includes("MEDSTOCK_APP_VERSION='3.10.7'"), 'Audit must keep the APK embedded web-version mismatch visible.');
// Verify that generated Capacitor orientation PNGs cannot override the custom
// MedStock blue-shield splash layer-list after a fresh cap sync.
function testMedStockOrientationSplashBranding() {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'medstock-splash-branding-'));
  const appMain = path.join(temporary, 'app', 'src', 'main');
  const densityFolders = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];
  try {
    for (const orientation of ['port', 'land']) {
      for (const density of densityFolders) {
        const folder = path.join(appMain, 'res', 'drawable-' + orientation + '-' + density);
        fs.mkdirSync(folder, { recursive: true });
        fs.writeFileSync(path.join(folder, 'splash.png'), 'capacitor-default');
      }
    }
    installBrandingResources(appMain);
    for (const orientation of ['port', 'land']) {
      for (const density of densityFolders) {
        const generated = path.join(appMain, 'res', 'drawable-' + orientation + '-' + density, 'splash.png');
        assert.ok(!fs.existsSync(generated), 'Generated Capacitor splash must be removed: ' + generated);
      }
    }
    const splashXml = readFileSyncSafe(path.join(appMain, 'res', 'drawable', 'splash.xml'));
    assert.ok(splashXml.includes('@drawable/medstock_splash_mark'), 'Fallback splash must display the MedStock shield mark.');
    assert.ok(fs.existsSync(path.join(appMain, 'res', 'drawable', 'medstock_splash_mark.xml')), 'MedStock shield vector must be installed.');
    console.log('PASS  Portrait and landscape Capacitor splash PNGs are removed; custom MedStock blue-shield splash is installed.');
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}
function readFileSyncSafe(file) { return fs.readFileSync(file, 'utf8'); }

testMedStockOrientationSplashBranding();
console.log('PASS APK source coverage: app mirrors, Capacitor config, pinned plugins and generated asset inputs are aligned.');
