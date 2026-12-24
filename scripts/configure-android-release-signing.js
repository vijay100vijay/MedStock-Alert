'use strict';
const fs = require('node:fs');
const path = require('node:path');
const file = path.resolve(__dirname, '..', 'android', 'app', 'build.gradle');

if (!fs.existsSync(file)) throw new Error('Generated Android app/build.gradle is missing.');
for (const name of [
  'MEDSTOCK_KEYSTORE_FILE',
  'ANDROID_KEYSTORE_PASSWORD',
  'ANDROID_KEY_ALIAS',
  'ANDROID_KEY_PASSWORD',
  'MEDSTOCK_VERSION_CODE',
  'MEDSTOCK_VERSION_NAME'
]) {
  if (!process.env[name]) throw new Error('Missing required release environment variable: ' + name);
}

let gradle = fs.readFileSync(file, 'utf8');
const versionCodePattern = new RegExp('versionCode\\s+\\d+');
const versionNamePattern = new RegExp('versionName\\s+[\\'"][^\\'"]+[\\'"]');

if (!versionCodePattern.test(gradle)) throw new Error('Could not find generated Android versionCode.');
if (!versionNamePattern.test(gradle)) throw new Error('Could not find generated Android versionName.');

gradle = gradle.replace(versionCodePattern, 'versionCode Integer.parseInt(System.getenv("MEDSTOCK_VERSION_CODE"))');
gradle = gradle.replace(versionNamePattern, 'versionName System.getenv("MEDSTOCK_VERSION_NAME")');

if (!gradle.includes('signingConfigs {')) {
  const buildTypesIndex = gradle.indexOf('buildTypes {');
  if (buildTypesIndex < 0) throw new Error('Could not find Android buildTypes block.');
  const signing = 'signingConfigs {\\n' +
    '        release {\\n' +
    '            storeFile file(System.getenv("MEDSTOCK_KEYSTORE_FILE"))\\n' +
    '            storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")\\n' +
    '            keyAlias System.getenv("ANDROID_KEY_ALIAS")\\n' +
    '            keyPassword System.getenv("ANDROID_KEY_PASSWORD")\\n' +
    '        }\\n' +
    '    }\\n\\n    ';
  gradle = gradle.slice(0, buildTypesIndex) + signing + gradle.slice(buildTypesIndex);
}

const releaseBlockPattern = new RegExp('buildTypes\\s*\\{[\\s\\S]*?release\\s*\\{');
const releaseBlock = gradle.match(releaseBlockPattern);
if (!releaseBlock) throw new Error('Could not find the generated release build type.');
const start = releaseBlock.index + releaseBlock[0].length;
const following = gradle.slice(start, start + 250);
if (!/signingConfig\s+signingConfigs\.release/.test(following)) {
  gradle = gradle.slice(0, start) + '\\n            signingConfig signingConfigs.release' + gradle.slice(start);
}

fs.writeFileSync(file, gradle, 'utf8');
console.log('Configured Android release signing from CI-only environment variables.');
