'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
assert.equal(fs.readFileSync(path.join(root, 'www/index.html'), 'utf8'), html, 'Android web app must match root index.html.');
assert.equal(fs.readFileSync(path.join(root, 'public/index.html'), 'utf8'), html, 'Public app must match root index.html.');

const shell = html
  .replace(/<script\b[^>]*\bsrc\s*=[^>]*>[\s\S]*?<\/script>/gi, '');

function permissionSourceAssertions() {
  const startup = html.slice(html.indexOf('async function startNotificationPermissionFlow(){'), html.indexOf('async function showNotificationOnboarding'));
  const request = html.slice(html.indexOf('async function requestNotifications(){'), html.indexOf('function reviewAlert(id){'));
  const settings = html.slice(html.indexOf('<section class="settings-card" aria-label="Device expiry notifications">'), html.indexOf('<section class="settings-card"><h3>App lock</h3>'));
  assert.ok(!startup.includes('plugin.requestPermissions()'), 'App startup must not request notification permission before the user chooses Allow.');
  assert.ok(!startup.includes('openNotificationSettings'), 'App startup must not open a second Android permission or Settings screen.');
  assert.ok(html.includes("if(current?.display==='granted')"), 'Already-granted Android permission must be checked instead of prompting.');
  assert.ok(html.includes("window.MedStockSettings?.shouldShowNotificationPermissionRationale?.()"), 'Android rationale bridge remains available for native state checks.');
  assert.ok(html.includes("window.MedStockSettings?.openNotificationSettings"), 'A permanent denial can be changed from the explicit Allow action in app Settings.');
  assert.ok(html.includes("typeof plugin.areEnabled==='function'"), 'Android 12 and earlier must check whether app notifications are enabled in phone Settings.');
  assert.ok(html.includes('isExactNotification:false,schedule:{at:group.at,allowWhileIdle:true}'), 'Expiry reminders must explicitly use inexact alarms at the top-level notification property.');
  assert.ok(html.includes('buildNativeExpiryNotificationGroups(') && html.includes('schedule:{at:group.at,allowWhileIdle:true}'), 'Only future, grouped batch-expiry reminders should be scheduled; no daily stock reminder is required.');
  assert.ok(!html.includes('schedule:{at:group.at,isExactNotification:'), 'Exact-alarm options must not be incorrectly nested inside the schedule object.');
  assert.ok(html.includes("window.MedStockApp?.addListener?.('appStateChange'"), 'Returning from Android Settings must refresh permission state.');
  assert.ok(html.includes("finally{\n      releaseFirstRunTourOffer();"), 'The App Tour offer must not remain blocked by an unanswered reminder choice.');
  assert.ok(html.includes("toast('Expiry reminders are on.')") && html.includes("if(options.announce&&!wasEnabled)"), 'Successful Allow must show one short confirmation only on the off-to-on transition.');
  assert.ok(html.includes("localStorage.setItem(NOTIFICATION_OPTOUT_KEY,'1')") && html.includes("localStorage.setItem(NOTIFICATION_PROMPT_KEY,options.permissionDenied?'denied':'declined')"), 'Don’t allow and native denial must persist the user choice.');
  assert.ok(html.includes('data-action="request-notifications">Allow</button>') && html.includes('data-action="decline-notifications">Don\'t allow</button>'), 'The first-run banner must provide explicit Allow and Don’t allow actions.');
  assert.ok(settings.includes('id="settingsAllowReminders"') && settings.includes('id="settingsDeclineReminders"'), 'App Settings must let the user change the choice later.');
  assert.ok(request.includes('plugin.requestPermissions()') && request.includes('openNotificationSettings'), 'Only the explicit Allow action may request permission or open Android Settings after permanent denial.');
  assert.ok(html.includes("await cancelScheduledNativeReminders()"), 'Turning reminders off or losing permission must cancel scheduled reminders.');
  assert.ok(html.includes("async function getManagedNativePendingNotificationIds(") && html.includes("notification?.extra?.source==='medstock-alert'"), 'The app must inspect Android pending notifications to discover old reminders from earlier builds.');
  assert.ok(html.includes("cancelManagedNativePendingNotifications(plugin,previous,true)"), 'Old MedStock reminders must be cancelled and verified before refreshed reminders are scheduled.');
  assert.ok(!html.includes('Protect your expiry checks.'), 'The duplicate Dashboard warning must be removed.');
  assert.ok(!html.includes('Enable device reminders</button>'), 'The old Dashboard action must be removed.');
  assert.ok(!html.includes('♢ Enable device alerts'), 'The duplicate Expiry Alerts header action must be removed.');
  assert.ok(!request.includes('openModal('), 'No fake permission dialog may be displayed by the app.');
  const resources = fs.readFileSync(path.join(__dirname, 'add-android-resources.js'), 'utf8');
  const bridge = fs.readFileSync(path.join(__dirname, 'native-bridge-entry.js'), 'utf8');
  assert.ok(resources.includes('android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS'), 'Native bridge must open Android notification settings.');
  assert.ok(resources.includes('shouldShowRequestPermissionRationale'), 'Native bridge must query the Android permission rationale.');
  assert.ok(resources.includes('manifest = manifest.split(String.fromCharCode(10))'), 'Android build must remove any obsolete exact-alarm permission from the manifest.');
  assert.ok(resources.includes(".filter(line => !line.includes('android.permission.SCHEDULE_EXACT_ALARM'))"), 'Android manifest cleanup must remove an existing exact-alarm permission.');
  assert.ok(!resources.includes("if (!manifest.includes('android.permission.SCHEDULE_EXACT_ALARM'))"), 'Android build must not add the exact-alarm special permission.');
  assert.ok(resources.includes(String.raw`mainActivity.match(/^\s*package\s+([A-Za-z0-9_.]+)\s*;/m)`), 'Android resource generation must correctly parse MainActivity package declarations.');
  assert.ok(resources.includes('this.registerPlugin(MedStockSettingsPlugin.class);'), 'Native settings plugin must be registered in MainActivity.');
  assert.ok(resources.includes('const replacement = [...beforeSuper, superCall, ...afterSuper].join'), 'Native settings plugin must register before BridgeActivity.onCreate initializes the bridge.');
  assert.ok(bridge.includes("registerPlugin('MedStockSettings')"), 'JavaScript must register the native settings plugin.');
  assert.ok(bridge.indexOf("import { BarcodeScanner") < bridge.indexOf("const MedStockSettings"), 'All ES module imports must appear before executable plugin registration.');
}


function makePage(browser, config = {}) {
  return (async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 820 } });
    await page.addInitScript((settings) => {
      const stored = {
        permission: settings.permission || 'prompt',
        outcome: settings.outcome || 'denied',
        rationale: !!settings.rationale,
        appNotificationsEnabled: settings.appNotificationsEnabled !== false,
        requestCount: 0,
        settingsOpenCount: 0,
        schedules: [],
        cancellations: [],
        appListeners: {}
      };
      window.__notificationTest = stored;
      localStorage.setItem('medstock_privacy_policy_acceptance_v1', JSON.stringify({
        version: '2026-12-27-terms-v2',
        acceptedAt: new Date().toISOString(),
        documents: ['privacy', 'terms']
      }));
      if (settings.permissionPromptKey) localStorage.setItem('medstock-alert-notification-onboarding-v1', settings.permissionPromptKey);
      if (settings.seedExpiryBatch) {
        const expiry = new Date();
        expiry.setDate(expiry.getDate() + 8);
        const expiryDate = expiry.getFullYear() + '-' + String(expiry.getMonth() + 1).padStart(2, '0') + '-' + String(expiry.getDate()).padStart(2, '0');
        const manufactured = new Date();
        manufactured.setDate(manufactured.getDate() - 30);
        const mfgDate = manufactured.getFullYear() + '-' + String(manufactured.getMonth() + 1).padStart(2, '0') + '-' + String(manufactured.getDate()).padStart(2, '0');
        localStorage.setItem('medstock-alert-v1', JSON.stringify({
          products: [{
            id: 'notification-test-product',
            name: 'Permission Test Medicine',
            category: 'Medicine',
            manufacturer: 'Test Manufacturer',
            form: '500 mg tablet'
          }],
          batches: [{
            id: 'notification-test-batch',
            productId: 'notification-test-product',
            batchNumber: 'PERMISSION-TEST-001',
            mfgDate,
            expiryDate,
            openingQty: 10,
            currentQty: 10,
            unit: 'strips',
            purchasePrice: 25,
            minStock: 2,
            supplier: 'Test supplier',
            warehouse: 'Test location',
            status: 'active',
            reminderSettings: { '1d': true, '7d': true, '30d': true, '45d': true, '90d': true }
          }]
        }));
      }
      window.Capacitor = { getPlatform: () => 'android' };
      window.MedStockLocalNotifications = {
        async checkPermissions() { return { display: stored.permission }; },
        async areEnabled() { return { value: stored.appNotificationsEnabled }; },
        async requestPermissions() {
          stored.requestCount += 1;
          await new Promise(resolve => setTimeout(resolve, settings.promptDelay || 35));
          stored.permission = stored.outcome;
          return { display: stored.permission };
        },
        async createChannel() { return {}; },
        async schedule(args) {
          if (settings.scheduleFails) throw new Error('Simulated Android alarm scheduling failure');
          const notifications = args.notifications || [];
          stored.schedules.push(notifications);
          return { notifications };
        },
        async cancel(args) {
          stored.cancellations.push(args.notifications || []);
          return {};
        }
      };
      window.MedStockSettings = {
        async shouldShowNotificationPermissionRationale() { return { shouldShowRationale: stored.rationale }; },
        async openNotificationSettings() { stored.settingsOpenCount += 1; return {}; }
      };
      window.MedStockApp = {
        addListener(name, callback) {
          stored.appListeners[name] = callback;
          return { remove() {} };
        },
        async exitApp() {}
      };
    }, config);
    await page.route('http://medstock-notification-test.invalid/**', route =>
      route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: shell })
    );
    await page.goto('http://medstock-notification-test.invalid/index.html', { waitUntil: 'domcontentloaded' });
    await page.locator('#main h1').waitFor({ state: 'visible', timeout: 8000 });
    return page;
  })();
}

async function waitForState(page, predicate, message) {
  await page.waitForFunction(predicate, null, { timeout: 6000 }).catch(async error => {
    const details = await page.evaluate(() => ({
      state: (() => { try { return JSON.parse(localStorage.getItem('medstock-alert-v1') || '{}').settings; } catch { return null; } })(),
      banner: document.querySelector('#notificationPermissionBanner')?.className,
      test: window.__notificationTest,
      tourCards: document.querySelectorAll('.dashboard-tour-card').length,
      toast: document.querySelector('#toast')?.textContent
    }));
    throw new Error(message + ': ' + JSON.stringify(details) + '\n' + error.message);
  });
}

async function testAndroid13FirstOpenAllowed(browser) {
  const page = await makePage(browser, { permission: 'prompt', outcome: 'granted', seedExpiryBatch: true });
  try {
    await waitForState(page, () =>
      document.querySelector('#notificationPermissionBanner')?.classList.contains('show') &&
      !!document.querySelector('#notificationPermissionBanner [data-action="request-notifications"]') &&
      !!document.querySelector('#notificationPermissionBanner [data-action="decline-notifications"]'),
      'First app open should show Allow and Don’t allow choices without asking Android yet');
    const before = await page.evaluate(() => ({
      requests: window.__notificationTest.requestCount,
      scheduled: window.__notificationTest.schedules.flat().length
    }));
    assert.equal(before.requests, 0, 'Startup must not open the Android notification permission dialog.');
    assert.equal(before.scheduled, 0, 'No notification may be scheduled before the user chooses Allow.');
    await page.locator('#notificationPermissionBanner [data-action="request-notifications"]').click();
    await waitForState(page, () => JSON.parse(localStorage.getItem('medstock-alert-v1') || '{}').settings?.deviceNotificationsEnabled === true, 'Allow should enable reminders after Android permission is granted');
    const result = await page.evaluate(() => ({
      requests: window.__notificationTest.requestCount,
      banner: document.querySelector('#notificationPermissionBanner').classList.contains('show'),
      toast: document.querySelector('#toast')?.textContent || '',
      promptKey: localStorage.getItem('medstock-alert-notification-onboarding-v1'),
      scheduled: window.__notificationTest.schedules.flat()
    }));
    assert.equal(result.requests, 1, 'Allow should request the Android permission exactly once.');
    assert.equal(result.banner, false, 'Allowed permission must hide the choice banner.');
    assert.equal(result.toast, 'Expiry reminders are on.', 'Allow must show exactly the short confirmation.');
    assert.equal(result.promptKey, 'enabled');
    assert.ok(result.scheduled.length > 0, 'Future-due batches should create expiry reminders after Allow.');
    assert.ok(result.scheduled.every(item => item.extra?.source === 'medstock-alert'), 'Only MedStock expiry reminders may be scheduled.');
    assert.ok(result.scheduled.every(item => item.isExactNotification === false), 'Every reminder must use inexact timing without an exact-alarm Settings flow.');
    assert.ok(result.scheduled.every(item => !Object.prototype.hasOwnProperty.call(item.schedule || {}, 'isExactNotification')));
    console.log('PASS  Startup waits for explicit Allow; Allow requests Android permission and schedules expiry reminders silently.');
  } finally { await page.close(); }
}


async function testAndroid13FirstOpenDenied(browser) {
  const page = await makePage(browser, { permission: 'prompt', outcome: 'granted', seedExpiryBatch: true });
  try {
    await waitForState(page, () => document.querySelector('#notificationPermissionBanner')?.classList.contains('show'), 'First app open should show the two reminder choices.');
    await page.locator('#notificationPermissionBanner [data-action="decline-notifications"]').click();
    await waitForState(page, () => !document.querySelector('#notificationPermissionBanner')?.classList.contains('show'), 'Don’t allow should dismiss the choice banner.');
    const denied = await page.evaluate(() => ({
      requests: window.__notificationTest.requestCount,
      enabled: JSON.parse(localStorage.getItem('medstock-alert-v1') || '{}').settings.deviceNotificationsEnabled,
      optOut: localStorage.getItem('medstock-alert-notifications-optout-v1'),
      scheduled: window.__notificationTest.schedules.flat(),
      toast: document.querySelector('#toast')?.textContent || ''
    }));
    assert.equal(denied.requests, 0, 'Don’t allow must not open the Android permission prompt.');
    assert.equal(denied.enabled, false);
    assert.equal(denied.scheduled.length, 0, 'Don’t allow must send no notifications.');
    assert.equal(denied.toast, 'Reminders are off. You can turn them on in Settings.');
    assert.equal(denied.optOut, '1', 'Don’t allow must persist across app restarts.');

    await page.locator('.nav-btn[data-page="settings"]').click();
    assert.equal(await page.locator('#settingsAllowReminders').textContent(), 'Allow');
    assert.equal(await page.locator('#settingsDeclineReminders').textContent(), "Don't allow");
    await page.locator('#settingsAllowReminders').click();
    await waitForState(page, () => JSON.parse(localStorage.getItem('medstock-alert-v1') || '{}').settings?.deviceNotificationsEnabled === true, 'The user must be able to switch reminders back on from Settings.');
    const enabled = await page.evaluate(() => ({
      requests: window.__notificationTest.requestCount,
      scheduled: window.__notificationTest.schedules.flat(),
      toast: document.querySelector('#toast')?.textContent || ''
    }));
    assert.equal(enabled.requests, 1, 'The Settings Allow action should request Android permission only after the user selects it.');
    assert.ok(enabled.scheduled.length > 0, 'Settings Allow should schedule future reminders.');
    assert.equal(enabled.toast, 'Expiry reminders are on.');
    console.log('PASS  Don’t allow sends no notification; the preference is saved and can later be changed in Settings.');
  } finally { await page.close(); }
}


async function testAndroid12AlreadyGrantedNoPrompt(browser) {
  const page = await makePage(browser, { permission: 'granted', outcome: 'granted' });
  try {
    await waitForState(page, () => JSON.parse(localStorage.getItem('medstock-alert-v1') || '{}').settings?.deviceNotificationsEnabled === true, 'Already-granted permission should auto-enable on startup even when no batch needs a reminder');
    const result = await page.evaluate(() => ({
      requests: window.__notificationTest.requestCount,
      banner: document.querySelector('#notificationPermissionBanner')?.classList.contains('show') || false
    }));
    assert.equal(result.requests, 0, 'Android 12 and earlier already-granted status must not trigger a request.');
    assert.equal(result.banner, false);
    console.log('PASS  Simulated Android 12 already-granted status is checked without requesting a prompt.');
  } finally { await page.close(); }
}

async function testAndroid12SystemNotificationsDisabled(browser) {
  const page = await makePage(browser, { permission: 'granted', appNotificationsEnabled: false, seedExpiryBatch: true });
  try {
    await waitForState(page, () => document.querySelector('#notificationPermissionBanner')?.classList.contains('show'), 'Android 12 system-disabled notifications should show the banner');
    const first = await page.evaluate(() => ({
      requests: window.__notificationTest.requestCount,
      enabled: JSON.parse(localStorage.getItem('medstock-alert-v1') || '{}').settings.deviceNotificationsEnabled
    }));
    assert.equal(first.requests, 0, 'Android 12 must not show a runtime permission prompt.');
    assert.equal(first.enabled, false, 'System-disabled notifications must not be treated as allowed.');
    await page.locator('#notificationPermissionBanner [data-action="request-notifications"]').click();
    await waitForState(page, () => window.__notificationTest.settingsOpenCount === 1, 'Android 12 Enable reminders should open app notification settings');
    await page.evaluate(() => {
      window.__notificationTest.appNotificationsEnabled = true;
      window.__notificationTest.appListeners.appStateChange({ isActive: true });
    });
    await waitForState(page, () => JSON.parse(localStorage.getItem('medstock-alert-v1') || '{}').settings?.deviceNotificationsEnabled === true && !document.querySelector('#notificationPermissionBanner')?.classList.contains('show'), 'Returning after enabling Android notifications should enable reminders and hide the banner');
    const queued = await page.evaluate(() => window.__notificationTest.schedules.flat());
    assert.ok(queued.length > 0, 'A future-due test batch should be rescheduled after Android Settings returns.');
    assert.ok(queued.every(item => item.extra?.source === 'medstock-alert'));
    console.log('PASS  Simulated Android 12 app notification setting is checked and links to Settings when disabled.');
  } finally { await page.close(); }
}

async function testSecondDenialSettingsFallback(browser) {
  const page = await makePage(browser, { permission: 'prompt', outcome: 'denied', rationale: false, seedExpiryBatch: true });
  try {
    await waitForState(page, () => document.querySelector('#notificationPermissionBanner')?.classList.contains('show'), 'Initial app choice should be shown.');
    await page.locator('#notificationPermissionBanner [data-action="request-notifications"]').click();
    await waitForState(page, () => window.__notificationTest.requestCount === 1 && localStorage.getItem('medstock-alert-notification-onboarding-v1') === 'denied', 'An Android permission denial should be saved.');
    await page.locator('.nav-btn[data-page="settings"]').click();
    await page.locator('#settingsAllowReminders').click();
    await waitForState(page, () => window.__notificationTest.settingsOpenCount === 1, 'A permanent Android denial should open system Settings only after the user selects Allow.');
    const result = await page.evaluate(() => ({
      requests: window.__notificationTest.requestCount,
      settings: window.__notificationTest.settingsOpenCount
    }));
    assert.equal(result.requests, 1, 'The app must not repeatedly show a permanently denied system prompt.');
    assert.equal(result.settings, 1);
    console.log('PASS  Permanent denial routes to Android app settings only after an explicit Allow action.');
  } finally { await page.close(); }
}


async function testReturnFromAndroidSettings(browser) {
  const page = await makePage(browser, { permission: 'prompt', outcome: 'denied', rationale: false, seedExpiryBatch: true });
  try {
    await waitForState(page, () => document.querySelector('#notificationPermissionBanner')?.classList.contains('show'), 'Initial reminder choice should be shown.');
    await page.locator('#notificationPermissionBanner [data-action="request-notifications"]').click();
    await waitForState(page, () => window.__notificationTest.requestCount === 1, 'Allow should request Android permission.');
    await page.locator('.nav-btn[data-page="settings"]').click();
    await page.locator('#settingsAllowReminders').click();
    await waitForState(page, () => window.__notificationTest.settingsOpenCount === 1, 'Explicit Allow should open Android settings after a permanent denial.');
    await page.evaluate(() => {
      window.__notificationTest.permission = 'granted';
      window.__notificationTest.appListeners.appStateChange({ isActive: true });
    });
    await waitForState(page, () => JSON.parse(localStorage.getItem('medstock-alert-v1') || '{}').settings?.deviceNotificationsEnabled === true, 'Returning from Android Settings with permission granted should enable reminders.');
    const result = await page.evaluate(() => ({
      scheduled: window.__notificationTest.schedules.flat(),
      enabled: JSON.parse(localStorage.getItem('medstock-alert-v1') || '{}').settings.deviceNotificationsEnabled,
      toast: document.querySelector('#toast')?.textContent || ''
    }));
    assert.ok(result.scheduled.length > 0);
    assert.ok(result.scheduled.every(item => item.extra?.source === 'medstock-alert'));
    assert.equal(result.enabled, true);
    assert.equal(result.toast, 'Expiry reminders are on.');
    console.log('PASS  Returning from Android Settings after explicit Allow silently schedules future reminders.');
  } finally { await page.close(); }
}


async function testNoNotificationControlsInAppSettings(browser) {
  const page = await makePage(browser, { permission: 'granted', outcome: 'granted', seedExpiryBatch: true });
  try {
    await page.locator('.nav-btn[data-page="settings"]').click();
    assert.equal(await page.locator('#settingsAllowReminders').textContent(), 'Allow');
    assert.equal(await page.locator('#settingsDeclineReminders').textContent(), "Don't allow");
    await page.locator('#settingsDeclineReminders').click();
    await waitForState(page, () => JSON.parse(localStorage.getItem('medstock-alert-v1') || '{}').settings?.deviceNotificationsEnabled === false, 'Settings Don’t allow should switch reminders off.');
    const off = await page.evaluate(() => ({
      scheduledBefore: window.__notificationTest.schedules.length,
      cancellations: window.__notificationTest.cancellations.length,
      toast: document.querySelector('#toast')?.textContent || ''
    }));
    assert.ok(off.cancellations > 0, 'Turning reminders off from Settings must cancel pending reminders.');
    assert.equal(off.toast, 'Reminders are off. You can turn them on in Settings.');
    await page.locator('#settingsAllowReminders').click();
    await waitForState(page, () => JSON.parse(localStorage.getItem('medstock-alert-v1') || '{}').settings?.deviceNotificationsEnabled === true, 'Settings Allow should turn reminders on again.');
    assert.equal(await page.locator('#settingsAllowReminders').count(), 1);
    console.log('PASS  Settings provides working Allow and Don’t allow controls that can be changed repeatedly.');
  } finally { await page.close(); }
}


async function testScheduleFailureKeepsRemindersOff(browser) {
  const page = await makePage(browser, { permission: 'prompt', outcome: 'granted', scheduleFails: true, seedExpiryBatch: true });
  try {
    await waitForState(page, () => document.querySelector('#notificationPermissionBanner')?.classList.contains('show'), 'First-run reminder choices should appear.');
    await page.locator('#notificationPermissionBanner [data-action="request-notifications"]').click();
    await waitForState(page, () =>
      JSON.parse(localStorage.getItem('medstock-alert-v1') || '{}').settings?.deviceNotificationsEnabled === false &&
      document.querySelector('#notificationPermissionBanner')?.classList.contains('show'),
      'A failed native schedule must keep reminders off and leave the Allow retry visible');
    const result = await page.evaluate(() => ({
      enabled: JSON.parse(localStorage.getItem('medstock-alert-v1') || '{}').settings.deviceNotificationsEnabled,
      banner: document.querySelector('#notificationPermissionBanner')?.classList.contains('show'),
      toast: document.querySelector('#toast')?.textContent || '',
      schedules: window.__notificationTest.schedules.length,
      cancellations: window.__notificationTest.cancellations.length
    }));
    assert.equal(result.enabled, false, 'The app must not claim reminders are enabled if scheduling fails.');
    assert.equal(result.banner, true, 'A failed schedule must leave an Allow retry visible.');
    assert.doesNotMatch(result.toast, /^Expiry reminders are on\.$/, 'A failed schedule must not show the success toast.');
    assert.ok(result.cancellations > 0, 'Failed scheduling must clean up any stale scheduled reminders.');
    console.log('PASS  Simulated Android scheduling failure keeps reminders off and shows a retry choice.');
  } finally { await page.close(); }
}


async function run() {
  permissionSourceAssertions();
  const browser = await chromium.launch({ headless: true });
  try {
    await testAndroid13FirstOpenAllowed(browser);
    await testAndroid13FirstOpenDenied(browser);
    await testAndroid12AlreadyGrantedNoPrompt(browser);
    await testAndroid12SystemNotificationsDisabled(browser);
    await testSecondDenialSettingsFallback(browser);
    await testReturnFromAndroidSettings(browser);
    await testNoNotificationControlsInAppSettings(browser);
    await testScheduleFailureKeepsRemindersOff(browser);
  } finally { await browser.close(); }
  console.log('All notification-permission regression checks passed. Physical Android prompt, settings, reboot and closed-app delivery still require a real device.');
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
