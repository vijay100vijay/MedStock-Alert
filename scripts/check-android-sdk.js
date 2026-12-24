'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const variablesFile = path.join(root, 'android', 'variables.gradle');
const appGradleFile = path.join(root, 'android', 'app', 'build.gradle');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

if (!fs.existsSync(variablesFile) || !fs.existsSync(appGradleFile)) {
  console.error('Android Gradle files were not generated. Run npx cap add android first.');
  process.exit(1);
}

const variables = fs.readFileSync(variablesFile, 'utf8');
const appGradle = fs.readFileSync(appGradleFile, 'utf8');
const value = (name, source) => {
  const match = source.match(new RegExp(name + '\\s*=\\s*(\\d+)'));
  return match ? Number(match[1]) : null;
};
const compile = value('compileSdkVersion', variables);
const target = value('targetSdkVersion', variables);
const major = Number(String(pkg.dependencies?.['@capacitor/android'] || '').split('.')[0]);

if (major >= 9) {
  if (compile !== 37 || target !== 37) {
    console.error('Capacitor 9 requires compileSdkVersion=37 and targetSdkVersion=37. Found:', { compile, target });
    process.exit(1);
  }
  if (!new RegExp('compileSdk\\s*=\\s*(?:rootProject\\.ext\\.compileSdkVersion|37)|compileSdk\\s+(?:rootProject\\.ext\\.compileSdkVersion|37)').test(appGradle)) {
    console.error('Android app build.gradle does not derive compileSdk from the Capacitor 9 project variables.');
    process.exit(1);
  }
} else if (!compile || !target || target < 36) {
  console.error('Google Play requires Android target API 36 or higher for new apps and updates.');
  process.exit(1);
}

console.log('PASS Android SDK configuration:', JSON.stringify({
  capacitorAndroidMajor: major,
  compileSdkVersion: compile,
  targetSdkVersion: target
}));
