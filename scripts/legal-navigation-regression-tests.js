'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const app = read('index.html');
const privacy = read('privacy.html');
const terms = read('terms.html');

function testSettingsAndFirstTimeLinks() {
  for (const href of ['href="./privacy.html"', 'href="./terms.html"']) {
    assert.ok(app.includes(href), 'Settings must provide ' + href);
  }
  const settingsStart = app.indexOf('id="accountPrivacyCard"');
  const settingsEnd = app.indexOf('id="cloudWorkspaceCard"', settingsStart);
  const settings = app.slice(settingsStart, settingsEnd);
  assert.ok(settings.includes('href="./privacy.html"'), 'Privacy Policy must open from Settings.');
  assert.ok(settings.includes('href="./terms.html"'), 'Terms must open from Settings.');

  const consentStart = app.indexOf('function showPrivacyAcceptance()');
  const consentEnd = app.indexOf('\n  function rejectPrivacyAcceptance()', consentStart);
  assert.ok(consentStart >= 0 && consentEnd > consentStart, 'First-time consent screen must exist.');
  const consent = app.slice(consentStart, consentEnd);
  assert.ok(consent.includes('href="./privacy.html"'), 'Privacy Policy must open from the first-time screen.');
  assert.ok(consent.includes('href="./terms.html"'), 'Terms must open from the first-time screen.');
  console.log('PASS  Privacy Policy and Terms links exist in Settings and first-time consent');
}

function testLegalCopiesAndReturnLinks() {
  for (const [name, page] of [['Privacy Policy', privacy], ['Terms', terms]]) {
    assert.ok(page.includes('<script src="./native-bridge.js"></script>'), name + ' must load the Capacitor bridge.');
    assert.ok(page.includes("app.addListener('backButton'"), name + ' must handle Android Back.');
    assert.ok(page.includes("window.location.replace('./index.html')"), name + ' Back must return to MedStock Alert.');
    assert.ok(page.includes('href="./index.html"'), name + ' must retain an explicit Open MedStock Alert link.');
    assert.ok(page.includes('MedStock Alert tracks stock. It does not give medical advice or diagnosis.'),
      name + ' must retain the required disclaimer.');
  }
  assert.equal(read('www/privacy.html'), privacy, 'www Privacy Policy must match the root legal page.');
  assert.equal(read('public/privacy.html'), privacy, 'public Privacy Policy must match the root legal page.');
  assert.equal(read('www/terms.html'), terms, 'www Terms must match the root legal page.');
  assert.equal(read('public/terms.html'), terms, 'public Terms must match the root legal page.');
  console.log('PASS  Legal-page Back handler, app return link, disclaimer and deployed copies');
}

async function testAndroidBackHandlerReturnsToApp() {
  for (const [name, page, expectedFile] of [
    ['Privacy Policy', privacy, './index.html'],
    ['Terms', terms, './index.html'],
  ]) {
    const bridgeMarker = '<script src="./native-bridge.js"></script>';
    const bridgeAt = page.lastIndexOf(bridgeMarker);
    const scriptStart = page.indexOf('<script>', bridgeAt + bridgeMarker.length);
    const scriptEnd = page.indexOf('</script>', scriptStart);
    assert.ok(bridgeAt >= 0 && scriptStart > bridgeAt && scriptEnd > scriptStart,
      name + ' Android Back script must be present after the native bridge.');
    const code = page.slice(scriptStart + '<script>'.length, scriptEnd);
    let handler = null;
    let listenerName = '';
    const windowStub = {
      Capacitor: { getPlatform: () => 'android' },
      MedStockApp: {
        addListener(name, callback) {
          listenerName = name;
          handler = callback;
          return Promise.resolve({ remove: async () => {} });
        },
      },
      location: { replacedWith: '', replace(url) { this.replacedWith = url; } },
      console: { warn() {} },
    };
    new Function('window', code)(windowStub);
    assert.equal(listenerName, 'backButton', name + ' must subscribe to Capacitor Android Back.');
    assert.equal(typeof handler, 'function', name + ' must register a Back callback.');
    handler();
    assert.equal(windowStub.location.replacedWith, expectedFile, name + ' Back must reopen the app entry point.');
  }
  console.log('PASS  Simulated Capacitor Android Back event returns to the app entry point');
}

(async () => {
  testSettingsAndFirstTimeLinks();
  testLegalCopiesAndReturnLinks();
  await testAndroidBackHandlerReturnsToApp();
})().catch(error => {
  console.error('FAIL  Legal navigation regression:', error);
  process.exitCode = 1;
});
