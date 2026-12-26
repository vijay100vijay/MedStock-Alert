'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const gradleFile = path.resolve(process.argv[2] || path.join(root, 'android', 'app', 'build.gradle'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const versionCode = process.env.MEDSTOCK_VERSION_CODE || '2';
const versionName = process.env.MEDSTOCK_VERSION_NAME || pkg.version;

if (!/^\\d+$/.test(versionCode) || Number(versionCode) < 2 || Number(versionCode) > 2100000000) {
  throw new Error('Android versionCode must be an integer from 2 to 2,100,000,000.');
}
if (!/^[0-9A-Za-z][0-9A-Za-z._+-]{0,49}$/.test(versionName)) {
  throw new Error('Android versionName contains unsupported characters.');
}
if (!fs.existsSync(gradleFile)) {
  throw new Error('Generated Android app/build.gradle is missing. Run npx cap add android first.');
}

function findBlock(source, pattern, from = 0, limit = source.length) {
  const match = pattern.exec(source.slice(from, limit));
  if (!match) return null;
  const start = from + match.index;
  const open = start + match[0].lastIndexOf('{');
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
      if (ch === '*' && next === '/') { blockComment = false; i += 1; }
      continue;
    }
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '/' && next === '/') { lineComment = true; i += 1; continue; }
    if (ch === '/' && next === '*') { blockComment = true; i += 1; continue; }
    if (ch === "'" || ch === '"') { quote = ch; continue; }
    if (ch === '{') depth += 1;
    if (ch === '}') {
      depth -= 1;
      if (depth === 0) return { start, open, close: i };
    }
  }
  throw new Error('Unclosed Gradle block.');
}

let gradle = fs.readFileSync(gradleFile, 'utf8');
const android = findBlock(gradle, /\\bandroid\\s*\\{/);
if (!android) throw new Error('Could not find the Android Gradle block.');
const defaultConfig = findBlock(gradle, /\\bdefaultConfig\\s*\\{/, android.open + 1, android.close);
if (!defaultConfig) throw new Error('Could not find the Android defaultConfig block.');
let defaults = gradle.slice(defaultConfig.open + 1, defaultConfig.close);

const codeMatches = defaults.match(/\\bversionCode\\s+\\d+\\b/g) || [];
const nameMatches = defaults.match(/\\bversionName\\s+(['"])[^'"]*\\1/g) || [];
if (codeMatches.length !== 1 || nameMatches.length !== 1) {
  throw new Error('defaultConfig must contain exactly one numeric versionCode and one quoted versionName.');
}
defaults = defaults.replace(/\\bversionCode\\s+\\d+\\b/, 'versionCode ' + versionCode);
defaults = defaults.replace(/\\bversionName\\s+(['"])[^'"]*\\1/, 'versionName "' + versionName + '"');

gradle = gradle.slice(0, defaultConfig.open + 1) + defaults + gradle.slice(defaultConfig.close);
fs.writeFileSync(gradleFile, gradle, 'utf8');

const verify = fs.readFileSync(gradleFile, 'utf8');
const finalAndroid = findBlock(verify, /\\bandroid\\s*\\{/);
const finalConfig = findBlock(verify, /\\bdefaultConfig\\s*\\{/, finalAndroid.open + 1, finalAndroid.close);
const finalDefaults = verify.slice(finalConfig.open + 1, finalConfig.close);
if (!new RegExp('\\\\bversionCode\\\\s+' + versionCode + '\\\\b').test(finalDefaults) ||
    !finalDefaults.includes('versionName "' + versionName + '"')) {
  throw new Error('Android version configuration did not persist as requested.');
}

console.log('PASS Android version configuration: versionCode=' + versionCode + ', versionName=' + versionName);
