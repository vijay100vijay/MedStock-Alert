'use strict';
const fs = require('node:fs');
const path = require('node:path');

function findBlock(source, marker, from = 0) {
  const start = source.indexOf(marker, from);
  if (start < 0) throw new Error('Missing Gradle block: ' + marker);
  const open = source.indexOf('{', start);
  if (open < 0) throw new Error('Missing opening brace for ' + marker);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return { start, open, close: i };
  }
  throw new Error('Unclosed Gradle block: ' + marker);
}

function findOptionalBlock(source, marker, from = 0) {
  const start = source.indexOf(marker, from);
  if (start < 0) return null;
  const open = source.indexOf('{', start);
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return { start, open, close: i };
  }
  throw new Error('Unclosed Gradle block: ' + marker);
}

function configureAndroidAbis(source) {
  const buildTypes = findBlock(source, 'buildTypes');
  let block = source.slice(buildTypes.open + 1, buildTypes.close);
  const release = findBlock(block, 'release');
  let releaseBody = block.slice(release.open + 1, release.close);
  const releaseNdk = /ndk\s*\{[^}]*\}/s;
  const armFilter = "ndk { abiFilters 'armeabi-v7a', 'arm64-v8a' }";
  if (releaseNdk.test(releaseBody)) releaseBody = releaseBody.replace(releaseNdk, armFilter);
  else releaseBody += '\n            ' + armFilter + '\n        ';
  block = block.slice(0, release.open + 1) + releaseBody + block.slice(release.close);
  // Android Gradle Plugin supplies an implicit debug build type when the
  // generated template declares only release. Leave it implicit and therefore
  // unrestricted so emulator ABIs remain available in debug builds.
  const debug = findOptionalBlock(block, 'debug');
  if (debug) {
    let debugBody = block.slice(debug.open + 1, debug.close);
    debugBody = debugBody.replace(/ndk\s*\{[^}]*abiFilters[^}]*\}/gs, '');
    block = block.slice(0, debug.open + 1) + debugBody + block.slice(debug.close);
  }
  const result = source.slice(0, buildTypes.open + 1) + block + source.slice(buildTypes.close);
  const finalTypes = findBlock(result, 'buildTypes');
  const finalBlock = result.slice(finalTypes.open + 1, finalTypes.close);
  const finalRelease = findBlock(finalBlock, 'release');
  const finalDebug = findOptionalBlock(finalBlock, 'debug');
  const releaseText = finalBlock.slice(finalRelease.open + 1, finalRelease.close);
  const debugText = finalDebug ? finalBlock.slice(finalDebug.open + 1, finalDebug.close) : '';
  if (!/abiFilters\s+['"]armeabi-v7a['"]\s*,\s*['"]arm64-v8a['"]/.test(releaseText)) throw new Error('Release must include only armeabi-v7a and arm64-v8a.');
  if (/abiFilters/.test(debugText)) throw new Error('Debug must not restrict ABIs; emulator support must remain enabled.');
  return result;
}

if (require.main === module) {
  const gradlePath = path.resolve(process.argv[2] || 'android/app/build.gradle');
  if (!fs.existsSync(gradlePath)) throw new Error('Generated Android app Gradle file not found: ' + gradlePath);
  const original = fs.readFileSync(gradlePath, 'utf8');
  const updated = configureAndroidAbis(original);
  fs.writeFileSync(gradlePath, updated);
  console.log('Configured release APKs for ARM only; debug APKs retain all supported ABIs.');
}
module.exports = { configureAndroidAbis };
