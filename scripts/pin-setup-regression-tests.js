'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const app = read('index.html');
const web = read('www/index.html');
const publicApp = read('public/index.html');

assert.equal(app, web, 'www/index.html must match the canonical app HTML.');
assert.equal(app, publicApp, 'public/index.html must match the canonical app HTML.');
assert.match(app, /const MEDSTOCK_APP_VERSION='3\.16\.0';/, 'App diagnostics must report version 3.16.0.');

const setupStart = app.indexOf('function offerPinSetup()');
const setupEnd = app.indexOf('async function disableAppLock()', setupStart);
assert.ok(setupStart >= 0 && setupEnd > setupStart, 'First-run PIN setup functions must exist before the existing PIN removal handler.');
const setup = app.slice(setupStart, setupEnd);

assert.ok(setup.includes('function offerPinSetup()'), 'The first authenticated session must offer PIN setup.');
assert.ok(app.includes('function showWelcomeLogin()'), 'First launch must show the secure welcome/sign-in screen.');
assert.ok(app.includes('if(hasPersistedSupabaseSession()||hasAuthCallbackPending())return;'), 'Do not flash the welcome screen over a saved session or OAuth callback.');
assert.ok(app.includes('data-action="auth-google">G &nbsp; Continue with Google</button>')&&!app.includes('signInWithPassword('), 'The welcome screen must use Google sign-in only.');
assert.ok(app.includes('data-action="close-welcome-login"')&&app.includes('function closeWelcomeLogin()')&&app.includes("localStorage.setItem('medstock-welcome-login-dismissed-v1','1')"), 'The welcome screen must offer a deliberate Close option and remember the local-first choice.');
assert.ok(app.includes("if($('#welcomeLogin')&&!authSession?.user&&!allowWelcomeLoginClose)return;"), 'The welcome screen must still block incidental dismissal unless the user chooses Close.');
assert.ok(app.includes("const PINS='#setupPin,#setupPinConfirm,#appLockNewPin,#appLockConfirmPin"), 'PIN fields must include show/hide controls.');
assert.ok(app.includes('PINs match.'), 'PIN confirmation feedback must be available.');
assert.ok(setup.includes('async function savePinSetup(e)'), 'PIN setup must have a dedicated secure save handler.');
assert.ok(setup.includes("if(!/^\\d{4,12}$/.test(pin))"), 'New app PINs must be between four and twelve digits.');
assert.ok(setup.includes('const hash=await deriveAppPinHash(pin,saltText,iterations);'), 'The PIN must be hashed before storage.');
assert.ok(setup.includes('const config={salt:saltText,hash,iterations,pinLength:pin.length,createdAt:new Date().toISOString()};'), 'Only the salt, derived hash, iteration count and PIN length are persisted.');
assert.ok(!setup.includes('localStorage.setItem(APP_LOCK_STORAGE_KEY,pin)'), 'Plaintext PINs must never be stored.');

const authStart = app.indexOf('async function handleCloudAuthChange(');
const authEnd = app.indexOf('async function ', authStart + 20);
const auth = app.slice(authStart, authEnd);
assert.ok(auth.includes('offerPinSetup();'), 'PIN setup must follow successful Google sign-in without a cloud organisation.');
assert.ok(auth.includes('clearLegacyCloudWorkspaceState()')&&app.includes('function clearLegacyCloudWorkspaceState()')&&app.includes('localStorage.removeItem(CLOUD_ACTIVE_ORG_KEY)'), 'Google sign-in must clear old organisation metadata without restoring an old cloud workspace.');
assert.ok(app.includes('showWelcomeLogin();startNotificationPermissionFlow()'), 'Initial launch must show account access while retaining notification setup.');
assert.ok(app.includes('initAuth();\n        showWelcomeLogin();\n        if(!appLockConfig)startNotificationPermissionFlow();'), 'Accepting the privacy terms must continue to account sign-in.');

assert.ok(app.includes("if(pinSetupOpen&&$('#pinSetupForm'))return;"), 'The mandatory first-run PIN dialog must not be dismissible.');
assert.ok(setup.includes('id="setupName"')&&setup.includes('state.settings.userName=name;state.settings.profileNameSet=true;'), 'First-run PIN setup must save profile name alongside device PIN.');
assert.ok(app.includes('function editProfileModal()'), 'Sidebar profile name must remain editable.');
assert.ok(app.includes('appLockConfig=readAppLockConfig();if(appLockConfig&&!dataRecoveryRequired)lockApplication();'), 'Existing device PINs must continue to lock the app at startup.');

process.stdout.write('PASS first-authentication PIN onboarding, 4–12 digit PBKDF2 hashing, modal protection and app-start lock behaviour.\\n');
