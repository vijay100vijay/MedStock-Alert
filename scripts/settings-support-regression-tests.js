'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const app = read('index.html');
const settingsStart = app.indexOf('function settingsPage(){');
const settingsEnd = app.indexOf("\n\n  const AUTH_CONFIG_KEY", settingsStart);
assert.ok(settingsStart >= 0 && settingsEnd > settingsStart, 'Settings page must exist.');
const settings = app.slice(settingsStart, settingsEnd);
assert.ok(settings.includes('id="settingsFaqTitle"') && settings.includes('id="settingsFaqSearch"') && settings.includes('id="settingsFaqResults"'), 'Settings must provide searchable FAQ.');
assert.ok((settings.match(/data-faq-item/g) || []).length >= 10, 'Settings must provide the full FAQ set.');
assert.ok(settings.includes('id="contactSupportCard"') && settings.includes('mailto:solevijay100@gmail.com'), 'Contact support must provide a working email link.');
assert.ok(settings.includes('MedStock Alert tracks stock. It does not give medical advice or diagnosis.'), 'Settings must display the product disclaimer.');
assert.ok(settings.includes('data-action="delete-account"') && settings.includes('href="./delete-account.html"'), 'Settings must provide in-app and external account deletion entry points.');
assert.ok(settings.includes('href="./privacy.html"') && settings.includes('href="./terms.html"'), 'Settings must link to privacy policy and terms.');
for (const page of ['privacy.html', 'terms.html', 'delete-account.html']) {
  const content = read(page);
  assert.ok(content.includes('MedStock Alert'), page + ' must identify the app.');
  assert.ok(content.includes('href="./index.html"'), page + ' must provide a return link to the app.');
}
for (const page of ['public/index.html', 'www/index.html']) {
  assert.equal(read(page), app, page + ' must match root app entry point.');
}
console.log('PASS Settings: searchable FAQ, support email, disclaimer, privacy, terms and both deletion routes.');
console.log('PASS Legal/deletion pages: app identity and return links; root/public/www entrypoints match.');
