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
  assert.ok(getAlertStages(dueToday).some(x=>x.key==='0d'));

  const generateSource=extractFunction("function generateAlerts(options={}){","\n  const APP_LOCK_STORAGE_KEY");
  const productOf=batch=>state.products.find(p=>p.id===batch.productId)||{name:'Missing product'};
  let id=0,saves=0;
  const generateAlerts=new Function('state','getAlertStages','productOf','remainingDays','dayLabel','iso','uid','save','$','window','Notification',
    generateSource+'; return generateAlerts;')(
    state,getAlertStages,productOf,remainingDays,dayLabel,iso,()=> 'alert-'+(++id),
    ()=>{saves++;return true},()=>null,{},function Notification(){}
  );
  const created=generateAlerts({suppressExternal:true});
  assert.ok(created>0);
  assert.ok(state.alerts.some(x=>x.batchId===expired.id&&x.stage==='expired'));
  assert.ok(state.alerts.some(x=>x.batchId===dueToday.id&&x.stage==='0d'));
  assert.equal(saves,1);

  const quarantineSource=extractFunction("function isExpiryQuarantineWarehouse(value){","\n  function movement");
  const isExpiryQuarantineWarehouse=new Function(quarantineSource+'; return isExpiryQuarantineWarehouse;')();
  const movementSource=extractFunction("function movement(batch,type,qty,reason,extra={}){","\n  const nav=");
  const movement=new Function('remainingDays','toast','state','uid','currentOperator','authSession','isExpiryQuarantineWarehouse',
    movementSource+'; return movement;')(
    remainingDays,()=>{},state,()=> 'movement-test',()=> 'Test operator',null,isExpiryQuarantineWarehouse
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

async function testRemovedProviderApis() {
  assert.ok(html.includes('function sendEmailDraft')&&html.includes('function sendWhatsAppDraft'),
    'Manual email and WhatsApp draft actions must remain available.');
  assert.ok(html.includes('mailto:')&&html.includes('https://wa.me/'));
  assert.ok(!/async function brevoApi|function saveBrevoConfig|function saveWhatsAppApiConfig|api\.brevo\.com|graph\.facebook\.com|whatsappAccessToken|whatsappPhoneNumberId|brevoApiKey/i.test(html),
    'App bundle must not contain automated provider APIs or credential fields.');
  const server=fs.readFileSync(path.join(root,'server.js'),'utf8');
  assert.ok(!/api\.brevo\.com|graph\.facebook\.com/i.test(server));
  assert.ok(!fs.existsSync(path.join(root,'index.before-wrap-fix.html')));
  assert.ok(!fs.existsSync(path.join(root,'WHATSAPP_API_SETUP.txt')));
  assert.ok(fs.existsSync(path.join(root,'MANUAL_MESSAGE_SHARING.txt')));
  const guide=fs.readFileSync(path.join(root,'MANUAL_MESSAGE_SHARING.txt'),'utf8');
  assert.ok(guide.includes('draft')&&guide.includes('cannot confirm'));
}

(async()=>{
  const sampleState=await testSeedGuardAndLoad();
  await testSampleExpiryAlertsAndStockBlock(sampleState);
  await testSampleDeletionPreservesRealInventory(sampleState);
  await testRemovedProviderApis();
  process.stdout.write('PASS  Sample inventory load and no-mixing guard\n');
  process.stdout.write('PASS  Expired/today/low-stock sample status and reminder generation\n');
  process.stdout.write('PASS  Expired and due-today sample dispatch block\n');
  process.stdout.write('PASS  Sample-only deletion preserves real records\n');
  process.stdout.write('PASS  Manual sharing retained; automated email/WhatsApp APIs removed\n');
  process.stdout.write('All MedStock sample-data and provider-removal tests passed.\n');
})().catch(error=>{process.stderr.write('FAIL  '+(error.stack||error.message||error)+'\n');process.exitCode=1;});
