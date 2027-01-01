'use strict';
// Re-run security regression checks after synchronising the published CSP script hashes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const app = read('index.html');
assert.equal(app, read('www/index.html'), 'www app source must mirror canonical HTML.');
assert.equal(app, read('public/index.html'), 'public app source must mirror canonical HTML.');

const clientAt = app.indexOf('window.supabase.createClient(');
const clientEnd = app.indexOf('const {data,error}=await client.auth.getSession()', clientAt);
assert.ok(clientAt >= 0 && clientEnd > clientAt);
assert.ok(app.slice(clientAt, clientEnd).includes("flowType:'pkce'"), 'Supabase must use PKCE.');

const callbackAt = app.indexOf('async function handleNativeAuthCallback(url){');
const callbackEnd = app.indexOf('async function setupNativeDeepLinks(){', callbackAt);
assert.ok(callbackAt >= 0 && callbackEnd > callbackAt);
const callback = app.slice(callbackAt, callbackEnd);
assert.ok(callback.includes('if(!isNativeGoogleOAuthPending())return false;'), 'Unsolicited native callbacks must be rejected.');
assert.ok(callback.includes('exchangeCodeForSession(code)'), 'Only PKCE authorization codes may be exchanged.');
assert.ok(!callback.includes('setSession(') && !callback.includes('access_token') && !callback.includes('refresh_token'), 'Token-pair fallback must be absent.');
assert.ok(callback.indexOf('isNativeGoogleOAuthPending()') < callback.indexOf('getSupabaseClient()'), 'Pending validation must precede code exchange.');
assert.ok(app.includes("const NATIVE_GOOGLE_OAUTH_PENDING_KEY='medstock-native-google-oauth-pending-v1'"));
assert.ok(app.includes('NATIVE_GOOGLE_OAUTH_PENDING_TTL_MS=30*60*1000'));
assert.ok(app.includes('localStorage.setItem(NATIVE_GOOGLE_OAUTH_PENDING_KEY,JSON.stringify({startedAt:Date.now(),version:1}))'));
assert.ok(app.includes('markNativeGoogleOAuthPending();') && app.includes('const launch=await app.getLaunchUrl();if(launch?.url)await handleNativeAuthCallback(launch.url)'), 'Persisted pending state and getLaunchUrl must support Android cold starts.');

const pinStart = app.indexOf("const APP_LOCK_STORAGE_KEY='medstock-alert-device-lock-v1';");
const pinEnd = app.indexOf('function readAppLockConfig()', pinStart);
assert.ok(pinStart >= 0 && pinEnd > pinStart);
const pinSource = app.slice(pinStart, pinEnd);
assert.ok(pinSource.includes('APP_PIN_LOCKOUT_INITIAL_MS=15000'), 'The first PIN lockout must start at 15 seconds.');
assert.ok(pinSource.includes('APP_PIN_LOCKOUT_MAX_MS=24*60*60*1000'), 'PIN lockout must cap at 24 hours.');
assert.ok(pinSource.includes('APP_PIN_LOCKOUT_MAX_ROUNDS=14') && pinSource.includes('Math.pow(2,safeRound-1)'), 'PIN lockout must double after each five failed attempts.');
assert.ok(pinSource.includes('Next lockout: ') && pinSource.includes('appLockFailureMessage()'), 'The lock screen must explain the current and next retry delay.');
assert.ok(pinSource.includes('lockoutRounds') && pinSource.includes('APP_LOCK_ATTEMPTS_STORAGE_KEY'));
assert.ok(pinSource.includes('clearExpiredAppLockout()') && pinSource.includes('registerAppLockFailure()'));

const store = new Map();
const fakeStorage = {
  getItem(key) { return store.has(key) ? store.get(key) : null; },
  setItem(key, value) { store.set(key, String(value)); },
  removeItem(key) { store.delete(key); }
};
let fakeNow = 1000000;
const fakeDate = { now: () => fakeNow };
function createPinHarness() {
  const factory = new Function('localStorage', 'Date', 'console', pinSource +
    '\nreturn {registerAppLockFailure,clearExpiredAppLockout,resetAppLockAttempts,getState:()=>({failedAttempts:appLockFailures,lockoutRounds:appLockLockoutRounds,lockoutUntil:appLockBlockedUntil})};');
  return factory(fakeStorage, fakeDate, { warn() {} });
}
let pin = createPinHarness();
const durations = Array.from({length:14},(_,index)=>Math.min(24*60*60*1000,15000*Math.pow(2,index)));
for (let round = 0; round < durations.length; round++) {
  for (let attempt = 0; attempt < 5; attempt++) pin.registerAppLockFailure();
  const state = pin.getState();
  assert.equal(state.failedAttempts, 0);
  assert.equal(state.lockoutRounds, round + 1);
  assert.equal(state.lockoutUntil, fakeNow + durations[round]);
  const stored = JSON.parse(fakeStorage.getItem('medstock-alert-device-lock-attempts-v1'));
  assert.equal(stored.lockoutRounds, round + 1, 'Lockout round must persist.');
  fakeNow = state.lockoutUntil;
  pin.clearExpiredAppLockout();
  assert.deepEqual(pin.getState(), {failedAttempts:0,lockoutRounds:round+1,lockoutUntil:0});
  pin = createPinHarness();
  assert.equal(pin.getState().lockoutRounds, round + 1, 'Lockout counter must survive a simulated restart.');
}
pin.resetAppLockAttempts();
assert.deepEqual(pin.getState(), {failedAttempts:0,lockoutRounds:0,lockoutUntil:0});
fakeStorage.setItem('medstock-alert-device-lock-attempts-v1', JSON.stringify({failedAttempts:5,lockoutUntil:0}));
pin = createPinHarness();
assert.equal(pin.getState().lockoutRounds, 1, 'Legacy five-failure records must migrate to round one.');
assert.equal(pin.getState().failedAttempts, 0);

// Exercise the persisted pending-login marker with a fresh harness, simulating process restart.
const pendingStart = app.indexOf("const NATIVE_GOOGLE_OAUTH_PENDING_KEY='medstock-native-google-oauth-pending-v1';");
const pendingEnd = app.indexOf('async function openNativeGoogleOAuth', pendingStart);
assert.ok(pendingStart >= 0 && pendingEnd > pendingStart);
const pendingSource = app.slice(pendingStart, pendingEnd);
function createPendingHarness() {
  const factory = new Function('localStorage', 'Date', pendingSource +
    '\nreturn {markNativeGoogleOAuthPending,isNativeGoogleOAuthPending};');
  return factory(fakeStorage, fakeDate);
}
const pending = createPendingHarness();
pending.markNativeGoogleOAuthPending();
assert.equal(pending.isNativeGoogleOAuthPending(), true);
const afterAndroidRestart = createPendingHarness();
assert.equal(afterAndroidRestart.isNativeGoogleOAuthPending(), true, 'Pending native login must survive process restart.');
fakeNow += 30*60*1000 + 1;
const expiredPending = createPendingHarness();
assert.equal(expiredPending.isNativeGoogleOAuthPending(), false, 'Stale callback markers must expire.');
assert.equal(fakeStorage.getItem('medstock-native-google-oauth-pending-v1'), null);

// Restrict Android FileProvider to the single folder used by app exports.
const { configureShareFilePaths } = require('./add-android-resources');
const safePaths = configureShareFilePaths('<?xml version="1.0"?><paths xmlns:android="http://schemas.android.com/apk/res/android"><cache-path name="cache" path="."/><external-path name="all" path="."/><files-path name="old" path="."/></paths>');
assert.match(safePaths, /<files-path name="medstock_exports" path="MedStockExports\/"\s*\/>/);
assert.doesNotMatch(safePaths, /path="\."/);
assert.equal((safePaths.match(/<(?:root|files|cache|external|external-files|external-cache)-path\b/g)||[]).length, 1);
assert.throws(() => configureShareFilePaths('<bad/>'), /valid paths root/);
const installer = read('scripts/add-android-resources.js');
assert.ok(installer.includes('configureShareFilePaths(generatedFilePaths)'));
assert.ok(app.includes("path:'MedStockExports/'+name") && app.includes('directory:fs.Directory.Data'));

function inlineScriptBodies(source) {
  const bodies = [];
  let cursor = 0;
  while (true) {
    const open = source.indexOf('<script', cursor);
    if (open < 0) break;
    const tagEnd = source.indexOf('>', open);
    assert.ok(tagEnd > open, 'Unclosed script tag.');
    const tag = source.slice(open, tagEnd + 1).toLowerCase();
    const close = source.indexOf('</script>', tagEnd + 1);
    assert.ok(close >= 0, 'Unclosed script element.');
    if (!tag.includes('src=')) bodies.push(source.slice(tagEnd + 1, close));
    cursor = close + 9;
  }
  return bodies;
}
function getMetaPolicy(source) {
  const start = source.indexOf('<meta http-equiv="Content-Security-Policy"');
  assert.ok(start >= 0, 'Each Android HTML page must have a CSP meta policy.');
  const end = source.indexOf('>', start);
  const tag = source.slice(start, end + 1);
  const attr = 'content="';
  const a = tag.indexOf(attr);
  assert.ok(a >= 0);
  return tag.slice(a + attr.length, tag.lastIndexOf('"'));
}
function scriptDirective(policy) {
  return policy.split(';').map(x => x.trim()).find(x => x.startsWith('script-src ')) || '';
}
const headers = read('public/_headers');
const headerLine = headers.split(/\r?\n/).find(line => line.trim().startsWith('Content-Security-Policy:'));
assert.ok(headerLine, 'Cloudflare Pages must set a CSP response header.');
const headerPolicy = headerLine.slice(headerLine.indexOf(':') + 1).trim();
for (const page of ['index.html','privacy.html','terms.html','delete-account.html']) {
  const source = read(page);
  const ownHashes = inlineScriptBodies(source).map(body => crypto.createHash('sha256').update(body, 'utf8').digest('base64'));
  const ownDirective = scriptDirective(getMetaPolicy(source));
  const sharedDirective = scriptDirective(headerPolicy);
  for (const hash of ownHashes) {
    assert.ok(ownDirective.includes("'sha256-"+hash+"'"), page+' inline hash must match its own CSP.');
    assert.ok(sharedDirective.includes("'sha256-"+hash+"'"), page+' inline hash must match the response CSP.');
  }
  for (const policy of [getMetaPolicy(source),headerPolicy]) {
    const script = scriptDirective(policy);
    assert.ok(script.includes("'self'") && !script.includes("'unsafe-inline'") && !script.includes("'unsafe-eval'"));
    assert.ok(policy.includes("script-src-attr 'none'"));
    assert.ok(policy.includes('https://arginrgfbqfygtvshhfv.supabase.co') && policy.includes('wss://*.supabase.co'));
    assert.ok(policy.includes("style-src 'self' 'unsafe-inline'"), 'Inline styles must remain supported.');
    assert.ok(policy.includes("img-src 'self' data: blob:") && policy.includes("worker-src 'self' blob:"));
  }
}
assert.ok(headerPolicy.includes("frame-ancestors 'none'"));
assert.ok(headers.includes('Permissions-Policy: camera=(self)'));
console.log('PASS PKCE callback gating, PIN lockout escalation, Android FileProvider path restriction, and hash-based CSP.');
