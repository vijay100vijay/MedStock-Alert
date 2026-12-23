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
  console.log('MedStock Android notification icon created.');
}

try {
  main();
} catch (error) {
  console.error(error.message || error);
  process.exitCode = 1;
}
