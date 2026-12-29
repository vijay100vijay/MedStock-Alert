'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const app=fs.readFileSync(path.join(root,'index.html'),'utf8');
function extract(start,end){const a=app.indexOf(start),b=app.indexOf(end,a+start.length);assert.ok(a>=0&&b>a,'Missing '+start);return app.slice(a,b).trim()}

const defaultSettings=app.slice(app.indexOf('const defaultState='),app.indexOf('\n  let state=load()',app.indexOf('const defaultState=')));
assert.ok(defaultSettings.includes("reminderTime:'09:00'"));
assert.ok(defaultSettings.includes('dailyReminderEnabled:false'));
assert.ok(defaultSettings.includes('safetyAlerts:true'));

const helperSource=extract('function reminderClock(){','function buildNativeExpiryNotificationGroups(');
const state={settings:{reminderTime:'14:35',reminderDays:{'90d':false,'45d':false,'30d':false,'7d':true,'1d':false}},batches:[
  {id:'b1',productId:'p1',name:'Fallback drug',batchNumber:'B-1',expiryDate:'2027-01-10',currentQty:8}
],equipment:[
  {id:'e1',name:'Cold-chain refrigerator',calibrationDue:'2027-01-11',maintenanceDue:'2027-01-12',warrantyExpiry:'2027-01-13'}
],certificates:[
  {id:'c1',name:'Wholesale drug licence',category:'Scheme',expiryDate:'2027-01-14'}
]};
const helper=new Function('state','productOf',helperSource+';return {reminderClock,reminderRecords};')(
  state,()=>({name:'Paracetamol 500 mg'})
);
assert.deepEqual(Array.from(helper.reminderClock()),[14,35]);
const records=helper.reminderRecords();
assert.equal(records.filter(x=>x.recordType==='Stock').length,1);
assert.equal(records.filter(x=>x.recordType==='Equipment').length,3,'Calibration, maintenance and warranty dates must enter native reminder generation.');
assert.equal(records.filter(x=>x.recordType==='Certificate').length,1,'Certificate expiry dates must enter native reminder generation.');

const buildSource=extract('function buildNativeExpiryNotificationGroups(','function formatNativeExpiryDate(');
const formatSource=extract('function formatNativeExpiryDate(','function nativeExpiryNotificationContent(');
const contentSource=extract('function nativeExpiryNotificationContent(','let nativeNotificationActionListener');
const native=new Function(buildSource+'\n'+formatSource+'\n'+contentSource+
  '\nreturn {buildNativeExpiryNotificationGroups,nativeExpiryNotificationContent};')();
const groups=native.buildNativeExpiryNotificationGroups(
  records,
  new Date(2026,11,20,8,0),
  ()=>({'7d':true}),
  item=>item.recordName||'Unknown',
  helper.reminderClock,
  false
);
assert.ok(groups.length>0);
assert.ok(groups.every(g=>g.at.getHours()===14&&g.at.getMinutes()===35),'All scheduled reminders must use the saved reminder time.');
assert.ok(!groups.some(g=>g.items.some(i=>i.kind==='expired')),'Turning off expiry-day safety reminders must remove expiry-day notices only.');
const equipment=groups.flatMap(g=>g.items).find(x=>x.recordType==='Equipment');
assert.ok(equipment,'Equipment maintenance/calibration/warranty reminders must be scheduled.');
assert.match(native.nativeExpiryNotificationContent({items:[equipment]}).title,/due soon/);
const certificate=groups.flatMap(g=>g.items).find(x=>x.recordType==='Certificate');
assert.ok(certificate,'Certificate expiry reminders must be scheduled.');
assert.match(native.nativeExpiryNotificationContent({items:[certificate]}).title,/Certificate/);

const settings=extract('function settingsPage(){','const AUTH_CONFIG_KEY');
for(const marker of ['function reminderTimeCard','id="reminderTimeInput"','id="dailyReminderInput"','id="safetyAlertInput"','data-action="save-reminder-time"','data-action="test-reminder"','data-action="fix-reminder-timing"'])assert.ok(app.includes(marker),'Missing reminder feature: '+marker);
const scheduler=extract('async function scheduleNativeExpiryNotificationsRun(){','let notificationPermissionFlowStarted=false;');
assert.ok(scheduler.includes('reminderRecords()'),'Scheduler must include stock, equipment and certificate records.');
assert.ok(scheduler.includes("state.settings.dailyReminderEnabled===true"));
assert.ok(scheduler.includes('schedule:{on:{hour:dailyHour,minute:dailyMinute},allowWhileIdle:true}'));
assert.ok(scheduler.includes("route:'notifications'"),'Reminder taps must open the single Notification Centre.');
assert.ok(app.includes("if(a==='save-reminder-time')saveReminderTimePreferences()"));
const plugin=fs.readFileSync(path.join(root,'android-resources/java/MedStockSettingsPlugin.java.template'),'utf8');
assert.ok(plugin.includes('public void openBatterySettings('));
assert.ok(plugin.includes('Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS'));
console.log('PASS configurable reminder time, optional daily check, expiry-day switch, certificate/equipment device reminders and battery-help shortcut.');
