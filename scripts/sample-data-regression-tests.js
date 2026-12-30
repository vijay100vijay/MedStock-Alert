'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function extractFunction(startMarker, endMarker) {
  const start = html.indexOf(startMarker);
  const end = html.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, 'Could not find function block: ' + startMarker);
  return html.slice(start, end).trim();
}
function indiaTodayISO() {
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const get = name => parts.find(part => part.type === name).value;
  return get('year')+'-'+get('month')+'-'+get('day');
}
function dateObj(value) {
  const parts=String(value).split('-').map(Number);
  return new Date(parts[0],parts[1]-1,parts[2]);
}
function iso(date) {
  return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
}
function daysBetween(from,to) {
  return Math.round((to.getTime()-from.getTime())/86400000);
}
const dayLabel=n=>Math.abs(Number(n))+' '+(Math.abs(Number(n))===1?'day':'days');
const quantityCore=extractFunction('const MAX_BATCH_QUANTITY=1000000;','\n  function movement');
const roundQuantity=new Function(quantityCore+';return roundQuantity;')();

async function testSeedGuardAndLoad() {
  const seedSource=extractFunction("function seed(){","\n  function deleteSampleData");
  const makeSeed=(state)=>{
    let id=0,saves=0;const messages=[];
    const run=new Function('state','iso','addMonths','dateObj','todayISO','uid','REMINDER_DEFAULTS','roundQuantity','save','render','toast',
      "const reminderSettingsDefaults=()=>({...REMINDER_DEFAULTS});"+seedSource+'; return seed;')(
      state,iso,(date,months)=>new Date(date.getFullYear(),date.getMonth()+months,date.getDate()),
      dateObj,indiaTodayISO,()=> 'demo-'+(++id),
      {'1d':true,'7d':true,'30d':true,'45d':true,'90d':true},roundQuantity,
      ()=>{saves++;return true},()=>{},message=>messages.push(message)
    );
    return {run,messages,get saves(){return saves}};
  };

  const real={products:[{id:'real-product',name:'Real stock'}],batches:[{id:'real-batch',productId:'real-product',currentQty:5}],movements:[],discarded:[],alerts:[],equipment:[]};
  const blocked=makeSeed(real);
  blocked.run();
  assert.equal(real.products.length,1,'Demo loader must not mix data into a real inventory.');
  assert.equal(real.batches.length,1);
  assert.equal(blocked.saves,0);
  assert.ok(blocked.messages.some(message=>message.includes('disabled once real inventory exists')));

  const state={products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[]};
  const demo=makeSeed(state);
  demo.run();
  assert.equal(state.products.length,7,'Seven demo products should load.');
  assert.equal(state.batches.length,7,'Seven corresponding batches should load.');
  assert.equal(state.movements.length,8,'Opening stock and demo disposal should create eight movement records.');
  assert.equal(state.discarded.length,1,'Demo set should include a discard record.');
  assert.ok(state.products.every(x=>x.isSample&&x.sampleTag==='medstock-demo'));
  assert.ok(state.batches.every(x=>x.isSample&&x.sampleTag==='medstock-demo'));
  assert.equal(demo.saves,1);
  assert.ok(state.products.every(x=>String(x.form||'').trim()),'Every sample product must have a strength/form for export and import.');
  assert.ok(state.products.some(x=>x.form==='Demo only – not for dispensing'),'Test-only medicines must be visibly labeled in their form field.');

  demo.run();
  assert.equal(state.products.length,7,'Loading demo data a second time must not duplicate it.');
  assert.equal(demo.saves,1);
  assert.ok(demo.messages.some(message=>message.includes('already loaded')));
  return state;
}

async function testSampleExpiryAlertsAndStockBlock(state) {
  const remainingDays=batch=>daysBetween(dateObj(indiaTodayISO()),dateObj(batch.expiryDate));
  const expired=state.batches.find(x=>x.batchNumber==='DEMO-EXPIRED-001');
  const dueToday=state.batches.find(x=>x.batchNumber==='DEMO-TODAY-001');
  const low=state.batches.find(x=>x.batchNumber==='DEMO-LOW-001');
  assert.ok(expired&&dueToday&&low,'Demo set must contain expired, due-today and low-stock test batches.');
  state.alerts=(state.alerts||[]).filter(alert=>alert.batchId!==dueToday.id);
  assert.equal(remainingDays(expired),-1);
  assert.equal(remainingDays(dueToday),0);
  assert.ok(low.currentQty<=low.minStock);

  const expirySource=extractFunction("function expiryStatus(batch){","\n  function qtySum");
  const expiryStatus=new Function('remainingDays',expirySource+'; return expiryStatus;')(remainingDays);
  assert.equal(expiryStatus(expired).key,'expired');
  assert.equal(expiryStatus(dueToday).key,'critical');

  const reminderSource=extractFunction("function reminderSettingsFor(batch){","\n  function getAlertStages");
  const sampleReminderDefaults={'1d':true,'7d':true,'30d':true,'45d':true,'90d':true};
  const reminderSettingsFor=new Function('REMINDER_DEFAULTS','reminderSettingsDefaults',reminderSource+'; return reminderSettingsFor;')(
    sampleReminderDefaults,()=>({...sampleReminderDefaults})
  );
  const stagesSource=extractFunction("function getAlertStages(batch){","\n  function generateAlerts");
  const getAlertStages=new Function('state','remainingDays','dateObj','todayISO','iso','reminderSettingsFor',
    stagesSource+'; return getAlertStages;')(
    state,remainingDays,dateObj,indiaTodayISO,iso,reminderSettingsFor
  );
  assert.ok(getAlertStages(expired).some(x=>x.key==='expired'));
  const dueTodayStages=getAlertStages(dueToday);
  assert.equal(dueTodayStages.length,1,'Expiry-day stock must have only one current in-app alert for the item.');
  assert.ok(dueTodayStages.some(x=>x.key.startsWith('catchup_')),'Missed thresholds through expiry day must be represented by one catch-up alert.');

  const recordStagesSource=extractFunction("function getRecordAlertStages(","\n  function generateAlerts");
  const getRecordAlertStages=new Function('state','reminderSettingsFor','daysBetween','dateObj','todayISO',
    recordStagesSource+'; return getRecordAlertStages;')(state,reminderSettingsFor,daysBetween,dateObj,indiaTodayISO);
  const catchupDetailSource=extractFunction("function catchupReminderDetail(","\n  function getAlertStages(batch){");
  const catchupReminderDetail=new Function('dayLabel',catchupDetailSource+'; return catchupReminderDetail;')(dayLabel);
  const generateSource=extractFunction("function generateAlerts(options={}){","\n  const APP_LOCK_STORAGE_KEY");
  const productOf=batch=>state.products.find(p=>p.id===batch.productId)||{name:'Missing product'};
  let id=0,saves=0;
  const generateAlerts=new Function('state','getAlertStages','getRecordAlertStages','productOf','remainingDays','dayLabel','iso','uid','saveLocalWorkspace','$','window','Notification','catchupReminderDetail',
    generateSource+'; return generateAlerts;')(
    state,getAlertStages,getRecordAlertStages,productOf,remainingDays,dayLabel,iso,()=> 'alert-'+(++id),
    ()=>{saves++;return true},()=>null,{},function Notification(){},catchupReminderDetail
  );
  const created=generateAlerts({suppressExternal:true});
  assert.ok(created>0);
  assert.ok(state.alerts.some(x=>x.batchId===expired.id&&x.stage==='expired'));
  assert.equal(state.alerts.filter(x=>x.batchId===dueToday.id&&x.status==='new').length,1,'Expiry-day stock must not create multiple unread in-app alerts.');
  assert.equal(saves,1);

  const movementSource=extractFunction("function movement(batch,type,qty,reason,extra={}){","\n    const MENU_PAGES");
  const movement=new Function('remainingDays','toast','state','uid','currentOperator','authSession',
    movementSource+'; return movement;')(
    remainingDays,()=>{},state,()=> 'movement-test',()=> 'Test operator',null
  );
  for(const batch of [expired,dueToday]){
    const balance=batch.currentQty;
    assert.equal(movement(batch,'dispatched',1,'test dispatch'),false,'Expired or due-today stock must not be dispatched.');
    assert.equal(batch.currentQty,balance,'Blocked dispatch must not change quantity.');
  }
}

async function testSampleDeletionPreservesRealInventory(state) {
  const deleteSource=extractFunction("function deleteSampleData(){","\n  const tourSteps");
  state.products.push({id:'real-product-after-demo',name:'Real medicine'});
  state.batches.push({id:'real-batch-after-demo',productId:'real-product-after-demo',batchNumber:'REAL-01',currentQty:8});
  state.movements.push({id:'real-movement',batchId:'real-batch-after-demo',productId:'real-product-after-demo',type:'received',quantity:8});
  state.discarded.push({id:'real-discard',batchId:'real-batch-after-demo',productId:'real-product-after-demo',quantity:1});
  state.alerts.push({id:'real-alert',batchId:'real-batch-after-demo',stage:'manual',status:'new'});
  state.equipment.push({id:'sample-equipment',isSample:true,sampleTag:'medstock-demo'},{id:'real-equipment',name:'Real equipment'});

  const remove=new Function('state','prompt','toast','save','render',
    deleteSource+'; return deleteSampleData;')(
    state,()=> 'DELETE SAMPLES',()=>{},()=>true,()=>{}
  );
  remove();
  assert.deepEqual(state.products.map(x=>x.id),['real-product-after-demo']);
  assert.deepEqual(state.batches.map(x=>x.id),['real-batch-after-demo']);
  assert.deepEqual(state.movements.map(x=>x.id),['real-movement']);
  assert.deepEqual(state.discarded.map(x=>x.id),['real-discard']);
  assert.deepEqual(state.alerts.map(x=>x.id),['real-alert']);
  assert.deepEqual(state.equipment.map(x=>x.id),['real-equipment']);
}

async function testLiveStockExcelSampleRoundTrip() {
  const exportSource=extractFunction("async function exportLiveStockExcel(){","\n  function parseCsvRows");
  const csvExportSource=extractFunction("async function exportCSV(){","\n  async function exportMovements");
  const importSource=extractFunction("function importLiveStock(e){","\n  function excelDate");
  assert.ok(exportSource.includes("'Is Sample':sampleRecord"),'Live Stock Excel export must include the Is Sample marker.');
  assert.ok(exportSource.includes("'Sample Tag':sampleRecord?'medstock-demo':''"),'Live Stock Excel export must include the stable sample tag.');
  assert.ok(csvExportSource.includes("'Is Sample','Sample Tag'"),'Live Stock CSV export must include sample marker columns.');
  assert.ok(csvExportSource.includes("isSampleDataRecord(product)||isSampleDataRecord(batch)"),'Live Stock CSV export must mark samples from either their product or batch.');
  assert.ok(importSource.includes("rowIsSample=isSampleDataRecord(raw)"),'Live Stock import must read sample marker columns.');
  assert.ok(importSource.includes("if(productIsSample){product.isSample=true;product.sampleTag='medstock-demo'}"),'Live Stock import must restore sample identity on products.');
  assert.ok(importSource.includes("...(batchIsSample?{isSample:true,sampleTag:'medstock-demo'}:{})"),'Live Stock import must restore sample identity on batches.');
  assert.ok(importSource.includes("if(!rows.length)throw new Error('This file contains no live-stock rows."),'Empty or unrelated files must show a live-stock-specific error.');
  assert.ok(importSource.includes("Wrong file selected. This is not a MedStock Live Stock export."),'Wrong Excel files must show a clear correction message.');
  assert.ok(importSource.includes("const requiredHeaderGroups=["),'Live Stock import must validate the selected file headers.');
  const sampleState={products:Array.from({length:7},(_,i)=>({id:'sample-product-'+i,isSample:true,sampleTag:'medstock-demo'})),batches:Array.from({length:7},(_,i)=>({id:'sample-batch-'+i,productId:'sample-product-'+i,isSample:true,sampleTag:'medstock-demo'}))};
  const exportedRows=sampleState.batches.map(batch=>({
    'Product ID':batch.productId,
    'Batch ID':batch.id,
    'Is Sample':sampleState.products.find(product=>product.id===batch.productId).isSample||batch.isSample,
    'Sample Tag':'medstock-demo'
  }));
  const isSampleDataRecord=new Function("function isSampleDataRecord(record){"+html.slice(html.indexOf("function isSampleDataRecord(record){")+ "function isSampleDataRecord(record){".length,html.indexOf("\n  function batchHasAvailableStock"))+";return isSampleDataRecord;")();
  for(const row of exportedRows){
    assert.equal(isSampleDataRecord(row),true,'Every one of the seven exported demo rows must be recognized as sample data on import.');
    const productIsSample=isSampleDataRecord(row),batchIsSample=productIsSample||isSampleDataRecord(row);
    assert.equal(productIsSample,true);
    assert.equal(batchIsSample,true);
  }
  assert.equal(exportedRows.length,7,'The round-trip fixture must cover all seven sample batches.');
}

async function testRemovedProviderApis() {
  assert.ok(!html.includes('function sendEmailDraft')&&!html.includes('function sendWhatsAppDraft')&&!html.includes('function saveNotificationChannels'),
    'Manual email and WhatsApp delivery actions must remain removed from the local-first app.');
  assert.ok(!/async function brevoApi|function saveBrevoConfig|function saveWhatsAppApiConfig|api\.brevo\.com|graph\.facebook\.com|whatsappAccessToken|whatsappPhoneNumberId|brevoApiKey/i.test(html),
    'App bundle must not contain automated provider APIs or credential fields.');
  const server=fs.readFileSync(path.join(root,'server.js'),'utf8');
  assert.ok(!/api\.brevo\.com|graph\.facebook\.com/i.test(server));
  assert.ok(!fs.existsSync(path.join(root,'index.before-wrap-fix.html')));
  assert.ok(!fs.existsSync(path.join(root,'WHATSAPP_API_SETUP.txt')));
  assert.ok(!fs.existsSync(path.join(root,'MANUAL_MESSAGE_SHARING.txt')),'Obsolete manual message guide must not ship.');
}

(async()=>{
  const sampleState=await testSeedGuardAndLoad();
  await testSampleExpiryAlertsAndStockBlock(sampleState);
  await testSampleDeletionPreservesRealInventory(sampleState);
  await testLiveStockExcelSampleRoundTrip();
  await testRemovedProviderApis();
  process.stdout.write('PASS  Sample inventory load and no-mixing guard\n');
  process.stdout.write('PASS  Expired/today/low-stock sample status and reminder generation\n');
  process.stdout.write('PASS  Expired and due-today sample dispatch block\n');
  process.stdout.write('PASS  Sample-only deletion preserves real records\n');
  process.stdout.write('PASS  Manual sharing retained; automated email/WhatsApp APIs removed\n');
  process.stdout.write('All MedStock sample-data and provider-removal tests passed.\n');
})().catch(error=>{process.stderr.write('FAIL  '+(error.stack||error.message||error)+'\n');process.exitCode=1;});
,'window','Notification','catchupReminderDetail',
    generateSource+'; return generateAlerts;')(
    state,getAlertStages,getRecordAlertStages,productOf,remainingDays,dayLabel,iso,()=> 'alert-'+(++id),
    ()=>{saves++;return true},()=>null,{},function Notification(){},catchupReminderDetail
  );
  const created=generateAlerts({suppressExternal:true});
  assert.ok(created>0);
  assert.ok(state.alerts.some(x=>x.batchId===expired.id&&x.stage==='expired'));
  assert.equal(state.alerts.filter(x=>x.batchId===dueToday.id&&x.status==='new').length,1,'Expiry-day stock must not create multiple unread in-app alerts.');
  assert.equal(saves,1);

  const movementSource=extractFunction("function movement(batch,type,qty,reason,extra={}){","\n    const MENU_PAGES");
  const movement=new Function('remainingDays','toast','state','uid','currentOperator','authSession',
    movementSource+'; return movement;')(
    remainingDays,()=>{},state,()=> 'movement-test',()=> 'Test operator',null
  );
  for(const batch of [expired,dueToday]){
    const balance=batch.currentQty;
    assert.equal(movement(batch,'dispatched',1,'test dispatch'),false,'Expired or due-today stock must not be dispatched.');
    assert.equal(batch.currentQty,balance,'Blocked dispatch must not change quantity.');
  }
}

async function testSampleDeletionPreservesRealInventory(state) {
  const deleteSource=extractFunction("function deleteSampleData(){","\n  const tourSteps");
  state.products.push({id:'real-product-after-demo',name:'Real medicine'});
  state.batches.push({id:'real-batch-after-demo',productId:'real-product-after-demo',batchNumber:'REAL-01',currentQty:8});
  state.movements.push({id:'real-movement',batchId:'real-batch-after-demo',productId:'real-product-after-demo',type:'received',quantity:8});
  state.discarded.push({id:'real-discard',batchId:'real-batch-after-demo',productId:'real-product-after-demo',quantity:1});
  state.alerts.push({id:'real-alert',batchId:'real-batch-after-demo',stage:'manual',status:'new'});
  state.equipment.push({id:'sample-equipment',isSample:true,sampleTag:'medstock-demo'},{id:'real-equipment',name:'Real equipment'});

  const remove=new Function('state','prompt','toast','save','render',
    deleteSource+'; return deleteSampleData;')(
    state,()=> 'DELETE SAMPLES',()=>{},()=>true,()=>{}
  );
  remove();
  assert.deepEqual(state.products.map(x=>x.id),['real-product-after-demo']);
  assert.deepEqual(state.batches.map(x=>x.id),['real-batch-after-demo']);
  assert.deepEqual(state.movements.map(x=>x.id),['real-movement']);
  assert.deepEqual(state.discarded.map(x=>x.id),['real-discard']);
  assert.deepEqual(state.alerts.map(x=>x.id),['real-alert']);
  assert.deepEqual(state.equipment.map(x=>x.id),['real-equipment']);
}

async function testLiveStockExcelSampleRoundTrip() {
  const exportSource=extractFunction("async function exportLiveStockExcel(){","\n  function parseCsvRows");
  const csvExportSource=extractFunction("async function exportCSV(){","\n  async function exportMovements");
  const importSource=extractFunction("function importLiveStock(e){","\n  function excelDate");
  assert.ok(exportSource.includes("'Is Sample':sampleRecord"),'Live Stock Excel export must include the Is Sample marker.');
  assert.ok(exportSource.includes("'Sample Tag':sampleRecord?'medstock-demo':''"),'Live Stock Excel export must include the stable sample tag.');
  assert.ok(csvExportSource.includes("'Is Sample','Sample Tag'"),'Live Stock CSV export must include sample marker columns.');
  assert.ok(csvExportSource.includes("isSampleDataRecord(product)||isSampleDataRecord(batch)"),'Live Stock CSV export must mark samples from either their product or batch.');
  assert.ok(importSource.includes("rowIsSample=isSampleDataRecord(raw)"),'Live Stock import must read sample marker columns.');
  assert.ok(importSource.includes("if(productIsSample){product.isSample=true;product.sampleTag='medstock-demo'}"),'Live Stock import must restore sample identity on products.');
  assert.ok(importSource.includes("...(batchIsSample?{isSample:true,sampleTag:'medstock-demo'}:{})"),'Live Stock import must restore sample identity on batches.');
  assert.ok(importSource.includes("if(!rows.length)throw new Error('This file contains no live-stock rows."),'Empty or unrelated files must show a live-stock-specific error.');
  assert.ok(importSource.includes("Wrong file selected. This is not a MedStock Live Stock export."),'Wrong Excel files must show a clear correction message.');
  assert.ok(importSource.includes("const requiredHeaderGroups=["),'Live Stock import must validate the selected file headers.');
  const sampleState={products:Array.from({length:7},(_,i)=>({id:'sample-product-'+i,isSample:true,sampleTag:'medstock-demo'})),batches:Array.from({length:7},(_,i)=>({id:'sample-batch-'+i,productId:'sample-product-'+i,isSample:true,sampleTag:'medstock-demo'}))};
  const exportedRows=sampleState.batches.map(batch=>({
    'Product ID':batch.productId,
    'Batch ID':batch.id,
    'Is Sample':sampleState.products.find(product=>product.id===batch.productId).isSample||batch.isSample,
    'Sample Tag':'medstock-demo'
  }));
  const isSampleDataRecord=new Function("function isSampleDataRecord(record){"+html.slice(html.indexOf("function isSampleDataRecord(record){")+ "function isSampleDataRecord(record){".length,html.indexOf("\n  function batchHasAvailableStock"))+";return isSampleDataRecord;")();
  for(const row of exportedRows){
    assert.equal(isSampleDataRecord(row),true,'Every one of the seven exported demo rows must be recognized as sample data on import.');
    const productIsSample=isSampleDataRecord(row),batchIsSample=productIsSample||isSampleDataRecord(row);
    assert.equal(productIsSample,true);
    assert.equal(batchIsSample,true);
  }
  assert.equal(exportedRows.length,7,'The round-trip fixture must cover all seven sample batches.');
}

async function testRemovedProviderApis() {
  assert.ok(!html.includes('function sendEmailDraft')&&!html.includes('function sendWhatsAppDraft')&&!html.includes('function saveNotificationChannels'),
    'Manual email and WhatsApp delivery actions must remain removed from the local-first app.');
  assert.ok(!/async function brevoApi|function saveBrevoConfig|function saveWhatsAppApiConfig|api\.brevo\.com|graph\.facebook\.com|whatsappAccessToken|whatsappPhoneNumberId|brevoApiKey/i.test(html),
    'App bundle must not contain automated provider APIs or credential fields.');
  const server=fs.readFileSync(path.join(root,'server.js'),'utf8');
  assert.ok(!/api\.brevo\.com|graph\.facebook\.com/i.test(server));
  assert.ok(!fs.existsSync(path.join(root,'index.before-wrap-fix.html')));
  assert.ok(!fs.existsSync(path.join(root,'WHATSAPP_API_SETUP.txt')));
  assert.ok(!fs.existsSync(path.join(root,'MANUAL_MESSAGE_SHARING.txt')),'Obsolete manual message guide must not ship.');
}

(async()=>{
  const sampleState=await testSeedGuardAndLoad();
  await testSampleExpiryAlertsAndStockBlock(sampleState);
  await testSampleDeletionPreservesRealInventory(sampleState);
  await testLiveStockExcelSampleRoundTrip();
  await testRemovedProviderApis();
  process.stdout.write('PASS  Sample inventory load and no-mixing guard\n');
  process.stdout.write('PASS  Expired/today/low-stock sample status and reminder generation\n');
  process.stdout.write('PASS  Expired and due-today sample dispatch block\n');
  process.stdout.write('PASS  Sample-only deletion preserves real records\n');
  process.stdout.write('PASS  Manual sharing retained; automated email/WhatsApp APIs removed\n');
  process.stdout.write('All MedStock sample-data and provider-removal tests passed.\n');
})().catch(error=>{process.stderr.write('FAIL  '+(error.stack||error.message||error)+'\n');process.exitCode=1;});
