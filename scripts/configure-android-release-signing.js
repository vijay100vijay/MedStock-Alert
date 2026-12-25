'use strict';

const fs = require('node:fs');
const path = require('node:path');
const file = path.resolve(__dirname, '..', 'android', 'app', 'build.gradle');

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error('Missing required local release environment variable: ' + name);
  return value;
}

// Locate a Gradle block and match its closing brace. Generated Capacitor Gradle
// files use Groovy DSL; comments and quoted strings are skipped while matching.
function findBlock(source, headerPattern, from = 0, limit = source.length) {
  const segment = source.slice(from, limit);
  const match = headerPattern.exec(segment);
  if (!match) return null;
  const headerStart = from + match.index;
  const open = headerStart + match[0].lastIndexOf('{');
  let depth = 0;
  let quote = '';
  let escaped = false;
  let lineComment = false;
  let blockComment = false;

  for (let i = open; i < limit; i += 1) {
    const ch = source[i];
    const next = source[i + 1];

    if (lineComment) {
      if (ch === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (ch === '*' && next === '/') {
        blockComment = false;
        i += 1;
      }
      continue;
    }
    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === '/' && next === '/') {
      lineComment = true;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      blockComment = true;
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === '{') depth += 1;
    if (ch === '}') {
      depth -= 1;
      if (depth === 0) return { start: headerStart, open, close: i, end: i + 1 };
    }
  }
  throw new Error('Unclosed Gradle block: ' + headerPattern);
}

if (!fs.existsSync(file)) throw new Error('Generated Android app/build.gradle is missing.');
const keystore = requiredEnv('MEDSTOCK_KEYSTORE_FILE');
requiredEnv('ANDROID_KEYSTORE_PASSWORD');
requiredEnv('ANDROID_KEY_ALIAS');
requiredEnv('ANDROID_KEY_PASSWORD');
const versionCode = requiredEnv('MEDSTOCK_VERSION_CODE');
const versionName = requiredEnv('MEDSTOCK_VERSION_NAME');

if (!/^\d+$/.test(versionCode) || Number(versionCode) < 1 || Number(versionCode) > 2100000000) {
  throw new Error('MEDSTOCK_VERSION_CODE must be an integer from 1 to 2,100,000,000.');
}
if (!/^[0-9A-Za-z][0-9A-Za-z._+-]{0,49}$/.test(versionName)) {
  throw new Error('MEDSTOCK_VERSION_NAME contains unsupported characters.');
}
if (!path.isAbsolute(keystore)) throw new Error('MEDSTOCK_KEYSTORE_FILE must be an absolute local path.');
if (!fs.existsSync(keystore)) throw new Error('The selected local release keystore does not exist.');

let gradle = fs.readFileSync(file, 'utf8');
let android = findBlock(gradle, /\bandroid\s*\{/);
if (!android) throw new Error('Could not find the generated Android Gradle block.');

const defaultConfig = findBlock(gradle, /\bdefaultConfig\s*\{/, android.open + 1, android.close);
if (!defaultConfig) throw new Error('Could not find the generated defaultConfig block.');
let defaults = gradle.slice(defaultConfig.open + 1, defaultConfig.close);
if (!/\bversionCode\s+\d+\b/.test(defaults)) throw new Error('Could not find the generated versionCode.');
if (!/\bversionName\s+(['"])[^'"]*\1/.test(defaults)) throw new Error('Could not find the generated versionName.');
defaults = defaults.replace(/\bversionCode\s+\d+\b/, 'versionCode ' + versionCode);
defaults = defaults.replace(/\bversionName\s+(['"])[^'"]*\1/, 'versionName "' + versionName + '"');
gradle = gradle.slice(0, defaultConfig.open + 1) + defaults + gradle.slice(defaultConfig.close);

// Always create or replace the release signing configuration with the local key.
// No keystore or password is copied into the Gradle source file.
android = findBlock(gradle, /\bandroid\s*\{/);
let signingConfigs = findBlock(gradle, /\bsigningConfigs\s*\{/, android.open + 1, android.close);
const signingReleaseBlock = [
  '',
  '        release {',
  '            storeFile file(System.getenv("MEDSTOCK_KEYSTORE_FILE"))',
  '            storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")',
  '            keyAlias System.getenv("ANDROID_KEY_ALIAS")',
  '            keyPassword System.getenv("ANDROID_KEY_PASSWORD")',
  '        }',
  '    '
].join('\n');
const signingReleaseInner = [
  '',
  '            storeFile file(System.getenv("MEDSTOCK_KEYSTORE_FILE"))',
  '            storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")',
  '            keyAlias System.getenv("ANDROID_KEY_ALIAS")',
  '            keyPassword System.getenv("ANDROID_KEY_PASSWORD")',
  '        '
].join('\n');

if (!signingConfigs) {
  const buildTypesBeforeInsert = findBlock(gradle, /\bbuildTypes\s*\{/, android.open + 1, android.close);
  if (!buildTypesBeforeInsert) throw new Error('Could not find the generated buildTypes block.');
  const signingBlock = '    signingConfigs {' + signingReleaseBlock + '\n    }\n\n';
  gradle = gradle.slice(0, buildTypesBeforeInsert.start) + signingBlock + gradle.slice(buildTypesBeforeInsert.start);
} else {
  const signingRelease = findBlock(gradle, /\brelease\s*\{/, signingConfigs.open + 1, signingConfigs.close);
  if (signingRelease) {
    // Replace only the body inside the existing release block, preserving both
    // the release brace and the parent signingConfigs brace exactly once.
    gradle = gradle.slice(0, signingRelease.open + 1) + signingReleaseInner + gradle.slice(signingRelease.close);
  } else {
    gradle = gradle.slice(0, signingConfigs.close) + signingReleaseBlock + '\n' + gradle.slice(signingConfigs.close);
  }
}

// Force only the release build type to use the local release keystore and to
// produce a non-debuggable artifact. Debug build configuration is untouched.
android = findBlock(gradle, /\bandroid\s*\{/);
const buildTypes = findBlock(gradle, /\bbuildTypes\s*\{/, android.open + 1, android.close);
if (!buildTypes) throw new Error('Could not find the generated buildTypes block.');
const releaseBlock = findBlock(gradle, /\brelease\s*\{/, buildTypes.open + 1, buildTypes.close);
if (!releaseBlock) throw new Error('Could not find the generated release build type.');
const releaseCloseLineStart = gradle.lastIndexOf('\n', releaseBlock.close) + 1;
const releaseCloseIndent = (gradle.slice(releaseCloseLineStart, releaseBlock.close).match(/^\s*/) || [''])[0];
let releaseBody = gradle.slice(releaseBlock.open + 1, releaseBlock.close);
releaseBody = releaseBody
  .replace(/^\s*signingConfig\s+[^\r\n]*;?\s*$/gm, '')
  .replace(/^\s*debuggable\s+(?:true|false)\s*;?\s*$/gm, '')
  .replace(/\s+$/, '');
releaseBody += [
  '',
  '            signingConfig signingConfigs.release',
  '            debuggable false',
  ''
].join('\n');
gradle = gradle.slice(0, releaseBlock.open + 1) + releaseBody + releaseCloseIndent + gradle.slice(releaseBlock.close);

// Re-parse and fail closed if either release setting is not exactly present.
android = findBlock(gradle, /\bandroid\s*\{/);
const finalBuildTypes = findBlock(gradle, /\bbuildTypes\s*\{/, android.open + 1, android.close);
const finalRelease = finalBuildTypes && findBlock(gradle, /\brelease\s*\{/, finalBuildTypes.open + 1, finalBuildTypes.close);
if (!finalRelease) throw new Error('Release build type validation failed.');
const finalBody = gradle.slice(finalRelease.open + 1, finalRelease.close);
if (!/signingConfig\s+signingConfigs\.release/.test(finalBody)) throw new Error('Release signing configuration is missing.');
if (!/debuggable\s+false/.test(finalBody) || /debuggable\s+true/.test(finalBody)) {
  throw new Error('The release build type is not explicitly debuggable=false.');
}
if (!/System\.getenv\("MEDSTOCK_KEYSTORE_FILE"\)/.test(gradle)) throw new Error('Release signing must use the local keystore environment variable.');

fs.writeFileSync(file, gradle, 'utf8');
console.log('Configured release signing from local environment variables; release debuggable=false. No key material was written to build.gradle.');
