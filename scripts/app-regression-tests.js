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
function iso(date) { return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0'); }
function dateObj(value) { const parts=String(value).split('-').map(Number);return new Date(parts[0],parts[1]-1,parts[2]); }
function daysBetween(from,to) { return Math.round((to.getTime()-from.getTime())/86400000); }
const dayLabel=n=>Math.abs(Number(n))+' '+(Math.abs(Number(n))===1?'day':'days');

async function testPhaseOneSafetyRequirements() {
  assert.ok(html.includes('function getAlertStages(batch)'),'Missed and expired alert stage generation must exist');
  assert.ok(html.includes("result.push({key:'catchup'")&&html.includes("result.push({key:'expired'"),'Both missed and expired event types must be generated');
  assert.ok(html.includes('function generateAlerts()')&&html.includes('function alertsPage(){generateAlerts();'),'Alert events must be generated on startup and when opening the alerts page');
  assert.ok(html.includes("const dailySummaryBody='Daily stock summary: '+dailyBatches.length"),'Daily reminder must summarize every active batch');
  assert.ok(html.includes('group.items.length>5?' )&&html.includes("+' more batch(es)'"),'Grouped reminders must disclose any additional batches beyond the visible preview');
  assert.ok(html.includes("if(expired&&!['discarded','damaged','adjustment-out','transfer'].includes(type))"),'Expired batches must block all ordinary receive/return/dispatch/issue transactions');
  assert.ok(html.includes("function excelDate(v,role='expiry')")&&html.includes('const day=+m[1],mo=+m[2],y=+m[3]'),'Indian CSV day/month dates must be parsed without day/month swapping');
}

async function testDates() {
  const excelSource=extractFunction("function excelDate(v,role='expiry')","\n  function ");
  const excelDate=new Function('iso','window',excelSource+'; return excelDate;')(iso,{XLSX:null});
  assert.equal(excelDate('05/03/2027'),'2027-03-05');
  assert.equal(excelDate('05-03-2027'),'2027-03-05');
  assert.equal(excelDate('31/12/2027'),'2027-12-31');
  assert.equal(excelDate('03-2027'),'2027-03-31');
  assert.equal(excelDate('2027-03'),'2027-03-31');
  assert.equal(excelDate('03/2027','start'),'2027-03-01');
  assert.equal(excelDate('31/02/2027'),'');
  const saneSource=extractFunction("function isSaneInventoryDate(expiry,mfg='')","\n  const money=");
  const sane=new Function('todayISO',saneSource+'; return isSaneInventoryDate;')(()=>indiaTodayISO());
  assert.equal(sane('2207-12-31'),false);
  assert.equal(sane('2027-02-31'),false);
  assert.equal(sane('2027-02-28','2027-02-31'),false);
  assert.equal(sane('2027-01-01',indiaTodayISO()),true);
  assert.equal(sane('2027-01-01','2027-02-01'),false);
  const futureMfg=iso(new Date(Date.now()+10*86400000));
  assert.equal(sane('2027-12-31',futureMfg),false);
}

async function testCatchUpAlerts() {
  const source=extractFunction("function getAlertStages(batch){","\n  function generateAlerts()");
  const today=indiaTodayISO(),remaining=batch=>daysBetween(dateObj(today),dateObj(batch.expiryDate));
  let prefs={'1d':false,'7d':false,'30d':false,'45d':false,'90d':false};
  const state={alerts:[]};
  const stages=new Function('remainingDays','dateObj','todayISO','reminderSettingsFor','state','iso','dayLabel',source+'; return getAlertStages;')(
    remaining,dateObj,()=>today,()=>prefs,state,iso,dayLabel
  );
  const urgentDate=iso(new Date(dateObj(today).getTime()+5*86400000));
  assert.ok(stages({id:'urgent',expiryDate:urgentDate,currentQty:25,status:'active'}).some(x=>x.key==='urgent7'));
  const expiredDate=iso(new Date(dateObj(today).getTime()-86400000));
  assert.ok(stages({id:'expired',expiryDate:expiredDate,currentQty:5,status:'active'}).some(x=>x.key==='expired'));
  prefs={'1d':true,'7d':true,'30d':true,'45d':true,'90d':true};
  const longDate=iso(new Date(dateObj(today).getTime()+40*86400000));
  assert.ok(stages({id:'missed',expiryDate:longDate,currentQty:5,status:'active'}).some(x=>x.key==='catchup'));
  const alertState={alerts:[],settings:{brevoAutoSend:false,deviceNotificationsEnabled:false,browserNotifications:false},batches:[
    {id:'expired-alert',productId:'p1',batchNumber:'EXP-LOT',expiryDate:iso(new Date(dateObj(today).getTime()-86400000)),currentQty:5,status:'active',unit:'strips'},
    {id:'missed-alert',productId:'p2',batchNumber:'MISSED-LOT',expiryDate:longDate,currentQty:8,status:'active',unit:'boxes',reminderSettings:{'45d':true,'90d':true}}
  ]};
  const alertStages=new Function('remainingDays','dateObj','todayISO','reminderSettingsFor','state','iso','dayLabel',source+'; return getAlertStages;')(
    remaining,dateObj,()=>today,()=>prefs,alertState,iso,dayLabel
  );
  const generateSource=extractFunction("function generateAlerts(){","\\n  const APP_LOCK_STORAGE_KEY=");
  let ids=0,saves=0;
  const generate=new Function('state','getAlertStages','remainingDays','dayLabel','iso','productOf','uid','save','window','Notification','dispatchBrevoAlert','
}

async function testNativeReminderGrouping() {
  const source=extractFunction("async function scheduleNativeExpiryNotifications(){","\n  async function disableDeviceNotifications()");
  const storage=new Map(),localStorage={getItem:k=>storage.has(k)?storage.get(k):null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};
  let scheduled=[];
  const plugin={checkPermissions:async()=>({display:'granted'}),cancel:async()=>({}),schedule:async options=>{scheduled=options.notifications;return {}}};
  const expiry=iso(new Date(dateObj(indiaTodayISO()).getTime()+14*86400000));
  const state={settings:{deviceNotificationsEnabled:true},batches:Array.from({length:500},(_,i)=>({id:'b'+i,productId:'p'+i,batchNumber:'LOT-'+i,expiryDate:expiry,currentQty:100,unit:'strips',status:'active'}))};
  const preferences=()=>({'1d':true,'7d':true,'30d':true,'45d':true,'90d':true});
  const productOf=b=>({name:'Medicine '+b.id});
  const nativeNotificationId=(key,used)=>{let hash=2166136261;for(let i=0;i<key.length;i++){hash^=key.charCodeAt(i);hash=Math.imul(hash,16777619)}let id=(hash>>>0)&0x7fffffff;if(!id)id=1;while(used.has(id))id=id>=2147483646?1:id+1;used.add(id);return id};
  const scheduler=new Function('getNativeLocalNotifications','state','todayISO','daysBetween','dateObj','reminderSettingsFor','productOf','dayLabel','iso','localStorage','NATIVE_NOTIFICATION_IDS_KEY','nativeNotificationId','ensureMedStockNotificationChannel','MEDSTOCK_NOTIFICATION_CHANNEL_ID','remainingDays',
    source+'; return scheduleNativeExpiryNotifications;')(()=>plugin,state,indiaTodayISO,daysBetween,dateObj,preferences,productOf,dayLabel,iso,localStorage,'test-ids',nativeNotificationId,async()=>true,'medstock-expiry-alerts',batch=>daysBetween(dateObj(indiaTodayISO()),dateObj(batch.expiryDate)));
  await scheduler();
  const digests=scheduled.filter(item=>item.extra&&item.extra.date);
  assert.ok(digests.length<=5,'500 batches sharing an expiry must create a handful of date digests, not 500 notifications');
  assert.ok(digests.some(item=>item.extra.batchCount===500),'A digest must include all 500 batches');
  const daily=scheduled.find(item=>item.extra&&item.extra.stage==='daily-review');
  assert.ok(daily,'A daily all-batch stock summary must always be scheduled.');
  assert.equal(daily.extra.batchCount,500,'The daily summary must account for all 500 active batches.');
  assert.equal(daily.extra.dueWithin30Count,500,'The daily summary must include every batch due within 30 days.');
  assert.ok(daily.body.includes('500 active batches')&&daily.body.includes('500 due within 30 days'),'The daily notification must show the actual batch totals.');

  assert.ok(scheduled.every(item=>item.channelId==='medstock-expiry-alerts'),'Every Android reminder must use the dedicated high-importance channel.');
  assert.equal(new Set(scheduled.map(item=>item.id)).size,scheduled.length,'Notification IDs must be unique');
}


async function testAddStockGuards() {
  const source=extractFunction("function submitAddStock(e){","\n  function stockActionModal(id)");
  class FakeFormData {
    constructor(target){this.values=target.fields}
    get(name){return this.values[name]??''}
    has(name){return Object.prototype.hasOwnProperty.call(this.values,name)&&this.values[name]!==false}
  }
  const makeSubmit=(state,toastMessages,saved)=>{
    let counter=0;
    return new Function('FormData','state','excelDate','isSaneInventoryDate','toast','uid','save','closeModal','nav','currentOperator','authSession',
      source+'; return submitAddStock;')(
      FakeFormData,state,(value,role)=>role==='expiry'?'2027-03-31':'',()=>true,
      message=>toastMessages.push(message),()=>('test-'+(++counter)),()=>{saved.count++;return true},()=>{},()=>{},()=> 'Test operator',null
    );
  };
  const fields={name:'Paracetamol',manufacturer:'Acme Labs',form:'500 mg tablet',batchNumber:'LOT-01',expiryDate:'2027-12-31',quantity:'10',barcode:'',category:'',customReminderDays:'',reminder_1d:true,reminder_7d:true,reminder_30d:true,reminder_45d:true,reminder_90d:true};
  const baseState={settings:{customCategories:[]},products:[{id:'p1',name:'Paracetamol',manufacturer:'Acme Labs',form:'500 mg tablet'}],batches:[{id:'b1',productId:'p1',batchNumber:'lot-01',currentQty:10}],movements:[]};
  const message=[],saved={count:0},submit=makeSubmit(baseState,message,saved);
  submit({preventDefault(){},target:{fields,querySelector(){return {focus(){}}}}});
  assert.equal(baseState.batches.length,1,'A duplicate medicine batch number must not be added');
  assert.equal(saved.count,0,'A duplicate batch must not be saved');
  assert.ok(message.some(x=>x.includes('already exists')));
  const nameState={settings:{customCategories:[]},products:[],batches:[],movements:[]},nameMessages=[],nameSubmit=makeSubmit(nameState,nameMessages,{count:0});
  nameSubmit({preventDefault(){},target:{fields:{...fields,name:''},querySelector(){return {focus(){}}}}});
  assert.equal(nameState.products.length,0,'An empty medicine name must be rejected');
  assert.ok(nameMessages.some(x=>x.includes('required')));
  const barcodeState={settings:{customCategories:[]},products:[{id:'other',name:'Another item',barcode:'890123'}],batches:[],movements:[]},barcodeMessages=[],barcodeSubmit=makeSubmit(barcodeState,barcodeMessages,{count:0});
  barcodeSubmit({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-02',barcode:'890123'},querySelector(){return {focus(){}}}}});
  assert.equal(barcodeState.products.length,1,'A barcode already assigned to another product must not be duplicated');
  assert.ok(barcodeMessages.some(x=>x.includes('already linked')));
  const successState={settings:{customCategories:[]},products:[],batches:[],movements:[]},successMessages=[],successSaved={count:0},successSubmit=makeSubmit(successState,successMessages,successSaved);
  successSubmit({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-03',expiryDate:'',expiryMonthYear:'2027-03',barcode:'890456'},querySelector(){return {focus(){}}}}});
  assert.equal(successState.products.length,1);
  assert.equal(successState.batches.length,1);
  assert.equal(successState.batches[0].expiryDate,'2027-03-31','Month/year expiry must be stored as the last day of that month');
  assert.equal(successState.products[0].barcode,'890456');
  assert.equal(successSaved.count,1);
}

async function testCsvParser() {
  const source=extractFunction("function parseCsvRows(text){","\n  function importLiveStock");
  const parse=new Function(source+'; return parseCsvRows;')();
  const rows=parse('Product Name,Batch Number,Reason\r\nParacetamol,PCM-01,"Damaged ""carton"", seal"');
  assert.equal(rows[0]['Product Name'],'Paracetamol');
  assert.equal(rows[0]['Batch Number'],'PCM-01');
  assert.equal(rows[0].Reason,'Damaged "carton", seal');
  const dates=parse('\uFEFFProduct Name,Batch Number,Expiry Date\\r\\nMedicine A,LOT-A,05/03/2027\\r\\nMedicine B,LOT-B,31-12-2027');
  const excelSource=extractFunction("function excelDate(v,role='expiry')","\\n  function ");
  const excelDate=new Function('iso','window',excelSource+'; return excelDate;')(iso,{XLSX:null});
  assert.equal(excelDate(dates[0]['Expiry Date']),'2027-03-05','CSV dates must read Indian DD/MM/YYYY without swapping day and month');
  assert.equal(excelDate(dates[1]['Expiry Date']),'2027-12-31','CSV dates must read Indian DD-MM-YYYY correctly');
}


async function testExpiredDispatchAndBatchArchive() {
  const dispatchSource=extractFunction("function submitStockAction(e){","\n  function deleteBatch(id)");
  class FakeFormData { constructor(form){this.values=form.values} get(key){return this.values[key]??''} }
  for(const blockedType of ['received','returned','dispatched','issued']){
    const batch={id:'expired-'+blockedType,productId:'p1',batchNumber:'EXP-LOT',currentQty:10,unit:'strips',expiryDate:'2026-01-01',status:'active'};
    const state={batches:[batch],movements:[],discarded:[]},messages=[],counts={movement:0,saved:0};
    const dispatch=new Function('FormData','state','remainingDays','toast','movement','save','closeModal','render','productOf','confirm','uid','currentOperator','authSession',
      dispatchSource+'; return submitStockAction;')(
        FakeFormData,state,()=>-1,message=>messages.push(message),()=>{counts.movement++},()=>{counts.saved++;return true},
        ()=>{},()=>{},()=>({name:'Paracetamol'}),()=>true,()=> 'new-id',()=> 'Tester',null
      );
    dispatch({preventDefault(){},target:{dataset:{id:batch.id},values:{type:blockedType,quantity:'2',reason:'',reasonOther:'',warehouse:'',reference:''}}});
    assert.equal(batch.currentQty,10,'Expired stock quantity must not change after blocked '+blockedType);
    assert.equal(counts.movement,0,'Expired '+blockedType+' must not create a stock movement');
    assert.equal(counts.saved,0,'Expired '+blockedType+' must not be saved');
    assert.ok(messages.some(message=>message.includes('EXPIRED STOCK')),'Expired '+blockedType+' must show a visible safety warning');
  }

  const archiveSource=extractFunction("function deleteBatch(id){","\n  function saveSettings(e)");
  const archiveState={batches:[{id:'archive-1',productId:'p1',batchNumber:'EMPTY-LOT',currentQty:0,status:'active'}]},archiveMessages=[];
  const archive=new Function('state','productOf','toast','confirm','save','closeModal','render',
    archiveSource+'; return deleteBatch;')(
      archiveState,()=>({name:'Paracetamol'}),message=>archiveMessages.push(message),()=>true,()=>true,()=>{},()=>{}
    );
  archive('archive-1');
  assert.equal(archiveState.batches.length,1,'Archiving must preserve the batch record for stock history');
  assert.equal(archiveState.batches[0].status,'inactive','Archived batches must be excluded from live inventory');
  assert.ok(archiveMessages.some(message=>message.includes('historical links have been preserved')));
}

async function testSafetyGuards() {
  assert.ok(html.includes('EXPIRED STOCK: receiving, returning, dispatching or issuing this batch is blocked.'));
  assert.ok(html.includes('FEFO warning:'));
  assert.ok(html.includes("b.status='inactive'"));
  assert.ok(html.includes('This batch still has '));
  assert.ok(html.includes("const badKeys=new Set(['__proto__','prototype','constructor'])"));
  assert.ok(html.includes('Cloud conflict detected. Automatic upload stopped'));
  assert.ok(html.includes('Demo data is disabled once real inventory exists'));
  assert.ok(!html.includes('signInWithPassword(')&&!html.includes('signInWithOtp('));
  assert.ok(html.includes('src="media/medstock-app-tour.mp4"'));
}


async function test200BatchNotificationCoverage() {
  const source=extractFunction("async function scheduleNativeExpiryNotifications(){","\n  async function disableDeviceNotifications()");
  const storage=new Map(),localStorage={getItem:k=>storage.has(k)?storage.get(k):null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};
  let scheduled=[];
  const warningMessages=[];
  const plugin={checkPermissions:async()=>({display:'granted'}),cancel:async()=>({}),schedule:async options=>{scheduled=options.notifications;return {warning:{message:'Exact alarm permission denied'}}}};
  const today=dateObj(indiaTodayISO());
  const batches=Array.from({length:200},(_,i)=>({id:'wide-'+i,productId:'p'+i,batchNumber:'LOT-'+i,expiryDate:iso(new Date(today.getTime()+(100+i)*86400000)),currentQty:20,unit:'strips',status:'active'}));
  const state={settings:{deviceNotificationsEnabled:true},batches};
  const preferences=()=>({'1d':true,'7d':true,'30d':true,'45d':true,'90d':true});
  const productOf=b=>({name:'Medicine '+b.id});
  const nativeNotificationId=(key,used)=>{let hash=2166136261;for(let i=0;i<key.length;i++){hash^=key.charCodeAt(i);hash=Math.imul(hash,16777619)}let id=(hash>>>0)&0x7fffffff;if(!id)id=1;while(used.has(id)){id=id>=2147483646?1:id+1}used.add(id);return id};
  const scheduler=new Function('getNativeLocalNotifications','state','todayISO','daysBetween','dateObj','reminderSettingsFor','productOf','dayLabel','iso','localStorage','NATIVE_NOTIFICATION_IDS_KEY','nativeNotificationId','toast','ensureMedStockNotificationChannel','MEDSTOCK_NOTIFICATION_CHANNEL_ID','remainingDays',
    source+'; return scheduleNativeExpiryNotifications;')(()=>plugin,state,indiaTodayISO,daysBetween,dateObj,preferences,productOf,dayLabel,iso,localStorage,'wide-ids',nativeNotificationId,message=>warningMessages.push(message),async()=>true,'medstock-expiry-alerts',batch=>daysBetween(dateObj(indiaTodayISO()),dateObj(batch.expiryDate)));
  await scheduler();
  const digests=scheduled.filter(item=>item.extra&&item.extra.date);
  const batchEvents=digests.reduce((sum,item)=>sum+Number(item.extra.batchCount||0),0);
  assert.equal(batchEvents,1200,'All six events for each of 200 batches must be represented in date digests');
  assert.ok(digests.every(item=>item.schedule.allowWhileIdle===true),'One-shot reminders must request delivery during Doze');
  assert.ok(digests.every(item=>item.schedule.isExactNotification===true),'Expiry reminders must request exact alarm scheduling.');
  assert.ok(scheduled.every(item=>item.channelId==='medstock-expiry-alerts'),'One-shot and daily notifications must use the dedicated channel.');
  const daily=scheduled.find(item=>item.extra&&item.extra.stage==='daily-review');
  assert.ok(daily,'The 200-batch schedule must include the recurring daily stock summary.');
  assert.equal(daily.extra.batchCount,200,'The daily summary must account for all 200 active batches.');
  assert.equal(daily.extra.dueWithin30Count,0,'The daily summary must distinguish later-dated batches from the 30-day risk window.');
  assert.ok(daily.body.includes('200 active batches')&&daily.body.includes('0 due within 30 days'));
  assert.ok(digests.length<449,'The 200-batch schedule must stay within the app notification budget');
  assert.ok(warningMessages.some(message=>message.includes('inexact mode')&&message.includes('Alarms & reminders')),'Users must be warned when Android falls back to inexact alarms.');
}

async function testBackupAndOperationalGuards() {
  const saneSource=extractFunction("function isSaneInventoryDate(expiry,mfg='')","\n  const money=");
  const sane=new Function('todayISO',saneSource+'; return isSaneInventoryDate;')(()=>indiaTodayISO());
  const validatorSource=extractFunction("function validateBackupPayload(root){","\n  function restoreBackup(e)");
  const validate=new Function('isSaneInventoryDate',validatorSource+'; return validateBackupPayload;')(sane);
  const good={products:[{id:'p1',name:'Paracetamol'}],batches:[{id:'b1',productId:'p1',batchNumber:'LOT-1',expiryDate:'2027-12-31',mfgDate:''}]};
  assert.equal(validate(good).batches.length,1);
  const unsafeNested=JSON.parse('{"products":[{"id":"p1","name":"Paracetamol","extra":{"__proto__":{"admin":true}}}],"batches":[]}');
  assert.throws(()=>validate(unsafeNested),/Unsafe backup property/);
  assert.throws(()=>validate(JSON.parse('{"products":[],"batches":[],"__proto__":{"admin":true}}')),/Unsupported backup section/);
  assert.throws(()=>validate({products:[{id:'p1',name:'  '}],batches:[]}),/valid medicine name/);
  assert.ok(html.includes('EXPIRED STOCK: receiving, returning, dispatching or issuing this batch is blocked.'));
  assert.ok(html.includes('const barcodeOwner=barcode&&state.products.find'));
  assert.ok(html.includes("if(!name||!manufacturer||!form||!batchNo)"));
  assert.ok(html.includes("b.status='inactive'"));
  assert.ok(html.includes('This batch still has '));
  assert.ok(html.includes("const badKeys=new Set(['__proto__','prototype','constructor'])"));
  assert.ok(html.includes('Cloud conflict detected. Automatic upload stopped'));
  assert.ok(html.includes('Demo data is disabled once real inventory exists'));
  assert.ok(html.includes('expiryMonthYear'));
  assert.ok(html.includes('function lockApplication'));
  assert.ok(html.includes('function scanBarcodeForAddStock'));
  assert.ok(html.includes('if(!availability?.isAvailable)'),'Barcode availability must read the ML Kit isAvailable property.');
  assert.ok(html.includes("const barcode=String(raw.barcode||raw.Barcode||raw['Barcode / GTIN']||'').trim()"),'Excel product import must define the barcode field.');
  assert.ok(html.includes("if(barcode)product.barcode=barcode"),'Live-stock import must update the existing product barcode.');
  assert.ok(html.includes("if(barcode&&state.products.some(p=>String(p.barcode||'').trim()===barcode&&p.id!==product?.id))"),'Live-stock import must reject duplicate product barcodes.');
  assert.ok(html.includes("form,barcode,createdAt:new Date().toISOString()"),'New stock-imported products must retain their barcode.');
  assert.ok(html.includes('Medicine name, manufacturer, strength / dosage form, batch / lot number and quantity are required.'));
  assert.ok(!html.includes('Expiry date is the only required field'));
  assert.ok(html.includes('directory:fs.Directory.Documents'),'Android exports must use persistent Documents storage, not temporary cache.');
  assert.ok(!html.includes('Excel tools are unavailable offline. Saving the inventory as CSV instead.'),'Offline Excel exports must create real XLSX workbooks, not fall back to CSV.');
  assert.ok(html.includes('function buildOfflineXlsx(')&&html.includes('buildOfflineXlsx(sheets)'),'Full inventory export must use the built-in offline XLSX writer.');
  assert.ok(html.includes('localBusinessISO(d.date)'),'Discard-date filtering must use India local date, not UTC date');
  assert.ok(html.includes('1 day')&&html.includes("'day':'days'"));
}


async function testNativeGoogleAuthCallback() {
  const source=extractFunction("async function handleNativeAuthCallback(url){","\n  async function setupNativeDeepLinks()");
  const exchanged=[],shown=[],closed={value:0};
  const client={auth:{
    exchangeCodeForSession:async code=>{exchanged.push(code);return {error:null}},
    setSession:async tokens=>{shown.push(tokens);return {error:null}}
  }};
  const handler=new Function('getSupabaseClient','window','toast','URL','URLSearchParams',
    source+'; return handleNativeAuthCallback;')(
      async()=>client,{MedStockBrowser:{close:async()=>{closed.value++}}},message=>shown.push(message),URL,URLSearchParams
    );
  assert.equal(await handler('com.medstock.alert://login-callback?code=pkce-code-123'),true);
  assert.deepEqual(exchanged,['pkce-code-123'],'Supabase must receive the PKCE code, not the complete callback URL');
  assert.equal(closed.value,1,'The browser tab must close after successful session exchange');
  await assert.rejects(()=>handler('com.medstock.alert://login-callback?error=access_denied&error_description=User%20cancelled'),/User cancelled/);
  assert.equal(await handler('https://example.com/?code=ignored'),false,'Unrelated deep links must not be accepted');
  await assert.rejects(()=>handler('com.medstock.alert://login-callback'),/without an authorisation code/);
  const tokenHandler=new Function('getSupabaseClient','window','toast','URL','URLSearchParams',
    source+'; return handleNativeAuthCallback;')(
      async()=>client,{MedStockBrowser:{close:async()=>{}}},()=>{},URL,URLSearchParams
    );
  assert.equal(await tokenHandler('com.medstock.alert://login-callback#access_token=access&refresh_token=refresh'),true);
  assert.deepEqual(shown[shown.length-1],{access_token:'access',refresh_token:'refresh'});
}


async function testNotificationChannelConfig() {
  const source=extractFunction("async function ensureMedStockNotificationChannel(plugin){","\n  async function scheduleNativeExpiryNotifications");
  const created=[];
  const ensure=new Function('window','console','MEDSTOCK_NOTIFICATION_CHANNEL_ID',
    source+'; return ensureMedStockNotificationChannel;')(
      {Capacitor:{getPlatform:()=> 'android'}},{warn(){}},'medstock-expiry-alerts'
    );
  assert.equal(await ensure({createChannel:async value=>created.push(value)}),true);
  assert.deepEqual(created[0],{
    id:'medstock-expiry-alerts',
    name:'Medicine expiry alerts',
    description:'Urgent expiry alerts, missed reminders and the daily MedStock stock review.',
    importance:5,visibility:1,vibration:true,lights:true,lightColor:'#0F8B83'
  });
  assert.equal(await ensure({}),false,'Unsupported channel APIs must safely retain the plugin default channel');
}

async function testNotificationOnboarding() {
  assert.ok(html.includes("setTimeout(()=>{if(!appLockLocked)showNotificationOnboarding({showPrompt:true})"),'The first app launch must run notification onboarding after startup');
  assert.ok(html.includes('data-action="allow-notifications-onboarding"'),'First-launch permission explainer must provide an Allow button');
  assert.ok(html.includes("if(a==='allow-notifications-onboarding'){localStorage.setItem(NOTIFICATION_PROMPT_KEY,'requested');closeModal();requestNotifications()}"),'The Allow button must call the Android permission request');
  assert.ok(html.includes("permission=await plugin.requestPermissions()"),'Android OS permission must be requested, not silently assumed granted');
  const source=extractFunction("async function showNotificationOnboarding(options={}){","\n  async function scheduleNotificationSetupConfirmation");
  const promptKey='medstock-alert-notification-onboarding-v1',optOutKey='medstock-alert-notification-optout-v1';
  const makeHarness=(permission,opts={})=>{
    const values=new Map();if(opts.dismissed)values.set(promptKey,'dismissed');if(opts.optOut)values.set(optOutKey,'1');
    const localStorage={getItem:key=>values.has(key)?values.get(key):null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};
    const state={settings:{deviceNotificationsEnabled:!!opts.enabled,browserNotifications:!!opts.enabled}};
    const calls={banner:[],prompts:0,saves:0};
    const plugin={checkPermissions:async()=>({display:permission})};
    const fn=new Function('getNativeLocalNotifications','appLockLocked','localStorage','state','save','updateNotificationPermissionBanner','openNotificationSetupPrompt','setTimeout','console','NOTIFICATION_PROMPT_KEY','NOTIFICATION_OPTOUT_KEY',
      source+'; return showNotificationOnboarding;')(
      ()=>plugin,false,localStorage,state,()=>{calls.saves++},value=>calls.banner.push(value),()=>{calls.prompts++},()=>0,{warn(){}},promptKey,optOutKey
    );
    return {fn,state,calls,localStorage};
  };
  const denied=makeHarness('denied');
  await denied.fn();
  assert.deepEqual(denied.calls.banner,[true],'A denied Android permission must leave a visible allow-notifications banner');
  assert.equal(denied.calls.prompts,1,'The first Android launch must show the notification explanation prompt');
  denied.localStorage.setItem(promptKey,'dismissed');
  await denied.fn();
  assert.equal(denied.calls.prompts,1,'Dismissing onboarding must not reopen the modal on every launch');
  assert.deepEqual(denied.calls.banner,[true,true],'The persistent allow button must remain after dismissing onboarding');

  const granted=makeHarness('granted');
  await granted.fn({scheduleIfGranted:false});
  assert.equal(granted.state.settings.deviceNotificationsEnabled,false,'Existing OS permission must not silently turn reminders back on after a user disabled them');
  assert.equal(granted.calls.saves,0);
  assert.deepEqual(granted.calls.banner,[true],'An already-granted OS permission still needs an explicit in-app enable action');

  const scheduledNotifications=[],values=new Map();
  const localStorage={getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};
  const scheduleSource=extractFunction("async function scheduleNotificationSetupConfirmation(plugin){","\n  function notificationPermissionLabel()");
  const scheduleTest=new Function('localStorage','NOTIFICATION_TEST_KEY','NOTIFICATION_TEST_ID','NATIVE_NOTIFICATION_IDS_KEY','console','MEDSTOCK_NOTIFICATION_CHANNEL_ID',
    scheduleSource+'; return scheduleNotificationSetupConfirmation;')(
      localStorage,'medstock-alert-notification-test-v1',2147482999,'medstock-alert-native-notification-ids-v1',{warn(){}},'medstock-expiry-alerts'
    );
  const mockPlugin={schedule:async value=>{scheduledNotifications.push(...value.notifications);return {}}};
  await scheduleTest(mockPlugin);
  assert.equal(scheduledNotifications.length,1,'A successful permission setup must schedule one visible confirmation notification');
  assert.equal(scheduledNotifications[0].title,'MedStock notifications are on');
  assert.ok(new Date(scheduledNotifications[0].schedule.at).getTime()>Date.now());
  assert.ok(JSON.parse(localStorage.getItem('medstock-alert-native-notification-ids-v1')).includes(2147482999));
  await scheduleTest(mockPlugin);
  assert.equal(scheduledNotifications.length,1,'The confirmation notification must be a one-time setup check');

  const optedOut=makeHarness('granted',{optOut:true});
  await optedOut.fn();
  assert.equal(optedOut.state.settings.deviceNotificationsEnabled,false,'A deliberate user opt-out must be respected');
  assert.deepEqual(optedOut.calls.banner,[false]);
}


async function testOfflineXlsxWriter() {
  const start=html.indexOf("function xlsxXmlEscape(");
  const end=html.indexOf("\n  async function backup()",start);
  assert.ok(start>=0&&end>start,"Offline XLSX writer must be bundled before backup actions");
  const writerSource=html.slice(start,end);
  const build=new Function("TextEncoder","Uint8Array","DataView",writerSource+"; return buildOfflineXlsx;")(TextEncoder,Uint8Array,DataView);
  const bytes=build([{name:"Inventory & Data",rows:[{Medicine:"Paracetamol",Quantity:25,Active:true},{Medicine:"Amoxicillin",Quantity:2,Active:false}]},{name:"Import Instructions",rows:[{Instruction:"Keep headers unchanged."}]}]);
  assert.ok(bytes instanceof Uint8Array&&bytes[0]===0x50&&bytes[1]===0x4b,"Writer must return a ZIP/XLSX file");
  const decoder=new TextDecoder(),entries=new Map();let offset=0;
  while(offset+4<=bytes.length){
    const view=new DataView(bytes.buffer,bytes.byteOffset+offset,bytes.byteLength-offset);
    if(view.getUint32(0,true)!==0x04034b50)break;
    const nameLength=view.getUint16(26,true),extraLength=view.getUint16(28,true),size=view.getUint32(18,true);
    const name=decoder.decode(bytes.subarray(offset+30,offset+30+nameLength));
    const dataStart=offset+30+nameLength+extraLength;
    entries.set(name,decoder.decode(bytes.subarray(dataStart,dataStart+size)));
    offset=dataStart+size;
  }
  assert.ok(entries.has("[Content_Types].xml")&&entries.has("xl/workbook.xml")&&entries.has("xl/worksheets/sheet1.xml"),"Workbook package must contain required Open XML parts");
  assert.ok(entries.get("xl/workbook.xml").includes("Inventory &amp; Data")&&entries.get("xl/workbook.xml").includes("Import Instructions"),"Workbook must preserve sheet names and escape XML");
  const sheet=entries.get("xl/worksheets/sheet1.xml");
  assert.ok(sheet.includes("Paracetamol")&&sheet.includes("<v>25</v>")&&sheet.includes('t="b"><v>1</v>'),"Workbook must preserve text, numeric and boolean cell values");
  assert.ok(entries.get("xl/worksheets/sheet2.xml").includes("Keep headers unchanged."),"Second workbook sheet must contain the import guide");
  assert.ok(html.includes("function exportExcel()")&&html.includes("buildOfflineXlsx(sheets)"),"Full backup export must use offline XLSX writer");
  assert.ok(html.includes("buildOfflineXlsx([{name:'Discarded History',rows:data}])"),"Discarded history export must use offline XLSX writer");
  assert.ok(html.includes("buildOfflineXlsx([{name:'Live Stock'"),"Live stock export must use offline XLSX writer");
}

async function testSettingsAndMobileLayout() {
  assert.ok(html.includes('Enable device reminders'),'The dashboard must visibly prompt users to enable Android reminders');
  assert.ok(html.includes('id="notificationPermissionBanner"')&&html.includes('function showNotificationOnboarding'),'Android permission must have a persistent banner and first-launch onboarding.');
  assert.ok(html.includes('data-action="allow-notifications-onboarding"')&&html.includes('data-action="dismiss-notification-onboarding"'),'The first-launch permission screen must have Allow and Not now actions.');
  assert.ok(html.includes('scheduleNotificationSetupConfirmation')&&html.includes('NOTIFICATION_TEST_ID'),'Successful permission setup must schedule a visible test notification.');
  assert.ok(!html.includes("if(state.settings.deviceNotificationsEnabled)setTimeout(()=>scheduleNativeExpiryNotifications"),'Android reminders must not be scheduled by a second startup timer.');
  assert.ok(html.includes("addListener?.('appStateChange'")||html.includes("addListener('appStateChange'"),'Android resume must use the native appStateChange event to refresh reminders.');
  assert.ok(!html.includes('Notification visibility check:'),'Document visibility must not launch a second competing native reschedule.');
  assert.ok(html.includes('importance:5')&&html.includes('visibility:1')&&html.includes('createChannel'),'Android notifications must use a high-importance, lock-screen-visible channel.');
  assert.ok(html.includes('channelId:MEDSTOCK_NOTIFICATION_CHANNEL_ID'),'Every Android scheduled alert must be attached to the visible MedStock channel.');
  assert.ok(html.includes('position:fixed;top:60px;left:max(0px,calc(50vw - 800px))'),'Desktop navigation must stay fixed while the dashboard scrolls.');
  assert.ok(html.includes('position:fixed;left:0;right:0;top:56px'),'Mobile navigation must stay fixed below the app header.');
  assert.ok(html.includes('.notification-permission-banner{display:none;position:fixed')&&html.includes('z-index:45')&&html.includes('.modal-backdrop{position:fixed;inset:0;background:rgba(8,27,41,.52);z-index:50'),'The permission banner must remain below the first-launch permission dialog.');
  assert.ok(!html.includes('Exact-alarm permission is not requested by this app'));
  assert.ok(html.includes('deviceNotificationsEnabled:false'),'Notifications require an explicit user permission action');
  assert.ok(html.includes('isExactNotification:true')&&html.includes('allowWhileIdle:true'),'Android reminders must request exact and Doze-aware scheduling.');
  assert.ok(html.includes('changeExactNotificationSetting')&&html.includes('checkExactNotificationSetting'),'The enable-reminders action must check and request exact-alarm access.');
  assert.ok(html.includes('Unrestricted')&&html.includes('battery saver'),'The app must explain Android battery optimization limits for reminder delivery.');
  assert.ok(html.includes('.topbar{min-height:60px;height:60px'));
  assert.ok(html.includes('position:fixed;top:60px;left:max(0px,calc(50vw - 800px))'));
  assert.ok(html.includes('.alert-row{display:flex'));
  assert.ok(html.includes('.notification-card{display:block'));
  assert.ok(html.includes('src="media/medstock-app-tour.mp4"'));
  assert.ok(html.includes('com.medstock.alert://login-callback'));
  assert.ok(!html.includes('signInWithPassword(')&&!html.includes('signInWithOtp('));
}

(async()=>{
  const tests=[
    ['Step 1: missed/expired alerts, first-launch notifications, batch reminders, expired-stock blocking and Indian CSV dates',testPhaseOneSafetyRequirements],
    ['Indian date and month/year parsing',testDates],
    ['Urgent, expired and missed reminder alerts',testCatchUpAlerts],
    ['500-batch Android reminder grouping',testNativeReminderGrouping],
    ['200-batch reminder coverage and Doze delivery',test200BatchNotificationCoverage],
    ['Add-stock validation, duplicate-batch and barcode guards',testAddStockGuards],
    ['Offline CSV parsing',testCsvParser],
    ['Offline XLSX workbook generation',testOfflineXlsxWriter],
    ['Backup validation and operational safety guards',testBackupAndOperationalGuards],
    ['Expired-stock dispatch block and history-preserving archive',testExpiredDispatchAndBatchArchive],
    ['Android Google PKCE callback exchange',testNativeGoogleAuthCallback],
    ['Android notification channel visibility',testNotificationChannelConfig],
    ['First-launch Android notification permission onboarding',testNotificationOnboarding],
    ['Settings, alerts and mobile layout',testSettingsAndMobileLayout],
    ['Medicine safety and security guards',testSafetyGuards]
  ];
  for(const [name,test] of tests){await test();process.stdout.write('PASS  '+name+'\\n')}
  process.stdout.write('All MedStock regression tests passed.\\n');
})().catch(error=>{process.stderr.write('FAIL  '+(error.stack||error.message||error)+'\\n');process.exitCode=1});
,
    generateSource+'; return generateAlerts;')(
      alertState,alertStages,remaining,dayLabel,iso,b=>({name:b.id==='expired-alert'?'Expired Medicine':'Missed Medicine'}),()=>('phase1-'+(++ids)),()=>{saves++}, {}, undefined,()=>{},()=>null
    );
  assert.equal(generate(),2,'Opening the app must create both missed and expired in-app alerts');
  assert.ok(alertState.alerts.some(a=>a.stage==='expired'&&a.batchId==='expired-alert'),'Expired stock must create a persistent expired alert');
  assert.ok(alertState.alerts.some(a=>a.stage==='catchup'&&a.batchId==='missed-alert'),'Missed reminders must create a catch-up alert');
  assert.equal(alertState.alerts.length,2);
  assert.equal(generate(),0,'Refreshing alerts must not duplicate existing missed/expired events');
  assert.equal(saves,1,'New alert events must be saved once');
}

async function testNativeReminderGrouping() {
  const source=extractFunction("async function scheduleNativeExpiryNotifications(){","\n  async function disableDeviceNotifications()");
  const storage=new Map(),localStorage={getItem:k=>storage.has(k)?storage.get(k):null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};
  let scheduled=[];
  const plugin={checkPermissions:async()=>({display:'granted'}),cancel:async()=>({}),schedule:async options=>{scheduled=options.notifications;return {}}};
  const expiry=iso(new Date(dateObj(indiaTodayISO()).getTime()+14*86400000));
  const state={settings:{deviceNotificationsEnabled:true},batches:Array.from({length:500},(_,i)=>({id:'b'+i,productId:'p'+i,batchNumber:'LOT-'+i,expiryDate:expiry,currentQty:100,unit:'strips',status:'active'}))};
  const preferences=()=>({'1d':true,'7d':true,'30d':true,'45d':true,'90d':true});
  const productOf=b=>({name:'Medicine '+b.id});
  const nativeNotificationId=(key,used)=>{let hash=2166136261;for(let i=0;i<key.length;i++){hash^=key.charCodeAt(i);hash=Math.imul(hash,16777619)}let id=(hash>>>0)&0x7fffffff;if(!id)id=1;while(used.has(id))id=id>=2147483646?1:id+1;used.add(id);return id};
  const scheduler=new Function('getNativeLocalNotifications','state','todayISO','daysBetween','dateObj','reminderSettingsFor','productOf','dayLabel','iso','localStorage','NATIVE_NOTIFICATION_IDS_KEY','nativeNotificationId','ensureMedStockNotificationChannel','MEDSTOCK_NOTIFICATION_CHANNEL_ID','remainingDays',
    source+'; return scheduleNativeExpiryNotifications;')(()=>plugin,state,indiaTodayISO,daysBetween,dateObj,preferences,productOf,dayLabel,iso,localStorage,'test-ids',nativeNotificationId,async()=>true,'medstock-expiry-alerts',batch=>daysBetween(dateObj(indiaTodayISO()),dateObj(batch.expiryDate)));
  await scheduler();
  const digests=scheduled.filter(item=>item.extra&&item.extra.date);
  assert.ok(digests.length<=5,'500 batches sharing an expiry must create a handful of date digests, not 500 notifications');
  assert.ok(digests.some(item=>item.extra.batchCount===500),'A digest must include all 500 batches');
  const daily=scheduled.find(item=>item.extra&&item.extra.stage==='daily-review');
  assert.ok(daily,'A daily all-batch stock summary must always be scheduled.');
  assert.equal(daily.extra.batchCount,500,'The daily summary must account for all 500 active batches.');
  assert.equal(daily.extra.dueWithin30Count,500,'The daily summary must include every batch due within 30 days.');
  assert.ok(daily.body.includes('500 active batches')&&daily.body.includes('500 due within 30 days'),'The daily notification must show the actual batch totals.');

  assert.ok(scheduled.every(item=>item.channelId==='medstock-expiry-alerts'),'Every Android reminder must use the dedicated high-importance channel.');
  assert.equal(new Set(scheduled.map(item=>item.id)).size,scheduled.length,'Notification IDs must be unique');
}


async function testAddStockGuards() {
  const source=extractFunction("function submitAddStock(e){","\n  function stockActionModal(id)");
  class FakeFormData {
    constructor(target){this.values=target.fields}
    get(name){return this.values[name]??''}
    has(name){return Object.prototype.hasOwnProperty.call(this.values,name)&&this.values[name]!==false}
  }
  const makeSubmit=(state,toastMessages,saved)=>{
    let counter=0;
    return new Function('FormData','state','excelDate','isSaneInventoryDate','toast','uid','save','closeModal','nav','currentOperator','authSession',
      source+'; return submitAddStock;')(
      FakeFormData,state,(value,role)=>role==='expiry'?'2027-03-31':'',()=>true,
      message=>toastMessages.push(message),()=>('test-'+(++counter)),()=>{saved.count++;return true},()=>{},()=>{},()=> 'Test operator',null
    );
  };
  const fields={name:'Paracetamol',manufacturer:'Acme Labs',form:'500 mg tablet',batchNumber:'LOT-01',expiryDate:'2027-12-31',quantity:'10',barcode:'',category:'',customReminderDays:'',reminder_1d:true,reminder_7d:true,reminder_30d:true,reminder_45d:true,reminder_90d:true};
  const baseState={settings:{customCategories:[]},products:[{id:'p1',name:'Paracetamol',manufacturer:'Acme Labs',form:'500 mg tablet'}],batches:[{id:'b1',productId:'p1',batchNumber:'lot-01',currentQty:10}],movements:[]};
  const message=[],saved={count:0},submit=makeSubmit(baseState,message,saved);
  submit({preventDefault(){},target:{fields,querySelector(){return {focus(){}}}}});
  assert.equal(baseState.batches.length,1,'A duplicate medicine batch number must not be added');
  assert.equal(saved.count,0,'A duplicate batch must not be saved');
  assert.ok(message.some(x=>x.includes('already exists')));
  const nameState={settings:{customCategories:[]},products:[],batches:[],movements:[]},nameMessages=[],nameSubmit=makeSubmit(nameState,nameMessages,{count:0});
  nameSubmit({preventDefault(){},target:{fields:{...fields,name:''},querySelector(){return {focus(){}}}}});
  assert.equal(nameState.products.length,0,'An empty medicine name must be rejected');
  assert.ok(nameMessages.some(x=>x.includes('required')));
  const barcodeState={settings:{customCategories:[]},products:[{id:'other',name:'Another item',barcode:'890123'}],batches:[],movements:[]},barcodeMessages=[],barcodeSubmit=makeSubmit(barcodeState,barcodeMessages,{count:0});
  barcodeSubmit({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-02',barcode:'890123'},querySelector(){return {focus(){}}}}});
  assert.equal(barcodeState.products.length,1,'A barcode already assigned to another product must not be duplicated');
  assert.ok(barcodeMessages.some(x=>x.includes('already linked')));
  const successState={settings:{customCategories:[]},products:[],batches:[],movements:[]},successMessages=[],successSaved={count:0},successSubmit=makeSubmit(successState,successMessages,successSaved);
  successSubmit({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-03',expiryDate:'',expiryMonthYear:'2027-03',barcode:'890456'},querySelector(){return {focus(){}}}}});
  assert.equal(successState.products.length,1);
  assert.equal(successState.batches.length,1);
  assert.equal(successState.batches[0].expiryDate,'2027-03-31','Month/year expiry must be stored as the last day of that month');
  assert.equal(successState.products[0].barcode,'890456');
  assert.equal(successSaved.count,1);
}

async function testCsvParser() {
  const source=extractFunction("function parseCsvRows(text){","\n  function importLiveStock");
  const parse=new Function(source+'; return parseCsvRows;')();
  const rows=parse('Product Name,Batch Number,Reason\r\nParacetamol,PCM-01,"Damaged ""carton"", seal"');
  assert.equal(rows[0]['Product Name'],'Paracetamol');
  assert.equal(rows[0]['Batch Number'],'PCM-01');
  assert.equal(rows[0].Reason,'Damaged "carton", seal');
  const dates=parse('\uFEFFProduct Name,Batch Number,Expiry Date\\r\\nMedicine A,LOT-A,05/03/2027\\r\\nMedicine B,LOT-B,31-12-2027');
  const excelSource=extractFunction("function excelDate(v,role='expiry')","\\n  function ");
  const excelDate=new Function('iso','window',excelSource+'; return excelDate;')(iso,{XLSX:null});
  assert.equal(excelDate(dates[0]['Expiry Date']),'2027-03-05','CSV dates must read Indian DD/MM/YYYY without swapping day and month');
  assert.equal(excelDate(dates[1]['Expiry Date']),'2027-12-31','CSV dates must read Indian DD-MM-YYYY correctly');
}


async function testExpiredDispatchAndBatchArchive() {
  const dispatchSource=extractFunction("function submitStockAction(e){","\n  function deleteBatch(id)");
  class FakeFormData { constructor(form){this.values=form.values} get(key){return this.values[key]??''} }
  for(const blockedType of ['received','returned','dispatched','issued']){
    const batch={id:'expired-'+blockedType,productId:'p1',batchNumber:'EXP-LOT',currentQty:10,unit:'strips',expiryDate:'2026-01-01',status:'active'};
    const state={batches:[batch],movements:[],discarded:[]},messages=[],counts={movement:0,saved:0};
    const dispatch=new Function('FormData','state','remainingDays','toast','movement','save','closeModal','render','productOf','confirm','uid','currentOperator','authSession',
      dispatchSource+'; return submitStockAction;')(
        FakeFormData,state,()=>-1,message=>messages.push(message),()=>{counts.movement++},()=>{counts.saved++;return true},
        ()=>{},()=>{},()=>({name:'Paracetamol'}),()=>true,()=> 'new-id',()=> 'Tester',null
      );
    dispatch({preventDefault(){},target:{dataset:{id:batch.id},values:{type:blockedType,quantity:'2',reason:'',reasonOther:'',warehouse:'',reference:''}}});
    assert.equal(batch.currentQty,10,'Expired stock quantity must not change after blocked '+blockedType);
    assert.equal(counts.movement,0,'Expired '+blockedType+' must not create a stock movement');
    assert.equal(counts.saved,0,'Expired '+blockedType+' must not be saved');
    assert.ok(messages.some(message=>message.includes('EXPIRED STOCK')),'Expired '+blockedType+' must show a visible safety warning');
  }

  const archiveSource=extractFunction("function deleteBatch(id){","\n  function saveSettings(e)");
  const archiveState={batches:[{id:'archive-1',productId:'p1',batchNumber:'EMPTY-LOT',currentQty:0,status:'active'}]},archiveMessages=[];
  const archive=new Function('state','productOf','toast','confirm','save','closeModal','render',
    archiveSource+'; return deleteBatch;')(
      archiveState,()=>({name:'Paracetamol'}),message=>archiveMessages.push(message),()=>true,()=>true,()=>{},()=>{}
    );
  archive('archive-1');
  assert.equal(archiveState.batches.length,1,'Archiving must preserve the batch record for stock history');
  assert.equal(archiveState.batches[0].status,'inactive','Archived batches must be excluded from live inventory');
  assert.ok(archiveMessages.some(message=>message.includes('historical links have been preserved')));
}

async function testSafetyGuards() {
  assert.ok(html.includes('EXPIRED STOCK: receiving, returning, dispatching or issuing this batch is blocked.'));
  assert.ok(html.includes('FEFO warning:'));
  assert.ok(html.includes("b.status='inactive'"));
  assert.ok(html.includes('This batch still has '));
  assert.ok(html.includes("const badKeys=new Set(['__proto__','prototype','constructor'])"));
  assert.ok(html.includes('Cloud conflict detected. Automatic upload stopped'));
  assert.ok(html.includes('Demo data is disabled once real inventory exists'));
  assert.ok(!html.includes('signInWithPassword(')&&!html.includes('signInWithOtp('));
  assert.ok(html.includes('src="media/medstock-app-tour.mp4"'));
}


async function test200BatchNotificationCoverage() {
  const source=extractFunction("async function scheduleNativeExpiryNotifications(){","\n  async function disableDeviceNotifications()");
  const storage=new Map(),localStorage={getItem:k=>storage.has(k)?storage.get(k):null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};
  let scheduled=[];
  const warningMessages=[];
  const plugin={checkPermissions:async()=>({display:'granted'}),cancel:async()=>({}),schedule:async options=>{scheduled=options.notifications;return {warning:{message:'Exact alarm permission denied'}}}};
  const today=dateObj(indiaTodayISO());
  const batches=Array.from({length:200},(_,i)=>({id:'wide-'+i,productId:'p'+i,batchNumber:'LOT-'+i,expiryDate:iso(new Date(today.getTime()+(100+i)*86400000)),currentQty:20,unit:'strips',status:'active'}));
  const state={settings:{deviceNotificationsEnabled:true},batches};
  const preferences=()=>({'1d':true,'7d':true,'30d':true,'45d':true,'90d':true});
  const productOf=b=>({name:'Medicine '+b.id});
  const nativeNotificationId=(key,used)=>{let hash=2166136261;for(let i=0;i<key.length;i++){hash^=key.charCodeAt(i);hash=Math.imul(hash,16777619)}let id=(hash>>>0)&0x7fffffff;if(!id)id=1;while(used.has(id)){id=id>=2147483646?1:id+1}used.add(id);return id};
  const scheduler=new Function('getNativeLocalNotifications','state','todayISO','daysBetween','dateObj','reminderSettingsFor','productOf','dayLabel','iso','localStorage','NATIVE_NOTIFICATION_IDS_KEY','nativeNotificationId','toast','ensureMedStockNotificationChannel','MEDSTOCK_NOTIFICATION_CHANNEL_ID','remainingDays',
    source+'; return scheduleNativeExpiryNotifications;')(()=>plugin,state,indiaTodayISO,daysBetween,dateObj,preferences,productOf,dayLabel,iso,localStorage,'wide-ids',nativeNotificationId,message=>warningMessages.push(message),async()=>true,'medstock-expiry-alerts',batch=>daysBetween(dateObj(indiaTodayISO()),dateObj(batch.expiryDate)));
  await scheduler();
  const digests=scheduled.filter(item=>item.extra&&item.extra.date);
  const batchEvents=digests.reduce((sum,item)=>sum+Number(item.extra.batchCount||0),0);
  assert.equal(batchEvents,1200,'All six events for each of 200 batches must be represented in date digests');
  assert.ok(digests.every(item=>item.schedule.allowWhileIdle===true),'One-shot reminders must request delivery during Doze');
  assert.ok(digests.every(item=>item.schedule.isExactNotification===true),'Expiry reminders must request exact alarm scheduling.');
  assert.ok(scheduled.every(item=>item.channelId==='medstock-expiry-alerts'),'One-shot and daily notifications must use the dedicated channel.');
  const daily=scheduled.find(item=>item.extra&&item.extra.stage==='daily-review');
  assert.ok(daily,'The 200-batch schedule must include the recurring daily stock summary.');
  assert.equal(daily.extra.batchCount,200,'The daily summary must account for all 200 active batches.');
  assert.equal(daily.extra.dueWithin30Count,0,'The daily summary must distinguish later-dated batches from the 30-day risk window.');
  assert.ok(daily.body.includes('200 active batches')&&daily.body.includes('0 due within 30 days'));
  assert.ok(digests.length<449,'The 200-batch schedule must stay within the app notification budget');
  assert.ok(warningMessages.some(message=>message.includes('inexact mode')&&message.includes('Alarms & reminders')),'Users must be warned when Android falls back to inexact alarms.');
}

async function testBackupAndOperationalGuards() {
  const saneSource=extractFunction("function isSaneInventoryDate(expiry,mfg='')","\n  const money=");
  const sane=new Function('todayISO',saneSource+'; return isSaneInventoryDate;')(()=>indiaTodayISO());
  const validatorSource=extractFunction("function validateBackupPayload(root){","\n  function restoreBackup(e)");
  const validate=new Function('isSaneInventoryDate',validatorSource+'; return validateBackupPayload;')(sane);
  const good={products:[{id:'p1',name:'Paracetamol'}],batches:[{id:'b1',productId:'p1',batchNumber:'LOT-1',expiryDate:'2027-12-31',mfgDate:''}]};
  assert.equal(validate(good).batches.length,1);
  const unsafeNested=JSON.parse('{"products":[{"id":"p1","name":"Paracetamol","extra":{"__proto__":{"admin":true}}}],"batches":[]}');
  assert.throws(()=>validate(unsafeNested),/Unsafe backup property/);
  assert.throws(()=>validate(JSON.parse('{"products":[],"batches":[],"__proto__":{"admin":true}}')),/Unsupported backup section/);
  assert.throws(()=>validate({products:[{id:'p1',name:'  '}],batches:[]}),/valid medicine name/);
  assert.ok(html.includes('EXPIRED STOCK: receiving, returning, dispatching or issuing this batch is blocked.'));
  assert.ok(html.includes('const barcodeOwner=barcode&&state.products.find'));
  assert.ok(html.includes("if(!name||!manufacturer||!form||!batchNo)"));
  assert.ok(html.includes("b.status='inactive'"));
  assert.ok(html.includes('This batch still has '));
  assert.ok(html.includes("const badKeys=new Set(['__proto__','prototype','constructor'])"));
  assert.ok(html.includes('Cloud conflict detected. Automatic upload stopped'));
  assert.ok(html.includes('Demo data is disabled once real inventory exists'));
  assert.ok(html.includes('expiryMonthYear'));
  assert.ok(html.includes('function lockApplication'));
  assert.ok(html.includes('function scanBarcodeForAddStock'));
  assert.ok(html.includes('if(!availability?.isAvailable)'),'Barcode availability must read the ML Kit isAvailable property.');
  assert.ok(html.includes("const barcode=String(raw.barcode||raw.Barcode||raw['Barcode / GTIN']||'').trim()"),'Excel product import must define the barcode field.');
  assert.ok(html.includes("if(barcode)product.barcode=barcode"),'Live-stock import must update the existing product barcode.');
  assert.ok(html.includes("if(barcode&&state.products.some(p=>String(p.barcode||'').trim()===barcode&&p.id!==product?.id))"),'Live-stock import must reject duplicate product barcodes.');
  assert.ok(html.includes("form,barcode,createdAt:new Date().toISOString()"),'New stock-imported products must retain their barcode.');
  assert.ok(html.includes('Medicine name, manufacturer, strength / dosage form, batch / lot number and quantity are required.'));
  assert.ok(!html.includes('Expiry date is the only required field'));
  assert.ok(html.includes('directory:fs.Directory.Documents'),'Android exports must use persistent Documents storage, not temporary cache.');
  assert.ok(!html.includes('Excel tools are unavailable offline. Saving the inventory as CSV instead.'),'Offline Excel exports must create real XLSX workbooks, not fall back to CSV.');
  assert.ok(html.includes('function buildOfflineXlsx(')&&html.includes('buildOfflineXlsx(sheets)'),'Full inventory export must use the built-in offline XLSX writer.');
  assert.ok(html.includes('localBusinessISO(d.date)'),'Discard-date filtering must use India local date, not UTC date');
  assert.ok(html.includes('1 day')&&html.includes("'day':'days'"));
}


async function testNativeGoogleAuthCallback() {
  const source=extractFunction("async function handleNativeAuthCallback(url){","\n  async function setupNativeDeepLinks()");
  const exchanged=[],shown=[],closed={value:0};
  const client={auth:{
    exchangeCodeForSession:async code=>{exchanged.push(code);return {error:null}},
    setSession:async tokens=>{shown.push(tokens);return {error:null}}
  }};
  const handler=new Function('getSupabaseClient','window','toast','URL','URLSearchParams',
    source+'; return handleNativeAuthCallback;')(
      async()=>client,{MedStockBrowser:{close:async()=>{closed.value++}}},message=>shown.push(message),URL,URLSearchParams
    );
  assert.equal(await handler('com.medstock.alert://login-callback?code=pkce-code-123'),true);
  assert.deepEqual(exchanged,['pkce-code-123'],'Supabase must receive the PKCE code, not the complete callback URL');
  assert.equal(closed.value,1,'The browser tab must close after successful session exchange');
  await assert.rejects(()=>handler('com.medstock.alert://login-callback?error=access_denied&error_description=User%20cancelled'),/User cancelled/);
  assert.equal(await handler('https://example.com/?code=ignored'),false,'Unrelated deep links must not be accepted');
  await assert.rejects(()=>handler('com.medstock.alert://login-callback'),/without an authorisation code/);
  const tokenHandler=new Function('getSupabaseClient','window','toast','URL','URLSearchParams',
    source+'; return handleNativeAuthCallback;')(
      async()=>client,{MedStockBrowser:{close:async()=>{}}},()=>{},URL,URLSearchParams
    );
  assert.equal(await tokenHandler('com.medstock.alert://login-callback#access_token=access&refresh_token=refresh'),true);
  assert.deepEqual(shown[shown.length-1],{access_token:'access',refresh_token:'refresh'});
}


async function testNotificationChannelConfig() {
  const source=extractFunction("async function ensureMedStockNotificationChannel(plugin){","\n  async function scheduleNativeExpiryNotifications");
  const created=[];
  const ensure=new Function('window','console','MEDSTOCK_NOTIFICATION_CHANNEL_ID',
    source+'; return ensureMedStockNotificationChannel;')(
      {Capacitor:{getPlatform:()=> 'android'}},{warn(){}},'medstock-expiry-alerts'
    );
  assert.equal(await ensure({createChannel:async value=>created.push(value)}),true);
  assert.deepEqual(created[0],{
    id:'medstock-expiry-alerts',
    name:'Medicine expiry alerts',
    description:'Urgent expiry alerts, missed reminders and the daily MedStock stock review.',
    importance:5,visibility:1,vibration:true,lights:true,lightColor:'#0F8B83'
  });
  assert.equal(await ensure({}),false,'Unsupported channel APIs must safely retain the plugin default channel');
}

async function testNotificationOnboarding() {
  const source=extractFunction("async function showNotificationOnboarding(options={}){","\n  async function scheduleNotificationSetupConfirmation");
  const promptKey='medstock-alert-notification-onboarding-v1',optOutKey='medstock-alert-notification-optout-v1';
  const makeHarness=(permission,opts={})=>{
    const values=new Map();if(opts.dismissed)values.set(promptKey,'dismissed');if(opts.optOut)values.set(optOutKey,'1');
    const localStorage={getItem:key=>values.has(key)?values.get(key):null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};
    const state={settings:{deviceNotificationsEnabled:!!opts.enabled,browserNotifications:!!opts.enabled}};
    const calls={banner:[],prompts:0,saves:0};
    const plugin={checkPermissions:async()=>({display:permission})};
    const fn=new Function('getNativeLocalNotifications','appLockLocked','localStorage','state','save','updateNotificationPermissionBanner','openNotificationSetupPrompt','setTimeout','console','NOTIFICATION_PROMPT_KEY','NOTIFICATION_OPTOUT_KEY',
      source+'; return showNotificationOnboarding;')(
      ()=>plugin,false,localStorage,state,()=>{calls.saves++},value=>calls.banner.push(value),()=>{calls.prompts++},()=>0,{warn(){}},promptKey,optOutKey
    );
    return {fn,state,calls,localStorage};
  };
  const denied=makeHarness('denied');
  await denied.fn();
  assert.deepEqual(denied.calls.banner,[true],'A denied Android permission must leave a visible allow-notifications banner');
  assert.equal(denied.calls.prompts,1,'The first Android launch must show the notification explanation prompt');
  denied.localStorage.setItem(promptKey,'dismissed');
  await denied.fn();
  assert.equal(denied.calls.prompts,1,'Dismissing onboarding must not reopen the modal on every launch');
  assert.deepEqual(denied.calls.banner,[true,true],'The persistent allow button must remain after dismissing onboarding');

  const granted=makeHarness('granted');
  await granted.fn({scheduleIfGranted:false});
  assert.equal(granted.state.settings.deviceNotificationsEnabled,false,'Existing OS permission must not silently turn reminders back on after a user disabled them');
  assert.equal(granted.calls.saves,0);
  assert.deepEqual(granted.calls.banner,[true],'An already-granted OS permission still needs an explicit in-app enable action');

  const scheduledNotifications=[],values=new Map();
  const localStorage={getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};
  const scheduleSource=extractFunction("async function scheduleNotificationSetupConfirmation(plugin){","\n  function notificationPermissionLabel()");
  const scheduleTest=new Function('localStorage','NOTIFICATION_TEST_KEY','NOTIFICATION_TEST_ID','NATIVE_NOTIFICATION_IDS_KEY','console','MEDSTOCK_NOTIFICATION_CHANNEL_ID',
    scheduleSource+'; return scheduleNotificationSetupConfirmation;')(
      localStorage,'medstock-alert-notification-test-v1',2147482999,'medstock-alert-native-notification-ids-v1',{warn(){}},'medstock-expiry-alerts'
    );
  const mockPlugin={schedule:async value=>{scheduledNotifications.push(...value.notifications);return {}}};
  await scheduleTest(mockPlugin);
  assert.equal(scheduledNotifications.length,1,'A successful permission setup must schedule one visible confirmation notification');
  assert.equal(scheduledNotifications[0].title,'MedStock notifications are on');
  assert.ok(new Date(scheduledNotifications[0].schedule.at).getTime()>Date.now());
  assert.ok(JSON.parse(localStorage.getItem('medstock-alert-native-notification-ids-v1')).includes(2147482999));
  await scheduleTest(mockPlugin);
  assert.equal(scheduledNotifications.length,1,'The confirmation notification must be a one-time setup check');

  const optedOut=makeHarness('granted',{optOut:true});
  await optedOut.fn();
  assert.equal(optedOut.state.settings.deviceNotificationsEnabled,false,'A deliberate user opt-out must be respected');
  assert.deepEqual(optedOut.calls.banner,[false]);
}


async function testOfflineXlsxWriter() {
  const start=html.indexOf("function xlsxXmlEscape(");
  const end=html.indexOf("\n  async function backup()",start);
  assert.ok(start>=0&&end>start,"Offline XLSX writer must be bundled before backup actions");
  const writerSource=html.slice(start,end);
  const build=new Function("TextEncoder","Uint8Array","DataView",writerSource+"; return buildOfflineXlsx;")(TextEncoder,Uint8Array,DataView);
  const bytes=build([{name:"Inventory & Data",rows:[{Medicine:"Paracetamol",Quantity:25,Active:true},{Medicine:"Amoxicillin",Quantity:2,Active:false}]},{name:"Import Instructions",rows:[{Instruction:"Keep headers unchanged."}]}]);
  assert.ok(bytes instanceof Uint8Array&&bytes[0]===0x50&&bytes[1]===0x4b,"Writer must return a ZIP/XLSX file");
  const decoder=new TextDecoder(),entries=new Map();let offset=0;
  while(offset+4<=bytes.length){
    const view=new DataView(bytes.buffer,bytes.byteOffset+offset,bytes.byteLength-offset);
    if(view.getUint32(0,true)!==0x04034b50)break;
    const nameLength=view.getUint16(26,true),extraLength=view.getUint16(28,true),size=view.getUint32(18,true);
    const name=decoder.decode(bytes.subarray(offset+30,offset+30+nameLength));
    const dataStart=offset+30+nameLength+extraLength;
    entries.set(name,decoder.decode(bytes.subarray(dataStart,dataStart+size)));
    offset=dataStart+size;
  }
  assert.ok(entries.has("[Content_Types].xml")&&entries.has("xl/workbook.xml")&&entries.has("xl/worksheets/sheet1.xml"),"Workbook package must contain required Open XML parts");
  assert.ok(entries.get("xl/workbook.xml").includes("Inventory &amp; Data")&&entries.get("xl/workbook.xml").includes("Import Instructions"),"Workbook must preserve sheet names and escape XML");
  const sheet=entries.get("xl/worksheets/sheet1.xml");
  assert.ok(sheet.includes("Paracetamol")&&sheet.includes("<v>25</v>")&&sheet.includes('t="b"><v>1</v>'),"Workbook must preserve text, numeric and boolean cell values");
  assert.ok(entries.get("xl/worksheets/sheet2.xml").includes("Keep headers unchanged."),"Second workbook sheet must contain the import guide");
  assert.ok(html.includes("function exportExcel()")&&html.includes("buildOfflineXlsx(sheets)"),"Full backup export must use offline XLSX writer");
  assert.ok(html.includes("buildOfflineXlsx([{name:'Discarded History',rows:data}])"),"Discarded history export must use offline XLSX writer");
  assert.ok(html.includes("buildOfflineXlsx([{name:'Live Stock'"),"Live stock export must use offline XLSX writer");
}

async function testSettingsAndMobileLayout() {
  assert.ok(html.includes('Enable device reminders'),'The dashboard must visibly prompt users to enable Android reminders');
  assert.ok(html.includes('id="notificationPermissionBanner"')&&html.includes('function showNotificationOnboarding'),'Android permission must have a persistent banner and first-launch onboarding.');
  assert.ok(html.includes('data-action="allow-notifications-onboarding"')&&html.includes('data-action="dismiss-notification-onboarding"'),'The first-launch permission screen must have Allow and Not now actions.');
  assert.ok(html.includes('scheduleNotificationSetupConfirmation')&&html.includes('NOTIFICATION_TEST_ID'),'Successful permission setup must schedule a visible test notification.');
  assert.ok(!html.includes("if(state.settings.deviceNotificationsEnabled)setTimeout(()=>scheduleNativeExpiryNotifications"),'Android reminders must not be scheduled by a second startup timer.');
  assert.ok(html.includes("addListener?.('appStateChange'")||html.includes("addListener('appStateChange'"),'Android resume must use the native appStateChange event to refresh reminders.');
  assert.ok(!html.includes('Notification visibility check:'),'Document visibility must not launch a second competing native reschedule.');
  assert.ok(html.includes('importance:5')&&html.includes('visibility:1')&&html.includes('createChannel'),'Android notifications must use a high-importance, lock-screen-visible channel.');
  assert.ok(html.includes('channelId:MEDSTOCK_NOTIFICATION_CHANNEL_ID'),'Every Android scheduled alert must be attached to the visible MedStock channel.');
  assert.ok(html.includes('position:fixed;top:60px;left:max(0px,calc(50vw - 800px))'),'Desktop navigation must stay fixed while the dashboard scrolls.');
  assert.ok(html.includes('position:fixed;left:0;right:0;top:56px'),'Mobile navigation must stay fixed below the app header.');
  assert.ok(html.includes('.notification-permission-banner{display:none;position:fixed')&&html.includes('z-index:45')&&html.includes('.modal-backdrop{position:fixed;inset:0;background:rgba(8,27,41,.52);z-index:50'),'The permission banner must remain below the first-launch permission dialog.');
  assert.ok(!html.includes('Exact-alarm permission is not requested by this app'));
  assert.ok(html.includes('deviceNotificationsEnabled:false'),'Notifications require an explicit user permission action');
  assert.ok(html.includes('isExactNotification:true')&&html.includes('allowWhileIdle:true'),'Android reminders must request exact and Doze-aware scheduling.');
  assert.ok(html.includes('changeExactNotificationSetting')&&html.includes('checkExactNotificationSetting'),'The enable-reminders action must check and request exact-alarm access.');
  assert.ok(html.includes('Unrestricted')&&html.includes('battery saver'),'The app must explain Android battery optimization limits for reminder delivery.');
  assert.ok(html.includes('.topbar{min-height:60px;height:60px'));
  assert.ok(html.includes('position:fixed;top:60px;left:max(0px,calc(50vw - 800px))'));
  assert.ok(html.includes('.alert-row{display:flex'));
  assert.ok(html.includes('.notification-card{display:block'));
  assert.ok(html.includes('src="media/medstock-app-tour.mp4"'));
  assert.ok(html.includes('com.medstock.alert://login-callback'));
  assert.ok(!html.includes('signInWithPassword(')&&!html.includes('signInWithOtp('));
}

(async()=>{
  const tests=[
    ['Indian date and month/year parsing',testDates],
    ['Urgent, expired and missed reminder alerts',testCatchUpAlerts],
    ['500-batch Android reminder grouping',testNativeReminderGrouping],
    ['200-batch reminder coverage and Doze delivery',test200BatchNotificationCoverage],
    ['Add-stock validation, duplicate-batch and barcode guards',testAddStockGuards],
    ['Offline CSV parsing',testCsvParser],
    ['Offline XLSX workbook generation',testOfflineXlsxWriter],
    ['Backup validation and operational safety guards',testBackupAndOperationalGuards],
    ['Expired-stock dispatch block and history-preserving archive',testExpiredDispatchAndBatchArchive],
    ['Android Google PKCE callback exchange',testNativeGoogleAuthCallback],
    ['Android notification channel visibility',testNotificationChannelConfig],
    ['First-launch Android notification permission onboarding',testNotificationOnboarding],
    ['Settings, alerts and mobile layout',testSettingsAndMobileLayout],
    ['Medicine safety and security guards',testSafetyGuards]
  ];
  for(const [name,test] of tests){await test();process.stdout.write('PASS  '+name+'\\n')}
  process.stdout.write('All MedStock regression tests passed.\\n');
})().catch(error=>{process.stderr.write('FAIL  '+(error.stack||error.message||error)+'\\n');process.exitCode=1});
