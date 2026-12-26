'use strict';

const fs = require('node:fs');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const drawableDir = path.join(projectRoot, 'android', 'app', 'src', 'main', 'res', 'drawable');
const iconFile = path.join(drawableDir, 'ic_stat_medstock.xml');

const vector = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <path
        android:fillColor="#FFFFFFFF"
        android:pathData="M4,20V4h3.2L12,11.1 16.8,4H20v16h-3.2V9.4L12,16.5 7.2,9.4V20z" />
</vector>
`;

function configureBackupProtection(manifest, appMain) {
  const applicationStart = manifest.indexOf('<application');
  const applicationEnd = applicationStart < 0 ? -1 : manifest.indexOf('>', applicationStart);
  if (applicationEnd < 0) throw new Error('Could not find Android application declaration for backup protection.');
  let applicationTag = manifest.slice(applicationStart, applicationEnd + 1);
  const requiredAttributes = { 'android:allowBackup': 'false', 'android:fullBackupContent': '@xml/backup_rules', 'android:dataExtractionRules': '@xml/data_extraction_rules' };
  for (const [name, value] of Object.entries(requiredAttributes)) {
    const key = name + '=';
    const attributeStart = applicationTag.indexOf(key);
    if (attributeStart >= 0) {
      const valueStart = applicationTag.indexOf('"', attributeStart + key.length);
      const valueEnd = valueStart < 0 ? -1 : applicationTag.indexOf('"', valueStart + 1);
      if (valueStart < 0 || valueEnd < 0) throw new Error('Malformed Android application attribute: ' + name);
      applicationTag = applicationTag.slice(0, valueStart + 1) + value + applicationTag.slice(valueEnd);
    } else applicationTag = applicationTag.slice(0, -1) + ' ' + name + '="' + value + '">';
  }
  manifest = manifest.slice(0, applicationStart) + applicationTag + manifest.slice(applicationEnd + 1);
  const xmlDir = path.join(appMain, 'res', 'xml');
  fs.mkdirSync(xmlDir, { recursive: true });
  const domains = ['root', 'file', 'database', 'sharedpref', 'external'];
  const backupRules = ['<?xml version="1.0" encoding="utf-8"?>', '<full-backup-content>', ...domains.map(domain => '    <exclude domain="' + domain + '" path="." />'), '</full-backup-content>', ''].join('\n');
  const exclusionLines = domains.map(domain => '        <exclude domain="' + domain + '" path="." />');
  const extractionRules = ['<?xml version="1.0" encoding="utf-8"?>', '<data-extraction-rules>', '    <cloud-backup>', ...exclusionLines, '    </cloud-backup>', '    <device-transfer>', ...exclusionLines, '    </device-transfer>', '</data-extraction-rules>', ''].join('\n');
  fs.writeFileSync(path.join(xmlDir, 'backup_rules.xml'), backupRules, 'utf8');
  fs.writeFileSync(path.join(xmlDir, 'data_extraction_rules.xml'), extractionRules, 'utf8');
  return manifest;
}
function main() {');
    const attribute = new RegExp('\\\\b' + escapedName + '\\\\s*=\\\\s*"[^"]*"');
    if (attribute.test(applicationTag)) applicationTag = applicationTag.replace(attribute, name + '="' + value + '"');
    else applicationTag = applicationTag.slice(0, -1) + ' ' + name + '="' + value + '">';
  }
  manifest = manifest.replace(applicationMatch[0], applicationTag);
  const xmlDir = path.join(appMain, 'res', 'xml');
  fs.mkdirSync(xmlDir, { recursive: true });
  const backupRules = '<?xml version="1.0" encoding="utf-8"?>\\n<full-backup-content>\\n' + ['root','file','database','sharedpref','external'].map(domain => '    <exclude domain="' + domain + '" path="." />').join('\\n') + '\\n</full-backup-content>\\n';
  const extractionRules = '<?xml version="1.0" encoding="utf-8"?>\\n<data-extraction-rules>\\n    <cloud-backup>\\n' + ['root','file','database','sharedpref','external'].map(domain => '        <exclude domain="' + domain + '" path="." />').join('\\n') + '\\n    </cloud-backup>\\n    <device-transfer>\\n' + ['root','file','database','sharedpref','external'].map(domain => '        <exclude domain="' + domain + '" path="." />').join('\\n') + '\\n    </device-transfer>\\n</data-extraction-rules>\\n';
  fs.writeFileSync(path.join(xmlDir, 'backup_rules.xml'), backupRules, 'utf8');
  fs.writeFileSync(path.join(xmlDir, 'data_extraction_rules.xml'), extractionRules, 'utf8');
  return manifest;
}
function main() {
  if (!fs.existsSync(path.join(projectRoot, 'android', 'app', 'src', 'main'))) {
    throw new Error('Android platform is missing. Run npx cap add android first.');
  }
  fs.mkdirSync(drawableDir, { recursive: true });
  fs.writeFileSync(iconFile, vector, 'utf8');

  const appMain = path.join(projectRoot, 'android', 'app', 'src', 'main');
  const manifestPath = path.join(appMain, 'AndroidManifest.xml');
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  manifest = configureBackupProtection(manifest, appMain);
  // ML Kit barcode scanning needs camera permission and the optional bundled
  // Google Play Services scanner model declaration on Android.
  for (const permission of [
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.RECEIVE_BOOT_COMPLETED'
  ]) {
    if (!manifest.includes(permission)) {
      const manifestTag = manifest.indexOf('<manifest');
      const manifestOpen = manifestTag < 0 ? -1 : manifest.indexOf('>', manifestTag);
      if (manifestOpen < 0) throw new Error('Could not find Android manifest root element.');
      manifest = manifest.slice(0, manifestOpen + 1) + '\n    <uses-permission android:name="' + permission + '" />' + manifest.slice(manifestOpen + 1);
    }
  }
  if (!manifest.includes('android.permission.CAMERA')) {
    const manifestTag = manifest.indexOf('<manifest');
    const manifestOpen = manifestTag < 0 ? -1 : manifest.indexOf('>', manifestTag);
    if (manifestOpen < 0) throw new Error('Could not find Android manifest root element.');
    manifest = manifest.slice(0, manifestOpen + 1) + '\n    <uses-permission android:name="android.permission.CAMERA" />' + manifest.slice(manifestOpen + 1);
  }
  if (!manifest.includes('android.permission.SCHEDULE_EXACT_ALARM')) {
    const manifestTag = manifest.indexOf('<manifest');
    const manifestOpen = manifestTag < 0 ? -1 : manifest.indexOf('>', manifestTag);
    if (manifestOpen < 0) throw new Error('Could not find Android manifest root element.');
    manifest = manifest.slice(0, manifestOpen + 1) + '\n    <uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />' + manifest.slice(manifestOpen + 1);
  }
  if (!manifest.includes('com.google.mlkit.vision.DEPENDENCIES')) {
    const applicationStart = manifest.indexOf('<application');
    const applicationEnd = applicationStart < 0 ? -1 : manifest.indexOf('>', applicationStart);
    if (applicationEnd < 0) throw new Error('Could not find Android application declaration for ML Kit scanner metadata.');
    manifest = manifest.slice(0, applicationEnd + 1) + '\n        <meta-data android:name="com.google.mlkit.vision.DEPENDENCIES" android:value="barcode_ui" />' + manifest.slice(applicationEnd + 1);
  }
  const deepLinkFilter = `
        <intent-filter>
            <action android:name="android.intent.action.VIEW" />
            <category android:name="android.intent.category.DEFAULT" />
            <category android:name="android.intent.category.BROWSABLE" />
            <data android:scheme="@string/custom_url_scheme" />
        </intent-filter>`;
  if (!manifest.includes('android:scheme="@string/custom_url_scheme"')) {
    const activityEnd = manifest.indexOf('</activity>');
    if (activityEnd < 0) throw new Error('Could not find Android MainActivity for OAuth deep-link registration.');
    manifest = manifest.slice(0, activityEnd) + deepLinkFilter + '\n' + manifest.slice(activityEnd);
    fs.writeFileSync(manifestPath, manifest, 'utf8');
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8');

  // Re-apply the WebView debugging policy after Capacitor initializes BridgeActivity.
  // Remote WebView inspection is enabled in debug builds and disabled in release builds.
  const javaRoot = path.join(appMain, 'java');
  function findMainActivity(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) { const nested = findMainActivity(fullPath); if (nested) return nested; }
      else if (entry.isFile() && entry.name === 'MainActivity.java') return fullPath;
    }
    return null;
  }
  const mainActivityPath = findMainActivity(javaRoot);
  if (!mainActivityPath) throw new Error('Could not find generated Capacitor MainActivity.java.');
  let mainActivity = fs.readFileSync(mainActivityPath, 'utf8');
  const webViewDebugPolicy = 'android.webkit.WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);';
  if (!mainActivity.includes(webViewDebugPolicy)) {
    const onCreateCall = 'super.onCreate(savedInstanceState);';
    if (mainActivity.includes(onCreateCall)) {
      mainActivity = mainActivity.replace(onCreateCall, onCreateCall + '\n        ' + webViewDebugPolicy);
    } else {
      const classStart = mainActivity.search(/public\s+class\s+MainActivity\s+extends\s+BridgeActivity\s*\{/);
      const classEnd = mainActivity.lastIndexOf('}');
      if (classStart < 0 || classEnd <= classStart) throw new Error('Could not safely add WebView debugging policy to MainActivity.');
      mainActivity = mainActivity.slice(0, classEnd) + '\n    @Override\n    public void onCreate(android.os.Bundle savedInstanceState) {\n        super.onCreate(savedInstanceState);\n        ' + webViewDebugPolicy + '\n    }\n' + mainActivity.slice(classEnd);
    }
    fs.writeFileSync(mainActivityPath, mainActivity, 'utf8');
  }

  const xmlDir = path.join(appMain, 'res', 'xml');
  const filePathsPath = path.join(xmlDir, 'file_paths.xml');
  fs.mkdirSync(xmlDir, { recursive: true });
  let filePaths = fs.existsSync(filePathsPath)
    ? fs.readFileSync(filePathsPath, 'utf8')
    : '<?xml version="1.0" encoding="utf-8"?>\n<paths xmlns:android="http://schemas.android.com/apk/res/android">\n</paths>\n';
  if (!filePaths.includes('name="medstock_exports"')) {
    if (!filePaths.includes('</paths>')) throw new Error('Capacitor Share file_paths.xml is missing its paths root element.');
    filePaths = filePaths.replace('</paths>', '    <files-path name="medstock_exports" path="MedStockExports/" />\n</paths>');
  }
  fs.writeFileSync(filePathsPath, filePaths, 'utf8');

  const valuesDir = path.join(appMain, 'res', 'values');
  const stringsPath = path.join(valuesDir, 'strings.xml');
  fs.mkdirSync(valuesDir, { recursive: true });
  let strings = fs.existsSync(stringsPath) ? fs.readFileSync(stringsPath, 'utf8') : '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n</resources>\n';
  if (/<string name="custom_url_scheme">[^<]*<\/string>/.test(strings)) {
    strings = strings.replace(/<string name="custom_url_scheme">[^<]*<\/string>/, '<string name="custom_url_scheme">com.medstock.alert</string>');
  } else {
    strings = strings.replace('</resources>', '    <string name="custom_url_scheme">com.medstock.alert</string>\n</resources>');
  }
  fs.writeFileSync(stringsPath, strings, 'utf8');
  console.log('MedStock Android resources, Google OAuth deep link and build-type WebView debugging policy configured.');
}

if (require.main === module) {
  try { main(); } catch (error) { console.error(error.message || error); process.exitCode = 1; }
}

module.exports = { configureBackupProtection };
