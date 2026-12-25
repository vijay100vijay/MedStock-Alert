'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const gradleFile = path.join(root, 'android', 'app', 'build.gradle');
const manifestFile = path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
const javaRoot = path.join(root, 'android', 'app', 'src', 'main', 'java');

for (const file of [gradleFile, manifestFile, javaRoot]) {
  if (!fs.existsSync(file)) {
    throw new Error('Generated Android project is incomplete. Missing: ' + path.relative(root, file));
  }
}

function findFiles(directory, basename, matches = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) findFiles(fullPath, basename, matches);
    else if (entry.isFile() && entry.name === basename) matches.push(fullPath);
  }
  return matches;
}

function matchingBraceEnd(source, openBrace) {
  let depth = 0;
  for (let i = openBrace; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  throw new Error('Unbalanced braces while reading generated Android Gradle file.');
}

let gradle = fs.readFileSync(gradleFile, 'utf8');
const buildTypesMatch = /\bbuildTypes\s*\{/.exec(gradle);
if (!buildTypesMatch) throw new Error('Could not find buildTypes in generated app/build.gradle.');
const buildTypesOpen = gradle.indexOf('{', buildTypesMatch.index);
const buildTypesClose = matchingBraceEnd(gradle, buildTypesOpen);
const buildTypesContent = gradle.slice(buildTypesOpen + 1, buildTypesClose);
const releaseMatch = /\brelease\s*\{/.exec(buildTypesContent);
if (!releaseMatch) throw new Error('Could not find release build type in generated app/build.gradle.');

const releaseOpen = buildTypesOpen + 1 + releaseMatch.index + releaseMatch[0].lastIndexOf('{');
const releaseClose = matchingBraceEnd(gradle, releaseOpen);
let releaseBlock = gradle.slice(releaseOpen + 1, releaseClose);

function enforceBoolean(property, value) {
  const pattern = new RegExp('(^[\\t ]*' + property + '[\\t ]*(?:=[\\t ]*)?)(?:true|false)\\b[^\\r\\n]*$', 'm');
  if (pattern.test(releaseBlock)) {
    releaseBlock = releaseBlock.replace(pattern, '$1' + value);
  } else {
    const releaseLine = gradle.slice(buildTypesOpen + 1 + releaseMatch.index,
      buildTypesOpen + 1 + releaseMatch.index + releaseMatch[0].length).split(/\r?\n/)[0];
    const indent = ((releaseLine.match(/^[\t ]*/) || [''])[0]) + '    ';
    releaseBlock = '\n' + indent + property + ' ' + value + releaseBlock;
  }
}

enforceBoolean('debuggable', 'false');
enforceBoolean('minifyEnabled', 'false');
enforceBoolean('shrinkResources', 'false');
gradle = gradle.slice(0, releaseOpen + 1) + releaseBlock + gradle.slice(releaseClose);
fs.writeFileSync(gradleFile, gradle, 'utf8');

let manifest = fs.readFileSync(manifestFile, 'utf8');
manifest = manifest.replace(/\s+android:debuggable\s*=\s*["']true["']/gi, '');
if (/android:debuggable\s*=\s*["']true["']/i.test(manifest)) {
  throw new Error('The app manifest still hard-codes android:debuggable="true".');
}
fs.writeFileSync(manifestFile, manifest, 'utf8');

const mainActivityFiles = findFiles(javaRoot, 'MainActivity.java');
if (mainActivityFiles.length !== 1) {
  throw new Error('Expected exactly one generated MainActivity.java; found ' + mainActivityFiles.length + '.');
}
const mainActivityFile = mainActivityFiles[0];
let java = fs.readFileSync(mainActivityFile, 'utf8');
if (!/extends\s+BridgeActivity\b/.test(java)) {
  throw new Error('Generated MainActivity does not extend Capacitor BridgeActivity; refusing to overwrite custom activity code.');
}

const imports = [
  'android.content.pm.ApplicationInfo',
  'android.os.Bundle',
  'android.webkit.WebView'
];
for (const importName of imports) {
  if (!java.includes('import ' + importName + ';')) {
    const packageLine = /^package\s+[^;]+;/m;
    if (!packageLine.test(java)) throw new Error('Could not locate MainActivity Java package declaration.');
    java = java.replace(packageLine, match => match + '\n\nimport ' + importName + ';');
  }
}

const webViewGuard = [
  '    @Override',
  '    protected void onCreate(Bundle savedInstanceState) {',
  '        super.onCreate(savedInstanceState);',
  '        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) == 0) {',
  '            WebView.setWebContentsDebuggingEnabled(false);',
  '        }',
  '    }'
].join('\n');

if (!java.includes('WebView.setWebContentsDebuggingEnabled(false)')) {
  const guardBody = [
    '        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) == 0) {',
    '            WebView.setWebContentsDebuggingEnabled(false);',
    '        }'
  ].join('\n');
  if (/\bonCreate\s*\(/.test(java)) {
    const superOnCreate = /super\.onCreate\s*\(\s*savedInstanceState\s*\)\s*;/;
    if (!superOnCreate.test(java)) {
      throw new Error('Existing MainActivity onCreate method has no standard super.onCreate(savedInstanceState) call; refusing to overwrite custom lifecycle code.');
    }
    java = java.replace(superOnCreate, match => match + '\n' + guardBody);
  } else {
    const classClose = java.lastIndexOf('}');
    if (classClose < 0) throw new Error('Could not locate MainActivity class closing brace.');
    java = java.slice(0, classClose) + webViewGuard + '\n' + java.slice(classClose);
  }
} else if (!/FLAG_DEBUGGABLE[\s\S]*WebView\.setWebContentsDebuggingEnabled\(false\)/.test(java)) {
  throw new Error('Existing WebView debugging call is not guarded by the non-debuggable app flag.');
}
fs.writeFileSync(mainActivityFile, java, 'utf8');

console.log('Configured release build: debuggable=false, minifyEnabled=false, shrinkResources=false.');
console.log('Configured release-only WebView debugging shutdown in ' + path.relative(root, mainActivityFile) + '.');
console.log('Verified the source manifest does not hard-code android:debuggable="true".');
