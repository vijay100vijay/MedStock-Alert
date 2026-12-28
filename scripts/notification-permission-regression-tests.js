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
  assert.ok(html.includes("await plugin.requestPermissions()"), 'First open must request permission through Capacitor, not an HTML imitation.');
  assert.ok(html.includes("if(current?.display==='granted')"), 'Already-granted Android permission must be checked instead of prompting.');
  assert.ok(html.includes("window.MedStockSettings?.shouldShowNotificationPermissionRationale?.()"), 'Android rationale bridge remains available for native state checks.');
  assert.ok(html.includes("window.MedStockSettings?.openNotificationSettings"), 'A permanent denial must open the real Android app notification settings.');
  assert.ok(html.includes("typeof plugin.areEnabled==='function'"), 'Android 12 and earlier must check whether app notifications are enabled in phone Settings.');
  assert.ok(html.includes('isExactNotification:false,schedule:{at:group.at,allowWhileIdle:true}'), 'Expiry reminders must explicitly use inexact alarms at the top-level notification property.');
  assert.ok(html.includes('buildNativeExpiryNotificationGroups(') && html.includes('schedule:{at:group.at,allowWhileIdle:true}'), 'Only future, grouped batch-expiry reminders should be scheduled; no daily stock reminder is required.');
  assert.ok(!html.includes('schedule:{at:group.at,isExactNotification:'), 'Exact-alarm options must not be incorrectly nested inside the schedule object.');
  assert.ok(html.includes('permission?.systemDisabled') && html.includes("if(permission?.systemDisabled){") && html.includes('openNotificationSettings'), 'A system-disabled notification setting must open Android Settings explicitly, not request runtime permission.');
  assert.ok(html.includes("window.MedStockApp?.addListener?.('appStateChange'"), 'Returning from Android Settings must refresh permission state.');
  assert.ok(html.includes("if(firstRunTourOfferPending)return '';"), 'The App Tour invitation must remain hidden while permission is unresolved.');
  assert.ok(html.includes("finally{\n      releaseFirstRunTourOffer();"), 'The App Tour invitation must be released after permission handling completes.');
  assert.ok(html.includes("toast('Expiry reminders are on.')") && html.includes("if(options.announce&&!wasEnabled)"), 'Successful enablement must show one short confirmation per off-to-on transition.');
  assert.ok(html.includes("localStorage.setItem(NOTIFICATION_OPTOUT_KEY,'1')"), 'Turning reminders off must persist an opt-out state.');
  assert.ok(html.includes("await cancelScheduledNativeReminders()"), 'Turning reminders off or losing permission must cancel scheduled reminders.');
  assert.ok(html.includes("updateNotificationPermissionBanner(true)"), 'Denied or system-disabled permission must leave the Settings recovery banner visible.');
  assert.ok(html.includes("async function getManagedNativePendingNotificationIds(") && html.includes("notification?.extra?.source==='medstock-alert'"), 'The app must inspect Android pending notifications to discover old reminders from earlier builds.');
  assert.ok(html.includes("cancelManagedNativePendingNotifications(plugin,previous,true)"), 'Old MedStock reminders must be cancelled and verified before refreshed reminders are scheduled.');
  assert.ok(html.includes("if(permission?.systemDisabled){") && html.includes("await window.MedStockSettings.openNotificationSettings()"), 'System-disabled notification access must use the registered Android settings bridge.');
  assert.ok(!html.includes('id="deviceRemindersSwitch"') && !html.includes('id="deviceRemindersSettings"'), 'App Settings must not expose notification or reminder controls.');
  assert.ok(html.includes('if(!previousPrompt){') && html.includes("localStorage.setItem(NOTIFICATION_PROMPT_KEY,'denied')"), 'Android permission popup must be requested only on first app launch.');
  assert.ok(!html.includes('Protect your expiry checks.'), 'The duplicate Dashboard warning must be removed.');
  assert.ok(!html.includes('Enable device reminders</button>'), 'The old Dashboard action must be removed.');
  assert.ok(!html.includes('♢ Enable device alerts'), 'The duplicate Expiry Alerts header action must be removed.');
  const requestBlock = html.slice(html.indexOf('async function requestNotifications(){'), html.indexOf('function reviewAlert(id){'));
  assert.ok(!requestBlock.includes('openModal('), 'No fake permission dialog may be displayed by the app.');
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
    await waitForState(page, () => {
      const state = JSON.parse(localStorage.getItem('medstock-alert-v1') || '{}').settings;
      return state?.deviceNotificationsEnabled === true;
    }, 'Android 13 Allow should immediately enable reminders without requiring a notification when there are no future-due batches');
    const result = await page.evaluate(() => ({
      requests: window.__notificationTest.requestCount,
      banner: document.querySelector('#notificationPermissionBanner').classList.contains('show'),
      tour: document.querySelector('.first-run-tour-offer')?.textContent || '',
      toast: document.querySelector('#toast')?.textContent || '',
      promptKey: localStorage.getItem('medstock-alert-notification-onboarding-v1'),
      scheduled: window.__notificationTest.schedules.flat()
    }));
    assert.equal(result.requests, 1, 'First install should request the Android permission exactly once.');
    assert.equal(result.banner, false, 'Allowed permission must hide the banner.');
    assert.match(result.tour, /Start tour[\s\S]*Skip/, 'App Tour offer must appear only after permission resolves.');
    assert.equal(result.toast, 'Expiry reminders are on.', 'Allowed permission must show one short confirmation.');
    assert.equal(result.promptKey, 'enabled');
    assert.ok(result.scheduled.length > 0, 'A future-due test batch must create at least one expiry reminder.');
    assert.ok(result.scheduled.every(item => item.extra?.source === 'medstock-alert'), 'Only MedStock batch-expiry reminders may be scheduled; no test or daily-summary alert is allowed.');
    assert.ok(result.scheduled.every(item => item.isExactNotification === false), 'Every scheduled notification must explicitly avoid the exact-alarm Settings flow.');
    assert.ok(result.scheduled.every(item => !Object.prototype.hasOwnProperty.call(item.schedule || {}, 'isExactNotification')), 'Exact-alarm options must be top-level, not nested under schedule.');
    console.log('PASS  Simulated Android 13 first-open Allow auto-enables reminders and schedules notifications without an exact-alarm prompt.');
  } finally { await page.close(); }
}

async function testAndroid13FirstOpenDenied(browser) {
  const page = await makePage(browser, { permission: 'prompt', outcome: 'denied' });
  try {
    await waitForState(page, () => document.querySelector('#notificationPermissionBanner')?.classList.contains('show') && !!document.querySelector('.first-run-tour-offer'), 'Denied permission should show the Settings recovery banner and only then the App Tour offer');
    const result = await page.evaluate(() => ({
      requests: window.__notificationTest.requestCount,
      enabled: JSON.parse(localStorage.getItem('medstock-alert-v1') || '{}').settings.deviceNotificationsEnabled,
      bannerText: document.querySelector('#notificationPermissionBanner')?.textContent || '',
      modalOpen: document.querySelector('#modalBackdrop')?.classList.contains('open') || false
    }));
    assert.equal(result.requests, 1);
    assert.equal(result.enabled, false);
    assert.match(result.bannerText, /Manage notification settings/);
    const toast = await page.locator('#toast').textContent();
    assert.equal(toast, 'Reminders are off. You can turn them on in Settings.', 'Don’t allow must show one short confirmation.');
    assert.equal(result.modalOpen, false, 'The app must not imitate the Android system dialog.');
    console.log("PASS  Simulated Android 13 first-open Don’t allow leaves the app usable and displays the banner.");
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
  const page = await makePage(browser, { permission: 'prompt', outcome: 'denied', rationale: true });
  try {
    await waitForState(page, () => document.querySelector('#notificationPermissionBanner')?.classList.contains('show'), 'Initial denial should display banner');
    await page.locator('#notificationPermissionBanner [data-action="request-notifications"]').click();
    await waitForState(page, () => window.__notificationTest.settingsOpenCount === 1, 'After the one-time first-launch denial, later taps must open Android Settings rather than repeat the permission popup');
    const result = await page.evaluate(() => ({
      requests: window.__notificationTest.requestCount,
      settings: window.__notificationTest.settingsOpenCount
    }));
    assert.equal(result.requests, 1, 'Android runtime permission popup must be requested only once.');
    assert.equal(result.settings, 1);
    console.log('PASS  First-launch denial is not prompted again; the banner opens Android app notification Settings.');
  } finally { await page.close(); }
}

async function testReturnFromAndroidSettings(browser) {
  const page = await makePage(browser, { permission: 'prompt', outcome: 'denied', seedExpiryBatch: true });
  try {
    await waitForState(page, () => document.querySelector('#notificationPermissionBanner')?.classList.contains('show'), 'Initial denial should display banner');
    await page.evaluate(() => {
      window.__notificationTest.permission = 'granted';
      window.__notificationTest.appListeners.appStateChange({ isActive: true });
    });
    await waitForState(page, () => JSON.parse(localStorage.getItem('medstock-alert-v1') || '{}').settings?.deviceNotificationsEnabled === true && !document.querySelector('#notificationPermissionBanner')?.classList.contains('show'), 'Returning from settings with permission granted should enable reminders and hide banner');
    const result = await page.evaluate(() => ({
      scheduled: window.__notificationTest.schedules.flat(),
      enabled: JSON.parse(localStorage.getItem('medstock-alert-v1') || '{}').settings.deviceNotificationsEnabled
    }));
    assert.ok(result.scheduled.every(item => item.extra?.source === 'medstock-alert'));
    assert.equal(result.enabled, true);
    console.log('PASS  Simulated return from Android Settings auto-enables reminders and hides the banner.');
  } finally { await page.close(); }
}

async function testNoNotificationControlsInAppSettings(browser) {
  const page = await makePage(browser, { permission: 'granted', outcome: 'granted' });
  try {
    await page.locator('.nav-btn[data-page="settings"]').click();
    assert.equal(await page.locator('#deviceRemindersSwitch').count(), 0, 'App Settings must not show a notification switch.');
    assert.equal(await page.locator('#deviceRemindersSettings').count(), 0, 'App Settings must not show a notification settings card.');
    console.log('PASS  Notification permission is not configurable from the app Settings screen.');
  } finally { await page.close(); }
}


async function testScheduleFailureKeepsRemindersOff(browser) {
  const page = await makePage(browser, { permission: 'prompt', outcome: 'granted', scheduleFails: true, seedExpiryBatch: true });
  try {
    await waitForState(page, () =>
      document.querySelector('#notificationPermissionBanner')?.classList.contains('show') &&
      JSON.parse(localStorage.getItem('medstock-alert-v1') || '{}').settings?.deviceNotificationsEnabled === false,
      'A failed native schedule must keep reminders off and restore the banner');
    const result = await page.evaluate(() => ({
      enabled: JSON.parse(localStorage.getItem('medstock-alert-v1') || '{}').settings.deviceNotificationsEnabled,
      banner: document.querySelector('#notificationPermissionBanner')?.classList.contains('show'),
      toast: document.querySelector('#toast')?.textContent || '',
      schedules: window.__notificationTest.schedules.length,
      cancellations: window.__notificationTest.cancellations.length
    }));
    assert.equal(result.enabled, false, 'The switch must not claim reminders are enabled if scheduling fails.');
    assert.equal(result.banner, true, 'A failed schedule must leave the retry banner visible.');
    assert.doesNotMatch(result.toast, /Expiry reminders are on/, 'A failed schedule must not show the success toast.');
    assert.ok(result.cancellations > 0, 'Failed scheduling must clean up any stale scheduled reminders.');
    console.log('PASS  Simulated Android scheduling failure keeps reminders off and displays the retry banner.');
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
