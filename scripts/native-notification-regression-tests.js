'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
function extract(start,end){
  const i=html.indexOf(start),j=html.indexOf(end,i+start.length);
  assert.ok(i>=0&&j>i,'Missing notification source block: '+start);
  return html.slice(i,j).trim();
}
const buildSource=extract('function buildNativeExpiryNotificationGroups(','function formatNativeExpiryDate(');
const formatSource=extract('function formatNativeExpiryDate(','function nativeExpiryNotificationContent(');
const contentSource=extract('function nativeExpiryNotificationContent(','let nativeNotificationActionListener');
const helpers=new Function(buildSource+'\n'+formatSource+'\n'+contentSource+
  '\nreturn {buildNativeExpiryNotificationGroups,nativeExpiryNotificationContent};')();
const at=(y,m,d,h=8,mi=0)=>new Date(y,m-1,d,h,mi,0,0);
const prefs=r=>r.reminderSettings||{'1d':true,'7d':true,'30d':true,'45d':true,'90d':true,'3d':true};
const name=r=>r.recordName||r.productName||r.name||'';
const rec=(id,type,expiry,extra={})=>({id,recordType:type,recordName:id,productName:id,name:id,batchNumber:'B-'+id,expiryDate:expiry,currentQty:10,status:'active',...extra});
const build=(records,now,clock=()=>[9,0])=>helpers.buildNativeExpiryNotificationGroups(records,now,prefs,name,clock);

function testDigestGroupingOrderingAndDisplay(){
  const records=[
    rec('Stock-1d','Stock','2027-01-02',{reminderSettings:{'1d':true}}),
    rec('Stock-7d','Stock','2027-01-08',{reminderSettings:{'7d':true}}),
    rec('Stock-30d','Stock','2027-01-31',{reminderSettings:{'30d':true}}),
    rec('Stock-45d','Stock','2027-02-15',{reminderSettings:{'45d':true}}),
    rec('Stock-90d','Stock','2027-04-01',{reminderSettings:{'90d':true}}),
    rec('Equipment-1d','Equipment','2027-01-02',{currentQty:1,digestIdentifier:'EQ-01',reminderSettings:{'1d':true},recordEvent:'Expiry'}),
    rec('Equipment-7d','Equipment','2027-01-08',{currentQty:1,digestIdentifier:'EQ-07',reminderSettings:{'7d':true},recordEvent:'Expiry'}),
    rec('Equipment-90d','Equipment','2027-04-01',{currentQty:1,digestIdentifier:'EQ-90',reminderSettings:{'90d':true},recordEvent:'Expiry'}),
    rec('Certificate-1d','Certificate','2027-01-02',{currentQty:1,digestIdentifier:'CN-01',reminderSettings:{'1d':true},recordEvent:'Licence'}),
    rec('Certificate-7d','Certificate','2027-01-08',{currentQty:1,digestIdentifier:'CN-07',reminderSettings:{'7d':true},recordEvent:'Licence'}),
    rec('Certificate-45d','Certificate','2027-02-15',{currentQty:1,digestIdentifier:'PL-901',reminderSettings:{'45d':true},recordEvent:'Licence'}),
    rec('Certificate-90d','Certificate','2027-04-01',{currentQty:1,digestIdentifier:'FN-22',reminderSettings:{'90d':true},recordEvent:'Licence'})
  ];
  const groups=build(records,at(2027,1,1,8,0));
  const digest=groups.find(g=>g.date==='2027-01-01');
  assert.ok(digest,'All categories due on the same day must share one digest slot.');
  assert.equal(groups.filter(g=>g.date==='2027-01-01').length,1);
  assert.equal(digest.items.length,12);
  assert.deepEqual(digest.items.map(x=>x.recordType),['Stock','Stock','Stock','Stock','Stock','Equipment','Equipment','Equipment','Certificate','Certificate','Certificate','Certificate']);
  assert.deepEqual(digest.items.filter(x=>x.recordType==='Stock').map(x=>x.intervalDays),[1,7,30,45,90]);
  assert.deepEqual(digest.items.filter(x=>x.recordType==='Equipment').map(x=>x.intervalDays),[1,7,90]);
  assert.deepEqual(digest.items.filter(x=>x.recordType==='Certificate').map(x=>x.intervalDays),[1,7,45,90]);
  const message=helpers.nativeExpiryNotificationContent(digest);
  assert.equal(message.title,'MedStock Daily Digest (12 alerts)');
  assert.equal(message.body,'Stock: 5 | Equipment: 3 | Certificates: 4');
  assert.ok(message.largeBody.startsWith('STOCK\\n[1d] Stock-1d (B-Stock-1d)'));
  assert.ok(message.largeBody.indexOf('EQUIPMENT')>message.largeBody.indexOf('STOCK'));
  assert.ok(message.largeBody.indexOf('CERTIFICATES')>message.largeBody.indexOf('EQUIPMENT'));
  assert.ok(message.largeBody.includes('[1d] Equipment-1d (EQ-01)'));
  assert.ok(message.largeBody.includes('[45d] Certificate-45d (PL-901)'));
  assert.ok(!message.largeBody.includes('expires')&&!message.largeBody.includes('Expiry')&&!message.largeBody.includes('Licence'));
  const stockSection=message.largeBody.split('EQUIPMENT')[0];
  const stockLines=stockSection.split(String.fromCharCode(10)).filter(x=>/^\\[\\dd\\]/.test(x));
  assert.deepEqual(stockLines.map(x=>Number(x.match(/^\\[(\\d+)d\\]/)[1])),[1,7,30,45,90]);
  console.log('PASS daily digest grouping, Stock/Equipment/Certificates section order, interval order and exact preview text');
}

function testOnlyConfiguredThresholdsAndNonEmptyDaysAreScheduled(){
  const records=[
    rec('three-day-only','Stock','2027-01-04',{reminderSettings:{'3d':true}}),
    rec('disabled-1d','Stock','2027-01-02',{reminderSettings:{'1d':false}}),
    rec('zero-quantity','Stock','2027-01-02',{currentQty:0}),
    rec('archived-equipment','Equipment','2027-01-08',{archived:true,reminderSettings:{'7d':true}}),
    rec('one-real','Certificate','2027-01-08',{reminderSettings:{'7d':true}})
  ];
  const groups=build(records,at(2027,1,1,8,0));
  assert.equal(groups.length,1,'Days without any due items must not get a notification.');
  assert.equal(groups[0].date,'2027-01-01');
  assert.equal(groups[0].items.length,1);
  assert.equal(groups[0].items[0].recordType,'Certificate');
  assert.equal(helpers.nativeExpiryNotificationContent(groups[0]).body,'Certificates: 1');
  assert.equal(build([records[0]],at(2027,1,1,8,0)).length,0,'A date with no active 1/7/30/45/90-day items must not be scheduled.');
  console.log('PASS disabled stages, unsupported 3-day stage, archived and empty records are skipped; empty dates create no slot');
}

function testConfiguredTimeTodayWindowAndThirtySlotLimit(){
  const today=at(2027,1,1,8,0);
  const records=[];
  for(let i=0;i<45;i++){
    const due=new Date(2027,0,1+i,0,0,0,0);
    const expiry=new Date(due.getFullYear(),due.getMonth(),due.getDate()+1);
    const iso=expiry.getFullYear()+'-'+String(expiry.getMonth()+1).padStart(2,'0')+'-'+String(expiry.getDate()).padStart(2,'0');
    records.push(rec('item-'+i,'Stock',iso,{reminderSettings:{'1d':true}}));
  }
  const groups=build(records,today,()=>[10,15]);
  assert.equal(groups.length,30,'The upcoming queue must never exceed 30 scheduled days.');
  assert.equal(groups[0].date,'2027-01-01');
  assert.equal(groups[0].at.getHours(),10);
  assert.equal(groups[0].at.getMinutes(),15);
  assert.equal(groups[29].date,'2027-01-30');
  const afterTime=build([rec('today-passed','Stock','2027-01-02',{reminderSettings:{'1d':true}})],at(2027,1,1,10,16),()=>[10,15]);
  assert.equal(afterTime.length,0,'Do not schedule today after the configured alert time has passed.');
  console.log('PASS configured alert time, today cutoff, rolling 30-day window and hard 30-slot cap');
}

function testSchedulerCancelsLegacyQueueAndSchedulesOnlyDigestSlots(){
  const scheduler=extract('async function scheduleNativeExpiryNotificationsRun(){','let notificationPermissionFlowStarted=false;');
  const cancel=scheduler.indexOf('await cancelManagedNativePendingNotifications(plugin,previous,true)');
  const build=scheduler.indexOf('buildNativeExpiryNotificationGroups(');
  const schedule=scheduler.indexOf('plugin.schedule({notifications})');
  assert.ok(cancel>=0&&build>cancel&&schedule>build,'Cancel and verify the old Android queue before building and scheduling the digest queue.');
  assert.ok(scheduler.includes('groups.slice(0,30)'));
  assert.ok(scheduler.includes('medstock-daily-digest-'));
  assert.ok(scheduler.includes('digest:true'));
  assert.ok(!scheduler.includes('medstock-daily-check'));
  assert.ok(!scheduler.includes('medstock-catchup-'));
  assert.ok(!scheduler.includes('planMissedReminders('));
  assert.ok(!scheduler.includes('groups.slice(0,400)'));
  assert.ok(!scheduler.includes('schedule:{on:'));
  assert.ok(html.includes('queueNativeNotificationRefresh();'));
  assert.ok(html.includes('record.serialNumber||record.serialNo||record.assetId||record.equipmentId||record.equipmentCode'));
  assert.ok(html.includes('record.certificateNumber||record.certificateNo||record.referenceNumber||record.referenceNo||record.certificateRef||record.certRef'));
  assert.ok(html.includes("const lines=[type==='Certificate'?'CERTIFICATES':type.toUpperCase()]"));
  assert.ok(html.includes('function saveLocalWorkspace(')&&html.includes('queueNativeNotificationRefresh();')&&html.includes("window.addEventListener('pageshow',()=>queueNativeNotificationRefresh())"));
  console.log('PASS old individual/daily/catch-up reminders are removed before scheduling; only max-30 digest slots remain');
}

function testDigestPreviewAndExpandedContentOmitEmptyCategories(){
  const content=helpers.nativeExpiryNotificationContent({items:[
    {recordType:'Stock',name:'Paracetamol',batch:'P-1',expiryDate:'2027-01-02',intervalDays:1},
    {recordType:'Stock',name:'Amoxicillin',batch:'A-1',expiryDate:'2027-01-08',intervalDays:7}
  ]});
  assert.equal(content.title,'MedStock Daily Digest (2 alerts)');
  assert.equal(content.body,'Stock: 2');
  assert.ok(content.largeBody.startsWith('STOCK\n[1d] Paracetamol (P-1)\n[7d] Amoxicillin (A-1)'));
  assert.ok(!content.largeBody.includes('EQUIPMENT'));
  assert.ok(!content.largeBody.includes('CERTIFICATES'));
  console.log('PASS digest preview omits zero-count categories and expanded text lists due items');
}

testDigestGroupingOrderingAndDisplay();
testOnlyConfiguredThresholdsAndNonEmptyDaysAreScheduled();
testConfiguredTimeTodayWindowAndThirtySlotLimit();
testSchedulerCancelsLegacyQueueAndSchedulesOnlyDigestSlots();
testDigestPreviewAndExpandedContentOmitEmptyCategories();
