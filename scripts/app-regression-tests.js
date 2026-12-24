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
  assert.ok(html.includes("const catchupKey='catchup_'+iso(latest.due)")&&html.includes("result.push({key:'expired'"),'Missed reminder cycles and expired event types must be generated');
  assert.ok(html.includes('function generateAlerts(options={})')&&html.includes('function render(){generateAlerts();')&&html.includes('generateAlerts({suppressExternal:true})'),'Alert events must be generated on startup, after cloud downloads and whenever a page renders');
  assert.ok(html.includes("const dailySummaryBody='Daily stock summary: '+dailyBatches.length"),'Daily reminder must summarize every active batch');
  assert.ok(html.includes('group.items.slice(0,8)')&&html.includes("more+' more batch(es). Open MedStock to review all.'"),'Large grouped reminders must summarise excess batches and direct users to the complete in-app list.');
  assert.ok(html.includes("const expiryDays=remainingDays(b),expired=expiryDays!==null&&expiryDays<=0;")&&html.includes("if(expired&&!['discarded','damaged','adjustment-out','transfer'].includes(type))"),'Expired batches and stock expiring today must block ordinary receive/return/dispatch/issue transactions');
  assert.ok(html.includes("function excelDate(v,role='expiry')")&&html.includes('const day=+m[1],mo=+m[2],y=+m[3]')&&html.includes('v.getUTCFullYear()'),'Indian CSV day/month text and Excel date cells must retain the correct calendar day');
}

async function testDates() {
  const excelSource=extractFunction("function excelDate(v,role='expiry')","\n  function ");
  const excelDate=new Function('iso','window',excelSource+'; return excelDate;')(iso,{XLSX:null});
  assert.equal(excelDate('05/03/2027'),'2027-03-05','5 March must remain 5 March, not become 3 May');
  assert.equal(excelDate('05-03-2027'),'2027-03-05');
  assert.equal(excelDate('03/05/2027'),'2027-05-03','Numeric dates are interpreted as Indian DD/MM/YYYY');
  assert.equal(excelDate('5 March 2027'),'2027-03-05');
  assert.equal(excelDate('05-Mar-2027'),'2027-03-05');
  assert.equal(excelDate(new Date(Date.UTC(2027,2,5))),'2027-03-05','Excel Date objects must use their UTC calendar date independent of device timezone');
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
  const source=extractFunction("function getAlertStages(batch){","\n  function generateAlerts(options={})");
  let today=indiaTodayISO();const remaining=batch=>daysBetween(dateObj(today),dateObj(batch.expiryDate));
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
  const missedBatch={id:'missed',expiryDate:longDate,currentQty:5,status:'active'};
  const firstCatchup=stages(missedBatch).find(x=>x.key.startsWith('catchup_'));
  assert.ok(firstCatchup,'Missed 90-day/45-day reminders must create an in-app catch-up alert after reopening.');
  state.alerts.push({batchId:'missed',stage:firstCatchup.key,expiryDate:longDate});
  today=iso(new Date(dateObj(today).getTime()+16*86400000));
  const laterCatchup=stages(missedBatch).find(x=>x.key.startsWith('catchup_'));
  assert.ok(laterCatchup&&laterCatchup.key!==firstCatchup.key,'A previous catch-up must not suppress a later missed 30-day reminder.');
  const alreadyExpired={id:'already-expired',expiryDate:iso(new Date(dateObj(today).getTime()-86400000)),currentQty:5,status:'active'};
  const expiredStages=stages(alreadyExpired);
  assert.ok(expiredStages.some(x=>x.key.startsWith('catchup_'))&&expiredStages.some(x=>x.key==='expired'),'Reopening after expiry must preserve both missed-reminder history and the expired-stock alert.');
}

async function testNativeOneShotReminderSurvivesRefresh() {
  const source=extractFunction("async function scheduleNativeExpiryNotifications(){","\n  async function disableDeviceNotifications()");
  const RealDate=Date;let nowMs=RealDate.now();class FakeDate extends RealDate{constructor(...args){if(args.length)super(...args);else super(nowMs)}static now(){return nowMs}}
  const storage=new Map(),localStorage={getItem:key=>storage.has(key)?storage.get(key):null,setItem:(key,value)=>storage.set(key,String(value)),removeItem:key=>storage.delete(key)};
  let active=[];const plugin={checkPermissions:async()=>({display:'granted'}),cancel:async({notifications})=>{const ids=new Set(notifications.map(item=>Number(item.id)));active=active.filter(item=>!ids.has(Number(item.id)));return{}},schedule:async({notifications})=>{active.push(...notifications);return{}}};
  const today=dateObj(indiaTodayISO()),expiredDate=iso(new Date(today.getTime()-86400000)),state={settings:{deviceNotificationsEnabled:true},batches:[{id:'expired-one',productId:'p1',batchNumber:'LOT-EXP',expiryDate:expiredDate,currentQty:4,unit:'strips',status:'active'}]};
  const preferences=()=>({'1d':false,'7d':false,'30d':false,'45d':false,'90d':false}),productOf=()=>({name:'Test medicine'});
  const nativeNotificationId=(key,used)=>{let hash=2166136261;for(let i=0;i<key.length;i++){hash^=key.charCodeAt(i);hash=Math.imul(hash,16777619)}let id=(hash>>>0)&0x7fffffff;if(!id)id=1;while(used.has(id)){id=id>=2147483646?1:id+1}used.add(id);return id};
  const scheduler=new Function('Date','getNativeLocalNotifications','state','todayISO','daysBetween','dateObj','reminderSettingsFor','productOf','dayLabel','iso','localStorage','NATIVE_NOTIFICATION_IDS_KEY','nativeNotificationId','toast','ensureMedStockNotificationChannel','MEDSTOCK_NOTIFICATION_CHANNEL_ID','remainingDays',source+'; return scheduleNativeExpiryNotifications;')(
    FakeDate,()=>plugin,state,indiaTodayISO,daysBetween,dateObj,preferences,productOf,dayLabel,iso,localStorage,'one-shot-ids',nativeNotificationId,()=>{},async()=>true,'medstock-expiry-alerts-private-v2',batch=>daysBetween(dateObj(indiaTodayISO()),dateObj(batch.expiryDate))
  );
  await scheduler();const first=active.find(item=>item.extra?.date&&item.body.includes('EXPIRED – stop issue/dispatch'));assert.ok(first);
  const firstAt=new Date(first.schedule.at).getTime(),markerKey='medstock-expired-notified-v2-expired-one-'+expiredDate;assert.equal(Number(localStorage.getItem(markerKey)),firstAt);
  nowMs+=15000;await scheduler();const second=active.find(item=>item.extra?.date&&item.body.includes('EXPIRED – stop issue/dispatch'));assert.ok(second);assert.equal(new Date(second.schedule.at).getTime(),firstAt);
  nowMs+=50000;await scheduler();assert.equal(active.some(item=>item.extra?.date&&item.body.includes('EXPIRED – stop issue/dispatch')),false);assert.equal(localStorage.getItem(markerKey),'done');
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
    source+'; return scheduleNativeExpiryNotifications;')(()=>plugin,state,indiaTodayISO,daysBetween,dateObj,preferences,productOf,dayLabel,iso,localStorage,'test-ids',nativeNotificationId,async()=>true,'medstock-expiry-alerts-private-v2',batch=>daysBetween(dateObj(indiaTodayISO()),dateObj(batch.expiryDate)));
  await scheduler();
  const digests=scheduled.filter(item=>item.extra&&item.extra.date);
  assert.ok(digests.length<=5,'500 batches sharing an expiry must create a handful of date digests, not 500 notifications');
  assert.ok(digests.some(item=>item.extra.batchCount===500),'A digest must include all 500 batches');
  const daily=scheduled.find(item=>item.extra&&item.extra.stage==='daily-review');
  assert.ok(daily,'A daily all-batch stock summary must always be scheduled.');
  assert.equal(daily.extra.batchCount,500,'The daily summary must account for all 500 active batches.');
  assert.equal(daily.extra.dueWithin30Count,500,'The daily summary must include every batch due within 30 days.');
  assert.ok(daily.body.includes('500 active batches')&&daily.body.includes('500 due within 30 days'),'The daily notification must show the actual batch totals.');

  assert.ok(scheduled.every(item=>item.channelId==='medstock-expiry-alerts-private-v2'),'Every Android reminder must use the dedicated high-importance channel.');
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
  const source=extractFunction("function parseCsvRows(text){","\n  function parseImportNumber"),parse=new Function(source+'; return parseCsvRows;')();
  const rows=parse('Product Name,Batch Number,Reason\r\nParacetamol,PCM-01,"Damaged ""carton"", seal"');
  assert.equal(rows[0]['Product Name'],'Paracetamol');assert.equal(rows[0]['Batch Number'],'PCM-01');assert.equal(rows[0].Reason,'Damaged "carton", seal');
  const dates=parse('\uFEFFProduct Name,Batch Number,Expiry Date\r\nMedicine A,LOT-A,05/03/2027\r\nMedicine B,LOT-B,31-12-2027');
  const excelSource=extractFunction("function excelDate(v,role='expiry')","\n  function "),excelDate=new Function('iso','window',excelSource+'; return excelDate;')(iso,{XLSX:null});
  assert.equal(excelDate(dates[0]['Expiry Date']),'2027-03-05');assert.equal(excelDate(dates[1]['Expiry Date']),'2027-12-31');
  assert.throws(()=>parse('Name,Quantity\r\n"Broken,2'),/unterminated quoted field/);
  assert.throws(()=>parse('Name,Quantity\r\nA,2,extra'),/more values than the header/);
  assert.throws(()=>parse('Name,Quantity\r\nA,"2"x'),/after a quoted field/);
  const numberSource=extractFunction("function parseImportNumber(value){","\n  function importLiveStock(e)"),parseNumber=new Function(numberSource+'; return parseImportNumber;')();
  assert.equal(parseNumber('1,250.5'),1250.5);assert.equal(parseNumber('0'),0);assert.equal(parseNumber(''),null);assert.equal(parseNumber('twelve'),null);assert.equal(parseNumber('-1'),null);
}
async function testImportRejectsMissingOrInvalidQuantities() {
  const importSource=extractFunction("function importLiveStock(e){","\n  function excelDate"),parserSource=extractFunction("function parseCsvRows(text){","\n  function parseImportNumber");
  const parseCsvRows=new Function(parserSource+'; return parseCsvRows;')(),numberSource=extractFunction("function parseImportNumber(value){","\n  function importLiveStock(e)"),parseImportNumber=new Function(numberSource+'; return parseImportNumber;')(),excelSource=extractFunction("function excelDate(v,role='expiry')","\n  function "),excelDate=new Function('iso','window',excelSource+'; return excelDate;')(iso,{XLSX:null});
  const makeRun=csv=>{
    const product={id:'p1',name:'Paracetamol',manufacturer:'Acme Labs',form:'500 mg tablet',barcode:''},batch={id:'b1',productId:'p1',batchNumber:'LOT-1',expiryDate:'2027-12-31',mfgDate:'',currentQty:10,openingQty:10,status:'active'};
    const state={settings:{userName:'Tester'},products:[product],batches:[batch],movements:[]},calls={movement:0,saved:0,messages:[]};
    class Reader{readAsText(){this.result=csv;this.onload()}}
    const movement=(target,type,quantity)=>{calls.movement++;target.currentQty+=type==='adjustment-in'?quantity:-quantity;return true};
    const run=new Function('FileReader','state','cloudApplying','window','confirm','parseCsvRows','parseImportNumber','excelDate','isSaneInventoryDate','uid','movement','save','render','toast','console','todayISO','daysBetween','dateObj',importSource+'; return importLiveStock;')(
      Reader,state,false,{XLSX:null},()=>true,parseCsvRows,parseImportNumber,excelDate,()=>true,()=> 'test-id',movement,()=>{calls.saved++;return true},()=>{},message=>calls.messages.push(message),{error(){}},indiaTodayISO,daysBetween,dateObj
    );
    run({target:{files:[{name:'inventory.csv'}],value:''}});return {state,calls};
  };
  const header='Product ID,Product Name,Manufacturer,Form / Model,Batch Number,Expiry Date,Current Quantity\r\n';
  const blank=makeRun(header+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,');
  assert.equal(blank.state.batches[0].currentQty,10);assert.equal(blank.calls.movement,0);
  const malformed=makeRun(header+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,ten');
  assert.equal(malformed.state.batches[0].currentQty,10);assert.equal(malformed.calls.movement,0);
  const zero=makeRun(header+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,0');
  assert.equal(zero.state.batches[0].currentQty,0,'Import failed: '+JSON.stringify(zero.calls.messages));assert.equal(zero.calls.movement,1);
}



async function testExpiredDispatchAndBatchArchive() {
  const quarantineSource=extractFunction("function isExpiryQuarantineWarehouse(value){","\n  function movement");
  const isExpiryQuarantineWarehouse=new Function(quarantineSource+'; return isExpiryQuarantineWarehouse;')();
  const dispatchSource=extractFunction("function submitStockAction(e){","\n  function deleteBatch(id)");
  class FakeFormData { constructor(form){this.values=form.values} get(key){return this.values[key]??''} }
  for(const blockedType of ['received','returned','dispatched','issued']){
    const batch={id:'expired-'+blockedType,productId:'p1',batchNumber:'EXP-LOT',currentQty:10,unit:'strips',expiryDate:'2026-01-01',status:'active'};
    const state={batches:[batch],movements:[],discarded:[]},messages=[],counts={movement:0,saved:0};
    const dispatch=new Function('FormData','state','remainingDays','toast','movement','save','closeModal','render','productOf','confirm','uid','currentOperator','authSession','isExpiryQuarantineWarehouse',
      dispatchSource+'; return submitStockAction;')(
        FakeFormData,state,()=>-1,message=>messages.push(message),()=>{counts.movement++},()=>{counts.saved++;return true},
        ()=>{},()=>{},()=>({name:'Paracetamol'}),()=>true,()=> 'new-id',()=> 'Tester',null,isExpiryQuarantineWarehouse
      );
    dispatch({preventDefault(){},target:{dataset:{id:batch.id},values:{type:blockedType,quantity:'2',reason:'',reasonOther:'',warehouse:'',reference:''}}});
    assert.equal(batch.currentQty,10,'Expired stock quantity must not change after blocked '+blockedType);
    assert.equal(counts.movement,0,'Expired '+blockedType+' must not create a stock movement');
    assert.equal(counts.saved,0,'Expired '+blockedType+' must not be saved');
    assert.ok(messages.some(message=>message.includes('EXPIRED STOCK')),'Expired '+blockedType+' must show a visible safety warning');
  }

  const movementSource=extractFunction("function movement(batch,type,qty,reason,extra={}){", "\n  const nav=");
  const movementState={movements:[]},movementMessages=[];
  const directMovement=new Function('remainingDays','toast','state','uid','currentOperator','authSession','isExpiryQuarantineWarehouse',
    movementSource+'; return movement;')(
      ()=>-1,message=>movementMessages.push(message),movementState,()=> 'mv-1',()=> 'tester',null,isExpiryQuarantineWarehouse
    );
  for(const blockedType of ['received','returned','adjustment-in','dispatched','issued']){
    const batch={id:'direct-'+blockedType,productId:'p1',currentQty:10,expiryDate:'2026-01-01'};
    assert.equal(directMovement(batch,blockedType,2,'direct attempt'),false,'Core movement function must block expired '+blockedType+' without the form handler.');
    assert.equal(batch.currentQty,10);
  }
  assert.equal(movementState.movements.length,0,'Blocked direct movements must not write stock history.');
  const removalBatch={id:'remove',productId:'p1',currentQty:10,expiryDate:'2026-01-01'};
  assert.equal(directMovement(removalBatch,'adjustment-out',2,'Documented expiry disposal'),true,'Documented expired-stock removal remains permitted.');
  assert.equal(removalBatch.currentQty,8);
  const transferBatch={id:'hold',productId:'p1',currentQty:10,expiryDate:'2026-01-01'};
  assert.equal(directMovement(transferBatch,'transfer',10,'Quarantine',{warehouse:'Expiry quarantine'}),true,'Expired stock can only be transferred into quarantine/hold.');
  assert.equal(transferBatch.currentQty,10);
  for(const label of ['Non-expired stock','Unexpired stock','Not expired shelf','Not expired quarantine','Unexpired hold']){
    const blockedTransfer={id:'unsafe-'+label,productId:'p1',currentQty:10,expiryDate:'2026-01-01'};
    assert.equal(directMovement(blockedTransfer,'transfer',10,'Transfer',{warehouse:label}),false);
    assert.equal(blockedTransfer.currentQty,10);
  }
  assert.equal(isExpiryQuarantineWarehouse('Expiry quarantine'),true);
  assert.equal(isExpiryQuarantineWarehouse('Expired goods hold'),true);
  assert.equal(isExpiryQuarantineWarehouse('Non-expired stock'),false);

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

async function testDemoSampleDataLifecycle() {
  const seedSource=extractFunction("function seed(){","\n  function deleteSampleData");
  const deleteSource=extractFunction("function deleteSampleData(){","\n  const tourSteps");
  const stateWith=()=>({products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[]});
  const today=indiaTodayISO();
  const addMonths=(date,months)=>new Date(date.getFullYear(),date.getMonth()+months,date.getDate());
  const makeSeed=(state)=>{
    let id=0,saves=0;const messages=[];
    const run=new Function('state','iso','addMonths','dateObj','todayISO','uid','REMINDER_DEFAULTS','save','render','toast',seedSource+'; return seed;')(
      state,iso,addMonths,dateObj,indiaTodayISO,()=> 'sample-'+(++id),
      {'1d':true,'7d':true,'30d':true,'45d':true,'90d':true},
      ()=>{saves++;return true},()=>{},message=>messages.push(message)
    );
    return {run,get saves(){return saves},messages};
  };

  const guarded=stateWith();
  guarded.products.push({id:'real-product',name:'Real inventory'});
  guarded.batches.push({id:'real-batch',productId:'real-product',batchNumber:'REAL-01',currentQty:5});
  const guard=makeSeed(guarded);guard.run();
  assert.equal(guarded.products.length,1,'Sample loading must refuse to mix demo items into real inventory.');
  assert.equal(guarded.batches.length,1);
  assert.equal(guard.saves,0);
  assert.ok(guard.messages.some(message=>message.includes('disabled once real inventory exists')));

  const state=stateWith();const seeded=makeSeed(state);seeded.run();
  assert.equal(state.products.length,7,'The demo loader must create seven clearly tagged sample products.');
  assert.equal(state.batches.length,7,'Each sample product must have one batch.');
  assert.equal(state.movements.length,8,'Sample opening balances and the sample discard must create history entries.');
  assert.equal(state.discarded.length,1,'The sample set must exercise discarded-stock history.');
  assert.ok(state.products.every(item=>item.isSample&&item.sampleTag==='medstock-demo'));
  assert.ok(state.batches.every(item=>item.isSample&&item.sampleTag==='medstock-demo'));
  assert.equal(seeded.saves,1);

  const remainingDays=batch=>daysBetween(dateObj(today),dateObj(batch.expiryDate));
  const expirySource=extractFunction("function expiryStatus(batch){","\n  function qtySum");
  const expiryStatus=new Function('remainingDays',expirySource+'; return expiryStatus;')(remainingDays);
  const expired=state.batches.find(batch=>batch.batchNumber==='DEMO-EXPIRED-001');
  const todayBatch=state.batches.find(batch=>batch.batchNumber==='DEMO-TODAY-001');
  const lowBatch=state.batches.find(batch=>batch.batchNumber==='DEMO-LOW-001');
  assert.ok(expired&&todayBatch&&lowBatch,'Expired, due-today and low-stock demo batches must be included.');
  assert.equal(remainingDays(expired),-1);
  assert.equal(expiryStatus(expired).key,'expired');
  assert.equal(remainingDays(todayBatch),0);
  assert.equal(expiryStatus(todayBatch).key,'critical');
  assert.ok(Number(lowBatch.currentQty)<=Number(lowBatch.minStock),'The sample set must exercise the low-stock indicator.');

  const reminderSource=extractFunction("function reminderSettingsFor(batch){","\n  function getAlertStages");
  const reminderSettingsFor=new Function('REMINDER_DEFAULTS',reminderSource+'; return reminderSettingsFor;')({'1d':true,'7d':true,'30d':true,'45d':true,'90d':true});
  const stagesSource=extractFunction("function getAlertStages(batch){","\n  function generateAlerts");
  const getAlertStages=new Function('state','remainingDays','dateObj','todayISO','iso','reminderSettingsFor',stagesSource+'; return getAlertStages;')(
    state,remainingDays,dateObj,indiaTodayISO,iso,reminderSettingsFor
  );
  assert.ok(getAlertStages(expired).some(stage=>stage.key==='expired'),'Expired sample stock must create an expired alert stage.');
  assert.ok(getAlertStages(todayBatch).some(stage=>stage.key==='0d'),'The due-today sample must create a due-today alert stage.');

  const generateSource=extractFunction("function generateAlerts(options={}){","\n  const APP_LOCK_STORAGE_KEY");
  const productOf=batch=>state.products.find(item=>item.id===batch.productId)||{name:'Missing product'};
  let generatedId=0,alertSaves=0;
  const generateAlerts=new Function('state','getAlertStages','productOf','remainingDays','dayLabel','iso','uid','save',' {
  assert.ok(html.includes('EXPIRED STOCK / EXPIRES TODAY:')&&html.includes('this stock movement is blocked'));
  assert.ok(html.includes('FEFO warning:'));
  assert.ok(html.includes("b.status='inactive'"));
  assert.ok(html.includes('This batch still has '));
  assert.ok(html.includes("const badKeys=new Set(['__proto__','prototype','constructor'])"));
  assert.ok(html.includes('Cloud conflict detected. Automatic upload stopped'));
  assert.ok(html.includes('Demo data is disabled once real inventory exists'));
  assert.ok(!html.includes('signInWithPassword(')&&!html.includes('signInWithOtp('));
  assert.ok(!/id="(?:whatsappAccessToken|whatsappPhoneNumberId|brevoApiKey|brevoSenderEmail)"|data-action="(?:save-whatsapp-api-config|save-brevo-config|test-whatsapp-api|test-brevo-email)"/i.test(html),'Settings must not expose provider API controls.');
  assert.ok(html.includes('Email & WhatsApp manual sharing')&&html.includes('function sendEmailDraft')&&html.includes('function sendWhatsAppDraft'),'Manual email and WhatsApp draft sharing must remain available.');
  assert.ok(html.includes('src="media/medstock-app-tour.mp4"')&&html.includes('poster="media/medstock-app-tour-poster.png"'));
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
    source+'; return scheduleNativeExpiryNotifications;')(()=>plugin,state,indiaTodayISO,daysBetween,dateObj,preferences,productOf,dayLabel,iso,localStorage,'wide-ids',nativeNotificationId,message=>warningMessages.push(message),async()=>true,'medstock-expiry-alerts-private-v2',batch=>daysBetween(dateObj(indiaTodayISO()),dateObj(batch.expiryDate)));
  await scheduler();
  const digests=scheduled.filter(item=>item.extra&&item.extra.date);
  const batchEvents=digests.reduce((sum,item)=>sum+Number(item.extra.batchCount||0),0);
  assert.equal(batchEvents,1200,'All six events for each of 200 batches must be represented in date digests');
  assert.ok(digests.every(item=>item.schedule.allowWhileIdle===true),'One-shot reminders must request delivery during Doze');
  assert.ok(digests.every(item=>item.schedule.isExactNotification===true),'Expiry reminders must request exact alarm scheduling.');
  assert.ok(scheduled.every(item=>item.channelId==='medstock-expiry-alerts-private-v2'),'One-shot and daily notifications must use the dedicated channel.');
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
  assert.throws(()=>validate({products:[{id:'p1',name:'<custom-widget onload=alert(1)>'}],batches:[]}),/HTML or executable content/);
  assert.throws(()=>validate({products:[{id:'p1',name:'<math href=javascript:alert(1)>'}],batches:[]}),/HTML or executable content/);
  assert.throws(()=>validate({products:[{id:'p1',name:'Paracetamol',notes:'data:text/html;base64,PHNjcmlwdD4='}],batches:[]}),/HTML or executable content/);
  assert.ok(html.includes('EXPIRED STOCK / EXPIRES TODAY:')&&html.includes('this stock movement is blocked'));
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
  assert.ok(html.includes("directory:fs.Directory.Data")&&html.includes("path:'MedStockExports/'+name"),'Android exports must use persistent app-private storage, not a public or temporary directory.');
  assert.ok(!html.includes('Excel tools are unavailable offline. Saving the inventory as CSV instead.'),'Offline Excel exports must create real XLSX workbooks, not fall back to CSV.');
  assert.ok(html.includes('function buildOfflineXlsx(')&&html.includes('buildOfflineXlsx(sheets)'),'Full inventory export must use the built-in offline XLSX writer.');
  assert.ok(html.includes("directory:fs.Directory.Data")&&html.includes("path:'MedStockExports/'+name")&&html.includes("share.share({title:name")&&html.includes("reader.readAsText(file)"),'Android backup must save in persistent app-private storage, share the export, and support restore from the Android file picker.');
  assert.ok(html.includes("signInWithOAuth({provider:'google'")&&html.includes("redirectTo:'com.medstock.alert://login-callback'")&&html.includes("await window.MedStockBrowser.open({url:data.url})"),'Android Google sign-in must use the secure browser and a registered app callback.');
  assert.ok(html.includes('function refreshExpiryStateOnResume()'),'Expiry sweep must be available independently of page navigation.');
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
      {Capacitor:{getPlatform:()=> 'android'}},{warn(){}},'medstock-expiry-alerts-private-v2'
    );
  assert.equal(await ensure({createChannel:async value=>created.push(value)}),true);
  assert.deepEqual(created[0],{
    id:'medstock-expiry-alerts-private-v2',
    name:'Medicine expiry alerts',
    description:'Urgent expiry alerts, missed reminders and the daily MedStock stock review.',
    importance:5,visibility:0,vibration:true,lights:true,lightColor:'#0F8B83'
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
      localStorage,'medstock-alert-notification-test-v1',2147482999,'medstock-alert-native-notification-ids-v1',{warn(){}},'medstock-expiry-alerts-private-v2'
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


async function testPlayStoreAccountDeletionAndPrivacy() {
  assert.ok(html.includes('data-action="delete-account"') && html.includes('function deleteMedStockAccount()'),'Settings must expose a real in-app account deletion action.');
  assert.ok(html.includes("client.functions.invoke('delete-account'") && html.includes("phrase!=='DELETE ACCOUNT'"),'In-app deletion must call the authenticated server function and require typed confirmation.');
  assert.ok(html.includes('href="./privacy.html"') && html.includes('href="./delete-account.html"'),'In-app settings must link to both privacy and deletion pages.');
  assert.ok(!html.includes('href="./privacy.html" target="_blank"')&&!html.includes('href="./delete-account.html" target="_blank"'),'Internal privacy and deletion pages must open in the app WebView rather than an unsupported blank window.');
  assert.ok(html.includes('supabase-js@2.121.0')&&!html.includes('supabase-js@2\'')&&!html.includes('supabase-js@2\"'),'The main app must load an exact pinned Supabase SDK version.');
  assert.ok(html.includes('async function verifyCloudAccountSession()')&&html.includes('supabaseClient.auth.getUser(authSession.access_token)'),'App startup must verify cloud account status before retaining account-bound offline data.');
  assert.ok(html.includes('if(cloudOrgId||localStorage.getItem(CLOUD_ACTIVE_ORG_KEY)){await clearRevokedCloudCache()}'),'A signed-out or expired session must clear the previous cloud workspace instead of leaving another account’s inventory visible.');
  assert.ok(html.includes('async function clearRevokedCloudCache()')&&html.includes('localStorage.removeItem(KEY)'),'A server-confirmed revoked account must have its local cloud inventory cache removed.');
  assert.ok(html.includes("return !!ok}")&&html.includes('if(!backupCreated){toast('),'Account deletion must stop if the user requested an inventory backup but it could not be created.');
  assert.ok(html.includes('plugin.cancel({notifications:ids.map(id=>({id}))})')&&html.includes('localStorage.removeItem(NATIVE_NOTIFICATION_IDS_KEY)'),'Revoked cloud accounts must not leave old-user expiry notifications scheduled on the device.');
  assert.ok(html.includes('localStorage.removeItem(APP_LOCK_STORAGE_KEY)')&&html.includes('localStorage.removeItem(NOTIFICATION_PROMPT_KEY)'),'Account revocation must also reset the previous user device lock and notification onboarding state.');
  for(const relative of ['privacy.html','www/privacy.html','public/privacy.html']){
    const file=path.join(root,relative);
    assert.ok(fs.existsSync(file),'Missing public privacy policy: '+relative);
    const content=fs.readFileSync(file,'utf8');
    assert.ok(content.includes('Privacy Policy')&&content.includes('local browser/device storage'),'Privacy policy must disclose the local data store.');
    assert.ok(content.includes('Supabase')&&content.includes('Google')&&content.includes('manual sharing')&&content.includes('does not store'),'Privacy policy must disclose manual sharing and confirm provider credentials are not stored.');
    assert.ok(content.includes('delete-account.html'),'Privacy policy must link to account deletion.');
  }
  for(const relative of ['delete-account.html','www/delete-account.html','public/delete-account.html']){
    const file=path.join(root,relative);
    assert.ok(fs.existsSync(file),'Missing external account deletion page: '+relative);
    const content=fs.readFileSync(file,'utf8');
    assert.ok(content.includes('DELETE ACCOUNT')&&content.includes("functions.invoke('delete-account'"),'External deletion page must require confirmation and call the deletion service.');
    assert.ok(content.includes('signInWithOAuth')&&content.includes("provider: 'google'"),'External deletion must authenticate the same Google account.');
    assert.ok(content.includes('supabase-js@2.121.0'),'External deletion must load the same exact pinned Supabase SDK version.');
  }
  const edge=fs.readFileSync(path.join(root,'supabase/functions/delete-account/index.ts'),'utf8');
  assert.ok(edge.includes('admin.auth.getUser(token)')&&edge.includes('admin.auth.admin.deleteUser(user.id)'),'Deletion service must authenticate the bearer token and delete only that user.');
  assert.ok(edge.includes('providers.length !== 1')&&edge.includes("providers[0] !== 'google'"),'Deletion service must reject non-Google-only accounts.');
  const migration=fs.readFileSync(path.join(root,'supabase/migrations/20261224100500_harden_account_deletion_cleanup.sql'),'utf8');
  assert.ok(migration.includes('ownership_transferred')&&migration.includes('empty_organisations_deleted')&&migration.includes('to service_role'),'Cleanup must preserve shared organisations and be service-role-only.');
}

async function testAndroidBuildResources() {
  const resources=fs.readFileSync(path.join(root,'scripts/add-android-resources.js'),'utf8');
  const bridgeBuild=fs.readFileSync(path.join(root,'scripts/build-native-bridge.js'),'utf8');
  const bridgeEntry=fs.readFileSync(path.join(root,'scripts/native-bridge-entry.js'),'utf8');
  const escapedNewline=String.fromCharCode(92,92)+'n';
  assert.ok(!resources.includes(escapedNewline),'Android XML generator must not write literal backslash-n text into the manifest or strings.xml.');
  assert.ok(resources.includes("android.permission.POST_NOTIFICATIONS")&&resources.includes("android.permission.RECEIVE_BOOT_COMPLETED")&&resources.includes("android.permission.SCHEDULE_EXACT_ALARM"),'Android manifest must declare notifications, reboot restore and exact-alarm access.');
  assert.ok(resources.includes('android:scheme="@string/custom_url_scheme"')&&resources.includes('com.medstock.alert</string>'),'Android manifest must register the exact Google OAuth callback scheme.');
  assert.ok(resources.includes('name="medstock_exports"')&&resources.includes('path="MedStockExports/"')&&resources.includes('file_paths.xml'),'Android FileProvider must share only the private MedStockExports folder.');
  assert.ok(resources.includes("fs.writeFileSync(manifestPath, manifest, 'utf8')"),'Android manifest edits must be written even when the deep-link filter already exists.');
  assert.ok(bridgeEntry.includes('window.MedStockBrowser = Browser')&&bridgeEntry.includes('window.MedStockApp = App')&&bridgeEntry.includes('window.MedStockFilesystem = { plugin: Filesystem, Directory }')&&bridgeEntry.includes('window.MedStockShare = Share'),'Native bridge must expose Browser, App, Filesystem and Share for phone sign-in and backup.');
  assert.ok(bridgeBuild.includes("path.join(root, 'public', 'native-bridge.js')"),'Hosted public bundle must receive its native bridge placeholder/bundle.');
  assert.ok(fs.existsSync(path.join(root,'public/native-bridge.js')),'Public bundle must contain native-bridge.js.');
}

async function testSettingsAndMobileLayout() {
  assert.ok(html.includes('Enable device reminders'),'The dashboard must visibly prompt users to enable Android reminders');
  assert.ok(html.includes('id="notificationPermissionBanner"')&&html.includes('function showNotificationOnboarding'),'Android permission must have a persistent banner and first-launch onboarding.');
  assert.ok(html.includes('data-action="allow-notifications-onboarding"')&&html.includes('data-action="dismiss-notification-onboarding"'),'The first-launch permission screen must have Allow and Not now actions.');
  assert.ok(html.includes('scheduleNotificationSetupConfirmation')&&html.includes('NOTIFICATION_TEST_ID'),'Successful permission setup must schedule a visible test notification.');
  assert.ok(!html.includes("if(state.settings.deviceNotificationsEnabled)setTimeout(()=>scheduleNativeExpiryNotifications"),'Android reminders must not be scheduled by a second startup timer.');
  assert.ok(html.includes("addListener?.('appStateChange'")&&html.includes('refreshExpiryStateOnResume();'),'Android resume must regenerate missed in-app alerts and refresh scheduled reminders.');
  assert.ok(html.includes("addEventListener('visibilitychange'")&&html.includes('setInterval(()=>{if(!document.hidden)refreshExpiryStateOnResume()}'),'Foreground browser/PWA use must run an expiry sweep after visibility changes and periodically.');
  assert.ok(!html.includes('Notification visibility check:'),'Document visibility must not launch a second competing native reschedule.');
  assert.ok(html.includes('importance:5')&&html.includes('visibility:0')&&html.includes('createChannel'),'Android notifications must use a high-importance channel with private lock-screen content by default.');
  assert.ok(html.includes("MEDSTOCK_NOTIFICATION_CHANNEL_ID='medstock-expiry-alerts-private-v2'"),'A new private notification channel ID must replace previously public lock-screen channel settings.');
  assert.ok(html.includes('channelId:MEDSTOCK_NOTIFICATION_CHANNEL_ID'),'Every Android scheduled alert must be attached to the visible MedStock channel.');

  const desktopSidebar = html.match(/\.sidebar\{[^}]*\}/);
  assert.ok(desktopSidebar && /position:fixed/.test(desktopSidebar[0]) && /top:60px/.test(desktopSidebar[0]) && /bottom:0/.test(desktopSidebar[0]) && /overflow-y:auto/.test(desktopSidebar[0]),'Desktop sidebar must stay pinned below the header and remain independently scrollable.');
  assert.ok(html.includes('position:fixed;left:0;right:0;top:56px;bottom:auto;width:100%;z-index:35') && html.includes('overflow-x:auto') && html.includes('overflow-y:hidden'),'Mobile navigation must remain fixed below the header and swipe horizontally without scrolling away.');
  assert.ok(html.includes('id="appSidebar" aria-label="Main navigation"'),'Sidebar must expose a labelled navigation landmark.');
  assert.ok(!/async function brevoApi|function saveBrevoConfig|function saveWhatsAppApiConfig|function loadBrevoStatus|function loadWhatsAppStatus|api\.brevo\.com|graph\.facebook\.com|id="(?:whatsappAccessToken|whatsappPhoneNumberId|brevoApiKey|brevoSenderEmail)"/i.test(html),'Automated provider APIs and credential inputs must be absent from the app.');
  const desktopServer = fs.readFileSync(path.join(root,'server.js'),'utf8');
  assert.ok(!/api\.brevo\.com|graph\.facebook\.com/i.test(desktopServer) && desktopServer.includes('removeLegacyProviderFiles'),'Desktop server must not send provider messages and must clear legacy provider credential files.');


  assert.ok(html.includes('.notification-permission-banner{display:none;position:fixed')&&html.includes('z-index:45')&&html.includes('.modal-backdrop{position:fixed;inset:0;background:rgba(8,27,41,.52);z-index:50'),'The permission banner must remain below the first-launch permission dialog.');
  assert.ok(!html.includes('Exact-alarm permission is not requested by this app'));
  assert.ok(html.includes('deviceNotificationsEnabled:false'),'Notifications require an explicit user permission action');
  assert.ok(html.includes('isExactNotification:true')&&html.includes('allowWhileIdle:true'),'Android reminders must request exact and Doze-aware scheduling.');
  assert.ok(html.includes('changeExactNotificationSetting')&&html.includes('checkExactNotificationSetting'),'The enable-reminders action must check and request exact-alarm access.');
  assert.ok(html.includes('Unrestricted')&&html.includes('battery saver'),'The app must explain Android battery optimization limits for reminder delivery.');
  assert.ok(html.includes('.topbar{min-height:60px;height:60px'));

  assert.ok(html.includes('.alert-row{display:flex'));
  assert.ok(html.includes('.notification-card{display:block'));
  assert.ok(html.includes('src="media/medstock-app-tour.mp4"')&&html.includes('poster="media/medstock-app-tour-poster.png"'));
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
    ['Offline CSV parsing and strict stock-number validation',testCsvParser],
    ['Live-stock import protects balances from blank or malformed quantities',testImportRejectsMissingOrInvalidQuantities],
    ['One-time expired reminder survives scheduler refresh',testNativeOneShotReminderSurvivesRefresh],
    ['Offline XLSX workbook generation',testOfflineXlsxWriter],
    ['Backup validation and operational safety guards',testBackupAndOperationalGuards],
    ['Expired-stock dispatch block and history-preserving archive',testExpiredDispatchAndBatchArchive],
    ['Android Google PKCE callback exchange',testNativeGoogleAuthCallback],
    ['Android notification channel visibility',testNotificationChannelConfig],
    ['First-launch Android notification permission onboarding',testNotificationOnboarding],
    ['Play Store account deletion and privacy policy',testPlayStoreAccountDeletionAndPrivacy],
    ['Android manifest, OAuth deep-link and phone backup resources',testAndroidBuildResources],
    ['Settings, alerts and mobile layout',testSettingsAndMobileLayout],
    ['Sample-data load, alerts, expiry blocks and safe deletion',testDemoSampleDataLifecycle],
    ['Manual-only email/WhatsApp sharing and legacy API removal',testManualOnlySharingAndLegacyCodeRemoval],
    ['Medicine safety and security guards',testSafetyGuards]
  ];
  for(const [name,test] of tests){await test();process.stdout.write('PASS  '+name+'\\n')}
  process.stdout.write('All MedStock regression tests passed.\\n');
})().catch(error=>{process.stderr.write('FAIL  '+(error.stack||error.message||error)+'\\n');process.exitCode=1});
,'window','Notification',generateSource+'; return generateAlerts;')(
    state,getAlertStages,productOf,remainingDays,dayLabel,iso,()=> 'alert-'+(++generatedId),
    ()=>{alertSaves++;return true},()=>null,{},function Notification(){}
  );
  const created=generateAlerts({suppressExternal:true});
  assert.ok(created>0);
  assert.ok(state.alerts.some(alert=>alert.batchId===expired.id&&alert.stage==='expired'));
  assert.ok(state.alerts.some(alert=>alert.batchId===todayBatch.id&&alert.stage==='0d'));
  assert.equal(alertSaves,1);

  const quarantineSource=extractFunction("function isExpiryQuarantineWarehouse(value){","\n  function movement");
  const isExpiryQuarantineWarehouse=new Function(quarantineSource+'; return isExpiryQuarantineWarehouse;')();
  const movementSource=extractFunction("function movement(batch,type,qty,reason,extra={}){","\n  const nav=");
  const movement=new Function('remainingDays','toast','state','uid','currentOperator','authSession','isExpiryQuarantineWarehouse',movementSource+'; return movement;')(
    remainingDays,()=>{},state,()=> 'movement-test',()=> 'Tester',null,isExpiryQuarantineWarehouse
  );
  for(const batch of [expired,todayBatch]){
    const before=batch.currentQty;
    assert.equal(movement(batch,'dispatched',1,'sample safety test'),false,'Expired and due-today sample stock must be blocked from dispatch.');
    assert.equal(batch.currentQty,before);
  }

  state.products.push({id:'real-product-after-seed',name:'Real product',manufacturer:'Real maker',form:'500 mg tablet'});
  state.batches.push({id:'real-batch-after-seed',productId:'real-product-after-seed',batchNumber:'REAL-02',currentQty:4,status:'active'});
  state.movements.push({id:'real-movement',batchId:'real-batch-after-seed',productId:'real-product-after-seed',type:'received',quantity:4,before:0,after:4});
  state.discarded.push({id:'real-discard',batchId:'real-batch-after-seed',productId:'real-product-after-seed',quantity:1});
  state.alerts.push({id:'real-alert',batchId:'real-batch-after-seed',stage:'manual',status:'new'});
  state.equipment.push({id:'sample-equipment',isSample:true,sampleTag:'medstock-demo'},{id:'real-equipment',name:'Real equipment'});
  const deleteData=new Function('state','prompt','toast','save','render',deleteSource+'; return deleteSampleData;')(
    state,()=> 'DELETE SAMPLES',()=>{},()=>true,()=>{}
  );
  deleteData();
  assert.deepEqual(state.products.map(item=>item.id),['real-product-after-seed']);
  assert.deepEqual(state.batches.map(item=>item.id),['real-batch-after-seed']);
  assert.deepEqual(state.movements.map(item=>item.id),['real-movement']);
  assert.deepEqual(state.discarded.map(item=>item.id),['real-discard']);
  assert.deepEqual(state.alerts.map(item=>item.id),['real-alert']);
  assert.deepEqual(state.equipment.map(item=>item.id),['real-equipment']);
}

async function testManualOnlySharingAndLegacyCodeRemoval() {
  assert.ok(html.includes('function sendEmailDraft')&&html.includes('function sendWhatsAppDraft'),'Manual email and WhatsApp drafts must remain available.');
  assert.ok(html.includes('mailto:')&&html.includes('https://wa.me/'),'Manual sharing must open installed email and WhatsApp apps without provider APIs.');
  assert.ok(!/async function brevoApi|function saveBrevoConfig|function saveWhatsAppApiConfig|api\.brevo\.com|graph\.facebook\.com|whatsappAccessToken|whatsappPhoneNumberId|brevoApiKey/i.test(html),'The app bundle must not include automated provider APIs or credential fields.');
  const server=fs.readFileSync(path.join(root,'server.js'),'utf8');
  assert.ok(!/api\.brevo\.com|graph\.facebook\.com/i.test(server));
  assert.equal(fs.existsSync(path.join(root,'index.before-wrap-fix.html')),false,'The obsolete HTML snapshot with old provider code must be removed.');
  assert.equal(fs.existsSync(path.join(root,'WHATSAPP_API_SETUP.txt')),false,'The old API setup filename must be removed.');
  assert.ok(fs.existsSync(path.join(root,'MANUAL_MESSAGE_SHARING.txt')),'Current manual-sharing instructions must remain available.');
}

async function testSafetyGuards() {
  assert.ok(html.includes('EXPIRED STOCK / EXPIRES TODAY:')&&html.includes('this stock movement is blocked'));
  assert.ok(html.includes('FEFO warning:'));
  assert.ok(html.includes("b.status='inactive'"));
  assert.ok(html.includes('This batch still has '));
  assert.ok(html.includes("const badKeys=new Set(['__proto__','prototype','constructor'])"));
  assert.ok(html.includes('Cloud conflict detected. Automatic upload stopped'));
  assert.ok(html.includes('Demo data is disabled once real inventory exists'));
  assert.ok(!html.includes('signInWithPassword(')&&!html.includes('signInWithOtp('));
  assert.ok(!/id="(?:whatsappAccessToken|whatsappPhoneNumberId|brevoApiKey|brevoSenderEmail)"|data-action="(?:save-whatsapp-api-config|save-brevo-config|test-whatsapp-api|test-brevo-email)"/i.test(html),'Settings must not expose provider API controls.');
  assert.ok(html.includes('Email & WhatsApp manual sharing')&&html.includes('function sendEmailDraft')&&html.includes('function sendWhatsAppDraft'),'Manual email and WhatsApp draft sharing must remain available.');
  assert.ok(html.includes('src="media/medstock-app-tour.mp4"')&&html.includes('poster="media/medstock-app-tour-poster.png"'));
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
    source+'; return scheduleNativeExpiryNotifications;')(()=>plugin,state,indiaTodayISO,daysBetween,dateObj,preferences,productOf,dayLabel,iso,localStorage,'wide-ids',nativeNotificationId,message=>warningMessages.push(message),async()=>true,'medstock-expiry-alerts-private-v2',batch=>daysBetween(dateObj(indiaTodayISO()),dateObj(batch.expiryDate)));
  await scheduler();
  const digests=scheduled.filter(item=>item.extra&&item.extra.date);
  const batchEvents=digests.reduce((sum,item)=>sum+Number(item.extra.batchCount||0),0);
  assert.equal(batchEvents,1200,'All six events for each of 200 batches must be represented in date digests');
  assert.ok(digests.every(item=>item.schedule.allowWhileIdle===true),'One-shot reminders must request delivery during Doze');
  assert.ok(digests.every(item=>item.schedule.isExactNotification===true),'Expiry reminders must request exact alarm scheduling.');
  assert.ok(scheduled.every(item=>item.channelId==='medstock-expiry-alerts-private-v2'),'One-shot and daily notifications must use the dedicated channel.');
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
  assert.throws(()=>validate({products:[{id:'p1',name:'<custom-widget onload=alert(1)>'}],batches:[]}),/HTML or executable content/);
  assert.throws(()=>validate({products:[{id:'p1',name:'<math href=javascript:alert(1)>'}],batches:[]}),/HTML or executable content/);
  assert.throws(()=>validate({products:[{id:'p1',name:'Paracetamol',notes:'data:text/html;base64,PHNjcmlwdD4='}],batches:[]}),/HTML or executable content/);
  assert.ok(html.includes('EXPIRED STOCK / EXPIRES TODAY:')&&html.includes('this stock movement is blocked'));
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
  assert.ok(html.includes("directory:fs.Directory.Data")&&html.includes("path:'MedStockExports/'+name"),'Android exports must use persistent app-private storage, not a public or temporary directory.');
  assert.ok(!html.includes('Excel tools are unavailable offline. Saving the inventory as CSV instead.'),'Offline Excel exports must create real XLSX workbooks, not fall back to CSV.');
  assert.ok(html.includes('function buildOfflineXlsx(')&&html.includes('buildOfflineXlsx(sheets)'),'Full inventory export must use the built-in offline XLSX writer.');
  assert.ok(html.includes("directory:fs.Directory.Data")&&html.includes("path:'MedStockExports/'+name")&&html.includes("share.share({title:name")&&html.includes("reader.readAsText(file)"),'Android backup must save in persistent app-private storage, share the export, and support restore from the Android file picker.');
  assert.ok(html.includes("signInWithOAuth({provider:'google'")&&html.includes("redirectTo:'com.medstock.alert://login-callback'")&&html.includes("await window.MedStockBrowser.open({url:data.url})"),'Android Google sign-in must use the secure browser and a registered app callback.');
  assert.ok(html.includes('function refreshExpiryStateOnResume()'),'Expiry sweep must be available independently of page navigation.');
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
      {Capacitor:{getPlatform:()=> 'android'}},{warn(){}},'medstock-expiry-alerts-private-v2'
    );
  assert.equal(await ensure({createChannel:async value=>created.push(value)}),true);
  assert.deepEqual(created[0],{
    id:'medstock-expiry-alerts-private-v2',
    name:'Medicine expiry alerts',
    description:'Urgent expiry alerts, missed reminders and the daily MedStock stock review.',
    importance:5,visibility:0,vibration:true,lights:true,lightColor:'#0F8B83'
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
      localStorage,'medstock-alert-notification-test-v1',2147482999,'medstock-alert-native-notification-ids-v1',{warn(){}},'medstock-expiry-alerts-private-v2'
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


async function testPlayStoreAccountDeletionAndPrivacy() {
  assert.ok(html.includes('data-action="delete-account"') && html.includes('function deleteMedStockAccount()'),'Settings must expose a real in-app account deletion action.');
  assert.ok(html.includes("client.functions.invoke('delete-account'") && html.includes("phrase!=='DELETE ACCOUNT'"),'In-app deletion must call the authenticated server function and require typed confirmation.');
  assert.ok(html.includes('href="./privacy.html"') && html.includes('href="./delete-account.html"'),'In-app settings must link to both privacy and deletion pages.');
  assert.ok(!html.includes('href="./privacy.html" target="_blank"')&&!html.includes('href="./delete-account.html" target="_blank"'),'Internal privacy and deletion pages must open in the app WebView rather than an unsupported blank window.');
  assert.ok(html.includes('supabase-js@2.121.0')&&!html.includes('supabase-js@2\'')&&!html.includes('supabase-js@2\"'),'The main app must load an exact pinned Supabase SDK version.');
  assert.ok(html.includes('async function verifyCloudAccountSession()')&&html.includes('supabaseClient.auth.getUser(authSession.access_token)'),'App startup must verify cloud account status before retaining account-bound offline data.');
  assert.ok(html.includes('if(cloudOrgId||localStorage.getItem(CLOUD_ACTIVE_ORG_KEY)){await clearRevokedCloudCache()}'),'A signed-out or expired session must clear the previous cloud workspace instead of leaving another account’s inventory visible.');
  assert.ok(html.includes('async function clearRevokedCloudCache()')&&html.includes('localStorage.removeItem(KEY)'),'A server-confirmed revoked account must have its local cloud inventory cache removed.');
  assert.ok(html.includes("return !!ok}")&&html.includes('if(!backupCreated){toast('),'Account deletion must stop if the user requested an inventory backup but it could not be created.');
  assert.ok(html.includes('plugin.cancel({notifications:ids.map(id=>({id}))})')&&html.includes('localStorage.removeItem(NATIVE_NOTIFICATION_IDS_KEY)'),'Revoked cloud accounts must not leave old-user expiry notifications scheduled on the device.');
  assert.ok(html.includes('localStorage.removeItem(APP_LOCK_STORAGE_KEY)')&&html.includes('localStorage.removeItem(NOTIFICATION_PROMPT_KEY)'),'Account revocation must also reset the previous user device lock and notification onboarding state.');
  for(const relative of ['privacy.html','www/privacy.html','public/privacy.html']){
    const file=path.join(root,relative);
    assert.ok(fs.existsSync(file),'Missing public privacy policy: '+relative);
    const content=fs.readFileSync(file,'utf8');
    assert.ok(content.includes('Privacy Policy')&&content.includes('local browser/device storage'),'Privacy policy must disclose the local data store.');
    assert.ok(content.includes('Supabase')&&content.includes('Google')&&content.includes('manual sharing')&&content.includes('does not store'),'Privacy policy must disclose manual sharing and confirm provider credentials are not stored.');
    assert.ok(content.includes('delete-account.html'),'Privacy policy must link to account deletion.');
  }
  for(const relative of ['delete-account.html','www/delete-account.html','public/delete-account.html']){
    const file=path.join(root,relative);
    assert.ok(fs.existsSync(file),'Missing external account deletion page: '+relative);
    const content=fs.readFileSync(file,'utf8');
    assert.ok(content.includes('DELETE ACCOUNT')&&content.includes("functions.invoke('delete-account'"),'External deletion page must require confirmation and call the deletion service.');
    assert.ok(content.includes('signInWithOAuth')&&content.includes("provider: 'google'"),'External deletion must authenticate the same Google account.');
    assert.ok(content.includes('supabase-js@2.121.0'),'External deletion must load the same exact pinned Supabase SDK version.');
  }
  const edge=fs.readFileSync(path.join(root,'supabase/functions/delete-account/index.ts'),'utf8');
  assert.ok(edge.includes('admin.auth.getUser(token)')&&edge.includes('admin.auth.admin.deleteUser(user.id)'),'Deletion service must authenticate the bearer token and delete only that user.');
  assert.ok(edge.includes('providers.length !== 1')&&edge.includes("providers[0] !== 'google'"),'Deletion service must reject non-Google-only accounts.');
  const migration=fs.readFileSync(path.join(root,'supabase/migrations/20261224100500_harden_account_deletion_cleanup.sql'),'utf8');
  assert.ok(migration.includes('ownership_transferred')&&migration.includes('empty_organisations_deleted')&&migration.includes('to service_role'),'Cleanup must preserve shared organisations and be service-role-only.');
}

async function testAndroidBuildResources() {
  const resources=fs.readFileSync(path.join(root,'scripts/add-android-resources.js'),'utf8');
  const bridgeBuild=fs.readFileSync(path.join(root,'scripts/build-native-bridge.js'),'utf8');
  const bridgeEntry=fs.readFileSync(path.join(root,'scripts/native-bridge-entry.js'),'utf8');
  const escapedNewline=String.fromCharCode(92,92)+'n';
  assert.ok(!resources.includes(escapedNewline),'Android XML generator must not write literal backslash-n text into the manifest or strings.xml.');
  assert.ok(resources.includes("android.permission.POST_NOTIFICATIONS")&&resources.includes("android.permission.RECEIVE_BOOT_COMPLETED")&&resources.includes("android.permission.SCHEDULE_EXACT_ALARM"),'Android manifest must declare notifications, reboot restore and exact-alarm access.');
  assert.ok(resources.includes('android:scheme="@string/custom_url_scheme"')&&resources.includes('com.medstock.alert</string>'),'Android manifest must register the exact Google OAuth callback scheme.');
  assert.ok(resources.includes('name="medstock_exports"')&&resources.includes('path="MedStockExports/"')&&resources.includes('file_paths.xml'),'Android FileProvider must share only the private MedStockExports folder.');
  assert.ok(resources.includes("fs.writeFileSync(manifestPath, manifest, 'utf8')"),'Android manifest edits must be written even when the deep-link filter already exists.');
  assert.ok(bridgeEntry.includes('window.MedStockBrowser = Browser')&&bridgeEntry.includes('window.MedStockApp = App')&&bridgeEntry.includes('window.MedStockFilesystem = { plugin: Filesystem, Directory }')&&bridgeEntry.includes('window.MedStockShare = Share'),'Native bridge must expose Browser, App, Filesystem and Share for phone sign-in and backup.');
  assert.ok(bridgeBuild.includes("path.join(root, 'public', 'native-bridge.js')"),'Hosted public bundle must receive its native bridge placeholder/bundle.');
  assert.ok(fs.existsSync(path.join(root,'public/native-bridge.js')),'Public bundle must contain native-bridge.js.');
}

async function testSettingsAndMobileLayout() {
  assert.ok(html.includes('Enable device reminders'),'The dashboard must visibly prompt users to enable Android reminders');
  assert.ok(html.includes('id="notificationPermissionBanner"')&&html.includes('function showNotificationOnboarding'),'Android permission must have a persistent banner and first-launch onboarding.');
  assert.ok(html.includes('data-action="allow-notifications-onboarding"')&&html.includes('data-action="dismiss-notification-onboarding"'),'The first-launch permission screen must have Allow and Not now actions.');
  assert.ok(html.includes('scheduleNotificationSetupConfirmation')&&html.includes('NOTIFICATION_TEST_ID'),'Successful permission setup must schedule a visible test notification.');
  assert.ok(!html.includes("if(state.settings.deviceNotificationsEnabled)setTimeout(()=>scheduleNativeExpiryNotifications"),'Android reminders must not be scheduled by a second startup timer.');
  assert.ok(html.includes("addListener?.('appStateChange'")&&html.includes('refreshExpiryStateOnResume();'),'Android resume must regenerate missed in-app alerts and refresh scheduled reminders.');
  assert.ok(html.includes("addEventListener('visibilitychange'")&&html.includes('setInterval(()=>{if(!document.hidden)refreshExpiryStateOnResume()}'),'Foreground browser/PWA use must run an expiry sweep after visibility changes and periodically.');
  assert.ok(!html.includes('Notification visibility check:'),'Document visibility must not launch a second competing native reschedule.');
  assert.ok(html.includes('importance:5')&&html.includes('visibility:0')&&html.includes('createChannel'),'Android notifications must use a high-importance channel with private lock-screen content by default.');
  assert.ok(html.includes("MEDSTOCK_NOTIFICATION_CHANNEL_ID='medstock-expiry-alerts-private-v2'"),'A new private notification channel ID must replace previously public lock-screen channel settings.');
  assert.ok(html.includes('channelId:MEDSTOCK_NOTIFICATION_CHANNEL_ID'),'Every Android scheduled alert must be attached to the visible MedStock channel.');

  const desktopSidebar = html.match(/\.sidebar\{[^}]*\}/);
  assert.ok(desktopSidebar && /position:fixed/.test(desktopSidebar[0]) && /top:60px/.test(desktopSidebar[0]) && /bottom:0/.test(desktopSidebar[0]) && /overflow-y:auto/.test(desktopSidebar[0]),'Desktop sidebar must stay pinned below the header and remain independently scrollable.');
  assert.ok(html.includes('position:fixed;left:0;right:0;top:56px;bottom:auto;width:100%;z-index:35') && html.includes('overflow-x:auto') && html.includes('overflow-y:hidden'),'Mobile navigation must remain fixed below the header and swipe horizontally without scrolling away.');
  assert.ok(html.includes('id="appSidebar" aria-label="Main navigation"'),'Sidebar must expose a labelled navigation landmark.');
  assert.ok(!/async function brevoApi|function saveBrevoConfig|function saveWhatsAppApiConfig|function loadBrevoStatus|function loadWhatsAppStatus|api\.brevo\.com|graph\.facebook\.com|id="(?:whatsappAccessToken|whatsappPhoneNumberId|brevoApiKey|brevoSenderEmail)"/i.test(html),'Automated provider APIs and credential inputs must be absent from the app.');
  const desktopServer = fs.readFileSync(path.join(root,'server.js'),'utf8');
  assert.ok(!/api\.brevo\.com|graph\.facebook\.com/i.test(desktopServer) && desktopServer.includes('removeLegacyProviderFiles'),'Desktop server must not send provider messages and must clear legacy provider credential files.');


  assert.ok(html.includes('.notification-permission-banner{display:none;position:fixed')&&html.includes('z-index:45')&&html.includes('.modal-backdrop{position:fixed;inset:0;background:rgba(8,27,41,.52);z-index:50'),'The permission banner must remain below the first-launch permission dialog.');
  assert.ok(!html.includes('Exact-alarm permission is not requested by this app'));
  assert.ok(html.includes('deviceNotificationsEnabled:false'),'Notifications require an explicit user permission action');
  assert.ok(html.includes('isExactNotification:true')&&html.includes('allowWhileIdle:true'),'Android reminders must request exact and Doze-aware scheduling.');
  assert.ok(html.includes('changeExactNotificationSetting')&&html.includes('checkExactNotificationSetting'),'The enable-reminders action must check and request exact-alarm access.');
  assert.ok(html.includes('Unrestricted')&&html.includes('battery saver'),'The app must explain Android battery optimization limits for reminder delivery.');
  assert.ok(html.includes('.topbar{min-height:60px;height:60px'));

  assert.ok(html.includes('.alert-row{display:flex'));
  assert.ok(html.includes('.notification-card{display:block'));
  assert.ok(html.includes('src="media/medstock-app-tour.mp4"')&&html.includes('poster="media/medstock-app-tour-poster.png"'));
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
    ['Offline CSV parsing and strict stock-number validation',testCsvParser],
    ['Live-stock import protects balances from blank or malformed quantities',testImportRejectsMissingOrInvalidQuantities],
    ['One-time expired reminder survives scheduler refresh',testNativeOneShotReminderSurvivesRefresh],
    ['Offline XLSX workbook generation',testOfflineXlsxWriter],
    ['Backup validation and operational safety guards',testBackupAndOperationalGuards],
    ['Expired-stock dispatch block and history-preserving archive',testExpiredDispatchAndBatchArchive],
    ['Android Google PKCE callback exchange',testNativeGoogleAuthCallback],
    ['Android notification channel visibility',testNotificationChannelConfig],
    ['First-launch Android notification permission onboarding',testNotificationOnboarding],
    ['Play Store account deletion and privacy policy',testPlayStoreAccountDeletionAndPrivacy],
    ['Android manifest, OAuth deep-link and phone backup resources',testAndroidBuildResources],
    ['Settings, alerts and mobile layout',testSettingsAndMobileLayout],
    ['Medicine safety and security guards',testSafetyGuards]
  ];
  for(const [name,test] of tests){await test();process.stdout.write('PASS  '+name+'\\n')}
  process.stdout.write('All MedStock regression tests passed.\\n');
})().catch(error=>{process.stderr.write('FAIL  '+(error.stack||error.message||error)+'\\n');process.exitCode=1});
