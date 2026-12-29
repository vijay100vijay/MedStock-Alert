// Static regression tests for APK-reference parity fixes: local-first editing, equipment lifecycle and unified alert history.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const app=fs.readFileSync(path.join(root,'index.html'),'utf8');
for(const copy of ['public/index.html','www/index.html'])assert.equal(fs.readFileSync(path.join(root,copy),'utf8'),app,copy+' must mirror root index.html');
const slice=(a,b)=>{const i=app.indexOf(a),j=app.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,'Missing '+a);return app.slice(i,j)};
const stock=slice('function addStockModal(){','function submitAddStock(');
assert.ok(stock.includes('isGoogleAuthSession(authSession)'),'Google authentication remains required for stock changes.');
assert.ok(!stock.includes('showFirstRunOrganisationSetup')&&!stock.includes('cloudOrgRole'),'Local stock entry must not require a cloud organisation or role.');
const equipment=slice('function addEquipmentModal(','function unitBreakdown(');
for(const field of ['size','mfgDate','expiryDate','warrantyExpiry','calibrationDue','maintenanceDue'])assert.ok(equipment.includes('name="'+field+'"')||equipment.includes("item."+field),'Equipment form/table must retain '+field);
for(const action of ['edit-equipment','renew-equipment','delete-equipment'])assert.ok(equipment.includes('data-action="'+action+'"'),'Equipment page missing '+action+' action');
for(const fn of ['function editEquipment(','function renewEquipment(','function deleteEquipment(','function submitEquipmentRenewal('])assert.ok(equipment.includes(fn),'Missing equipment lifecycle function '+fn);
assert.ok(equipment.includes('renewalHistory'),'Equipment expiry renewals must be retained in history.');
const alerts=slice('function generateAlerts(options={}){','const APP_LOCK_STORAGE_KEY=');
assert.ok(alerts.includes('reminderRecords()'),'Saved in-app alert generation must include every reminder record type.');
for(const field of ['recordType','recordId','recordName','recordEvent'])assert.ok(alerts.includes(field),'Saved alert missing '+field);

const stageSource=slice('function getAlertStages(batch){','function generateAlerts(options={})');
const generatorSource=slice('function generateAlerts(options={}){','const APP_LOCK_STORAGE_KEY=');
const today=new Date();const todayText=today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0')+'-'+String(today.getDate()).padStart(2,'0');
const records=[
  {id:'stock-b1',recordType:'Stock',productId:'p1',recordName:'Paracetamol',batchNumber:'B-1',expiryDate:todayText,currentQty:10,unit:'strips'},
  {id:'equipment-e1-expiry',sourceRecordId:'e1',recordType:'Equipment',recordEvent:'Expiry',recordName:'Cold-chain refrigerator',batchNumber:'@Equipment',expiryDate:todayText,currentQty:1,status:'active'},
  {id:'certificate-c1-expiry',sourceRecordId:'c1',recordType:'Certificate',recordEvent:'Scheme',recordName:'Drug licence',batchNumber:'@Certificate',expiryDate:todayText,currentQty:1,status:'active'}
];
const runtimeState={alerts:[],settings:{deviceNotificationsEnabled:false,browserNotifications:false,reminderDays:{}}};
let generatedId=0;
const generatorRuntime=new Function('state','reminderRecords','remainingDays','dateObj','todayISO','daysBetween','reminderSettingsDefaults','reminderSettingsFor','iso','dayLabel','productOf','uid','save','$','window',stageSource+'\n'+generatorSource+'\nreturn generateAlerts;')(
 runtimeState,()=>records,
 record=>Math.round((new Date(record.expiryDate+'T00:00:00').getTime()-new Date(todayText+'T00:00:00').getTime())/86400000),
 value=>new Date(value+'T00:00:00'),()=>todayText,
 (from,to)=>Math.round((to.getTime()-from.getTime())/86400000),
 ()=>({'90d':true,'45d':true,'30d':true,'7d':true,'3d':true,'1d':true}),
 record=>({'90d':true,'45d':true,'30d':true,'7d':true,'3d':true,'1d':true,...(record.reminderSettings||{})}),
 date=>date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0'),
 days=>Math.abs(days)+' '+(Math.abs(days)===1?'day':'days'),
 ()=>({name:'Paracetamol'}),
 ()=> 'alert-'+(++generatedId),
 ()=>true,
 ()=>null,{}
);
assert.ok(generatorRuntime()>0,'Stock, equipment and certificate reminder records should generate saved in-app alerts.');
assert.deepEqual(new Set(runtimeState.alerts.map(alert=>alert.recordType)),new Set(['Stock','Equipment','Certificate']));
assert.ok(runtimeState.alerts.some(alert=>alert.recordName==='Cold-chain refrigerator'&&alert.recordId==='e1'&&alert.recordEvent==='Expiry'));
assert.ok(runtimeState.alerts.some(alert=>alert.recordName==='Drug licence'&&alert.recordId==='c1'&&alert.recordEvent==='Scheme'));
assert.equal(generatorRuntime(),0,'The same equipment/certificate/stock alert stages must not duplicate on the next app refresh.');

const history=slice('function notificationsPage(){','function profileDob(){');
assert.ok(history.includes('a.recordType')&&history.includes('a.recordName'),'Notification history must display non-stock saved records after their record is edited/deleted.');
const scheduler=slice('function nativeExpiryNotificationContent(group){','let nativeNotificationActionListener=');
assert.ok(scheduler.includes('largeBody'),'Grouped Android notifications must have a multi-line detail body.');
assert.ok(app.includes('isExactNotification:false'),'Keep Android inexact notification scheduling; do not request restricted exact-alarm access.');
const click=slice("document.addEventListener('click'", "document.addEventListener('submit'");
assert.ok(click.includes("a==='edit-equipment'")&&click.includes("a==='renew-equipment'")&&click.includes("a==='delete-equipment'"),'Equipment actions must be connected to event delegation.');
const submit=slice("document.addEventListener('submit'",'installCrashReporting();');
assert.ok(submit.includes("e.target.id==='equipmentRenewForm'"),'Equipment renewal form must be submitted.');
console.log('PASS local-first stock access, equipment fields/edit/renew/delete, saved multi-record alert history, grouped notification detail and mirrored HTML copies.');
