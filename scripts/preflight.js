#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const errors = [];
const warnings = [];

function read(relative) {
  const file = path.join(root, relative);
  if (!fs.existsSync(file)) {
    errors.push(`Missing required file: ${relative}`);
    return null;
  }
  return fs.readFileSync(file, 'utf8');
}

function checkMirror(source, mirror) {
  const a = read(source);
  const b = read(mirror);
  if (a !== null && b !== null && a !== b) {
    errors.push(`${source} and ${mirror} differ. Copy the approved app files into www before building Android.`);
  }
}

const pkgText = read('package.json');
let pkg = null;
if (pkgText) {
  try { pkg = JSON.parse(pkgText); }
  catch (error) { errors.push(`package.json is invalid JSON: ${error.message}`); }
}

read('scripts/build-native-bridge.js');
read('scripts/native-bridge-entry.js');
read('scripts/add-android-resources.js');
read('scripts/build-tour-video.py');

const configText = read('capacitor.config.json');
let config = null;
if (configText) {
  try { config = JSON.parse(configText); }
  catch (error) { errors.push(`capacitor.config.json is invalid JSON: ${error.message}`); }
}

for (const [source, mirror] of [
  ['index.html', 'www/index.html'],
  ['index.html', 'public/index.html'],
  ['manifest.webmanifest', 'www/manifest.webmanifest'],
  ['manifest.webmanifest', 'public/manifest.webmanifest'],
  ['service-worker.js', 'www/service-worker.js'],
  ['service-worker.js', 'public/service-worker.js'],
  ['icon.svg', 'www/icon.svg'],
  ['icon.svg', 'public/icon.svg'],
  ['native-bridge.js', 'www/native-bridge.js'],
]) checkMirror(source, mirror);

read('public/_headers');

if (config) {
  if (!config.appId || !/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(config.appId)) {
    errors.push('capacitor.config.json must contain a valid reverse-domain appId.');
  }
  if (!config.appName || config.webDir !== 'www') {
    errors.push('Capacitor appName must be set and webDir must be www.');
  }
  if (config.plugins?.LocalNotifications?.smallIcon !== 'ic_stat_medstock') {
    errors.push('Capacitor LocalNotifications must use the generated ic_stat_medstock drawable.');
  }
}

if (pkg) {
  for (const [name, version] of Object.entries({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) })) {
    if (typeof version !== 'string' || /^[~^*]|latest$/i.test(version)) {
      errors.push(`Dependency ${name} must use an exact pinned version (found ${String(version)}).`);
    }
  }
  if (!pkg.scripts || !pkg.scripts.preflight) {
    errors.push('package.json must expose the preflight script.');
  }
}

const appHtml = fs.existsSync(path.join(root, 'www/index.html')) ? fs.readFileSync(path.join(root, 'www/index.html'), 'utf8') : '';
if (!/native-bridge\.js/.test(appHtml)) errors.push('The app HTML must load native-bridge.js before the main app script.');

const googleOnlyTokens = ['signInWithPassword','signInWithOtp','auth-signup','auth-magic-link','auth-email-otp','auth-forgot-password','OR CONTINUE WITH EMAIL'];
for (const token of googleOnlyTokens) {
  if (appHtml.includes(token)) errors.push(`Legacy email authentication reference remains in the client app: ${token}`);
}
if (!appHtml.includes("client.auth.signInWithOAuth({provider:'google'")) {
  errors.push('Google OAuth sign-in must remain available.');
}
if (!appHtml.includes('medstock-app-tour.mp4')) {
  errors.push('The actual MP4 app tour must be embedded in the application.');
}

const webFiles = ['www/index.html', 'www/service-worker.js', 'www/manifest.webmanifest', 'public/index.html', 'public/service-worker.js', 'public/manifest.webmanifest'];
for (const relative of webFiles) {
  const content = fs.existsSync(path.join(root, relative)) ? fs.readFileSync(path.join(root, relative), 'utf8') : '';
  if (/\bservice_role\b|sb_secret_[A-Za-z0-9_-]+|SUPABASE_SERVICE_ROLE_KEY/i.test(content)) {
    errors.push(`Possible privileged Supabase secret found in client file: ${relative}`);
  }
}

if (process.versions.node.split('.')[0] < 24) {
  warnings.push('Capacitor 9 Android builds require Node.js 24 or newer.');
}

if (warnings.length) {
  console.log('Preflight warnings:');
  for (const warning of warnings) console.log(` - ${warning}`);
}
if (errors.length) {
  console.error('Preflight failed:');
  for (const error of errors) console.error(` - ${error}`);
  process.exitCode = 1;
} else {
  console.log('MedStock Alert preflight passed: app mirrors, Capacitor config, pinned dependencies and client-secret scan are OK.');
}
