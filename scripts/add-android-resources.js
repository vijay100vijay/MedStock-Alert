'use strict';

const fs = require('node:fs');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const androidResourcesRoot = path.join(projectRoot, 'android-resources');

function configureOAuthDeepLink(manifest) {
  const activityPattern = /<activity\b[^>]*>[\s\S]*?<\/activity>/g;
  const activities = [...manifest.matchAll(activityPattern)];
  const mainActivity = activities.find(match =>
    /android\.intent\.action\.MAIN/.test(match[0]) &&
    /android\.intent\.category\.LAUNCHER/.test(match[0])
  ) || activities.find(match => /MainActivity/.test(match[0]));
  if (!mainActivity) throw new Error('Could not find Android MainActivity for OAuth deep-link registration.');

  let activity = mainActivity[0];
  const openingTagEnd = activity.indexOf('>');
  let openingTag = activity.slice(0, openingTagEnd + 1);
  if (/android:launchMode\s*=/.test(openingTag)) {
    openingTag = openingTag.replace(/android:launchMode\s*=\s*"[^"]*"/, 'android:launchMode="singleTask"');
  } else {
    openingTag = openingTag.slice(0, -1) + ' android:launchMode="singleTask">';
  }
  activity = openingTag + activity.slice(openingTagEnd + 1);

  const scheme = 'android:scheme="@string/custom_url_scheme"';
  const host = 'android:host="login-callback"';
  const filterPattern = /<intent-filter\b[^>]*>[\s\S]*?<\/intent-filter>/g;
  let found = false;
  activity = activity.replace(filterPattern, filter => {
    if (!filter.includes(scheme)) return filter;
    found = true;
    if (!filter.includes(host)) {
      filter = filter.replace(/<data\b[^>]*\/>/, '<data android:scheme="@string/custom_url_scheme" android:host="login-callback" />');
    }
    for (const required of [
      '<action android:name="android.intent.action.VIEW" />',
      '<category android:name="android.intent.category.DEFAULT" />',
      '<category android:name="android.intent.category.BROWSABLE" />'
    ]) {
      if (!filter.includes(required)) filter = filter.replace('</intent-filter>', '            ' + required + '\n        </intent-filter>');
    }
    return filter;
  });
  if (!found) {
    const deepLinkFilter = [
      '        <intent-filter>',
      '            <action android:name="android.intent.action.VIEW" />',
      '            <category android:name="android.intent.category.DEFAULT" />',
      '            <category android:name="android.intent.category.BROWSABLE" />',
      '            <data android:scheme="@string/custom_url_scheme" android:host="login-callback" />',
      '        </intent-filter>'
    ].join('\n');
    activity = activity.replace('</activity>', deepLinkFilter + '\n    </activity>');
  }
  return manifest.slice(0, mainActivity.index) + activity + manifest.slice(mainActivity.index + mainActivity[0].length);
}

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
  return manifest;
}
function removeGeneratedOrientationSplashPngs(appMain) {
  const resourcesRoot = path.join(appMain, 'res');
  // Capacitor's orientation/density PNGs take precedence over drawable/splash.xml.
  // They are generic blue Capacitor marks, so remove only those generated splash
  // fallbacks and let Android resolve the tracked MedStock shield layer-list.
  for (const entry of fs.readdirSync(resourcesRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^drawable-(?:port|land)-/.test(entry.name)) continue;
    const generatedSplash = path.join(resourcesRoot, entry.name, 'splash.png');
    if (fs.existsSync(generatedSplash)) fs.unlinkSync(generatedSplash);
  }
}

function installBrandingResources(appMain) {
  const sourceRoot = androidResourcesRoot;
  const resources = [
    ['mipmap-xxxhdpi/ic_launcher.webp', 'mipmap-xxxhdpi/ic_launcher.webp'],
    ['mipmap-xxxhdpi/ic_launcher_round.webp', 'mipmap-xxxhdpi/ic_launcher_round.webp'],
    ['drawable/medstock_brand_mark.xml', 'drawable/medstock_brand_mark.xml'],
    ['drawable/medstock_splash_mark.xml', 'drawable/medstock_splash_mark.xml'],
    ['drawable/splash.xml', 'drawable/splash.xml'],
    ['mipmap-anydpi-v26/ic_launcher.xml', 'mipmap-anydpi-v26/ic_launcher.xml'],
    ['mipmap-anydpi-v26/ic_launcher_round.xml', 'mipmap-anydpi-v26/ic_launcher_round.xml'],
    ['values/medstock_icon_colors.xml', 'values/medstock_icon_colors.xml'],
    ['drawable/ic_stat_medstock.xml', 'drawable/ic_stat_medstock.xml'],
    ['xml/backup_rules.xml', 'xml/backup_rules.xml'],
    ['xml/data_extraction_rules.xml', 'xml/data_extraction_rules.xml'],
    ['raw/medstock_notification.wav', 'raw/medstock_notification.wav']
  ];

  for (const [sourceRelative, targetRelative] of resources) {
    const source = path.join(sourceRoot, sourceRelative);
    if (!fs.existsSync(source)) {
      throw new Error('Required MedStock Android branding source is missing: ' + sourceRelative);
    }
    const target = path.join(appMain, 'res', targetRelative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    // Capacitor creates PNG defaults before MedStock installs its tracked
    // WebP/XML branding. Android treats equal resource names as duplicates
    // even when their file extensions differ, so remove only the generated
    // PNG fallback beside each tracked WebP/XML replacement.
    if (/\.(?:webp|xml)$/i.test(targetRelative)) {
      const generatedPng = target.replace(/\.(?:webp|xml)$/i, '.png');
      if (fs.existsSync(generatedPng)) fs.unlinkSync(generatedPng);
    }
    fs.copyFileSync(source, target);
  }
  removeGeneratedOrientationSplashPngs(appMain);
}

function configureLocalNotificationRestoreOnAppUpdate() {
  const restoreManifest = path.join(projectRoot, 'node_modules', '@capacitor', 'local-notifications', 'android', 'src', 'main', 'AndroidManifest.xml');
  if (!fs.existsSync(restoreManifest)) throw new Error('Capacitor Local Notifications Android manifest is missing; cannot verify reminder restoration.');
  let source = fs.readFileSync(restoreManifest, 'utf8');
  const receiverPattern = /<receiver\b(?=[^>]*LocalNotificationRestoreReceiver)[\s\S]*?<\/receiver>/;
  const match = source.match(receiverPattern);
  if (!match) throw new Error('Capacitor LocalNotificationRestoreReceiver is missing from its manifest.');
  let receiver = match[0];
  const action = '<action android:name="android.intent.action.MY_PACKAGE_REPLACED" />';
  if (!receiver.includes(action)) {
    const filterEnd = receiver.indexOf('</intent-filter>');
    if (filterEnd < 0) throw new Error('Local notification restore receiver has no intent filter.');
    receiver = receiver.slice(0, filterEnd) + '                ' + action + '\n            ' + receiver.slice(filterEnd);
    source = source.slice(0, match.index) + receiver + source.slice(match.index + match[0].length);
    fs.writeFileSync(restoreManifest, source, 'utf8');
  }
  if (!source.includes('android.intent.action.MY_PACKAGE_REPLACED')) {
    throw new Error('Local reminder alarms will not be restored after an app update.');
  }
}

function configureBackgroundRunnerRepositories(gradleFile) {
  const source = String(gradleFile || '');
  const runnerLibs = "../../node_modules/@capacitor/background-runner/android/src/main/libs";
  if (source.includes(runnerLibs)) return source;

  const flatDirStart = source.search(/\bflatDir\s*\{/);
  if (flatDirStart >= 0) {
    const opening = source.indexOf('{', flatDirStart);
    let depth = 0, quote = '', escaped = false, close = -1;
    for (let i = opening; i < source.length; i += 1) {
      const ch = source[i];
      if (quote) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === quote) quote = '';
        continue;
      }
      if (ch === "'" || ch === '"') { quote = ch; continue; }
      if (ch === '{') depth += 1;
      else if (ch === '}' && --depth === 0) { close = i; break; }
    }
    if (close < 0) throw new Error('Could not safely locate the Gradle flatDir repository block.');
    return source.slice(0, close) +
      "        dirs '" + runnerLibs + "'\\n" + source.slice(close);
  }

  const repositoriesStart = source.search(/\\brepositories\\s*\\{/);
  if (repositoriesStart < 0) {
    throw new Error('Could not find the Android app repositories block required by Capacitor Background Runner.');
  }
  const opening = source.indexOf('{', repositoriesStart);
  let depth = 0, quote = '', escaped = false, close = -1;
  for (let i = opening; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"') { quote = ch; continue; }
    if (ch === '{') depth += 1;
    else if (ch === '}' && --depth === 0) { close = i; break; }
  }
  if (close < 0) throw new Error('Could not safely locate the Android repositories block.');
  const block = "\\n    flatDir {\\n        dirs '" + runnerLibs + "', 'libs'\\n    }\\n";
  return source.slice(0, close) + block + source.slice(close);
}

function main() {
  if (!fs.existsSync(path.join(projectRoot, 'android', 'app', 'src', 'main'))) {
    throw new Error('Android platform is missing. Run npx cap add android first.');
  }


  const appMain = path.join(projectRoot, 'android', 'app', 'src', 'main');
  configureLocalNotificationRestoreOnAppUpdate();
  installBrandingResources(appMain);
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
  // Exact-alarm access is user-controlled special app access. Add its separate manifest declaration;
  // never request the restricted always-on exact-alarm permission.
  if (!manifest.includes('android.permission.SCHEDULE_EXACT_ALARM')) {
    const manifestTag = manifest.indexOf('<manifest');
    const manifestOpen = manifestTag < 0 ? -1 : manifest.indexOf('>', manifestTag);
    if (manifestOpen < 0) throw new Error('Could not find Android manifest root element for exact-alarm access.');
    manifest = manifest.slice(0, manifestOpen + 1) + '\n    <uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />' + manifest.slice(manifestOpen + 1);
  }
  if (!manifest.includes('com.google.mlkit.vision.DEPENDENCIES')) {
    const applicationStart = manifest.indexOf('<application');
    const applicationEnd = applicationStart < 0 ? -1 : manifest.indexOf('>', applicationStart);
    if (applicationEnd < 0) throw new Error('Could not find Android application declaration for ML Kit scanner metadata.');
    manifest = manifest.slice(0, applicationEnd + 1) + '\n        <meta-data android:name="com.google.mlkit.vision.DEPENDENCIES" android:value="barcode_ui" />' + manifest.slice(applicationEnd + 1);
  }
  manifest = configureOAuthDeepLink(manifest);

  fs.writeFileSync(manifestPath, manifest, 'utf8');

  // Capacitor Background Runner ships Android AAR libraries via flatDir.
  const appGradlePath = path.join(projectRoot, 'android', 'app', 'build.gradle');
  if (!fs.existsSync(appGradlePath)) throw new Error('Generated Android app/build.gradle is missing; cannot configure Background Runner repositories.');
  const appGradle = fs.readFileSync(appGradlePath, 'utf8');
  const configuredAppGradle = configureBackgroundRunnerRepositories(appGradle);
  fs.writeFileSync(appGradlePath, configuredAppGradle, 'utf8');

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
  const packageMatch = mainActivity.match(/^\s*package\s+([A-Za-z0-9_.]+)\s*;/m);
  if (!packageMatch) throw new Error('Could not determine the generated Android package for notification settings bridge.');
  const packageName = packageMatch[1];
  const packageDirectory = path.dirname(mainActivityPath);
  const settingsPluginPath = path.join(packageDirectory, 'MedStockSettingsPlugin.java');
  const pluginTemplatePath = path.join(androidResourcesRoot, 'java', 'MedStockSettingsPlugin.java.template');
  if (!fs.existsSync(pluginTemplatePath)) {
    throw new Error('Tracked MedStockSettings Java source template is missing.');
  }
  const settingsPluginSource = fs.readFileSync(pluginTemplatePath, 'utf8')
    .replaceAll('__PACKAGE_NAME__', packageName);
  if (settingsPluginSource.includes('__PACKAGE_NAME__')) {
    throw new Error('Could not substitute the generated Android package in MedStockSettingsPlugin.java.');
  }
  fs.writeFileSync(settingsPluginPath, settingsPluginSource, 'utf8');

  const webViewDebugPolicy = 'android.webkit.WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);';
  const pluginRegistration = 'this.registerPlugin(MedStockSettingsPlugin.class);';
  const superCall = 'super.onCreate(savedInstanceState);';
  const beforeSuper = [];
  const afterSuper = [];
  if (!mainActivity.includes(pluginRegistration)) beforeSuper.push(pluginRegistration);
  if (!mainActivity.includes(webViewDebugPolicy)) afterSuper.push(webViewDebugPolicy);
  if (beforeSuper.length || afterSuper.length) {
    if (mainActivity.includes(superCall)) {
      const replacement = [...beforeSuper, superCall, ...afterSuper].join('\n        ');
      mainActivity = mainActivity.replace(superCall, replacement);
    } else {
      const classStart = mainActivity.search(/public\s+class\s+MainActivity\s+extends\s+BridgeActivity\s*\{/);
      const classEnd = mainActivity.lastIndexOf('}');
      if (classStart < 0 || classEnd <= classStart) throw new Error('Could not safely register the notification settings plugin on MainActivity.');
      const onCreate = [
        '    @Override',
        '    public void onCreate(android.os.Bundle savedInstanceState) {',
        ...beforeSuper.map(line => '        ' + line),
        '        ' + superCall,
        ...afterSuper.map(line => '        ' + line),
        '    }'
      ].join('\n');
      mainActivity = mainActivity.slice(0, classEnd) + '\n' + onCreate + '\n' + mainActivity.slice(classEnd);
    }
    fs.writeFileSync(mainActivityPath, mainActivity, 'utf8');
  }

  const xmlDir = path.join(appMain, 'res', 'xml');
  const filePathsPath = path.join(xmlDir, 'file_paths.xml');
  fs.mkdirSync(xmlDir, { recursive: true });
  const generatedFilePaths = fs.existsSync(filePathsPath)
    ? fs.readFileSync(filePathsPath, 'utf8')
    : '<?xml version="1.0" encoding="utf-8"?>\n<paths xmlns:android="http://schemas.android.com/apk/res/android">\n</paths>\n';
  const filePaths = configureShareFilePaths(generatedFilePaths);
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
  console.log('MedStock Android branding, notification resources, Google OAuth deep link and build-type WebView debugging policy configured.');
}

if (require.main === module) {
  try { main(); } catch (error) { console.error(error.message || error); process.exitCode = 1; }
}


function configureShareFilePaths(filePaths) {
  const source = String(filePaths || '');
  const open = source.indexOf('<paths');
  const close = source.indexOf('</paths>', open);
  if (open < 0 || close < open) {
    throw new Error('Capacitor Share file_paths.xml is missing a valid paths root element.');
  }
  // Only app-private data exports are shared. Remove all generated broad paths,
  // including cache/external paths and path="." entries.
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<paths xmlns:android="http://schemas.android.com/apk/res/android">',
    '    <files-path name="medstock_exports" path="MedStockExports/" />',
    '</paths>',
    ''
  ].join('\n');
}
module.exports = { configureBackupProtection, configureOAuthDeepLink, configureLocalNotificationRestoreOnAppUpdate, installBrandingResources, configureShareFilePaths, configureBackgroundRunnerRepositories };
