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
const helperSource=extract('function nativeExpiryReminderEvents(','function formatNativeExpiryDate(');
const contentSource=extract('function nativeExpiryNotificationContent(','let nativeNotificationActionListener');
const planSource=extract("const REMINDER_LOG_KEY='medstock-alert-reminder-log-v1';",'async function scheduleNativeExpiryNotificationsRun(){');
const helpers=new Function(helperSource+'\n'+contentSource+'\n'+planSource+
  '\nreturn {nativeExpiryReminderEvents,buildNativeExpiryNotificationGroups,nativeExpiryNotificationContent,nativeDigestNeedsRefresh,mergeNativeExpiryNotificationItems,planMissedReminders,reconcilePendingCatchupQueue,recoverPendingCatchupEventKeys};')();
const at=(y,m,d,h=8,mi=0)=>new Date(y,m-1,d,h,mi,0,0);
const prefs=()=>({'1d':true,'7d':true,'30d':true,'45d':true,'90d':true});
const name=r=>r.recordName||r.productName||r.name||'';
const rec=(id,type,expiry,extra={})=>({id,recordType:type,recordName:id,productName:id,name:id,batchNumber:'B-'+id,expiryDate:expiry,currentQty:10,status:'active',reminderSettings:prefs(),...extra});
const build=(records,now,clock=()=>[9,0])=>helpers.buildNativeExpiryNotificationGroups(records,now,prefs,name,clock);
const plan=(records,now,notifications={})=>helpers.planMissedReminders(now,records,prefs,name,()=>[9,0],{},notifications);

function testEveryThresholdAndAllThreeRecordTypes(){
  const records=['Stock','Equipment','Certificate'].map(type=>rec(type,type,'2027-04-01',{digestIdentifier:type+'-REF'}));
  const groups=build(records,at(2027,1,1,8,0));
  assert.equal(groups.length,7,'90/45/30/7/1-day, expiry-day and after-expiry dates must all be scheduled.');
  assert.deepEqual(groups.map(group=>group.date),[
    '2027-01-01','2027-02-15','2027-03-02','2027-03-25','2027-03-31','2027-04-01','2027-04-02'
  ]);
  for(const group of groups)assert.equal(group.items.length,3,'Stock, equipment and certificates due on a day share one notification.');
  assert.deepEqual(groups.map(group=>group.items[0].eventCode),['90','45','30','7','1','expiry','after']);
  assert.ok(groups.every(group=>group.at.getHours()===9&&group.at.getMinutes()===0),'Use the saved local reminder clock.');
  console.log('PASS: every reminder date and all three record types at 09:00 local time');
}

function testCatchupForNewlyAddedItemsIsSinglePerItem(){
  const item=rec('new-89-day','Stock','2027-03-31');
  const result=plan([item],at(2027,1,1,10,0));
  assert.equal(result.items.length,1,'A new record with a passed 90-day reminder gets one catch-up item.');
  assert.deepEqual(result.items[0].missedStages,['90-day reminder']);
  assert.equal(result.items[0].kind,'catchup');
  assert.ok(result.next['Stock|new-89-day|2027-03-31|90']>0,'A catch-up must remain pending, not be marked delivered before Android fires it.');
  const nearExpiry=rec('new-near-expiry','Equipment','2027-01-08');
  const combined=plan([nearExpiry],at(2027,1,1,10,0));
  assert.equal(combined.items.length,1,'Several missed thresholds for one item collapse into one catch-up.');
  assert.deepEqual(combined.items[0].missedStages,['90-day reminder','45-day reminder','30-day reminder','7-day reminder']);
  const message=helpers.nativeExpiryNotificationContent({items:combined.items});
  assert.ok(message.largeBody.includes('[catch-up 90d, 45d, 30d, 7d]'));
  assert.ok(!message.largeBody.includes('missed while the app was closed'));
  console.log('PASS: fake-clock catch-up for newly added 89-day items; one notification per item');
}

function testPendingDueReminderIsNotTreatedAsMissedOrCancelled(){
  const item=rec('pending-due','Certificate','2027-03-31');
  const due=helpers.nativeExpiryReminderEvents([item],prefs,name,()=>[9,0]).find(event=>event.eventCode==='90');
  const pending={id:123,extra:{source:'medstock-alert',date:due.date,batchIds:[item.id],eventKeys:[due.eventKey]},schedule:{at:due.at}};
  const pendingPlan=plan([item],at(2027,1,1,10,0),{pendingNotifications:[pending]});
  assert.equal(pendingPlan.items.length,0,'A due alarm still pending with Android must not create a catch-up.');
  assert.ok(pendingPlan.next[due.eventKey]>0);
  const deliveredPlan=plan([item],at(2027,1,1,10,0),{triggeredNotifications:[pending]});
  assert.equal(deliveredPlan.items.length,0,'A reminder already delivered must not repeat.');
  assert.ok(deliveredPlan.next[due.eventKey]<0);
  const simulated=helpers.planMissedReminders(at(2027,1,1,10,0),[item],prefs,name,()=>[9,0],{[due.eventKey]:due.at.getTime()},{ });
  assert.equal(simulated.items.length,0,'A reminder logged as previously scheduled is not a newly added missed reminder.');
  assert.ok(simulated.next[due.eventKey]>0,'Previously queued reminders remain pending until Android reports delivery.');
  console.log('PASS: due-but-pending, delivered and previously scheduled reminders are preserved and not duplicated');
}

function testPendingCatchupQueuePersistsAcrossFreshAppContexts(){
  const queueSource=extract("const REMINDER_LOG_KEY='medstock-alert-reminder-log-v1';",'function reconcilePendingCatchupQueue(');
  const store=new Map();
  const storage={
    getItem(key){return store.has(key)?store.get(key):null;},
    setItem(key,value){store.set(key,String(value));},
    removeItem(key){store.delete(key);}
  };
  const createQueue=()=>new Function('localStorage',queueSource+
    '\nreturn {readPendingCatchupQueue,writePendingCatchupQueue};')(storage);
  const firstContext=createQueue();
  firstContext.writePendingCatchupQueue({eventKeys:['event-a','event-b','event-a'],scheduledAt:1800000000000});
  const afterRestart=createQueue().readPendingCatchupQueue();
  assert.deepEqual(afterRestart.eventKeys,['event-a','event-b'],'Catch-up event keys must survive a new app context and be deduplicated.');
  assert.equal(afterRestart.scheduledAt,1800000000000,'The pending retry time must survive a new app context.');
  createQueue().writePendingCatchupQueue({eventKeys:[],scheduledAt:0});
  assert.equal(storage.getItem('medstock-alert-pending-catchups-v1'),null,'An empty queue must remove its separate local storage entry.');
  assert.ok(html.includes("for(const key of [KEY,NATIVE_NOTIFICATION_IDS_KEY,REMINDER_LOG_KEY,PENDING_CATCHUP_KEY"));
  assert.ok(html.includes('localStorage.removeItem(PENDING_CATCHUP_KEY);'),'Full local-data deletion and reset paths must clear the catch-up queue.');
  console.log('PASS: catch-up queue persistence across fresh app contexts and explicit local-data reset');
}

function testPendingCatchupQueueSurvivesRefreshAndMergesRapidAdds(){
  const now=at(2027,1,1,10,0);
  const first=rec('rapid-1','Stock','2027-03-31');
  const second=rec('rapid-2','Stock','2027-03-31');
  const third=rec('rapid-3','Stock','2027-03-31');
  const firstPlan=plan([first],now);
  let queue=helpers.reconcilePendingCatchupQueue([],firstPlan.items,[first],prefs,name,()=>[9,0],new Set(),now);
  assert.equal(queue.items.length,1);
  const secondPlan=plan([first,second],now,{pendingCatchupEventKeys:queue.eventKeys});
  queue=helpers.reconcilePendingCatchupQueue(queue.eventKeys,secondPlan.items,[first,second],prefs,name,()=>[9,0],new Set(),now);
  assert.equal(queue.items.length,2,'A second medicine must merge with the first queued catch-up.');
  assert.equal(queue.eventKeys.length,new Set(queue.eventKeys).size,'Catch-up event keys must be unique.');
  const thirdPlan=plan([first,second,third],now,{pendingCatchupEventKeys:queue.eventKeys});
  queue=helpers.reconcilePendingCatchupQueue(queue.eventKeys,thirdPlan.items,[first,second,third],prefs,name,()=>[9,0],new Set(),now);
  assert.equal(queue.items.length,3,'A third rapid add must retain all three medicines.');
  const repeatPlan=plan([first,second,third],now,{pendingCatchupEventKeys:queue.eventKeys});
  assert.equal(repeatPlan.items.length,0,'An app refresh must not create duplicate catch-up items.');
  const delivered=helpers.reconcilePendingCatchupQueue(queue.eventKeys,[],[first,second,third],prefs,name,
    ()=>[9,0],new Set(queue.eventKeys),now);
  assert.deepEqual(delivered.eventKeys,[],'A queue item is removed only after Android reports its event as triggered.');
  assert.deepEqual(delivered.items,[]);
  const activeOnly=helpers.reconcilePendingCatchupQueue(queue.eventKeys,[],[
    first,{...second,status:'archived'}, {...third,currentQty:0}
  ],prefs,name,()=>[9,0],new Set(),now);
  assert.deepEqual(activeOnly.items.map(item=>item.batchId),['rapid-1'],
    'Archived and zero-stock items must be removed from the pending queue.');
  const deletedRecord=rec('rapid-deleted','Stock','2027-03-31');
  const deletedEvent=helpers.nativeExpiryReminderEvents([deletedRecord],prefs,name,()=>[9,0]).find(event=>event.eventCode==='90');
  const deletedQueue=helpers.reconcilePendingCatchupQueue([deletedEvent.eventKey],[],[],prefs,name,()=>[9,0],new Set(),now);
  assert.deepEqual(deletedQueue.eventKeys,[],'Physically deleted records must be removed from the pending queue.');
  console.log('PASS: persistent catch-up queue merges three rapid adds, survives refresh, deduplicates, and prunes deleted, archived and zero-stock records');
}

function testLegacyNegativeLogsAndPendingAlarmsAreRecovered(){
  const now=at(2027,1,1,10,0);
  const medicine=rec('legacy-lost','Stock','2027-03-31');
  const event=helpers.nativeExpiryReminderEvents([medicine],prefs,name,()=>[9,0]).find(item=>item.eventCode==='90');
  const oldLog={[event.eventKey]:-event.at.getTime()};
  const restored=helpers.recoverPendingCatchupEventKeys([],[],[medicine],prefs,name,()=>[9,0],new Set(),oldLog,now);
  assert.deepEqual(restored,[event.eventKey],
    'Negative reminder entries written by the old app must be recovered unless Android confirms delivery.');
  const delivered=helpers.recoverPendingCatchupEventKeys([],[],[medicine],prefs,name,()=>[9,0],new Set([event.eventKey]),oldLog,now);
  assert.deepEqual(delivered,[],'Android-triggered reminders must not be queued again.');
  const pending={id:612,extra:{source:'medstock-alert',eventKeys:[event.eventKey]}};
  const fromPending=helpers.recoverPendingCatchupEventKeys([], [pending], [medicine],prefs,name,()=>[9,0],new Set(),{},now);
  assert.deepEqual(fromPending,[event.eventKey],'Due but pending Android alarms must be adopted by the durable queue.');
  const pruned=helpers.recoverPendingCatchupEventKeys([event.eventKey],[],[{...medicine,status:'archived'}],
    prefs,name,()=>[9,0],new Set(),oldLog,now);
  assert.deepEqual(pruned,[],'Archived records must not be recovered.');
  console.log('PASS: legacy negative logs and due pending Android alarms are recovered without duplicating delivered reminders');
}

function testAllFutureDatesArePlannedWithoutThirtyDayCap(){
  const records=[];
  for(let i=0;i<50;i++){
    const date=new Date(2027,3,1+i);
    const expiry=date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
    records.push(rec('long-range-'+i,'Stock',expiry));
  }
  const groups=build(records,at(2027,1,1,8,0));
  assert.ok(groups.length>30,'The scheduler must retain every future date, not only the next 30 days.');
  console.log('PASS: full future schedule exceeds 30 dates without truncation');
}

function testDigestFormattingAndCategoryOrdering(){
  const content=helpers.nativeExpiryNotificationContent({items:[
    {recordType:'Stock',name:'Fire NOC',identifier:'FN-22',intervalDays:90},
    {recordType:'Equipment',name:'Vaccine Fridge',identifier:'EQ-04',intervalDays:1},
    {recordType:'Certificate',name:'Pharmacy License',identifier:'PL-901',intervalDays:7},
    {recordType:'Stock',name:'Paracetamol',batch:'P-1',intervalDays:1},
    {recordType:'Equipment',name:'Air Conditioner',identifier:'EQ-05',intervalDays:45}
  ]});
  assert.equal(content.title,'MedStock Daily Digest (5 alerts)');
  assert.equal(content.largeBody,[
    '[1d] Vaccine Fridge (EQ-04), Paracetamol (P-1)',
    '[7d] Pharmacy License (PL-901)',
    '[45d] Air Conditioner (EQ-05)',
    '[90d] Fire NOC (FN-22)'
  ].join('\n'),'All three record types must be combined and sorted by due-day priority, not category.');
  assert.equal(content.body,content.largeBody,'The collapsed notification body must use the same day-first name-and-ID summary.');
  assert.ok(!content.largeBody.includes('STOCK')&&!content.largeBody.includes('EQUIPMENT')&&!content.largeBody.includes('CERTIFICATES'));
  assert.ok(!content.largeBody.includes('Stock:')&&!content.largeBody.includes('Equipment:')&&!content.largeBody.includes('Certificates:'));
  console.log('PASS: one combined digest sorts all record types by due days and shows names plus identifiers only');
}

function testRequestedSixAlertDigestTextAndNearestDueFirst(){
  const records=[
    rec('B123','Stock','2027-01-02',{recordName:'Paracetamol',batchNumber:'B123'}),
    rec('A405','Stock','2027-01-02',{recordName:'Amoxicillin',batchNumber:'A405'}),
    rec('C88','Stock','2027-01-08',{recordName:'Cetirizine',batchNumber:'C88'}),
    rec('EQ-04','Equipment','2027-01-31',{recordName:'Vaccine Fridge',digestIdentifier:'EQ-04'}),
    rec('PL-901','Certificate','2027-02-15',{recordName:'Pharmacy License',digestIdentifier:'PL-901'}),
    rec('FN-22','Certificate','2027-04-01',{recordName:'Fire NOC',digestIdentifier:'FN-22'})
  ];
  const group=build(records,at(2027,1,1,8,0)).find(item=>item.date==='2027-01-01');
  assert.ok(group,'The six due reminder events should be combined into one daily digest.');
  const content=helpers.nativeExpiryNotificationContent(group);
  const expected=[
    '[1d] Paracetamol (B123), Amoxicillin (A405)',
    '[7d] Cetirizine (C88)',
    '[30d] Vaccine Fridge (EQ-04)',
    '[45d] Pharmacy License (PL-901)',
    '[90d] Fire NOC (FN-22)'
  ].join('\n');
  assert.equal(content.title,'MedStock Daily Digest (6 alerts)');
  assert.equal(content.body,expected,'The notification body must contain only day groups, names and batch/record identifiers.');
  assert.equal(content.largeBody,expected,'The expanded notification must show the same combined day-first layout.');
  assert.equal(group.items.length,6,'All six records must remain in one scheduled digest.');
  console.log('PASS: six-alert combined digest exact day-first text, identifiers and single-notification grouping');
}

function testCatchupWordingIsGrammatical(){
  const source=extract('function catchupReminderDetail(','function getAlertStages(batch){');
  const helper=new Function('dayLabel',source+';return catchupReminderDetail;')(
    n=>Math.abs(n)+' '+(Math.abs(n)===1?'day':'days'));
  assert.equal(helper({missedStages:['1-day reminder']},1),
    'Catch-up reminder: The 1-day reminder is ready for review. 1 day remains before expiry.');
  assert.equal(helper({missedStages:['90-day reminder']},89),
    'Catch-up reminder: The 90-day reminder is ready for review. 89 days remain before expiry.');
  assert.equal(helper({missedStages:['90-day reminder','45-day reminder']},40),
    'Catch-up reminder: These reminder stages are ready for review (90-day, 45-day). 40 days remain before expiry.');
  assert.ok(html.includes("'Only '+dayLabel(days)+(Math.abs(Number(days))===1?' remains':' remain')+'. Review urgently and apply FEFO;"),
    'The urgent one-day stock alert must use “remains”, while plural alerts use “remain”.');
  assert.ok(!html.includes('90-day reminder were missed'));
  assert.ok(!html.includes('missed while the app was closed'));
  console.log('PASS: singular one-day and plural multi-day reminder grammar');
}
function testSameInAppTitlesAndNoStockOnlyDuplicate(){
  const today='2027-01-01';
  const stockSource=extract('function getAlertStages(batch){','function getRecordAlertStages(');
  const recordSource=extract('function getRecordAlertStages(','\n  async function generateAlerts(options={}){');
  const daysBetween=(a,b)=>Math.round((b.getTime()-a.getTime())/86400000);
  const dateObj=value=>new Date(String(value)+'T00:00:00');
  const iso=value=>value.getFullYear()+'-'+String(value.getMonth()+1).padStart(2,'0')+'-'+String(value.getDate()).padStart(2,'0');
  const stock=new Function('state','remainingDays','dateObj','todayISO','iso','reminderSettingsFor',
    stockSource+';return getAlertStages;')(
      {alerts:[]},batch=>daysBetween(dateObj(today),dateObj(batch.expiryDate)),dateObj,()=>today,iso,prefs
    );
  const records=new Function('state','daysBetween','dateObj','todayISO','reminderSettingsFor',
    recordSource+';return getRecordAlertStages;')(
      {alerts:[]},daysBetween,dateObj,()=>today,prefs
    );
  for(const [remaining,expected] of [[90,'90d'],[45,'45d'],[30,'30d'],[7,'7d'],[1,'1d'],[0,'expired'],[-1,'expired']]){
    const expiry=iso(new Date(dateObj(today).getTime()+remaining*86400000));
    const stockStages=stock({id:'stock-'+remaining,expiryDate:expiry,currentQty:10,status:'active'});
    const itemStages=records('Equipment',{id:'equipment-'+remaining,name:'Equipment'},'Expiry',expiry);
    const certStages=records('Certificate',{id:'cert-'+remaining,name:'Certificate'},'Expiry',expiry);
    const stockTitle=stockStages[0]?.label;
    assert.equal(itemStages[0]?.label,stockTitle,'Equipment reminder title must match Stock for '+remaining+' days.');
    assert.equal(certStages[0]?.label,stockTitle,'Certificate reminder title must match Stock for '+remaining+' days.');
    assert.equal(stockStages.length,1,'Stock must produce only one active stage for '+remaining+' days.');
    assert.equal(itemStages.length,1);
    assert.equal(certStages.length,1);
  }
  assert.ok(!stock({id:'stock-seven',expiryDate:'2027-01-08',currentQty:10,status:'active'}).some(stage=>stage.key==='urgent7'),
    'The stock-only urgent7 alert must not duplicate the regular seven-day reminder.');
  console.log('PASS: identical in-app expiry reminder titles and one stage per item across Stock, Equipment and Certificates');
}

function testPendingDigestRefreshesWhenMedicineNameChanges(){
  const eventKeys=['stock-b123-1d'];
  const dueAt=new Date('2027-01-01T09:00:00.000Z');
  const oldContent=helpers.nativeExpiryNotificationContent({items:[
    {name:'Old Medicine Name',identifier:'B123',intervalDays:1}
  ]});
  const existing={id:123,title:oldContent.title,body:oldContent.body,largeBody:oldContent.largeBody,
    schedule:{at:dueAt},extra:{source:'medstock-alert',eventKeys}};
  assert.equal(helpers.nativeDigestNeedsRefresh(existing,eventKeys,oldContent,dueAt),false,
    'An unchanged pending digest must not be rescheduled.');
  const renamedContent=helpers.nativeExpiryNotificationContent({items:[
    {name:'Renamed Medicine',identifier:'B123',intervalDays:1}
  ]});
  assert.equal(helpers.nativeDigestNeedsRefresh(existing,eventKeys,renamedContent,dueAt),true,
    'A pending digest must refresh when the medicine display name changes even if event IDs stay the same.');
  const updated={...existing,title:renamedContent.title,body:renamedContent.body,largeBody:renamedContent.largeBody};
  assert.equal(helpers.nativeDigestNeedsRefresh(updated,eventKeys,renamedContent,dueAt),false,
    'Once updated, the pending digest must remain stable on later refreshes.');
  console.log('PASS: renamed medicine refreshes the existing pending Android digest without duplicating its event.');
}

function testPendingDigestRefreshesWhenReminderTimeChanges(){
  const eventKeys=['stock-b123-1d'];
  const content=helpers.nativeExpiryNotificationContent({items:[
    {name:'Paracetamol',identifier:'B123',intervalDays:1}
  ]});
  const nineAM=new Date('2027-01-01T09:00:00.000Z');
  const sixThirtyPM=new Date('2027-01-01T18:30:00.000Z');
  const existing={id:124,title:content.title,body:content.body,largeBody:content.largeBody,
    schedule:{at:nineAM},extra:{source:'medstock-alert',eventKeys}};
  assert.equal(helpers.nativeDigestNeedsRefresh(existing,eventKeys,content,nineAM),false,
    'An unchanged reminder time must not reschedule the pending digest.');
  assert.equal(helpers.nativeDigestNeedsRefresh(existing,eventKeys,content,sixThirtyPM),true,
    'Changing the saved reminder time from 09:00 to 18:30 must update the pending notification.');
  const updated={...existing,schedule:{at:sixThirtyPM}};
  assert.equal(helpers.nativeDigestNeedsRefresh(updated,eventKeys,content,sixThirtyPM),false,
    'After the pending reminder is updated to 18:30 it must remain stable.');
  console.log('PASS: changing reminder time from 09:00 to 18:30 refreshes the pending Android digest schedule.');
}

function testDuplicateDigestRecordsAndCatchupCountOnce(){
  const duplicate=rec('same-batch-id','Stock','2027-04-01',{batchNumber:'B-SAME'});
  const duplicateGroups=build([duplicate,{...duplicate}],at(2027,1,1,8,0));
  const duplicateGroup=duplicateGroups.find(group=>group.date==='2027-01-01');
  assert.ok(duplicateGroup,'The duplicated source records must produce the expected reminder group.');
  assert.equal(duplicateGroup.items.length,1,'Duplicate copies of the same stock batch must appear only once.');
  assert.equal(helpers.nativeExpiryNotificationContent(duplicateGroup).title,'MedStock Daily Digest (1 alert)',
    'The digest alert count must reflect unique stock batches, not duplicate source rows.');

  const record=rec('catchup-overlap','Stock','2027-01-02',{batchNumber:'B-OVERLAP'});
  const records=[record],now=at(2027,1,1,9,0),clock=()=>[18,30];
  const normalGroup=build(records,now,clock).find(group=>group.date==='2027-01-01');
  assert.ok(normalGroup&&normalGroup.items.length===1,'The same item must have its future 1-day reminder in today’s digest.');
  const missed=helpers.planMissedReminders(now,records,prefs,name,clock,{},{});
  const catchup=helpers.reconcilePendingCatchupQueue([],missed.items,records,prefs,name,clock,new Set(),now);
  assert.equal(catchup.items.length,1,'Multiple missed stages for one record must be merged to one catch-up item.');
  assert.equal(catchup.items[0].recordKey,normalGroup.items[0].recordKey,
    'The catch-up and scheduled reminder must carry the same stable record identity.');
  const merged=helpers.mergeNativeExpiryNotificationItems(normalGroup.items,catchup.items);
  assert.equal(merged.length,1,'A catch-up for an item already present in today’s digest must not count it a second time.');
  assert.equal(helpers.nativeExpiryNotificationContent({items:merged}).title,'MedStock Daily Digest (1 alert)',
    'The combined daily digest must count the record once.');
  assert.equal(merged[0].kind,'digest','Keep the scheduled reminder as the visible entry when the same record also has catch-up stages.');
  console.log('PASS: duplicate records and catch-up/normal overlap count one alert per unique record in the daily digest.');
}

function testDigestUsesRealNewlinesAndNoLiteralBackslashN(){
  const message=helpers.nativeExpiryNotificationContent({items:[
    {recordType:'Stock',name:'Paracetamol',identifier:'B123',intervalDays:1},
    {recordType:'Stock',name:'Cetirizine',identifier:'C88',intervalDays:7},
    {recordType:'Equipment',name:'Vaccine Fridge',identifier:'EQ-04',intervalDays:30}
  ]}).largeBody;
  assert.equal(message.split(String.fromCharCode(10)).length,3,
    'Three due stages must render as three actual notification lines.');
  assert.ok(message.includes('[1d] Paracetamol (B123)'+String.fromCharCode(10)+'[7d] Cetirizine (C88)'),
    'The digest must separate day groups with real newline characters.');
  assert.equal(message.includes(String.fromCharCode(92)+'n'),false,
    'A notification must never display the two literal characters backslash+n.');
}

function testSavedRenameRefreshesNameFromCurrentProductRecord(){
  const state={
    products:[{id:'product-1',name:'Old Medicine Name'}],
    batches:[{id:'batch-1',productId:'product-1',batchNumber:'B123',expiryDate:'2027-01-02',currentQty:10,status:'active'}],
    equipment:[],certificates:[]
  };
  const productOf=batch=>state.products.find(product=>product.id===batch.productId)||{name:'Unknown'};
  const source=extract('function reminderRecords(){','function nativeExpiryReminderEvents(');
  const reminderRecords=new Function('state','productOf',source+';return reminderRecords;')(state,productOf);
  const oldRecords=reminderRecords();
  const oldGroup=build(oldRecords,at(2027,1,1,8,0)).find(group=>group.date==='2027-01-01');
  const oldContent=helpers.nativeExpiryNotificationContent(oldGroup);
  const existing={id:333,title:oldContent.title,body:oldContent.body,largeBody:oldContent.largeBody,
    schedule:{at:oldGroup.at},extra:{source:'medstock-alert',eventKeys:oldGroup.eventKeys}};
  state.products[0].name='Renamed Medicine';
  const renamedRecords=reminderRecords();
  assert.equal(renamedRecords[0].recordName,'Renamed Medicine',
    'Reminder generation must read the saved medicine name, not a stale queued snapshot.');
  const renamedGroup=build(renamedRecords,at(2027,1,1,8,0)).find(group=>group.date==='2027-01-01');
  const renamedContent=helpers.nativeExpiryNotificationContent(renamedGroup);
  assert.ok(renamedContent.body.includes('Renamed Medicine (B123)'));
  assert.equal(helpers.nativeDigestNeedsRefresh(existing,renamedGroup.eventKeys,renamedContent,renamedGroup.at),true,
    'The Android pending notification must be refreshed even when batch identity and alarm time are unchanged.');
  const saveSource=extract('async function saveLocalWorkspace(rollbackState=null){','function canManageCertificates(){');
  assert.ok(saveSource.includes('updateHeader();queueNativeNotificationRefresh();return true;'),
    'A successful inventory edit must queue Android notification reconciliation.');
}

function testSavedReminderTimePersistsAndReschedulesAndroidAlarm(){
  const source=extract('async function saveReminderTimePreferences(){','function fixReminderTiming(){');
  assert.ok(source.includes('state.settings.reminderTime=time;'),'The selected reminder time must update saved app state.');
  assert.ok(source.includes('await saveLocalWorkspace()'),'The selected reminder time must be persisted.');
  assert.ok(source.includes('if(!state.settings.deviceNotificationsEnabled)'),'Do not schedule reminders when device notifications are disabled.');
  assert.ok(source.includes('await scheduleNativeExpiryNotifications()'),'An enabled reminder time change must reconcile Android pending alarms immediately.');
  const group=build([rec('B123','Stock','2027-01-02')],at(2027,1,1,8,0),()=>[18,30])
    .find(item=>item.date==='2027-01-01');
  assert.equal(group.at.getHours(),18);
  assert.equal(group.at.getMinutes(),30);
  const content=helpers.nativeExpiryNotificationContent(group);
  const oldAt=at(2027,1,1,9,0),existing={id:124,title:content.title,body:content.body,
    largeBody:content.largeBody,schedule:{at:oldAt},extra:{source:'medstock-alert',eventKeys:group.eventKeys}};
  assert.equal(helpers.nativeDigestNeedsRefresh(existing,group.eventKeys,content,group.at),true,
    'A pending 09:00 alarm must be updated to 18:30.');
}

function testEightyDuplicateSourceRowsCountExactlyEighty(){
  const records=[];
  for(let i=0;i<80;i++){
    const item=rec('batch-'+i,'Stock','2027-04-01',{batchNumber:'B-'+i});
    records.push(item,{...item});
  }
  const group=build(records,at(2027,1,1,8,0)).find(item=>item.date==='2027-01-01');
  assert.ok(group);
  assert.equal(group.items.length,80,
    'Eighty unique medicine batches duplicated in the source must become eighty digest entries.');
  assert.equal(group.eventKeys.length,80,'The pending Android alarm must track each unique event once.');
  assert.equal(helpers.nativeExpiryNotificationContent(group).title,'MedStock Daily Digest (80 alerts)',
    'The displayed alert count must equal unique records, not raw duplicated rows.');
}

function testSchedulerReconcilesAndNeverCancelsDueAlarmsOnAppOpen(){
  const scheduler=extract('async function scheduleNativeExpiryNotificationsRun(){','let notificationPermissionFlowStarted=false;');
  assert.ok(scheduler.includes('planMissedReminders('),'The missed-reminder planner must be called.');
  assert.ok(scheduler.includes('readPendingCatchupQueue()')&&scheduler.includes('recoverPendingCatchupEventKeys(')&&scheduler.includes('reconcilePendingCatchupQueue(')&&scheduler.includes('writePendingCatchupQueue('),'Undelivered and legacy catch-ups must be persisted and reconciled on every refresh.');
  assert.ok(scheduler.includes('group.items=mergeNativeExpiryNotificationItems(group.items,catchupPlan.items)'), 'Normal and catch-up entries for the same record must merge instead of double-counting.');
  assert.ok(scheduler.includes('nativeDigestNeedsRefresh(existing,eventKeys,content,group.at)'), 'Pending digests must be reconciled against the saved reminder time.');
  assert.ok(scheduler.includes('plugin.update(')&&scheduler.includes('catchupEventKeys'),'An existing digest must be updated with merged catch-ups rather than replaced by only the newest item.');
  assert.ok(scheduler.includes('plugin.getPending()')&&scheduler.includes("plugin.getAll({state:'TRIGGERED'})"));
  assert.ok(scheduler.includes('existingAt<=nowTime&&!group.hasCatchup')&&scheduler.includes('existingAt<=nowTime&&group.hasCatchup'));
  assert.ok(scheduler.includes('if(obsolete.length)await plugin.cancel'));
  assert.ok(scheduler.includes('pendingCatchupKeys.has(key)')&&scheduler.includes('validEventKeys.has(key)'),'Queued catch-ups must be protected from refresh cancellation but pruned for inactive records.');
  assert.ok(scheduler.includes('return Number.isFinite(at)&&at>nowTime'));
  assert.ok(!scheduler.includes('cancelManagedNativePendingNotifications(plugin,previous,true)'));
  assert.ok(!scheduler.includes('groups.slice(0,30)'));
  assert.ok(!scheduler.includes('groups.slice(0,400)'));
  assert.ok(scheduler.includes('channelId:MEDSTOCK_NOTIFICATION_CHANNEL_ID')&&scheduler.includes('schedule:{at:group.at,allowWhileIdle:true}'));
  assert.ok(scheduler.includes('updates.slice(offset,offset+50)')&&scheduler.includes('additions.slice(offset,offset+50)'));
  assert.ok(html.includes("window.addEventListener('pageshow',()=>queueNativeNotificationRefresh())"));
  assert.ok(html.includes("function saveLocalWorkspace(")&&html.includes('updateHeader();queueNativeNotificationRefresh();return true;'));
  console.log('PASS: reconcile-only scheduler preserves pending due alarms and schedules future dates in chunks');
}

function testPermissionsHeadsUpAndAppUpdateRestoration(){
  assert.ok(html.includes("const MEDSTOCK_NOTIFICATION_CHANNEL_ID='medstock-expiry-alerts-heads-up-v3'"),'Use a fresh Android channel so existing installations receive the new heads-up sound and settings.');
  assert.ok(html.includes("sound:'medstock_notification.wav'"),'The heads-up channel must use its bundled notification sound.');
  assert.ok(html.includes('importance:5')&&html.includes('vibration:true'),'Android notification channel must use maximum importance and vibration for heads-up reminders.');
  assert.ok(html.includes('channelId:MEDSTOCK_NOTIFICATION_CHANNEL_ID'),'Every Android digest must use the high-importance notification channel.');
  assert.ok(html.includes('Warning: Android notifications are off'));
  assert.ok(html.includes('Warning: Alarms & reminders access is off'));
  assert.ok(html.includes('allow this special Android access so reminders can arrive at your saved time'));
  const resources=fs.readFileSync(path.join(__dirname,'add-android-resources.js'),'utf8');
  assert.ok(resources.includes('LocalNotificationRestoreReceiver'));
  assert.ok(resources.includes('android.intent.action.MY_PACKAGE_REPLACED'));
  assert.ok(resources.includes('android.permission.SCHEDULE_EXACT_ALARM'));
  assert.ok(resources.includes('android.permission.RECEIVE_BOOT_COMPLETED'));
  assert.ok(resources.includes("['raw/medstock_notification.wav', 'raw/medstock_notification.wav']"),'Android build must copy the notification sound into res/raw.');
  const sound=fs.readFileSync(path.join(root,'android-resources','raw','medstock_notification.wav'));
  assert.equal(sound.toString('ascii',0,4),'RIFF');
  assert.equal(sound.toString('ascii',8,12),'WAVE');
  console.log('PASS: channel, permission warnings and reboot/update restoration wiring');
}

function testInAppAlertsAreCoalescedAndNeutral(){
  assert.ok(html.includes("alert=>alert.batchId===batch.id&&alert.status==='new'"));
  assert.ok(html.includes("alert=>alert.recordType===recordType&&String(alert.recordId)===id&&alert.status==='new'"));
  assert.ok(html.includes('Catch-up reminder: '));
  assert.ok(!html.includes('were missed while the app was closed'));
  console.log('PASS: one current in-app alert per item and neutral catch-up wording');
}

function testDeviceTimezoneDrivesInAppDates(){
  const source=extract('const todayISO=','function isBatchExpiredOnDeviceDate');
  const today=new Function(source+';return todayISO;')();
  const previous=process.env.TZ;
  try{
    process.env.TZ='America/Los_Angeles';
    assert.equal(today(new Date('2027-01-01T00:30:00.000Z')),'2026-12-31',
      'The in-app business date must use the phone timezone, not the fixed India timezone.');
  }finally{
    if(previous===undefined)delete process.env.TZ;else process.env.TZ=previous;
  }
  console.log('PASS: in-app expiry dates use the device timezone');
}

testDeviceTimezoneDrivesInAppDates();
testEveryThresholdAndAllThreeRecordTypes();
testCatchupForNewlyAddedItemsIsSinglePerItem();
testPendingCatchupQueuePersistsAcrossFreshAppContexts();
testPendingCatchupQueueSurvivesRefreshAndMergesRapidAdds();
testLegacyNegativeLogsAndPendingAlarmsAreRecovered();
testPendingDueReminderIsNotTreatedAsMissedOrCancelled();
testAllFutureDatesArePlannedWithoutThirtyDayCap();
testDigestFormattingAndCategoryOrdering();
testRequestedSixAlertDigestTextAndNearestDueFirst();
testSameInAppTitlesAndNoStockOnlyDuplicate();
testCatchupWordingIsGrammatical();
testPendingDigestRefreshesWhenMedicineNameChanges();
testPendingDigestRefreshesWhenReminderTimeChanges();
testDuplicateDigestRecordsAndCatchupCountOnce();
testSchedulerReconcilesAndNeverCancelsDueAlarmsOnAppOpen();
testPermissionsHeadsUpAndAppUpdateRestoration();
testInAppAlertsAreCoalescedAndNeutral();
testDigestUsesRealNewlinesAndNoLiteralBackslashN();
testSavedRenameRefreshesNameFromCurrentProductRecord();
testSavedReminderTimePersistsAndReschedulesAndroidAlarm();
testEightyDuplicateSourceRowsCountExactlyEighty();
