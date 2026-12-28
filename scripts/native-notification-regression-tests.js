'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function extract(startMarker, endMarker) {
  const start = html.indexOf(startMarker);
  const end = html.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, 'Missing notification source block: ' + startMarker);
  return html.slice(start, end).trim();
}

const buildSource = extract('function buildNativeExpiryNotificationGroups(', 'function formatNativeExpiryDate(');
const formatSource = extract('function formatNativeExpiryDate(', 'function nativeExpiryNotificationContent(');
const contentSource = extract('function nativeExpiryNotificationContent(', 'let nativeNotificationActionListener');
const helpers = new Function(buildSource + '\n' + formatSource + '\n' + contentSource +
  '\nreturn {buildNativeExpiryNotificationGroups,nativeExpiryNotificationContent,formatNativeExpiryDate};')();

const date = (year, month, day, hour = 8, minute = 0) => new Date(year, month - 1, day, hour, minute, 0, 0);
const prefs = batch => ({ '90d': false, '45d': false, '30d': false, '7d': true, '1d': true, ...(batch.reminderSettings || {}) });
const productName = batch => batch.productName || '';
const batch = (id, expiryDate, extra = {}) => ({
  id, productId: id, productName: 'Paracetamol 500 mg', batchNumber: 'ABC',
  expiryDate, currentQty: 12, status: 'active', ...extra
});
const groups = (batches, now) => helpers.buildNativeExpiryNotificationGroups(batches, now, prefs, productName);

function testSingleBatchAndExactDueDateMessages() {
  const values = groups([batch('p1', '2027-01-08')], date(2027, 1, 1, 8, 30));
  const sevenDay = values.find(item => item.date === '2027-01-01');
  assert.ok(sevenDay, 'Seven-day reminder must be scheduled on its own due date.');
  assert.equal(sevenDay.at.getHours(), 9);
  assert.equal(sevenDay.at.getMinutes(), 0);
  const reminder = helpers.nativeExpiryNotificationContent(sevenDay);
  assert.equal(reminder.title, 'Medicine expiring soon');
  assert.equal(reminder.body, 'Paracetamol 500 mg, batch ABC, expires in 7 days (08 Jan 2027).');

  const expiryDay = values.find(item => item.date === '2027-01-08');
  assert.ok(expiryDay, 'Expiry-day notice must be planned for the expiry date.');
  const expired = helpers.nativeExpiryNotificationContent(expiryDay);
  assert.equal(expired.title, 'Medicine expired');
  assert.equal(expired.body, 'Paracetamol 500 mg, batch ABC, has expired on 08 Jan 2027. Remove it from use.');
  console.log('PASS  Single-batch titles, real batch/date text and due-date scheduling');
}

function testSeveralBatchesAreGroupedIntoOneShortMessage() {
  const records = [
    batch('p1', '2027-01-08', { productName: 'Paracetamol 500 mg', batchNumber: 'ABC' }),
    batch('p2', '2027-01-08', { productName: 'Amoxicillin 500 mg', batchNumber: 'DEF' }),
    batch('p3', '2027-01-08', { productName: 'Cetirizine 10 mg', batchNumber: 'GHI' })
  ];
  const values = groups(records, date(2027, 1, 1, 8, 30));
  const sameDay = values.filter(item => item.date === '2027-01-01');
  assert.equal(sameDay.length, 1, 'All batches due on the same date must be grouped into one notification.');
  assert.equal(sameDay[0].items.length, 3);
  const message = helpers.nativeExpiryNotificationContent(sameDay[0]);
  assert.equal(message.body, '3 batches need attention. Tap to view.');
  console.log('PASS  Multiple batches produce one concise notification');
}

function testNoCatchUpForOldOrPastDueReminders() {
  const alreadyPassedReminder = batch('p1', '2027-01-06');
  const missed = groups([alreadyPassedReminder], date(2027, 1, 1, 10, 0));
  assert.ok(!missed.some(item => item.date === '2026-12-30'),
    'A seven-day reminder whose due date has passed must not be sent late.');
  assert.ok(!missed.some(item => item.date === '2027-01-01'),
    'Past-due reminder stages must not be turned into immediate alerts.');
  const oldExpiry = groups([batch('old', '2026-12-31')], date(2027, 1, 1, 8, 0));
  assert.equal(oldExpiry.length, 0, 'An already-expired batch must remain an in-app alert, not a new push notification.');
  const passedExpiryTime = groups([batch('same-day', '2027-01-01')], date(2027, 1, 1, 10, 0));
  assert.equal(passedExpiryTime.length, 0, 'An expiry notice cannot be sent late after its scheduled time.');
  console.log('PASS  No missed, old or delayed notifications after permission is granted');
}

function testArchivedEmptyDeletedAndOrphanedBatchesAreExcluded() {
  const records = [
    batch('inactive', '2027-01-08', { status: 'inactive' }),
    batch('archived', '2027-01-08', { status: 'archived' }),
    batch('deleted-status', '2027-01-08', { status: 'deleted' }),
    batch('deleted-at', '2027-01-08', { deletedAt: '2026-12-01T00:00:00Z' }),
    batch('deleted-flag', '2027-01-08', { deleted: true }),
    batch('empty', '2027-01-08', { currentQty: 0 }),
    batch('no-name', '2027-01-08', { productName: '' })
  ];
  assert.equal(groups(records, date(2027, 1, 1, 8, 30)).length, 0);
  console.log('PASS  Archived, empty, deleted and orphaned product batches are excluded');
}

function testPermissionMessagesTapRoutingAndNoSetupNotices() {
  const enable = extract('async function enableNativeReminders(options={}){', 'async function syncNativeNotificationPermission');
  const start = extract('async function startNotificationPermissionFlow(){', 'async function showNotificationOnboarding');
  const sync = extract('async function syncNativeNotificationPermission(options={}){', 'async function startNotificationPermissionFlow');
  const request = extract('async function requestNotifications(){', 'function reviewAlert');
  const savePrefs = extract('function saveReminderSettings(){', 'function restoreBatch');
  const tap = extract('async function setupNativeNotificationActionHandler(){', 'async function scheduleNativeExpiryNotificationsRun');
  const scheduler = extract('async function scheduleNativeExpiryNotificationsRun(){', 'const NOTIFICATION_ENABLED_NOTICE_KEY');
  assert.ok(enable.includes("toast('Expiry reminders are on.')") &&
    enable.includes("if(options.announce&&!wasEnabled)"),
    'Allow must show one short confirmation, once, after reminders are enabled.');
  assert.ok(start.includes("toast('Reminders are off. You can turn them on in Settings.')"),
    'Deny must show the requested short message.');
  assert.equal((start.match(/plugin\.requestPermissions\(\)/g) || []).length, 1,
    'Startup can request the Android permission only once.');
  assert.ok(!start.includes('openNotificationSettings'),
    'Startup must never open a second Settings or permission screen automatically.');
  assert.ok(!sync.includes('openNotificationSettings'),
    'Permission synchronization must not open Android Settings automatically.');
  assert.ok(request.includes('openNotificationSettings'),
    'The Settings action can still let the user open Android notification settings explicitly.');
  assert.ok(!savePrefs.includes('requestNotifications'),
    'Saving reminder preferences must not open a permission screen.');
  assert.ok(tap.includes("addListener('localNotificationActionPerformed'") && tap.includes("nav('alerts')"),
    'Tapping an app expiry notification must open Expiry alerts.');
  assert.ok(scheduler.includes('nativeExpiryNotificationContent(group)') &&
    scheduler.includes("route:'alerts'") && scheduler.includes('plugin.schedule({notifications})'),
    'Native notifications must carry the Expiry alerts route.');
  assert.ok(!scheduler.includes('missedCount') && !scheduler.includes('catchup') &&
    !scheduler.includes('daily-review') && !scheduler.includes('Daily stock summary'),
    'Native scheduling must not send catch-up or daily-summary notifications.');
  assert.ok(!html.includes('No test alert will be sent') &&
    !html.includes('NOTIFICATION_TEST_ID') &&
    !html.includes('NOTIFICATION_TEST_KEY'),
    'Test/setup notification language and notification scheduling IDs must be absent.');
  const refresh = extract('async function refreshNotificationPermissionStatus(){', 'async function requestNotifications');
  assert.ok(html.includes('id="notificationTimingStatus"') &&
    refresh.includes('checkExactNotificationSetting') &&
    refresh.includes("exact?.value===false") &&
    refresh.includes("Android may deliver reminders later than 9:00 AM."),
    'When exact timing is unavailable, a simple explanation must appear in Settings only.');
  assert.ok(!start.includes('changeExactNotificationSetting') &&
    !start.includes('openNotificationSettings'),
    'The app must not automatically open a second permission or exact-alarm screen.');
  assert.ok(sync.includes("state.settings.browserNotifications=false") &&
    sync.includes('cancelScheduledNativeReminders()') &&
    sync.includes('updateNotificationPermissionBanner(true)'),
    'A denied permission must switch off reminders, cancel old alerts and leave the Settings recovery action visible.');
  assert.ok(request.includes('await enableNativeReminders({announce:true,userInitiated:true,reschedule:true})') &&
    !request.includes("if(!enabled)toast('Reminders could not be turned on.") &&
    !request.includes("if(!enabled&&!state.settings.deviceNotificationsEnabled)toast"),
    'A scheduling failure must not trigger a duplicate confirmation toast.');
  assert.ok(start.includes("localStorage.setItem(NOTIFICATION_PROMPT_KEY,'denied')") &&
    start.includes("toast('Reminders are off. You can turn them on in Settings.')"),
    'Don’t allow must save the decision and show one short explanation.');
  assert.ok(scheduler.includes('cancelManagedNativePendingNotifications(plugin,previous,true)'),
    'A refresh must inspect and cancel old MedStock pending notifications before scheduling new reminders.');
  console.log('PASS  Allow/deny messages, retry path, no duplicate toast, old-reminder cleanup and notification tap routing');
}

async function testPreviousPendingMedStockNotificationsArePurgedBeforeScheduling() {
  const cleanupSource=extract('async function getManagedNativePendingNotificationIds(', 'async function scheduleNativeExpiryNotificationsRun');
  const cleanup=new Function('LEGACY_SETUP_NOTIFICATION_ID',cleanupSource+
    '\\nreturn {getManagedNativePendingNotificationIds,cancelManagedNativePendingNotifications};'
  )(2147482999);
  const pending=[
    {id:501,title:'Old expiry reminder',extra:{source:'medstock-alert'}},
    {id:2147482999,title:'Legacy setup alert',extra:{source:'legacy-setup'}},
    {id:777,title:'Another app notification',extra:{source:'other-app'}}
  ];
  const cancelled=[];
  const plugin={
    async getPending(){return {notifications:pending.map(item=>({...item,extra:{...item.extra}}))}},
    async cancel(args){
      for(const item of args.notifications)cancelled.push(Number(item.id));
      const ids=new Set(args.notifications.map(item=>Number(item.id)));
      for(let i=pending.length-1;i>=0;i--)if(ids.has(Number(pending[i].id)))pending.splice(i,1);
    }
  };
  const ids=await cleanup.getManagedNativePendingNotificationIds(plugin,[500]);
  assert.ok(ids.includes(500),'Previously stored notification IDs must be cancelled.');
  assert.ok(ids.includes(501),'Unrecorded MedStock notifications must be found in Android pending queue.');
  assert.ok(ids.includes(2147482999),'The known legacy setup alert must be removed.');
  assert.ok(!ids.includes(777),'Notifications owned by other app features must be preserved.');
  await cleanup.cancelManagedNativePendingNotifications(plugin,[500],true);
  assert.deepEqual([...cancelled].sort((a,b)=>a-b),[500,501,2147482999]);
  assert.deepEqual(pending.map(item=>item.id),[777]);

  const blockedPlugin={
    async getPending(){return {notifications:[{id:601,extra:{source:'medstock-alert'}}]}},
    async cancel(){return {}}
  };
  await assert.rejects(
    cleanup.cancelManagedNativePendingNotifications(blockedPlugin,[],true),
    /Older MedStock reminders are still pending/
  );
  const scheduler=extract('async function scheduleNativeExpiryNotificationsRun(){','const NOTIFICATION_ENABLED_NOTICE_KEY');
  assert.ok(
    scheduler.indexOf('await cancelManagedNativePendingNotifications(plugin,previous,true)') >= 0 &&
    scheduler.indexOf('await cancelManagedNativePendingNotifications(plugin,previous,true)') < scheduler.indexOf('plugin.schedule({notifications})'),
    'New reminders must not be scheduled until pending old reminders have been cancelled and verified.'
  );
  console.log('PASS  Old pending MedStock alerts are cancelled, unrelated notifications preserved, and failed cleanup blocks rescheduling');
}

testSingleBatchAndExactDueDateMessages();
testSeveralBatchesAreGroupedIntoOneShortMessage();
testNoCatchUpForOldOrPastDueReminders();
testArchivedEmptyDeletedAndOrphanedBatchesAreExcluded();
testPermissionMessagesTapRoutingAndNoSetupNotices();
testPreviousPendingMedStockNotificationsArePurgedBeforeScheduling().catch(error=>{console.error(error);process.exitCode=1});
