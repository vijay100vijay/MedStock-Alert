'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const app=fs.readFileSync(path.join(root,'index.html'),'utf8');
function extract(start,end){const a=app.indexOf(start),b=app.indexOf(end,a+start.length);assert.ok(a>=0&&b>a,'Missing '+start);return app.slice(a,b).trim()}

const defaultSettings=app.slice(app.indexOf('const defaultState='),app.indexOf('\n  let state=load()',app.indexOf('const defaultState=')));
assert.ok(defaultSettings.includes("reminderTime:'09:00'"));

const helperSource=extract('function reminderClock(){','function buildNativeExpiryNotificationGroups(');
const state={settings:{reminderTime:'14:35',reminderDays:{'90d':false,'45d':false,'30d':false,'7d':true,'1d':false}},batches:[
  {id:'b1',productId:'p1',name:'Fallback drug',batchNumber:'B-1',expiryDate:'2027-01-10',currentQty:8}
],equipment:[
  {id:'e1',name:'Cold-chain refrigerator',expiryDate:'2027-01-14'}
],certificates:[
  {id:'c1',name:'Wholesale drug licence',category:'Scheme',expiryDate:'2027-01-14'}
]};
const helper=new Function('state','productOf',helperSource+';return {reminderClock,reminderRecords};')(
  state,()=>({name:'Paracetamol 500 mg'})
);
assert.deepEqual(Array.from(helper.reminderClock()),[14,35]);
const records=helper.reminderRecords();
assert.equal(records.filter(x=>x.recordType==='Stock').length,1);
assert.equal(records.filter(x=>x.recordType==='Equipment').length,1,'Only equipment expiry remains in native reminder generation.');
assert.ok(records.some(x=>x.recordType==='Equipment'&&x.recordEvent==='Expiry'),'Equipment expiry dates must be scheduled as reminders.');
assert.equal(records.filter(x=>x.recordType==='Certificate').length,1,'Certificate expiry dates must enter native reminder generation.');

const buildSource=extract('function nativeExpiryReminderEvents(','function formatNativeExpiryDate(');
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
assert.ok(groups.some(g=>g.items.some(i=>i.intervalDays===0)),'Expiry-day notices are mandatory for stock, equipment and certificates.');
assert.ok(groups.some(g=>g.items.some(i=>i.intervalDays===-1)),'One after-expiry reminder must be planned for every active item.');
const equipment=groups.flatMap(g=>g.items).find(x=>x.recordType==='Equipment');
assert.ok(equipment&&equipment.recordEvent==='Expiry','Only equipment expiry reminders must be scheduled.');
assert.equal(native.nativeExpiryNotificationContent({items:[equipment]}).title,'MedStock Daily Digest (1 alert)');
assert.equal(native.nativeExpiryNotificationContent({items:[equipment]}).body,'[7d] Cold-chain refrigerator');
const certificate=groups.flatMap(g=>g.items).find(x=>x.recordType==='Certificate');
assert.ok(certificate,'Certificate expiry reminders must be scheduled.');
assert.equal(native.nativeExpiryNotificationContent({items:[certificate]}).title,'MedStock Daily Digest (1 alert)');
assert.equal(native.nativeExpiryNotificationContent({items:[certificate]}).body,'[7d] Wholesale drug licence');

const settings=extract('function settingsPage(){','const AUTH_CONFIG_KEY');
for(const marker of ['function reminderTimeCard','id="reminderTimeInput"','id="deviceRemindersToggle"','data-action="save-reminder-time"','data-action="fix-reminder-timing"'])assert.ok(app.includes(marker),'Missing reminder feature: '+marker);
const scheduler=extract('async function scheduleNativeExpiryNotificationsRun(){','let notificationPermissionFlowStarted=false;');
assert.ok(scheduler.includes('reminderRecords()'),'Scheduler must include stock, equipment and certificate records.');
assert.ok(!scheduler.includes('groups.slice(0,30)'));
assert.ok(scheduler.includes('planMissedReminders('));
assert.ok(scheduler.includes('for(let offset=0;offset<updates.length;offset+=50)')&&scheduler.includes('updates.slice(offset,offset+50)'));
assert.ok(scheduler.includes('for(let offset=0;offset<additions.length;offset+=50)')&&scheduler.includes('additions.slice(offset,offset+50)'));
assert.ok(scheduler.includes('schedule:{at:group.at,allowWhileIdle:true}'));
assert.ok(scheduler.includes('medstock-daily-digest-'));
assert.ok(!scheduler.includes('dailyReminderEnabled'));
assert.ok(!scheduler.includes('medstock-daily-check'));
assert.ok(!scheduler.includes('medstock-catchup-'));
assert.ok(!scheduler.includes('groups.slice(0,400)'));
assert.ok(app.includes("window.addEventListener('pageshow',()=>queueNativeNotificationRefresh())"));
assert.ok(scheduler.includes("route:'notifications'"),'Reminder taps must open the single Notification Centre.');
assert.ok(app.includes("if(a==='save-reminder-time')await saveReminderTimePreferences()"));
assert.ok(app.includes("reminderToggle.addEventListener('change'"),'The global reminder switch must turn native reminders on and off.');
const plugin=fs.readFileSync(path.join(root,'android-resources/java/MedStockSettingsPlugin.java.template'),'utf8');
assert.ok(plugin.includes('public void openBatterySettings('));
assert.ok(plugin.includes('Settings.ACTION_APPLICATION_DETAILS_SETTINGS'),'Battery shortcut must open MedStock App Info, not the generic battery-optimisation app list.');
assert.ok(plugin.includes('Uri.fromParts("package", getContext().getPackageName(), null)'),'Battery shortcut must be scoped to the installed MedStock package.');
assert.ok(!plugin.includes('Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS'),'Do not send users to the generic all-apps battery list.');
assert.ok(plugin.includes('Battery > Unrestricted'),'Native battery shortcut must document the exact user setting.');

const permissionFlow=extract('async function startNotificationPermissionFlow(){','async function showNotificationOnboarding');
assert.ok(permissionFlow.includes('showReminderSetup(false)'),'After notification permission is granted, the automatic reminder setup must be offered.');
const setupSource=extract('async function showReminderSetup(force=false){','function handleReminderSetupAction(id){');
assert.ok(setupSource.includes("localStorage.getItem(REMINDER_SETUP_KEY)==='1'"),'The setup prompt must remember when the user has completed it.');
assert.ok(setupSource.includes("permission?.display!=='granted'"),'The setup prompt must never appear before Android notifications are allowed.');
assert.ok(setupSource.includes('Get reminders on time')&&setupSource.includes('Open Alarms &amp; reminders')&&setupSource.includes('Open battery settings'));
assert.ok(setupSource.includes('id="setupExact"')&&setupSource.includes('id="setupBattery"')&&setupSource.includes('id="setupDone" data-action="setup-reminder-done"'));
assert.ok(setupSource.includes('data-action=\"open-exact-alarm-settings\"')&&setupSource.includes('data-action=\"open-battery-settings\"'),'The setup buttons must invoke the Android settings actions through the app action dispatcher.');
assert.ok(app.includes("if(a==='open-battery-settings')openBatteryReminderSettings()")&&app.includes("if(a==='open-exact-alarm-settings')openExactAlarmSettings()")&&app.includes("if(a==='setup-reminder-done')handleReminderSetupAction('setupDone')"),'The app action dispatcher must open both Android settings destinations.');
assert.ok(app.includes("localStorage.setItem(REMINDER_SETUP_KEY,'1')"),'Done must suppress the automatic setup prompt on later launches.');
assert.ok(app.includes("document.getElementById('reminderSetup')?.remove();showReminderSetup(false)")&&app.includes("showReminderSetup(false).catch(error=>console.warn('Could not refresh reminder setup:',error.message))"),'Returning from Android Settings must refresh the reminder setup/status.');
assert.ok(app.includes('function fixReminderTiming(){showReminderSetup(true);}'),'The Settings Fix late reminders control must reopen the same setup wizard.');

// Exercise the setup prompt's onboarding gate, persistence, exact-alarm state and rendered actions without Android hardware.
const setupOnboardingSource=extract('function reminderSetupOnboardingComplete(){','function reminderSetupHasBlockingDialog(){');
const setupHarnessSource=extract('function reminderSetupHasBlockingDialog(){','function handleReminderSetupAction(id){');
const fakeElements=new Map();
let setupModalOpen=false,setupLockOpen=false,setupScannerActive=false;
const setupOtherDialogs=[];
let setupRetryTimer=null,setupRetryTimerId=0;
const fakeModalBackdrop={id:'modalBackdrop',classList:{contains(name){return name==='open'&&setupModalOpen;}},getClientRects(){return setupModalOpen?[{}]:[];}};
const fakeLockOverlay={id:'appLockOverlay',classList:{contains(name){return name==='show'&&setupLockOpen;}},getClientRects(){return setupLockOpen?[{}]:[];}};
const fakeDocument={
  getElementById(id){if(id==='modalBackdrop')return fakeModalBackdrop;if(id==='appLockOverlay')return fakeLockOverlay;return fakeElements.get(id)||null;},
  querySelectorAll(){return setupOtherDialogs;},
  createElement(){return {id:'',style:{},attributes:{},innerHTML:'',setAttribute(name,value){this.attributes[name]=value;},remove(){fakeElements.delete(this.id);}};},
  body:{classList:{contains(name){return name==='barcode-scanner-active'&&setupScannerActive;}},appendChild(element){fakeElements.set(element.id,element);}}
};
const setupStorage=new Map();
const fakeSetupStorage={getItem:key=>setupStorage.has(key)?setupStorage.get(key):null,setItem:(key,value)=>setupStorage.set(key,String(value)),removeItem:key=>setupStorage.delete(key)};
let setupPermission='denied',setupExact=false,setupToast='';
const fakeNotificationPlugin={};
const setupHarness=new Function('getNativeLocalNotifications','getEffectiveNativeNotificationPermission','exactAlarmAllowed','document','localStorage','state','toast','setTimeout','REMINDER_SETUP_KEY',
  'let pinSetupOpen=false,reminderSetupOpening=false,authSession={user:{id:"setup-test"}},appLockConfig={pinLength:6};'+setupOnboardingSource+setupHarnessSource+
  ';return {showReminderSetup,reminderSetupHasBlockingDialog,setPinSetupOpen(value){pinSetupOpen=value;}};')(
  ()=>fakeNotificationPlugin,async()=>({display:setupPermission}),async()=>setupExact,fakeDocument,fakeSetupStorage,{settings:{deviceNotificationsEnabled:true,userName:'Setup Test'}},message=>{setupToast=message},
  callback=>{setupRetryTimer=callback;return ++setupRetryTimerId;},'medstock-reminder-setup-v1'
);
const showSetup=setupHarness.showReminderSetup;
async function runSetupRetry(){const retry=setupRetryTimer;setupRetryTimer=null;assert.equal(typeof retry,'function','A blocked reminder setup must have one deferred retry.');await retry();}
(async()=>{
  await showSetup(false);
  assert.equal(fakeElements.has('reminderSetup'),false,'Do not show battery/exact-alarm setup while Android notifications are denied.');
  setupPermission='granted';
  setupHarness.setPinSetupOpen(true);
  await showSetup(false);
  assert.equal(fakeElements.has('reminderSetup'),false,'Reminder setup must not cover the profile/PIN setup form.');
  assert.equal(setupRetryTimer,null,'Reminder setup must remain dormant rather than queueing a retry while profile/PIN onboarding is incomplete.');
  setupHarness.setPinSetupOpen(false);
  await showSetup(false);
  assert.ok(fakeElements.has('reminderSetup'),'The reminder setup may appear after the profile and PIN have been saved and onboarding closes.');
  fakeElements.get('reminderSetup').remove();
  setupModalOpen=true;
  await showSetup(false);
  assert.equal(fakeElements.has('reminderSetup'),false,'Reminder setup must wait while any modal dialog is open.');
  setupModalOpen=false;
  await runSetupRetry();
  assert.ok(fakeElements.has('reminderSetup'),'The reminder setup must appear after the other modal closes.');
  fakeElements.get('reminderSetup').remove();
  setupOtherDialogs.push({id:'secondaryDialog',classList:{contains(){return false;}},getClientRects(){return [{}];}});
  await showSetup(false);
  assert.equal(fakeElements.has('reminderSetup'),false,'Reminder setup must wait for any visible dialog, even outside the main modal backdrop.');
  setupOtherDialogs.length=0;
  await runSetupRetry();
  fakeElements.get('reminderSetup')?.remove();
  setupLockOpen=true;
  await showSetup(false);
  assert.equal(fakeElements.has('reminderSetup'),false,'Reminder setup must wait while the PIN unlock overlay is visible.');
  setupLockOpen=false;
  await runSetupRetry();
  fakeElements.get('reminderSetup')?.remove();
  setupScannerActive=true;
  await showSetup(false);
  assert.equal(fakeElements.has('reminderSetup'),false,'Reminder setup must not cover an active barcode scanner.');
  setupScannerActive=false;
  await runSetupRetry();
  const firstSetup=fakeElements.get('reminderSetup');
  assert.ok(firstSetup,'Show the reminder setup automatically after notification permission is granted.');
  assert.match(firstSetup.innerHTML,/Get reminders on time/);
  assert.match(firstSetup.innerHTML,/background:var\(--paper\);color:var\(--ink\);border:1px solid var\(--line\)/,
    'The reminder setup card must have a solid theme-aware surface and readable foreground.');

  assert.match(firstSetup.innerHTML,/Open Alarms &amp; reminders/);
  assert.match(firstSetup.innerHTML,/Open battery settings/);
  await showSetup(false);
  assert.equal(fakeElements.size,1,'Only one setup prompt may be displayed at a time.');
  firstSetup.remove();
  fakeSetupStorage.setItem('medstock-reminder-setup-v1','1');
  await showSetup(false);
  assert.equal(fakeElements.has('reminderSetup'),false,'Do not repeat a completed setup prompt during normal launch.');
  await showSetup(true);
  assert.equal(fakeElements.has('reminderSetup'),true,'The Settings Fix late reminders action can reopen a completed prompt.');
  fakeElements.get('reminderSetup').remove();
  setupExact=true;
  await showSetup(true);
  assert.match(fakeElements.get('reminderSetup').innerHTML,/Alarms &amp; reminders: <strong>Enabled<\/strong>/,'Show the exact-alarm status when Android already allows it.');
  assert.doesNotMatch(fakeElements.get('reminderSetup').innerHTML,/id="setupExact"/,'Hide the exact-alarm action when access is already granted.');
  const actionSource=extract('function handleReminderSetupAction(id){','function settingsPage()');
  const handleSetupAction=new Function('localStorage','document','REMINDER_SETUP_KEY',actionSource+';return handleReminderSetupAction;')(
    fakeSetupStorage,fakeDocument,'medstock-reminder-setup-v1'
  );
  await handleSetupAction('setupDone');
  assert.equal(fakeSetupStorage.getItem('medstock-reminder-setup-v1'),'1','Done must persist setup completion.');
  assert.equal(fakeElements.has('reminderSetup'),false,'Done must close the setup prompt.');
  console.log('PASS reminder setup visibility, permission gate, one-time persistence, manual reopen, exact-alarm status and settings actions.');
})().catch(error=>{console.error(error);process.exitCode=1;});

assert.ok(app.includes("const REMINDER_DEFAULTS={'1d':true,'7d':true,'30d':true,'45d':true,'90d':true}"),'Only the five supported digest reminder stages must be enabled by default.');

const eventSource=extract('function nativeExpiryReminderEvents(','function formatNativeExpiryDate(');
const missedSource=extract('const REMINDER_LOG_KEY=', 'async function scheduleNativeExpiryNotificationsRun(){');
const storage=new Map();
const fakeLocalStorage={getItem:key=>storage.has(key)?storage.get(key):null,setItem:(key,value)=>storage.set(key,String(value)),removeItem:key=>storage.delete(key)};
const missedState={settings:{safetyAlerts:true},products:[]};
const missedRecords=[
  {id:'near-expiry',recordName:'Paracetamol 500 mg',recordType:'Stock',batchNumber:'B-10',expiryDate:'2027-01-05',currentQty:20,status:'active'},
  {id:'expired-stock',recordName:'Amoxicillin 500 mg',recordType:'Stock',batchNumber:'B-20',expiryDate:'2026-12-20',currentQty:5,status:'active'},
  {id:'expired-cert',recordName:'Wholesale licence',recordType:'Certificate',recordEvent:'Scheme',batchNumber:'@Certificate',expiryDate:'2026-12-01',currentQty:1,status:'active'},
  {id:'near-equipment',recordName:'Cold-chain refrigerator',recordType:'Equipment',recordEvent:'Expiry',batchNumber:'@Equipment',expiryDate:'2027-01-05',currentQty:1,status:'active'},
  {id:'expired-equipment',recordName:'Digital balance',recordType:'Equipment',recordEvent:'Expiry',batchNumber:'@Equipment',expiryDate:'2026-12-01',currentQty:1,status:'active'}
];
const missedHelpers=new Function('localStorage','state','reminderClock','reminderRecords','reminderSettingsFor',
  eventSource+'\n'+missedSource+';return {planMissedReminders,readReminderLog};'
)(fakeLocalStorage,missedState,()=>[9,0],()=>missedRecords,()=>({'90d':false,'45d':false,'30d':false,'7d':true,'3d':true,'1d':false}));
const firstCatchup=missedHelpers.planMissedReminders(new Date(2026,11,29,10,0));
assert.ok(firstCatchup.items.some(item=>item.kind==='catchup'&&item.batchId==='near-expiry'),'A past due threshold must produce one catch-up item.');
assert.ok(firstCatchup.items.some(item=>item.kind==='catchup'&&item.batchId==='expired-stock'),'An expired batch must receive one combined catch-up for its missed expiry events.');
assert.ok(firstCatchup.items.some(item=>item.kind==='catchup'&&item.batchId==='expired-cert'),'Expired certificates must use the same catch-up path.');
assert.ok(firstCatchup.items.some(item=>item.kind==='catchup'&&item.batchId==='near-equipment'),'Equipment reminder stages must be grouped into one catch-up.');
assert.ok(firstCatchup.items.some(item=>item.kind==='catchup'&&item.batchId==='expired-equipment'),'Expired equipment must use the catch-up reminder path.');
fakeLocalStorage.setItem('medstock-alert-reminder-log-v1',JSON.stringify(firstCatchup.next));
const secondCatchup=missedHelpers.planMissedReminders(new Date(2026,11,29,10,1));
assert.equal(secondCatchup.items.length,0,'The same missed and overdue reminder must not be repeated on every app open.');
storage.clear();
const scheduledMissedHelper=new Function('localStorage','state','reminderClock','reminderRecords','reminderSettingsFor',
  eventSource+'\n'+missedSource+';return {planMissedReminders};'
)(fakeLocalStorage,missedState,()=>[9,0],()=>[missedRecords[0]],()=>({'90d':false,'45d':false,'30d':false,'7d':true,'3d':true,'1d':false}));
const beforeReminderDue=scheduledMissedHelper.planMissedReminders(new Date(2026,11,29,8,0));
assert.equal(beforeReminderDue.items.length,0,'A scheduled future reminder must not be reported as missed before its time.');
fakeLocalStorage.setItem('medstock-alert-reminder-log-v1',JSON.stringify(beforeReminderDue.next));
const afterReminderDue=scheduledMissedHelper.planMissedReminders(new Date(2026,11,29,10,0));
assert.equal(afterReminderDue.items.length,0,'A past reminder with a prior positive schedule log is treated as already delivered, avoiding a duplicate catch-up.');
assert.ok(afterReminderDue.next['Stock|near-expiry|2027-01-05|7']>0,'Previously scheduled past reminders must be marked handled.');
fakeLocalStorage.setItem('medstock-alert-reminder-log-v1',JSON.stringify(afterReminderDue.next));
const afterRecovery=scheduledMissedHelper.planMissedReminders(new Date(2026,11,29,10,1));
assert.equal(afterRecovery.items.length,0,'Recovered reminders must be recorded and never repeat on subsequent app opens.');
missedState.settings.safetyAlerts=false;
storage.clear();
const noSafety=missedHelpers.planMissedReminders(new Date(2026,11,29,10,0));
assert.ok(noSafety.items.some(item=>item.kind==='catchup'&&item.batchId==='expired-stock'),'Expiry-day and after-expiry reminders remain mandatory even when optional safety alerts are disabled.');

const overdueCopy=native.nativeExpiryNotificationContent({items:[{recordType:'Stock',name:'Amoxicillin 500 mg',batch:'B-20',expiryDate:'2026-12-20',intervalDays:1}]});
assert.equal(overdueCopy.title,'MedStock Daily Digest (1 alert)');
assert.equal(overdueCopy.body,'[1d] Amoxicillin 500 mg (B-20)');

console.log('PASS configured reminder time, one-per-item catch-up, delivered/pending deduplication, mandatory expiry-day/after-expiry events, certificate/equipment and battery settings.');

const timeChoiceSource=extract('function reminderTimeChoiceOptionsHtml(){','let reminderTimeChoiceRetryTimer=null;');
assert.ok(app.includes("const REMINDER_TIME_SETUP_KEY='medstock-reminder-time-onboarding-v1'"));
assert.ok(timeChoiceSource.includes('When would you like to receive your daily reminders?'));
assert.ok(timeChoiceSource.includes('Use default time (')&&timeChoiceSource.includes('Choose my time'));
assert.ok(timeChoiceSource.includes('type="time"')&&timeChoiceSource.includes('firstReminderTimeInput'));
assert.ok(timeChoiceSource.includes('localStorage.setItem(REMINDER_TIME_SETUP_KEY,\'1\')'));
assert.ok(timeChoiceSource.includes('saveLocalWorkspace()')&&timeChoiceSource.includes('scheduleNativeExpiryNotifications()'));
assert.ok(timeChoiceSource.includes('Please allow up to 24 hours for the new schedule to take full effect.'));
assert.ok(!timeChoiceSource.includes('requestPermissions')&&!timeChoiceSource.includes('disableDeviceNotifications'),
  'The time-choice screen must not change Android notification permissions.');
const firstRunPermissionFlow=extract('async function startNotificationPermissionFlow(){','async function showNotificationOnboarding');
assert.ok(firstRunPermissionFlow.includes('showReminderTimeChoice()'));
assert.ok(firstRunPermissionFlow.indexOf('showReminderTimeChoice()')<firstRunPermissionFlow.indexOf('showReminderSetup(false)'),
  'The one-time time choice must appear before the optional Android timing-help dialog.');
assert.ok(firstRunPermissionFlow.includes('finally{'),'The time choice must still be offered after the existing OS permission choice.');

(async()=>{
  const elements=new Map(),stored=new Map(),messages=[];
  const fakeStorage={
    getItem:key=>stored.has(key)?stored.get(key):null,
    setItem:(key,value)=>stored.set(key,String(value)),
    removeItem:key=>stored.delete(key)
  };
  const fakeDocument={
    getElementById:id=>elements.get(id)||null,
    createElement(){return {id:'',style:{},attributes:{},innerHTML:'',setAttribute(name,value){this.attributes[name]=value;},remove(){elements.delete(this.id);}}},
    body:{appendChild(element){elements.set(element.id,element);}}
  };
  const fakeConsole={warn(){}};
  const fakeState={settings:{reminderTime:'09:00',deviceNotificationsEnabled:false}};
  let saved=0,scheduled=0,gate=true;
  const harness=new Function('reminderClock','localStorage','document','state','saveLocalWorkspace','toast',
    'scheduleNativeExpiryNotifications','reminderSetupOnboardingComplete','reminderSetupHasBlockingDialog',
    'setTimeout','console','REMINDER_TIME_SETUP_KEY',
    timeChoiceSource+';return {showReminderTimeChoice,handleReminderTimeChoice};'
  )(
    ()=>fakeState.settings.reminderTime.split(':').map(Number),fakeStorage,fakeDocument,fakeState,
    async()=>{saved++;return true;},message=>messages.push(message),async()=>{scheduled++;return 1;},
    ()=>gate,()=>false,()=>0,fakeConsole,'medstock-reminder-time-onboarding-v1'
  );
  await harness.showReminderTimeChoice();
  assert.ok(elements.has('reminderTimeChoice'),'Show the time choice only after onboarding completion.');
  assert.ok(elements.get('reminderTimeChoice').innerHTML.includes('Use default time (09:00)'));
  await harness.handleReminderTimeChoice('default');
  assert.equal(fakeState.settings.reminderTime,'09:00','Choosing default must preserve the existing default reminder time.');
  assert.equal(fakeStorage.getItem('medstock-reminder-time-onboarding-v1'),'1');
  assert.equal(elements.has('reminderTimeChoice'),false);
  assert.equal(fakeState.settings.deviceNotificationsEnabled,false,'Choosing a time must not turn reminders or permissions on.');
  await harness.showReminderTimeChoice();
  assert.equal(elements.has('reminderTimeChoice'),false,'Do not repeat the completed first-run time choice.');

  stored.clear();elements.clear();messages.length=0;saved=0;scheduled=0;
  await harness.showReminderTimeChoice();
  await harness.handleReminderTimeChoice('custom');
  assert.ok(elements.get('reminderTimeChoice').innerHTML.includes('firstReminderTimeInput'));
  elements.set('firstReminderTimeInput',{value:'18:30'});
  elements.set('reminderTimeChoiceStatus',{textContent:''});
  await harness.handleReminderTimeChoice('save');
  assert.equal(fakeState.settings.reminderTime,'18:30','Save the selected custom reminder time.');
  assert.equal(saved,1,'Persist the selected time in the local workspace.');
  assert.equal(scheduled,0,'Do not request or change notification permission when reminders are disabled.');
  assert.equal(fakeStorage.getItem('medstock-reminder-time-onboarding-v1'),'1');
  assert.equal(elements.has('reminderTimeChoice'),false);
  assert.ok(messages.some(message=>message==='Your reminder time has been updated. Please allow up to 24 hours for the new schedule to take full effect.'));

  stored.clear();elements.clear();messages.length=0;
  await harness.showReminderTimeChoice();
  await harness.handleReminderTimeChoice('custom');
  elements.set('firstReminderTimeInput',{value:'25:90'});
  const status={textContent:''};elements.set('reminderTimeChoiceStatus',status);
  const prior=fakeState.settings.reminderTime;
  await harness.handleReminderTimeChoice('save');
  assert.equal(fakeState.settings.reminderTime,prior,'Reject invalid custom times without changing the stored setting.');
  assert.equal(fakeStorage.getItem('medstock-reminder-time-onboarding-v1'),undefined);
  assert.equal(status.textContent,'Choose a valid reminder time.');

  stored.clear();elements.clear();gate=false;
  await harness.showReminderTimeChoice();
  assert.equal(elements.has('reminderTimeChoice'),false,'Do not show the time prompt before sign-in and PIN onboarding are complete.');
  process.stdout.write('PASS first-time reminder-time prompt, default/custom choices, validation, one-time persistence and unchanged notification permissions.\\n');
})().catch(error=>{console.error(error);process.exitCode=1;});
