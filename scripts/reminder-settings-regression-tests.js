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
  {id:'e1',name:'Cold-chain refrigerator',calibrationDue:'2027-01-11',maintenanceDue:'2027-01-12',warrantyExpiry:'2027-01-13',expiryDate:'2027-01-14'}
],certificates:[
  {id:'c1',name:'Wholesale drug licence',category:'Scheme',expiryDate:'2027-01-14'}
]};
const helper=new Function('state','productOf',helperSource+';return {reminderClock,reminderRecords};')(
  state,()=>({name:'Paracetamol 500 mg'})
);
assert.deepEqual(Array.from(helper.reminderClock()),[14,35]);
const records=helper.reminderRecords();
assert.equal(records.filter(x=>x.recordType==='Stock').length,1);
assert.equal(records.filter(x=>x.recordType==='Equipment').length,4,'Expiry, calibration, maintenance and warranty dates must enter native reminder generation.');
assert.ok(records.some(x=>x.recordType==='Equipment'&&x.recordEvent==='Expiry'),'Equipment expiry dates must be scheduled as reminders.');
assert.equal(records.filter(x=>x.recordType==='Certificate').length,1,'Certificate expiry dates must enter native reminder generation.');

const buildSource=extract('function buildNativeExpiryNotificationGroups(','function formatNativeExpiryDate(');
const formatSource=extract('function formatNativeExpiryDate(','function nativeExpiryNotificationContent(');
const contentSource=extract('function nativeExpiryNotificationContent(','let nativeNotificationActionListener');
const native=new Function('dayLabel',buildSource+'\n'+formatSource+'\n'+contentSource+
  '\nreturn {buildNativeExpiryNotificationGroups,nativeExpiryNotificationContent};')(days=>days+' days');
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
assert.ok(equipment,'Equipment expiry/maintenance/calibration/warranty reminders must be scheduled.');
assert.match(native.nativeExpiryNotificationContent({items:[equipment]}).title,/due soon/);
const certificate=groups.flatMap(g=>g.items).find(x=>x.recordType==='Certificate');
assert.ok(certificate,'Certificate expiry reminders must be scheduled.');
assert.match(native.nativeExpiryNotificationContent({items:[certificate]}).title,/Certificate/);

const settings=extract('function settingsPage(){','const AUTH_CONFIG_KEY');
for(const marker of ['function reminderTimeCard','id="reminderTimeInput"','id="dailyReminderInput"','id="safetyAlertInput"','id="deviceRemindersToggle"','data-action="save-reminder-time"','data-action="test-reminder"','data-action="fix-reminder-timing"'])assert.ok(app.includes(marker),'Missing reminder feature: '+marker);
const scheduler=extract('async function scheduleNativeExpiryNotificationsRun(){','let notificationPermissionFlowStarted=false;');
assert.ok(scheduler.includes('reminderRecords()'),'Scheduler must include stock, equipment and certificate records.');
assert.ok(scheduler.includes("state.settings.dailyReminderEnabled===true"));
assert.ok(scheduler.includes('schedule:{on:{hour:dailyHour,minute:dailyMinute},allowWhileIdle:true}'));
assert.ok(scheduler.includes("route:'notifications'"),'Reminder taps must open the single Notification Centre.');
assert.ok(app.includes("if(a==='save-reminder-time')saveReminderTimePreferences()"));
assert.ok(app.includes("reminderToggle.addEventListener('change'"),'The global reminder switch must turn native reminders on and off.');
const plugin=fs.readFileSync(path.join(root,'android-resources/java/MedStockSettingsPlugin.java.template'),'utf8');
assert.ok(plugin.includes('public void openBatterySettings('));
assert.ok(plugin.includes('Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS'));

assert.ok(app.includes("const REMINDER_DEFAULTS={'1d':true,'3d':true,'7d':true,'30d':true,'45d':true,'90d':true}"),'A three-day reminder stage must remain enabled by default.');

const missedSource=extract('const REMINDER_LOG_KEY=', 'async function scheduleNativeExpiryNotificationsRun(){');
const storage=new Map();
const fakeLocalStorage={getItem:key=>storage.has(key)?storage.get(key):null,setItem:(key,value)=>storage.set(key,String(value)),removeItem:key=>storage.delete(key)};
const missedState={settings:{safetyAlerts:true},products:[]};
const missedRecords=[
  {id:'near-expiry',recordName:'Paracetamol 500 mg',recordType:'Stock',batchNumber:'B-10',expiryDate:'2027-01-05',currentQty:20,status:'active'},
  {id:'expired-stock',recordName:'Amoxicillin 500 mg',recordType:'Stock',batchNumber:'B-20',expiryDate:'2026-12-20',currentQty:5,status:'active'},
  {id:'expired-cert',recordName:'Wholesale licence',recordType:'Certificate',recordEvent:'Scheme',batchNumber:'@Certificate',expiryDate:'2026-12-01',currentQty:1,status:'active'},
  {id:'near-equipment',recordName:'Cold-chain refrigerator',recordType:'Equipment',recordEvent:'Calibration',batchNumber:'@Equipment',expiryDate:'2027-01-05',currentQty:1,status:'active'},
  {id:'expired-equipment',recordName:'Digital balance',recordType:'Equipment',recordEvent:'Expiry',batchNumber:'@Equipment',expiryDate:'2026-12-01',currentQty:1,status:'active'}
];
const missedHelpers=new Function('localStorage','state','reminderClock','reminderRecords','reminderSettingsFor',
  missedSource+';return {planMissedReminders,readReminderLog};'
)(fakeLocalStorage,missedState,()=>[9,0],()=>missedRecords,()=>({'90d':false,'45d':false,'30d':false,'7d':true,'3d':true,'1d':false}));
const firstCatchup=missedHelpers.planMissedReminders(new Date(2026,11,29,10,0));
assert.ok(firstCatchup.items.some(item=>item.kind==='missed'&&item.batchId==='near-expiry'),'A reminder missed while MedStock was closed must produce one catch-up item.');
assert.ok(firstCatchup.items.some(item=>item.kind==='overdue'&&item.batchId==='expired-stock'),'An expired batch must trigger one overdue safety notice when enabled.');
assert.ok(firstCatchup.items.some(item=>item.kind==='overdue'&&item.batchId==='expired-cert'),'Expired certificates must use the same overdue safety path.');
assert.ok(firstCatchup.items.some(item=>item.kind==='missed'&&item.batchId==='near-equipment'),'Missed equipment calibration reminders must be recovered after app closure.');
assert.ok(firstCatchup.items.some(item=>item.kind==='overdue'&&item.batchId==='expired-equipment'),'Expired equipment must use the overdue reminder path.');
fakeLocalStorage.setItem('medstock-alert-reminder-log-v1',JSON.stringify(firstCatchup.next));
const secondCatchup=missedHelpers.planMissedReminders(new Date(2026,11,29,10,1));
assert.equal(secondCatchup.items.length,0,'The same missed and overdue reminder must not be repeated on every app open.');
storage.clear();
const scheduledMissedHelper=new Function('localStorage','state','reminderClock','reminderRecords','reminderSettingsFor',
  missedSource+';return {planMissedReminders};'
)(fakeLocalStorage,missedState,()=>[9,0],()=>[missedRecords[0]],()=>({'90d':false,'45d':false,'30d':false,'7d':true,'3d':true,'1d':false}));
const beforeReminderDue=scheduledMissedHelper.planMissedReminders(new Date(2026,11,29,8,0));
assert.equal(beforeReminderDue.items.length,0,'A scheduled future reminder must not be reported as missed before its time.');
fakeLocalStorage.setItem('medstock-alert-reminder-log-v1',JSON.stringify(beforeReminderDue.next));
const afterReminderDue=scheduledMissedHelper.planMissedReminders(new Date(2026,11,29,10,0));
assert.ok(afterReminderDue.items.some(item=>item.kind==='missed'&&item.batchId==='near-expiry'),'A reminder scheduled before closing the app must be recovered after its due time passes while the app is closed.');
fakeLocalStorage.setItem('medstock-alert-reminder-log-v1',JSON.stringify(afterReminderDue.next));
const afterRecovery=scheduledMissedHelper.planMissedReminders(new Date(2026,11,29,10,1));
assert.equal(afterRecovery.items.length,0,'Recovered reminders must be recorded and never repeat on subsequent app opens.');
missedState.settings.safetyAlerts=false;
storage.clear();
const noSafety=missedHelpers.planMissedReminders(new Date(2026,11,29,10,0));
assert.ok(!noSafety.items.some(item=>item.kind==='overdue'),'Turning off safety alerts must stop overdue notifications.');

const overdueCopy=native.nativeExpiryNotificationContent({items:[{kind:'overdue',recordType:'Stock',name:'Amoxicillin 500 mg',batch:'B-20',expiryDate:'2026-12-20'}]});
assert.match(overdueCopy.body,/Do not use or dispatch/);
const missedCopy=native.nativeExpiryNotificationContent({items:[{kind:'missed',recordType:'Stock',name:'Paracetamol 500 mg',batch:'B-10',expiryDate:'2027-01-05',daysUntilExpiry:7,missedStages:['7-day reminder']}]});
assert.match(missedCopy.title,/Missed/);

console.log('PASS configurable reminder time, missed and overdue alerts, optional daily check, expiry-day switch, certificate/equipment device reminders and battery-help shortcut.');
