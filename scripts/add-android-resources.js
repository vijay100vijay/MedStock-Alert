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

function main() {
  if (!fs.existsSync(path.join(projectRoot, 'android', 'app', 'src', 'main'))) {
    throw new Error('Android platform is missing. Run npx cap add android first.');
  }
  fs.mkdirSync(drawableDir, { recursive: true });
  fs.writeFileSync(iconFile, vector, 'utf8');

  const appMain = path.join(projectRoot, 'android', 'app', 'src', 'main');
  const manifestPath = path.join(appMain, 'AndroidManifest.xml');
  let manifest = fs.readFileSync(manifestPath, 'utf8');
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

  const applicationMatch = manifest.match(/<application[^>]*>/);
  if (!applicationMatch) throw new Error('Could not find Android application element for backup policy.');
  let applicationTag = applicationMatch[0];
  const setApplicationAttribute = (name, value) => {
    const pattern = new RegExp('android:' + name + '=\"[^\"]*\"');
    if (pattern.test(applicationTag)) applicationTag = applicationTag.replace(pattern, 'android:' + name + '=\"' + value + '\"');
    else applicationTag = applicationTag.replace('<application', '<application android:' + name + '=\"' + value + '\"');
  };
  setApplicationAttribute('allowBackup', 'false');
  setApplicationAttribute('fullBackupContent', '@xml/medstock_backup_rules');
  setApplicationAttribute('dataExtractionRules', '@xml/medstock_data_extraction_rules');
  manifest = manifest.replace(applicationMatch[0], applicationTag);

  fs.writeFileSync(manifestPath, manifest, 'utf8');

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

  const backupRulesPath = path.join(xmlDir, 'medstock_backup_rules.xml');
  const backupRules = `<?xml version=\"1.0\" encoding=\"utf-8\"?>
<full-backup-content>
    <exclude domain=\"root\" path=\".\" />
    <exclude domain=\"file\" path=\".\" />
    <exclude domain=\"database\" path=\".\" />
    <exclude domain=\"sharedpref\" path=\".\" />
    <exclude domain=\"external\" path=\".\" />
</full-backup-content>
`;
  fs.writeFileSync(backupRulesPath, backupRules, 'utf8');
  const dataExtractionRulesPath = path.join(xmlDir, 'medstock_data_extraction_rules.xml');
  const dataExtractionRules = `<?xml version=\"1.0\" encoding=\"utf-8\"?>
<data-extraction-rules>
    <cloud-backup disableIfNoEncryptionCapabilities=\"true\">
        <exclude domain=\"root\" path=\".\" />
        <exclude domain=\"file\" path=\".\" />
        <exclude domain=\"database\" path=\".\" />
        <exclude domain=\"sharedpref\" path=\".\" />
        <exclude domain=\"external\" path=\".\" />
    </cloud-backup>
    <device-transfer>
        <exclude domain=\"root\" path=\".\" />
        <exclude domain=\"file\" path=\".\" />
        <exclude domain=\"database\" path=\".\" />
        <exclude domain=\"sharedpref\" path=\".\" />
        <exclude domain=\"external\" path=\".\" />
    </device-transfer>
</data-extraction-rules>
`;
  fs.writeFileSync(dataExtractionRulesPath, dataExtractionRules, 'utf8');

  const valuesDir = path.join(appMain, 'res', 'values');
  
  const stringsPath = path.join(valuesDir, 'strings.xml');
  fs.mkdirSync(valuesDir, { recursive: true });
  let strings = fs.existsSync(stringsPath) ? fs.readFileSync(stringsPath, 'utf8') : '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n</resources>\n';
  if (/<string name="custom_url_scheme">[^<]*<\/string>/.test(strings)) {
    strings = strings.replace(/<string name="custom_url_scheme">[^<]*<\/string>/, '<string name="custom_url_scheme">com.medstock.alert.audit</string>');
  } else {
    strings = strings.replace('</resources>', '    <string name="custom_url_scheme">com.medstock.alert.audit</string>\n</resources>');
  }
  fs.writeFileSync(stringsPath, strings, 'utf8');

  // Branded launcher icon (legacy + Android adaptive icon).
  const mipmapDir = path.join(appMain, 'res', 'mipmap');
  const adaptiveDir = path.join(appMain, 'res', 'mipmap-anydpi-v26');
  const drawableValuesDir = path.join(appMain, 'res', 'drawable');
  fs.mkdirSync(mipmapDir, { recursive: true });
  fs.mkdirSync(adaptiveDir, { recursive: true });
  const launcherVector = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="48dp" android:height="48dp" android:viewportWidth="48" android:viewportHeight="48">
  <path android:fillColor="#FF0F8B83" android:pathData="M0,0h48v48h-48z"/>
  <path android:fillColor="#FFFFFFFF" android:pathData="M19,7h10v12h12v10h-12v12h-10v-12h-12v-10h12z"/>
  <path android:fillColor="#FFBDF4EC" android:pathData="M8,8h5v5h-5zM35,35h5v5h-5z"/>
</vector>`;
  fs.writeFileSync(path.join(mipmapDir, 'ic_launcher.xml'), launcherVector, 'utf8');
  fs.writeFileSync(path.join(mipmapDir, 'ic_launcher_round.xml'), launcherVector, 'utf8');
  // Remove Capacitor's generated placeholder launcher PNGs so they cannot
  // override the branded vector fallback on Android versions below API 26.
  for (const density of ['mipmap-mdpi', 'mipmap-hdpi', 'mipmap-xhdpi', 'mipmap-xxhdpi', 'mipmap-xxxhdpi']) {
    const densityDir = path.join(appMain, 'res', density);
    fs.mkdirSync(densityDir, { recursive: true });
    for (const file of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
      const generated = path.join(densityDir, file);
      if (fs.existsSync(generated)) fs.unlinkSync(generated);
    }
  }
  const foreground = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
  <path android:fillColor="#FFFFFFFF" android:pathData="M43,18h22v25h25v22h-25v25h-22v-25h-25v-22h25z"/>
</vector>`;
  fs.writeFileSync(path.join(drawableValuesDir, 'medstock_launcher_foreground.xml'), foreground, 'utf8');
  fs.writeFileSync(path.join(adaptiveDir, 'ic_launcher.xml'), `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@color/medstock_launcher_background"/>
  <foreground android:drawable="@drawable/medstock_launcher_foreground"/>
</adaptive-icon>`, 'utf8');
  fs.writeFileSync(path.join(adaptiveDir, 'ic_launcher_round.xml'), `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <background android:drawable="@color/medstock_launcher_background"/>
  <foreground android:drawable="@drawable/medstock_launcher_foreground"/>
</adaptive-icon>`, 'utf8');
  const colorsPath = path.join(valuesDir, 'colors.xml');
  let colors = fs.existsSync(colorsPath) ? fs.readFileSync(colorsPath, 'utf8') : `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n</resources>\n`;
  if (!colors.includes('name="medstock_launcher_background"')) colors = colors.replace('</resources>', `    <color name="medstock_launcher_background">#102B3F</color>\n</resources>`);
  fs.writeFileSync(colorsPath, colors, 'utf8');
  const splashVector = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
  <path android:fillColor="#FF0F8B83" android:pathData="M0,0h108v108h-108z"/>
  <path android:fillColor="#FFFFFFFF" android:pathData="M43,18h22v25h25v22h-25v25h-22v-25h-25v-22h25z"/>
</vector>`;
  fs.writeFileSync(path.join(drawableValuesDir, 'medstock_splash.xml'), splashVector, 'utf8');
  // Point generated Capacitor launch themes at the branded splash drawable.
  for (const styleName of ['styles.xml']) {
    for (const styleDir of [valuesDir, path.join(appMain, 'res', 'values-night')]) {
      const stylePath = path.join(styleDir, styleName);
      if (!fs.existsSync(stylePath)) continue;
      let styles = fs.readFileSync(stylePath, 'utf8');
      styles = styles.split('@drawable/splash').join('@drawable/medstock_splash');
      styles = styles.replaceAll('<item name="android:windowSplashScreenAnimatedIcon">@drawable/splash</item>', '<item name="android:windowSplashScreenAnimatedIcon">@drawable/medstock_splash</item>');
      fs.writeFileSync(stylePath, styles, 'utf8');
    }
  }
  // Android 12+ system splash screen uses the same branded MedStock mark.
  const valuesV31Dir = path.join(appMain, 'res', 'values-v31');
  fs.mkdirSync(valuesV31Dir, { recursive: true });
  fs.writeFileSync(path.join(valuesV31Dir, 'styles.xml'), `<?xml version="1.0" encoding="utf-8"?>
<resources>
  <style name="AppTheme.NoActionBarLaunch">
    <item name="android:windowSplashScreenBackground">#102B3F</item>
    <item name="android:windowSplashScreenAnimatedIcon">@drawable/medstock_splash</item>
  </style>
</resources>
`, 'utf8');
  const appTag = manifest.match(/<application[^>]*>/);
  if (appTag) {
    let tag = appTag[0];
    if (/android:icon="[^"]*"/.test(tag)) tag = tag.replace(/android:icon="[^"]*"/, 'android:icon="@mipmap/ic_launcher"');
    else tag = tag.replace('<application', '<application android:icon="@mipmap/ic_launcher"');
    if (/android:roundIcon="[^"]*"/.test(tag)) tag = tag.replace(/android:roundIcon="[^"]*"/, 'android:roundIcon="@mipmap/ic_launcher_round"');
    else tag = tag.replace('<application', '<application android:roundIcon="@mipmap/ic_launcher_round"');
    manifest = manifest.replace(appTag[0], tag);
    fs.writeFileSync(manifestPath, manifest, 'utf8');
  }

  console.log('MedStock Android notification icon, camera permission, ML Kit scanner metadata and Google OAuth deep link configured.');
}

try {
  main();
} catch (error) {
  console.error(error.message || error);
  process.exitCode = 1;
}
