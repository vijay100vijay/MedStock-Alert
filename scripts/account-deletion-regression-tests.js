'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const deletionFunction = fs.readFileSync(path.join(root, 'supabase/functions/delete-account/index.ts'), 'utf8');

function extractFunction(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, 'Expected function source must exist: ' + startMarker);
  return source.slice(start, end);
}

function createStorage(seed = {}) {
  const values = new Map(Object.entries(seed));
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
    clear() { values.clear(); },
    snapshot() { return Object.fromEntries(values.entries()); },
  };
}

const authHelper = extractFunction(
  html,
  'function isGoogleAuthSession(session){',
  '\n  function updateAuthButtons()'
).trim();
const isSupportedAuthSession = new Function(authHelper + '; return isGoogleAuthSession;')();

const deletionFlow = extractFunction(
  html,
  'async function deleteMedStockAccount(){',
  '\n  function saveNotificationChannels()'
);

function runDeletionScenario(options) {
  const authConfigKey = 'medstock-auth-public-config-v1';
  const localStorage = createStorage({
    [authConfigKey]: '{"url":"https://test.invalid","anonKey":"test-only"}',
    'medstock-inventory-state': '{"products":[{"id":"TEST-PRODUCT"}]}',
    'medstock-native-notification-ids-v1': '[101,102]',
    'medstock-app-lock-v1': '{"enabled":true}',
    'supabase.auth.token': 'test-only-session',
  });
  const sessionStorage = createStorage({ 'test-session-data': 'test-only' });
  const button = { disabled: false, textContent: 'Delete my MedStock account' };
  const events = { invoked: 0, cleared: 0, backup: 0, confirm: 0, prompt: 0, nav: 0, render: 0, toasts: [] };
  const client = {
    functions: {
      async invoke(name, args) {
        events.invoked++;
        events.functionName = name;
        events.functionArgs = args;
        return options.invokeResult;
      },
    },
  };

  const context = {
    authSession: options.authSession,
    isGoogleAuthSession: isSupportedAuthSession,
    cloudHasLocalRecords: () => options.hasLocalRecords ?? false,
    confirm: () => { events.confirm++; return options.confirmResult ?? true; },
    prompt: message => { events.prompt++; events.promptText = message; return options.promptResult; },
    backup: async () => { events.backup++; return options.backupResult ?? true; },
    document: { querySelector: selector => selector === '[data-action="delete-account"]' ? button : null },
    getSupabaseClient: async () => client,
    clearRevokedCloudCache: async () => { events.cleared++; },
    localStorage,
    sessionStorage,
    defaultState: () => ({ products: [], batches: [], settings: {} }),
    updateHeader: () => {},
    updateAuthButtons: () => {},
    nav: () => { events.nav++; },
    render: () => { events.render++; },
    toast: message => events.toasts.push(message),
    console: { error: () => {}, warn: () => {} },
    authConfigKey,
  };

  const runner = new Function('context', \`
    return (async () => {
      let authSession = context.authSession;
      let cloudOrgId = 'test-org';
      let cloudOrgName = 'Test Organisation';
      let cloudOrgRole = 'owner';
      let cloudMemberships = ['test-membership'];
      let state = { products: [{ id: 'TEST-PRODUCT' }], batches: [{ id: 'TEST-BATCH' }] };
      let page = 'settings';
      const AUTH_CONFIG_KEY = context.authConfigKey;
      const {
        isGoogleAuthSession, cloudHasLocalRecords, confirm, prompt, backup,
        document, getSupabaseClient, clearRevokedCloudCache, localStorage,
        sessionStorage, defaultState, updateHeader, updateAuthButtons, nav,
        render, toast, console
      } = context;
      \${deletionFlow}
      await deleteMedStockAccount();
      return { authSession, cloudOrgId, cloudOrgName, cloudOrgRole, cloudMemberships, state, page };
    })();
  \`);

  return runner(context).then(result => ({
    result, events, button, localStorage: localStorage.snapshot(),
    sessionStorage: sessionStorage.snapshot(),
  }));
}

async function testBothProviderTypesCanReachDeletion() {
  const google = { user: { app_metadata: { provider: 'google', providers: ['google'] } } };
  const email = { user: { app_metadata: { provider: 'email', providers: ['email'] } } };
  assert.equal(isSupportedAuthSession(google), true, 'Google test accounts must be accepted.');
  assert.equal(isSupportedAuthSession(email), true, 'Email/password test accounts must be accepted.');
  assert.equal(isSupportedAuthSession({ user: { app_metadata: { provider: 'github', providers: ['github'] } } }), false,
    'Unsupported providers must be rejected.');
  assert.ok(deletionFlow.includes('if(!authSession?.user||!isGoogleAuthSession(authSession))'),
    'Deletion must require a supported signed-in account.');
  console.log('PASS  Google and verified email/password accounts pass the app account gate');
}

async function testGoogleAndEmailDeletionSuccessFlows() {
  for (const [provider, providers] of [['google', ['google']], ['email', ['email']]]) {
    const scenario = await runDeletionScenario({
      authSession: { user: { app_metadata: { provider, providers } } },
      hasLocalRecords: true,
      confirmResult: true,
      promptResult: 'DELETE ACCOUNT',
      invokeResult: { data: { ok: true }, error: null },
    });
    assert.equal(scenario.events.invoked, 1, provider + ' must call the deletion service.');
    assert.equal(scenario.events.functionName, 'delete-account');
    assert.equal(scenario.events.backup, 1, provider + ' should offer the optional local backup.');
    assert.equal(scenario.events.prompt, 1, provider + ' must require typed confirmation.');
    assert.match(scenario.events.promptText, /PERMANENT ACCOUNT DELETION/);
    assert.doesNotMatch(scenario.events.promptText, /Google account/,
      'The confirmation must not describe every account as a Google account.');
    assert.equal(scenario.events.cleared, 1, provider + ' must clear and sign out the current device.');
    assert.equal(scenario.result.authSession, null, provider + ' session must be cleared.');
    assert.deepEqual(scenario.localStorage, {
      'medstock-auth-public-config-v1': '{"url":"https://test.invalid","anonKey":"test-only"}',
    }, provider + ' local data must be cleared while keeping public Supabase configuration.');
    assert.deepEqual(scenario.sessionStorage, {}, provider + ' session storage must be cleared.');
    assert.ok(scenario.events.toasts.some(x => /account was deleted/i.test(x)));
  }
  console.log('PASS  Google and email test fixtures require confirmation and clear local data after server success');
}

async function testCancelledConfirmationDoesNotDelete() {
  const scenario = await runDeletionScenario({
    authSession: { user: { app_metadata: { provider: 'email', providers: ['email'] } } },
    hasLocalRecords: false,
    promptResult: null,
    invokeResult: { data: { ok: true }, error: null },
  });
  assert.equal(scenario.events.invoked, 0, 'Cancelling confirmation must not call the deletion service.');
  assert.equal(scenario.events.cleared, 0, 'Cancelling must not sign out or clear local data.');
  assert.ok(scenario.localStorage['medstock-inventory-state'], 'Cancelling must preserve local inventory.');
  assert.ok(scenario.events.toasts.some(x => /cancelled/i.test(x)));
  console.log('PASS  Cancelling typed confirmation leaves the account and local data untouched');
}

async function testServerFailureDoesNotClearLocalData() {
  const scenario = await runDeletionScenario({
    authSession: { user: { app_metadata: { provider: 'email', providers: ['email'] } } },
    hasLocalRecords: false,
    promptResult: 'DELETE ACCOUNT',
    invokeResult: { data: { ok: false, error: 'Test-only simulated failure.' }, error: null },
  });
  assert.equal(scenario.events.invoked, 1);
  assert.equal(scenario.events.cleared, 0, 'A failed server deletion must not clear local data.');
  assert.ok(scenario.localStorage['medstock-inventory-state'], 'Failed deletion must preserve local inventory.');
  assert.equal(scenario.button.disabled, false, 'The delete button must be available again after failure.');
  assert.equal(scenario.button.textContent, 'Delete my MedStock account');
  console.log('PASS  Server-side failure keeps local data and restores the Delete button');
}

async function testLocalCleanupRevokesSessionAndReminders() {
  const cleanup = extractFunction(
    html,
    'async function clearRevokedCloudCache(){',
    '\n  async function verifyCloudAccountSession()'
  );
  assert.ok(cleanup.includes("supabaseClient?.auth?.signOut({scope:'local'})"),
    'Cleanup must locally sign out even if the deleted Auth user cannot be reached.');
  assert.ok(cleanup.includes('plugin.cancel({notifications:ids.map(id=>({id}))})'),
    'Cleanup must cancel scheduled native reminders.');
  assert.ok(cleanup.includes('localStorage.removeItem(APP_LOCK_STORAGE_KEY)'),
    'Cleanup must remove the local app PIN.');
  assert.ok(deletionFlow.includes('await clearRevokedCloudCache()'),
    'Successful account deletion must invoke the local cleanup routine.');
  assert.ok(deletionFlow.includes('localStorage.clear();'),
    'Successful account deletion must remove remaining local app settings and data.');
  console.log('PASS  Successful deletion runs local sign-out, app-lock cleanup and scheduled-reminder cancellation');
}

function testServerEnforcesVerifiedProviderAndCurrentSession() {
  for (const required of [
    'admin.auth.getUser(token)',
    "providers.some((item: string) => !['google', 'email'].includes(item))",
    "providers.includes('google')",
    "currentLevel !== 'aal2'",
    'hasVerifiedTotpForSession(url, token)',
    ".from('trusted_device_sessions')",
    ".from('medstock_active_sessions')",
    "admin.rpc('prepare_medstock_account_deletion'",
    'admin.auth.admin.deleteUser(user.id)',
  ]) {
    assert.ok(deletionFunction.includes(required), 'Deletion server must retain: ' + required);
  }
  assert.ok(deletionFunction.indexOf("admin.rpc('prepare_medstock_account_deletion'") <
    deletionFunction.indexOf('admin.auth.admin.deleteUser(user.id)'),
  'Organisation cleanup must run before Supabase Auth account deletion.');
  assert.ok(deletionFunction.includes('!user.email_confirmed_at'),
    'Unverified accounts must not be permanently deleted.');
  console.log('PASS  Server checks verified user, provider, approved session and Google-linked MFA before deletion');
}

async function testBackupFailureStopsDeletion() {
  const scenario = await runDeletionScenario({
    authSession: { user: { app_metadata: { provider: 'email', providers: ['email'] } } },
    hasLocalRecords: true,
    confirmResult: true,
    backupResult: false,
    promptResult: 'DELETE ACCOUNT',
    invokeResult: { data: { ok: true }, error: null },
  });
  assert.equal(scenario.events.backup, 1);
  assert.equal(scenario.events.prompt, 0, 'Deletion confirmation must not appear if requested backup creation fails.');
  assert.equal(scenario.events.invoked, 0, 'Deletion must stop when the user chooses a backup but it cannot be created.');
  assert.ok(scenario.localStorage['medstock-inventory-state']);
  console.log('PASS  Failed requested backup safely stops account deletion');
}

(async () => {
  await testBothProviderTypesCanReachDeletion();
  await testGoogleAndEmailDeletionSuccessFlows();
  await testCancelledConfirmationDoesNotDelete();
  await testServerFailureDoesNotClearLocalData();
  await testLocalCleanupRevokesSessionAndReminders();
  testServerEnforcesVerifiedProviderAndCurrentSession();
  await testBackupFailureStopsDeletion();
})().catch(error => {
  console.error('FAIL  Account deletion regression:', error);
  process.exitCode = 1;
});
