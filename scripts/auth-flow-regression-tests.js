'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { configureGoogleOAuthDeepLink } = require('./add-android-resources');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const capacitorConfig = JSON.parse(fs.readFileSync(path.join(root, 'capacitor.config.json'), 'utf8'));
const expectedAuthProjectRef = capacitorConfig.appId === 'com.medstock.alert.test'
  ? 'arginrgfbqfygtvshhfv'
  : capacitorConfig.appId === 'com.medstock.alert'
    ? 'xvsagsfuejuzfkkysdgv'
    : '';
assert.ok(expectedAuthProjectRef, 'Unexpected MedStock Capacitor app ID for authentication test target.');
assert.ok(html.includes('https://' + expectedAuthProjectRef + '.supabase.co'), 'App must point to the Supabase project assigned to this app variant.');
assert.ok(!html.includes('https://' + (expectedAuthProjectRef === 'xvsagsfuejuzfkkysdgv' ? 'arginrgfbqfygtvshhfv' : 'xvsagsfuejuzfkkysdgv') + '.supabase.co'), 'The app variant must not contain the other environment Supabase URL.');

function extract(start, end) {
  const a = html.indexOf(start);
  const b = html.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, 'Missing source block: ' + start);
  return html.slice(a, b).trim();
}

function compile(source, sandbox) {
  return vm.runInNewContext('(' + source + ')', sandbox);
}

class FakeFormData {
  constructor(form) { this.form = form; }
  get(key) { return this.form.fields[key]; }
}

function form(fields) {
  return { preventDefault() {}, target: { fields } };
}

async function testEmailPasswordSignIn() {
  let closed = 0;
  let handled = 0;
  let clientCalls = 0;
  const notices = [];
  const session = { user: { id: 'email-user' } };
  const client = {
    auth: {
      signInWithPassword: async credentials => {
        assert.equal(credentials.email, 'student@example.com');
        assert.equal(credentials.password, 'CorrectPassword123');
        return { data: { session }, error: null };
      },
    },
  };
  const sandbox = {
    FormData: FakeFormData,
    authMode: 'signin',
    authSession: null,
    requireAuthNetwork: () => true,
    getSupabaseClient: async () => { clientCalls++; return client; },
    closeModal: () => closed++,
    updateAuthButtons: () => {},
    handleCloudAuthChange: async value => { assert.equal(value, session); handled++; },
    toast: message => notices.push(message),
    authNetworkError: () => false,
  };
  const fn = compile(extract('async function submitEmailAuth(e){', 'async function sendPasswordReset()'), sandbox);
  await fn(form({ email: ' Student@Example.com ', password: 'CorrectPassword123' }));
  assert.equal(clientCalls, 1);
  assert.equal(sandbox.authSession, session);
  assert.equal(closed, 1);
  assert.equal(handled, 1);
  assert.ok(notices.some(message => message.includes('Signed in.')));
  console.log('PASS email/password sign-in: trims and normalizes email, stores returned session and opens the cloud auth flow.');

  let failedClose = 0;
  let failedHandle = 0;
  const failedNotices = [];
  const failedSandbox = {
    ...sandbox,
    authSession: null,
    closeModal: () => failedClose++,
    handleCloudAuthChange: async () => failedHandle++,
    getSupabaseClient: async () => ({
      auth: { signInWithPassword: async () => ({ data: null, error: { message: 'Invalid login credentials' } }) },
    }),
    toast: message => failedNotices.push(message),
  };
  const failedFn = compile(extract('async function submitEmailAuth(e){', 'async function sendPasswordReset()'), failedSandbox);
  await failedFn(form({ email: 'student@example.com', password: 'WrongPassword123' }));
  assert.equal(failedSandbox.authSession, null);
  assert.equal(failedClose, 0);
  assert.equal(failedHandle, 0);
  assert.ok(failedNotices.includes('Invalid login credentials'));
  console.log('PASS wrong password: does not establish a session or enter the cloud workspace.');

  let offlineClientCalls = 0;
  const offlineNotices = [];
  const offlineSandbox = {
    ...sandbox,
    authSession: null,
    requireAuthNetwork: () => { offlineNotices.push('No internet connection. Connect and try again.'); return false; },
    getSupabaseClient: async () => { offlineClientCalls++; throw new Error('Must not call Auth while offline'); },
    toast: message => offlineNotices.push(message),
  };
  const offlineFn = compile(extract('async function submitEmailAuth(e){', 'async function sendPasswordReset()'), offlineSandbox);
  await offlineFn(form({ email: 'student@example.com', password: 'CorrectPassword123' }));
  assert.equal(offlineClientCalls, 0);
  console.log('PASS offline email sign-in: Auth request is stopped before network access.');
}

async function testGoogleSignIn() {
  const calls = [];
  const notices = [];
  const googleButton = {
    disabled: false,
    textContent: 'G  Continue with Google',
    attributes: {},
    setAttribute(name, value) { this.attributes[name] = value; },
    removeAttribute(name) { delete this.attributes[name]; },
  };
  const sandbox = {
    googleOAuthStarting: false,
    nativeGoogleOAuthPending: false,
    document: { querySelector: selector => selector === '[data-action="auth-google"]' ? googleButton : null },
    finishNativeGoogleOAuth: () => {
      sandbox.nativeGoogleOAuthPending = false;
      sandbox.googleOAuthStarting = false;
      googleButton.disabled = false;
      googleButton.removeAttribute('aria-busy');
      googleButton.textContent = 'G  Continue with Google';
    },
    requireAuthNetwork: () => true,
    getSupabaseClient: async () => ({
      auth: { signInWithOAuth: async args => { calls.push(args); return { error: null }; } },
    }),
    shouldUseNativeGoogleOAuth: () => false,
    isAndroidUserAgent: () => false,
    isLoopbackAuthOrigin: () => false,
    authRedirectUrl: () => 'https://medstock.example/auth/callback',
    toast: message => notices.push(message),
    authNetworkError: () => false,
  };
  const fn = compile(extract('async function authGoogle(){', 'async function signOut(){'), sandbox);
  await fn();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].provider, 'google');
  assert.equal(calls[0].options.redirectTo, 'https://medstock.example/auth/callback');
  assert.equal(notices.length, 0);
  assert.equal(googleButton.disabled, false);
  console.log('PASS Google sign-in: requests the Google provider with the configured redirect URL.');

  let browserOpened = 0;
  let nativeDeepLinks = 0;
  const nativeSandbox = {
    ...sandbox,
    googleOAuthStarting: false,
    nativeGoogleOAuthPending: false,
    shouldUseNativeGoogleOAuth: () => true,
    window: { MedStockBrowser: { open: async () => { browserOpened++; } } },
    setupNativeDeepLinks: async () => { nativeDeepLinks++; },
    authRedirectUrl: () => 'com.medstock.alert://login-callback',
    URL,
    openNativeGoogleOAuth: async (browser, url) => {
      assert.equal(typeof browser.open, 'function');
      browserOpened++;
      nativeSandbox.nativeGoogleOAuthPending = true;
      nativeSandbox.googleOAuthStarting = true;
      googleButton.disabled = true;
      googleButton.setAttribute('aria-busy', 'true');
      nativeSandbox.authorizeUrl = url;
    },
    getSupabaseClient: async () => ({
      auth: {
        signInWithOAuth: async args => ({
          data: { url: 'https://accounts.google.com/o/oauth2/auth?redirect_to=' + encodeURIComponent(args.options.redirectTo) },
          error: null,
        }),
      },
    }),
  };
  nativeSandbox.finishNativeGoogleOAuth = () => {
    nativeSandbox.nativeGoogleOAuthPending = false;
    nativeSandbox.googleOAuthStarting = false;
    googleButton.disabled = false;
    googleButton.removeAttribute('aria-busy');
    googleButton.textContent = 'G  Continue with Google';
  };
  const nativeFn = compile(extract('async function authGoogle(){', 'async function signOut(){'), nativeSandbox);
  await nativeFn();
  assert.equal(nativeDeepLinks, 1);
  assert.equal(browserOpened, 1);
  assert.equal(new URL(nativeSandbox.authorizeUrl).searchParams.get('redirect_to'), 'com.medstock.alert://login-callback');
  assert.equal(googleButton.disabled, true, 'Google button stays disabled while native OAuth is pending.');
  await nativeFn();
  assert.equal(browserOpened, 1, 'Repeated taps must not start a second OAuth attempt.');
  assert.equal(nativeDeepLinks, 1, 'Repeated taps must not register another callback flow.');
  nativeSandbox.finishNativeGoogleOAuth();
  assert.equal(googleButton.disabled, false, 'Closing/cancelling OAuth must make the Google button usable again.');
  assert.equal(nativeSandbox.googleOAuthStarting, false);
  console.log('PASS Android Google sign-in: native callback URL is used, duplicate taps are blocked, and cancel restores the button.');

  const cancelledSandbox = {
    URL,
    URLSearchParams,
    finishNativeGoogleOAuth: () => { cancelledSandbox.finished = true; },
  };
  const callbackFn = compile(extract('async function handleNativeAuthCallback(url){', 'async function setupNativeDeepLinks()'), cancelledSandbox);
  let cancelMessage = '';
  try {
    await callbackFn('com.medstock.alert://login-callback?error=access_denied&error_description=User%20cancelled');
  } catch (error) {
    cancelMessage = error.message;
  }
  assert.equal(cancelledSandbox.finished, true);
  assert.match(cancelMessage, /User cancelled/i);
  console.log('PASS cancelled Google sign-in: provider cancellation is surfaced and does not create a session.');
}

async function testSignOut() {
  let signOutCalls = 0;
  let confirmations = 0;
  let headersUpdated = 0;
  let buttonsUpdated = 0;
  let renders = 0;
  const notices = [];
  const store = new Map([['medstock-data', JSON.stringify({ products: [{ id: 'local-item' }] })], ['cloud-org', 'org-1'], ['cloud-edit', 'true']]);
  const localStorage = {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
    removeItem: key => store.delete(key),
  };
  const sandbox = {
    cloudOrgId: '',
    cloudOrgName: '',
    cloudOrgRole: '',
    cloudHasLocalRecords: () => true,
    confirm: () => { confirmations++; return true; },
    supabaseClient: { auth: { signOut: async () => { signOutCalls++; } } },
    localStorage,
    CLOUD_ACTIVE_ORG_KEY: 'cloud-org',
    CLOUD_LOCAL_EDIT_KEY: 'cloud-edit',
    KEY: 'medstock-data',
    state: { products: [{ id: 'local-item' }] },
    defaultState: () => ({ products: [], batches: [] }),
    updateHeader: () => headersUpdated++,
    updateAuthButtons: () => buttonsUpdated++,
    page: 'dashboard',
    render: () => renders++,
    toast: message => notices.push(message),
  };
  const fn = compile(extract('async function signOut(){', 'async function deleteMedStockAccount()'), sandbox);
  await fn();
  assert.equal(confirmations, 1);
  assert.equal(signOutCalls, 1);
  assert.deepEqual(sandbox.state, { products: [], batches: [] });
  assert.equal(store.get('cloud-org'), undefined);
  assert.equal(store.get('cloud-edit'), undefined);
  assert.ok(headersUpdated > 0 && buttonsUpdated > 0 && renders > 0);
  assert.ok(notices.some(message => message.includes('Signed out.')));
  console.log('PASS sign-out: confirmation is required for local stock, session is closed and local inventory cache is cleared.');

  let cancelledSignOutCalls = 0;
  const cancelledSandbox = {
    ...sandbox,
    state: { products: [{ id: 'keep-local' }] },
    confirm: () => false,
    supabaseClient: { auth: { signOut: async () => { cancelledSignOutCalls++; } } },
    localStorage: { ...localStorage, removeItem: () => { throw new Error('Cancelled sign-out must not clear local data'); }, setItem: () => {} },
    toast: () => {},
  };
  const cancelledFn = compile(extract('async function signOut(){', 'async function deleteMedStockAccount()'), cancelledSandbox);
  await cancelledFn();
  assert.equal(cancelledSignOutCalls, 0);
  assert.deepEqual(cancelledSandbox.state, { products: [{ id: 'keep-local' }] });
  console.log('PASS cancelled sign-out: declining the warning keeps the session and local data.');
}

async function testEmailSignUpVerificationAndDuplicateGuard() {
  let signupCalls = 0;
  let resolveSignup;
  const signupResponse = new Promise(resolve => { resolveSignup = resolve; });
  let verificationPrompt = 0;
  let verifiedCallbackCode = '';
  const notices = [];
  const button = {
    disabled: false,
    attributes: {},
    setAttribute(name, value) { this.attributes[name] = value; },
    removeAttribute(name) { delete this.attributes[name]; },
  };
  const formNode = {
    fields: { email: ' Student@Example.com ', password: 'CorrectPassword123', fullName: 'Student Example' },
    dataset: {},
    isConnected: true,
    querySelector: selector => selector === 'button[type="submit"]' ? button : null,
  };
  const client = {
    auth: {
      signUp: async args => {
        signupCalls++;
        assert.equal(args.email, 'student@example.com');
        assert.equal(args.password, 'CorrectPassword123');
        assert.equal(args.options.data.full_name, 'Student Example');
        assert.equal(args.options.emailRedirectTo, 'com.medstock.alert://login-callback');
        return signupResponse;
      },
    },
  };
  const sandbox = {
    FormData: FakeFormData,
    authMode: 'signup',
    authSession: null,
    requireAuthNetwork: () => true,
    getSupabaseClient: async () => client,
    authRedirectUrl: () => 'com.medstock.alert://login-callback',
    authNetworkError: () => false,
    closeModal: () => {},
    updateAuthButtons: () => {},
    handleCloudAuthChange: async () => {},
    authModal: mode => { assert.equal(mode, 'signin'); verificationPrompt++; },
    toast: message => notices.push(message),
  };
  const fn = compile(extract('async function submitEmailAuth(e){', 'async function sendPasswordReset()'), sandbox);
  const event = { preventDefault() {}, target: formNode };
  const first = fn(event);
  await Promise.resolve();
  await Promise.resolve();
  const disabledWhilePending = button.disabled;
  const second = fn(event);
  resolveSignup({ data: { user: { id: 'new-email-user' }, session: null }, error: null });
  await Promise.all([first, second]);
  assert.equal(signupCalls, 1, 'Repeated submit while sign-up is pending must not issue a second Supabase request.');
  assert.equal(disabledWhilePending, true, 'Email sign-up submit button must be disabled while the request is pending.');
  assert.equal(button.disabled, false, 'Submit button must be restored after the request completes.');
  assert.equal(formNode.dataset.authSubmitting, undefined, 'Pending guard must be cleared after completion.');
  assert.equal(verificationPrompt, 1, 'A sign-up without a session must prompt the user to verify email, then sign in.');
  assert.ok(notices.some(message => message.includes('Check your email') && message.includes('verify')));
  console.log('PASS email sign-up: normalized email, verification redirect, email-verification prompt and duplicate-submit protection.');

  const callbackSandbox = {
    URL,
    URLSearchParams,
    finishNativeGoogleOAuth: () => {},
    getSupabaseClient: async () => ({
      auth: {
        exchangeCodeForSession: async code => {
          verifiedCallbackCode = code;
          return { error: null };
        },
      },
    }),
    window: {},
    toast: () => {},
  };
  const callbackFn = compile(extract('async function handleNativeAuthCallback(url){', 'async function setupNativeDeepLinks()'), callbackSandbox);
  const handled = await callbackFn('com.medstock.alert://login-callback?code=email-verification-code');
  assert.equal(handled, true);
  assert.equal(verifiedCallbackCode, 'email-verification-code');
  console.log('PASS email verification callback: Android app-link authorization code is exchanged for a Supabase session.');
}

async function testSupabaseClientInitializationIsSingleFlight() {
  let releaseSdk;
  let sdkLoads = 0;
  let clientCreates = 0;
  let sessionReads = 0;
  const sdkReady = new Promise(resolve => { releaseSdk = resolve; });
  const client = {
    auth: {
      getSession: async () => { sessionReads++; return { data: { session: null }, error: null }; },
      onAuthStateChange: () => {},
    },
  };
  const sandbox = {
    supabaseClient: null,
    supabaseClientPromise: null,
    supabaseLoadPromise: null,
    authSession: null,
    authMode: 'signin',
    readAuthConfig: () => ({ url: 'https://example.supabase.co', anonKey: 'public-test-key' }),
    loadSupabaseSdk: async () => { sdkLoads++; await sdkReady; },
    window: { supabase: { createClient: () => { clientCreates++; return client; } } },
    isGoogleAuthSession: () => true,
    updateAuthButtons: () => {},
    setTimeout: () => 1,
    localStorage: { getItem: () => null },
    verifyCloudAccountSession: async () => {},
    handleCloudAuthChange: async () => {},
    clearRevokedCloudCache: async () => {},
    showPasswordUpdateModal: () => {},
    toast: () => {},
    CLOUD_ACTIVE_ORG_KEY: 'cloud-org',
  };
  const fn = compile(extract('async function getSupabaseClient(){', 'function hasPersistedSupabaseSession(){'), sandbox);
  const first = fn();
  const second = fn();
  await Promise.resolve();
  assert.equal(sdkLoads, 1, 'Concurrent auth startup must share one Supabase SDK/client initialization.');
  releaseSdk();
  const [firstClient, secondClient] = await Promise.all([first, second]);
  assert.equal(firstClient, client);
  assert.equal(secondClient, client);
  assert.equal(clientCreates, 1, 'Only one Supabase client may be created for the app.');
  assert.equal(sessionReads, 1, 'The initial session must be read once.');
  assert.equal(sandbox.supabaseClient, client);
  console.log('PASS Supabase client initialization: concurrent startup/sign-in calls share one client and one session read.');
}

async function testAuthHandlersDoNotLogSecrets() {
  const emailHandler = extract('async function submitEmailAuth(e){', 'async function sendPasswordReset()');
  const callbackHandler = extract('async function handleNativeAuthCallback(url){', 'async function setupNativeDeepLinks()');
  for (const [name, source] of [['email authentication', emailHandler], ['native verification callback', callbackHandler]]) {
    assert.ok(!source.includes('console.'), name + ' must not log credentials, verification codes or callback tokens.');
    assert.ok(!source.includes('JSON.stringify'), name + ' must not serialize authentication secrets for logging.');
  }
  console.log('PASS auth logging: email credentials, verification codes and callback tokens are not logged by auth handlers.');
}
async function testCachedLocalhostSupabaseConfigIsRepaired() {
  const configKey = 'medstock-auth-public-config-v1';
  const defaults = { url: 'https://xvsagsfuejuzfkkysdgv.supabase.co', anonKey: 'sb_publishable_XfgEEdMPGbrNOU-UoZk4QA_4TZA2PgE' };
  const values = new Map([[configKey, JSON.stringify({ url: 'http://localhost:54321', anonKey: 'old-local-key' })]]);
  const sandbox = {
    AUTH_CONFIG_KEY: configKey,
    DEFAULT_SUPABASE_CONFIG: defaults,
    URL,
    localStorage: {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    },
  };
  const fn = compile(extract('function readAuthConfig(){', 'function isGoogleAuthSession('), sandbox);
  const repaired = fn();
  assert.deepEqual(JSON.parse(JSON.stringify(repaired)), defaults, 'A cached localhost Supabase URL must be replaced with the deployed project URL and public key.');
  assert.deepEqual(JSON.parse(values.get(configKey)), defaults, 'The repaired Supabase configuration must persist for the next app launch.');

  for (const loopback of ['http://127.0.0.1:54321', 'http://0.0.0.0:54321', 'http://[::1]:54321']) {
    values.set(configKey, JSON.stringify({ url: loopback, anonKey: 'old-local-key' }));
    assert.deepEqual(JSON.parse(JSON.stringify(fn())), defaults, 'Loopback Supabase URL must be repaired: ' + loopback);
  }

  const valid = { url: 'https://another-valid-project.supabase.co', anonKey: 'valid-public-key' };
  values.set(configKey, JSON.stringify(valid));
  assert.deepEqual(JSON.parse(JSON.stringify(fn())), valid, 'A valid non-loopback user configuration must not be overwritten.');
  console.log('PASS stale Supabase config: localhost/loopback URLs are repaired to the deployed project; valid remote configurations are preserved.');
}

function testAndroidDeepLinkManifestGeneration() {
  const emptyManifest = '<manifest><application><activity></activity></application></manifest>';
  const generated = configureGoogleOAuthDeepLink(emptyManifest);
  assert.ok(generated.includes('<data android:scheme="@string/custom_url_scheme" android:host="login-callback" />'),
    'Generated Android manifest must restrict the app callback to the login-callback host.');
  assert.equal(configureGoogleOAuthDeepLink(generated), generated,
    'Repeated Android resource generation must leave the OAuth intent filter unchanged.');

  const existing = '<manifest><application><activity><intent-filter>\n' +
    '            <action android:name="android.intent.action.VIEW" />\n' +
    '            <data android:scheme="@string/custom_url_scheme" />\n' +
    '        </intent-filter></activity></application></manifest>';
  const upgraded = configureGoogleOAuthDeepLink(existing);
  assert.ok(upgraded.includes('<data android:scheme="@string/custom_url_scheme" android:host="login-callback" />'),
    'An existing broad custom-scheme filter must be upgraded with the expected callback host.');
  assert.equal((upgraded.match(/<intent-filter>/g) || []).length, 1,
    'Upgrading an existing filter must not create a duplicate intent filter.');

  const inlineExisting = '<manifest><application><activity><intent-filter><data android:scheme="@string/custom_url_scheme" /></intent-filter></activity></application></manifest>';
  const inlineUpgraded = configureGoogleOAuthDeepLink(inlineExisting);
  assert.ok(inlineUpgraded.includes('<data android:scheme="@string/custom_url_scheme" android:host="login-callback" />'),
    'An inline existing manifest filter must also be upgraded.');
  assert.equal((inlineUpgraded.match(/<intent-filter>/g) || []).length, 1,
    'Inline manifest upgrades must not introduce a second intent filter.');
  console.log('PASS Android deep-link manifest: exact callback host is generated and existing filters are upgraded idempotently.');
}

async function testAndroidGoogleRedirectConfiguration() {
  const androidResourceScript = fs.readFileSync(path.join(root, 'scripts', 'add-android-resources.js'), 'utf8');
  assert.ok(androidResourceScript.includes('android:scheme="@string/custom_url_scheme"'), 'Generated Android manifest must register the custom OAuth URL scheme.');
  assert.ok(androidResourceScript.includes('android:host="login-callback"'), 'Generated Android manifest must restrict the OAuth callback to the login-callback host.');
  assert.ok(androidResourceScript.includes('<string name="custom_url_scheme">com.medstock.alert</string>'), 'Generated Android resources must use the production MedStock app scheme.');

  const redirectSandbox = {
    shouldUseNativeGoogleOAuth: () => true,
    window: { location: { origin: 'https://medstock.example' } },
  };
  const redirectFn = compile(extract('function authRedirectUrl(){', 'function showPasswordUpdateModal('), redirectSandbox);
  assert.equal(redirectFn(), 'com.medstock.alert://login-callback', 'Native Android Google OAuth must return to the exact registered app callback.');

  const callbackHandler = extract('async function handleNativeAuthCallback(url){', 'async function setupNativeDeepLinks()');
  assert.ok(callbackHandler.includes("callback.protocol!=='com.medstock.alert:'"), 'Native callback handler must reject unrelated URL schemes.');
  assert.ok(callbackHandler.includes("callback.hostname!=='login-callback'"), 'Native callback handler must require the login-callback host.');
  console.log('PASS Android Google OAuth configuration: generated manifest scheme, exact native redirect URL and callback validation agree.');
}

async function run() {
  assert.ok(html.includes('async function submitEmailAuth(e)') && html.includes('signInWithPassword'));
  assert.ok(html.includes('async function authGoogle()') && html.includes('signInWithOAuth'));
  assert.ok(html.includes('function authOffline()') && html.includes('function requireAuthNetwork()'));
  assert.ok(html.includes('async function signOut()') && html.includes('localStorage.removeItem(CLOUD_ACTIVE_ORG_KEY)'));
  testAndroidDeepLinkManifestGeneration();
  await testAndroidGoogleRedirectConfiguration();
  await testAuthHandlersDoNotLogSecrets();
  await testCachedLocalhostSupabaseConfigIsRepaired();
  await testSupabaseClientInitializationIsSingleFlight();
  await testEmailSignUpVerificationAndDuplicateGuard();
  await testEmailPasswordSignIn();
  await testGoogleSignIn();
  await testSignOut();
  console.log('All Action 9 sign-in flow regression tests passed.');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
