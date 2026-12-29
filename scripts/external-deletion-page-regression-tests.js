'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const page = read('delete-account.html');
const publicPage = read('public/delete-account.html');
const wwwPage = read('www/delete-account.html');

assert.equal(publicPage, page, 'Root and public deletion pages must remain identical.');
assert.equal(wwwPage, page, 'Root, public and www deletion pages must remain identical.');
assert.ok(page.includes('signInWithOAuth'), 'Google OAuth sign-in must remain available.');
assert.ok(page.includes('signInWithPassword({ email, password })'), 'Email/password sign-in must be available.');
assert.ok(page.includes('id="emailAddress"') && page.includes('id="emailPassword"'), 'Email and password controls must exist.');
assert.ok(page.includes('client.functions.invoke(\'delete-account\''), 'Both sign-in methods must use the existing authenticated deletion function.');
assert.ok(page.includes('<script src="./vendor/supabase.js"></script>') && !page.includes('cdn.jsdelivr.net/npm/@supabase/supabase-js'), 'The page must load the pinned Supabase SDK from the local build-generated vendor bundle.');
for (const href of ['./privacy.html', './terms.html', './index.html']) {
  assert.ok(fs.existsSync(path.join(root, href.slice(2))), 'Deletion page link target must exist: ' + href);
  assert.ok(page.includes('href="' + href + '"'), 'Deletion page must link to ' + href);
}
assert.ok(page.includes('mailto:medstockalert01@gmail.com'), 'Support link must use the configured support address.');
assert.ok(page.includes('DELETE ACCOUNT'), 'Typed deletion confirmation must remain.');
assert.ok(page.includes('window.confirm('), 'Deletion must still require explicit confirmation.');
assert.ok(page.includes('client.auth.signOut()'), 'Successful deletion must sign out.');
assert.ok(page.includes('currently approved MedStock device session'), 'The page must explain approved-device session requirements.');
assert.ok(page.includes('six-digit authenticator-app verification (TOTP)'), 'The page must explain Google-linked authenticator verification.');
assert.ok(page.includes('server-side deletion function'), 'The page must explain server-side privileged deletion.');
assert.ok(page.includes("app.addListener('backButton'"), 'Android Back must return to the app entry point.');
assert.ok(page.includes("window.location.replace('./index.html')"), 'Android Back must navigate to the app entry point.');
console.log('PASS  Google and email/password sign-in controls');
console.log('PASS  Existing authenticated deletion function and confirmation retained');
console.log('PASS  Privacy, Terms and app links resolve to repository files');
console.log('PASS  Supabase browser SDK is loaded from the local pinned vendor bundle');
console.log('PASS  Support link, typed confirmation and sign-out retained');
console.log('PASS  Root/public/www deletion-page parity and Android Back navigation');
