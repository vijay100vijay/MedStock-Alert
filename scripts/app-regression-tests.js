'use strict';
// Regression coverage for Android native OAuth and localhost callback handling.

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
const quantityValidationSource=extractFunction("const MAX_BATCH_QUANTITY=1000000;","\n  function movement");
const quantityRules=new Function(quantityValidationSource+'; return {MAX_BATCH_QUANTITY,roundQuantity,isValidBatchQuantity,batchQuantityError,quantityPrecisionError,legacyFractionalRemovalAllowed};')();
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
      "const roundMoney=value=>{const number=Number(value);return Number.isFinite(number)?Math.round((number+Math.sign(number)*Number.EPSILON*Math.max(1,Math.abs(number)))*100)/100:0};"+quantityValidationSource+source+'; return submitAddStock;')(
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

  const fractionalStrips={settings:{customCategories:[]},products:[],batches:[],movements:[]},fractionalMessages=[],fractionalSaved={count:0};
  makeSubmit(fractionalStrips,fractionalMessages,fractionalSaved)({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-FS',unit:'strips',quantity:'2.5'},querySelector(){return {focus(){}}}}});
  assert.equal(fractionalStrips.batches.length,0,'Add-stock must reject 2.5 strips.');
  assert.ok(fractionalMessages.some(x=>x.includes('whole number')));
  const wholeStrips={settings:{customCategories:[]},products:[],batches:[],movements:[]};
  makeSubmit(wholeStrips,[],{count:0})({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-WS',unit:'strips',quantity:'2'},querySelector(){return {focus(){}}}}});
  assert.equal(wholeStrips.batches[0].currentQty,2,'Add-stock must accept 2 whole strips.');
  const fractionalMl={settings:{customCategories:[]},products:[],batches:[],movements:[]},fractionalMlMessages=[];
  makeSubmit(fractionalMl,fractionalMlMessages,{count:0})({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-ML',unit:'mL',quantity:'2.5'},querySelector(){return {focus(){}}}}});
  assert.equal(fractionalMl.batches.length,0,'Add-stock rejects decimals for mL.');
  assert.ok(fractionalMlMessages.some(x=>x.includes('whole number')));
  const wholeMl={settings:{customCategories:[]},products:[],batches:[],movements:[]};
  makeSubmit(wholeMl,[],{count:0})({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-ML-2',unit:'mL',quantity:'2'},querySelector(){return {focus(){}}}}});
  assert.equal(wholeMl.batches[0].currentQty,2,'Add-stock accepts whole mL quantities.');
  const tooLarge={settings:{customCategories:[]},products:[],batches:[],movements:[]},largeMessages=[];
  makeSubmit(tooLarge,largeMessages,{count:0})({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-LARGE',unit:'strips',quantity:'1000001'},querySelector(){return {focus(){}}}}});
  assert.equal(tooLarge.batches.length,0);
  assert.ok(largeMessages.some(x=>x.includes('1,000,000')));
}


async function testBatchQuantityRules() {
  assert.equal(quantityRules.isValidBatchQuantity('2.5','strips',false),false);
  assert.equal(quantityRules.isValidBatchQuantity('2','strips',false),true);
  assert.equal(quantityRules.isValidBatchQuantity('2.5','mL',false),false,'Decimal quantities are rejected for liquids as well as countable stock.');
  assert.equal(quantityRules.isValidBatchQuantity('2.1234','mL',false),false);
  assert.equal(quantityRules.isValidBatchQuantity('1000000','boxes',false),true);
  assert.equal(quantityRules.isValidBatchQuantity('1000001','boxes',false),false);
  const legacyTransfer={currentQty:2.5,unit:'strips'};
  assert.equal(quantityRules.legacyFractionalRemovalAllowed('2.5',legacyTransfer,'transfer'),true,'A whole-batch transfer leaves its fractional balance intact.');
  assert.equal(quantityRules.isValidBatchQuantity('1,000,000','boxes',false),true,'International comma grouping is accepted.');
  assert.equal(quantityRules.isValidBatchQuantity('1,00,000','boxes',false),true,'Indian comma grouping is accepted.');
  assert.equal(quantityRules.isValidBatchQuantity('10,00,000','boxes',false),true,'Indian grouping accepts exactly one million.');
  for(const malformed of ['1,0,0','1,00,00','1,000,00'])assert.equal(quantityRules.isValidBatchQuantity(malformed,'boxes',false),false,'Reject malformed quantity grouping '+malformed);
  assert.equal(quantityRules.isValidBatchQuantity('10,00,001','boxes',false),false,'Indian-grouped values above one million are rejected.');
  assert.equal(quantityRules.isValidBatchQuantity('1,00,00,000','boxes',false),false,'Quantities above one million are rejected.');
  const oldFractionCheck={currentQty:2.5,unit:'strips'};
  assert.equal(quantityRules.legacyFractionalRemovalAllowed('0.5',oldFractionCheck,'dispatched'),true,'An old fractional countable batch can be reduced without rounding.');
  const source=extractFunction("function movement(batch,type,qty,reason,extra={}){","\n  const nav=");
  const messages=[],state={movements:[]};
  const move=new Function('remainingDays','toast','state','uid','currentOperator','authSession','isExpiryQuarantineWarehouse',quantityValidationSource+source+';return movement;')(
    ()=>30,m=>messages.push(m),state,()=> 'mv',()=> 'Tester',null,()=>true
  );
  const full={id:'full',productId:'p1',currentQty:1000000,unit:'strips',expiryDate:'2027-12-31'};
  assert.equal(move(full,'received',1,'test'),false);
  assert.equal(full.currentQty,1000000);
  assert.ok(messages.some(x=>x.includes('1,000,000')));
  const boundary={id:'boundary',productId:'p1',currentQty:999990,unit:'strips',expiryDate:'2027-12-31'};
  state.movements.push({id:'issued-boundary',batchId:'boundary',type:'dispatched',quantity:10});
  assert.equal(move(boundary,'returned',10,'test'),true);
  assert.equal(boundary.currentQty,1000000);
  const noDispatch={id:'no-dispatch',productId:'p1',currentQty:3,unit:'strips',expiryDate:'2027-12-31'};
  assert.equal(move(noDispatch,'returned',1,'test'),false,'Returns without a matching dispatch are blocked.');
  state.movements.push({id:'dispatch-two',batchId:'return-cap',type:'dispatched',quantity:4},{id:'return-one',batchId:'return-cap',type:'returned',quantity:1});
  const returnCap={id:'return-cap',productId:'p1',currentQty:1,unit:'strips',expiryDate:'2027-12-31'};
  assert.equal(move(returnCap,'returned',4,'test'),false,'A return cannot exceed outstanding dispatched quantity after previous returns.');
  assert.equal(returnCap.currentQty,1);
  const above={id:'above',productId:'p1',currentQty:999990,unit:'strips',expiryDate:'2027-12-31'};
  assert.equal(move(above,'adjustment-in',11,'test'),false);
  assert.equal(above.currentQty,999990);
  const legacy={id:'legacy',productId:'p1',currentQty:1000001,unit:'strips',expiryDate:'2027-12-31'};
  assert.equal(move(legacy,'adjustment-out',1,'reduce legacy'),true);
  assert.equal(legacy.currentQty,1000000);
  const oldFraction={id:'old-fraction',productId:'p1',currentQty:2.5,unit:'strips',expiryDate:'2027-12-31'};
  assert.equal(move(oldFraction,'adjustment-out',0.5,'reconcile old fractional stock'),true);
  assert.equal(oldFraction.currentQty,2,'Legacy countable balance is reduced accurately, not rounded.');
  assert.equal(move(oldFraction,'received',1,'new whole unit'),true,'New stock can be received once the legacy balance is whole.');
  assert.equal(oldFraction.currentQty,3);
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
  const numberSource=extractFunction("function parseImportMoney(value){","\n  function showImportSkippedRows"),parseNumber=new Function('roundQuantity',quantityValidationSource+numberSource+'; return parseImportNumber;')(quantityRules.roundQuantity),parseMoney=new Function('roundMoney',numberSource+'; return parseImportMoney;')(value=>Math.round(Number(value)*100)/100);
  assert.equal(parseNumber('1,250.5'),null,'CSV stock quantities reject decimals.');assert.equal(parseNumber('1,00,000'),100000,'Indian-grouped CSV quantities parse correctly.');assert.equal(parseNumber('10,00,000'),1000000,'Indian grouping must accept the exact one-million maximum.');assert.equal(parseNumber('1,000,000'),1000000);assert.equal(parseNumber(1000000),1000000,'Numeric Excel cells accept the exact maximum.');assert.equal(parseNumber(1000001),null,'Numeric Excel cells cannot bypass the one-million maximum.');assert.equal(parseNumber('1000001'),null,'Text quantities cannot exceed one million.');for(const bad of ['1,0,0','1,00,00','1,000,00','10,00,001','1,000,001'])assert.equal(parseNumber(bad),null,'Reject incorrectly grouped or oversized quantity '+bad);assert.equal(parseNumber('0'),0);assert.equal(parseNumber(''),null);assert.equal(parseNumber('twelve'),null);assert.equal(parseNumber('-1'),null);assert.equal(parseMoney('18.756'),18.76,'Import prices accept decimals but round to cents.');assert.equal(parseMoney('1,25,000.50'),125000.5,'Currency parser accepts Indian comma grouping.');assert.equal(parseMoney('1,0,0'),null,'Currency import also rejects malformed comma grouping.');assert.equal(parseMoney('-3'),null);
}

async function testCsvFormulaProtection() {
  const source=extractFunction("function csvCell(v){","\n  function canExportLiveStock"),csvCell=new Function(source+"; return csvCell;")();
  for(const prefix of ["=","+","-","@"," =","  +","\t="," \t@","\t  -"]) {
    const encoded=csvCell(prefix+"SUM(1,2)");
    assert.ok(encoded.startsWith('"\'')&&encoded.endsWith('"'),"CSV formula-like text must be prefixed with an apostrophe: "+JSON.stringify(prefix));
  }
  assert.equal(csvCell("ordinary text"),'"ordinary text"',"Ordinary text must remain unchanged.");
  assert.equal(csvCell("Medicine 123"),'"Medicine 123"',"Normal medicine names must remain unchanged.");
  assert.equal(csvCell(123),'"123"',"Positive numeric cells must remain unchanged.");
  assert.equal(csvCell(-123),'"-123"',"A real negative numeric value must not receive a formula-protection apostrophe.");
  assert.equal(csvCell(0),'"0"',"Zero must remain unchanged.");
  assert.equal(csvCell("1,00,000"),'"1,00,000"',"Indian-grouped quantities must remain unchanged.");
  assert.equal(csvCell('He said "hello"'),'"He said ""hello"""',"CSV quote escaping must remain intact.");
}

async function testExcelBadRowsAreSkippedIndividually() {
  const helperSource=extractFunction("function collectExcelBatchReminderRows(","\n  function importExcel");
  const reminderStart=html.indexOf("const CUSTOM_REMINDER_MIN_DAYS=1,"),reminderEnd=html.indexOf("function movement(",reminderStart),reminderSource=html.slice(reminderStart,reminderEnd);
  const reminderHelpers=new Function(reminderSource+"; return {parseCustomReminderDays,customReminderDaysError};")();
  const collect=new Function(helperSource+"; return collectExcelBatchReminderRows;")();
  const validA={Product:"Paracetamol",customReminderDays:"7,30"};
  const badReminder={Product:"Bad reminder row",customReminderDays:"0,999"};
  const malformed=null;
  const validB={Product:"Cetirizine",customReminderDays:"45"};
  const rows=[validA,badReminder,malformed,validB],skipped=[];
  const result=collect(rows,reminderHelpers.parseCustomReminderDays,reminderHelpers.customReminderDaysError,
    (sheet,rowNumber,reason)=>skipped.push({rowNumber:sheet+" row "+rowNumber,reason}),
    error=>"Row could not be imported: "+String(error?.message||error||"Unknown row error").replaceAll(String.fromCharCode(13)," ").replaceAll(String.fromCharCode(10)," ").slice(0,180));
  assert.deepEqual(result.customReminderValues.get(validA),[7,30],"First valid row remains eligible for import.");
  assert.deepEqual(result.customReminderValues.get(validB),[45],"Valid row after a bad record remains eligible for import.");
  assert.equal(result.invalidReminderRows.has(badReminder),true,"Only the malformed reminder row is excluded.");
  assert.equal(result.invalidReminderRows.has(malformed),true,"A malformed worksheet record is isolated.");
  assert.equal(skipped.length,2,"Both invalid rows are reported without aborting the workbook.");
  assert.deepEqual(skipped.map(item=>item.rowNumber),["Batches row 3","Batches row 4"],"Skipped rows show their exact worksheet row numbers.");
  assert.match(skipped[0].reason,/Invalid custom reminder day/);
  assert.match(skipped[1].reason,/not a valid record/);
  const importStart=html.indexOf("function importExcel(e){"),importEnd=html.indexOf("\n  let nativeNotificationTimer",importStart);
  const importSource=html.slice(importStart,importEnd);
  assert.ok(importSource.includes("collectExcelBatchReminderRows(batchesIn"),"Settings Excel import must use row-scoped prevalidation.");
  assert.ok(!importSource.includes("rowIndex"),"The Settings Excel import must not reference an out-of-scope rowIndex variable.");

  // Exercise the actual Settings workbook settingsImporter, not only its validation helper.
  // This catches the historical ReferenceError and proves later good rows still import.
  const settingsFullImportSource=extractFunction("function importExcel(e){","\n  let nativeNotificationTimer");
  const settingsNormalizerSource=extractFunction("function normalizedQuantityNumber(value){","\n  function hasValidQuantityPrecision");
  const settingsNormalizer=new Function(quantityValidationSource+settingsNormalizerSource+";return normalizedQuantityNumber;")();
  const settingsExcelSource=extractFunction("function excelDate(v,role='expiry')","\n  function ");
  const settingsExcelDate=new Function("iso","window",settingsExcelSource+";return excelDate;")(iso,{XLSX:null});
  const settingsSkippedModalSource=extractFunction("function showImportSkippedRows(fileName,skippedRows){","\n  function importLiveStock(e){");
  const settingsImportModal=[],settingsImportMessages=[];
  const settingsShowSkipped=new Function("esc","openModal",settingsSkippedModalSource+";return showImportSkippedRows;")(
    value=>String(value??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"),
    html=>settingsImportModal.push(html)
  );
  const settingsGoodFirst={productName:"Paracetamol",manufacturer:"Acme Labs",form:"500 mg tablet",batchNumber:"LOT-A",expiryDate:"2030-12-31",openingQty:"1,00,000",currentQty:"1,00,000",minStock:"1,000",unit:"tablets",purchasePrice:2,customReminderDays:"7,30"};
  const settingsBadReminder={productName:"Bad reminder",manufacturer:"Acme Labs",form:"500 mg tablet",batchNumber:"LOT-BAD",expiryDate:"2030-12-31",openingQty:5,currentQty:5,minStock:0,unit:"tablets",purchasePrice:2,customReminderDays:"0,999"};
  const settingsBadGrouping={productName:"Bad grouping",manufacturer:"Acme Labs",form:"500 mg tablet",batchNumber:"LOT-GROUP",expiryDate:"2030-12-31",openingQty:"1,00,000",currentQty:"1,0,0",minStock:0,unit:"tablets",purchasePrice:2,customReminderDays:"7"};
  const settingsMalformedRecord=null;
  const settingsGoodAfter={productName:"Cetirizine",manufacturer:"Acme Labs",form:"10 mg tablet",batchNumber:"LOT-C",expiryDate:"2030-12-31",openingQty:"10,00,000",currentQty:"10,00,000",minStock:"1,00,000",unit:"tablets",purchasePrice:1,customReminderDays:"45"};
  const settingsOverLimit={productName:"Over limit",manufacturer:"Acme Labs",form:"500 mg tablet",batchNumber:"LOT-OVER",expiryDate:"2030-12-31",openingQty:"10,00,001",currentQty:"10,00,001",minStock:0,unit:"tablets",purchasePrice:2,customReminderDays:"7"};
  const settingsImportSheets={"Products":[],"Batches":[settingsGoodFirst,settingsBadReminder,settingsBadGrouping,settingsMalformedRecord,settingsGoodAfter,settingsOverLimit],"Stock Movements":[],"Discarded History":[],"Alerts":[],"Equipment Care":[],"Settings":[]};
  const settingsMockXlsx={read(){return {Sheets:settingsImportSheets,SheetNames:Object.keys(settingsImportSheets)};},utils:{sheet_to_json(sheet){return sheet;}}};
  class SettingsWorkbookReader{readAsArrayBuffer(){this.result=new ArrayBuffer(8);this.onload();}}
  const settingsInitialState={products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[],settings:{}};
  let settingsNextId=0,settingsSaved=0,settingsRendered=0;
  const settingsImporterFactory=new Function(
    "settingsInitialState","window","FileReader","XLSX","$","confirm","defaultState","uid",
    "parseCustomReminderDays","customReminderDaysError","collectExcelBatchReminderRows",
    "roundQuantity","roundMoney","normalizedQuantityNumber","isValidBatchQuantity",
    "excelDate","isSaneInventoryDate","save","render","toast","console","showImportSkippedRows",
    "let state=settingsInitialState;let cloudApplying=false;"+settingsFullImportSource+
    ";return {run:importExcel,get state(){return state;}};"
  );
  const settingsImporter=settingsImporterFactory(
    settingsInitialState,{XLSX:settingsMockXlsx},SettingsWorkbookReader,settingsMockXlsx,
    selector=>selector==="#excelImportMode"?{value:"merge"}:null,
    ()=>true,()=>({products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[],settings:{}}),
    ()=>"excel-test-"+(++settingsNextId),
    reminderHelpers.parseCustomReminderDays,reminderHelpers.customReminderDaysError,collect,
    quantityRules.roundQuantity,value=>Math.round(Number(value)*100)/100,settingsNormalizer,
    quantityRules.isValidBatchQuantity,settingsExcelDate,()=>true,
    ()=>{settingsSaved++;return true;},()=>{settingsRendered++;},message=>settingsImportMessages.push(message),{error(error){throw error;}},settingsShowSkipped
  );
  const settingsImportEvent={target:{files:[{name:"settings-import.xlsx"}],value:"settings-import.xlsx"}};
  settingsImporter.run(settingsImportEvent);
  assert.equal(settingsImporter.state.batches.length,2,"Both valid rows, including the row after malformed data, must be imported.");
  assert.deepEqual(settingsImporter.state.batches.map(batch=>batch.batchNumber),["LOT-A","LOT-C"]);
  assert.deepEqual(settingsImporter.state.batches.map(batch=>batch.customReminderDays),[[7,30],[45]]);
  assert.deepEqual(settingsImporter.state.batches.map(batch=>batch.openingQty),[100000,1000000],"Settings Excel import accepts Indian grouping and preserves exact numeric values.");
  assert.deepEqual(settingsImporter.state.batches.map(batch=>batch.currentQty),[100000,1000000],"Settings Excel import accepts 1,00,000 and the exact 1,000,000 maximum.");
  assert.deepEqual(settingsImporter.state.batches.map(batch=>batch.minStock),[1000,100000]);
  assert.equal(settingsImporter.state.products.length,2,"Only products belonging to valid batch rows should be created.");
  assert.equal(settingsSaved,1,"A workbook with valid rows must be settingsSaved once.");
  assert.equal(settingsRendered,1,"The app must render after importing valid rows.");
  assert.equal(settingsImportModal.length,1,"Skipped rows must be shown to the user.");
  assert.ok(settingsImportModal[0].includes("Batches row 3")&&settingsImportModal[0].includes("Invalid custom reminder day"),"The invalid reminder row number and reason must be reported.");
  assert.ok(settingsImportModal[0].includes("Batches row 4")&&settingsImportModal[0].includes("Current quantity is missing or is not a whole number"),"Malformed grouping 1,0,0 must be skipped with its row number and reason.");
  assert.ok(settingsImportModal[0].includes("Batches row 5")&&settingsImportModal[0].includes("not a valid record"),"The malformed record row number and reason must be reported.");
  assert.ok(settingsImportModal[0].includes("Batches row 7")&&settingsImportModal[0].includes("Opening quantity must be a whole number from 0 to 1,000,000") , "Values above one million must be skipped with their row number and reason.");
  assert.ok(settingsImportMessages.some(message=>message.includes("2 batch row(s) imported")&&message.includes("4 row(s) skipped")),"The completion message must distinguish imported and skipped rows.");
  assert.equal(settingsImportEvent.target.value,"","The file input must reset after import.");
}
async function testImportRejectsMissingOrInvalidQuantities() {
  const importSource=extractFunction("function importLiveStock(e){","\n  function excelDate"),parserSource=extractFunction("function parseCsvRows(text){","\n  function parseImportNumber");
  const parseCsvRows=new Function(parserSource+'; return parseCsvRows;')(),numberSource=extractFunction("function parseImportMoney(value){","\n  function showImportSkippedRows"),parseImportNumber=new Function('roundQuantity',quantityValidationSource+numberSource+'; return parseImportNumber;')(quantityRules.roundQuantity),excelSource=extractFunction("function excelDate(v,role='expiry')","\n  function "),excelDate=new Function('iso','window',excelSource+'; return excelDate;')(iso,{XLSX:null});
  const makeRun=csv=>{
    const product={id:'p1',name:'Paracetamol',manufacturer:'Acme Labs',form:'500 mg tablet',barcode:''},batch={id:'b1',productId:'p1',batchNumber:'LOT-1',expiryDate:'2027-12-31',mfgDate:'',currentQty:10,openingQty:10,status:'active'};
    const state={settings:{userName:'Tester'},products:[product],batches:[batch],movements:[]},calls={movement:0,saved:0,messages:[]};
    class Reader{readAsText(){this.result=csv;this.onload()}}
    const movement=(target,type,quantity)=>{calls.movement++;target.currentQty+=type==='adjustment-in'?quantity:-quantity;return true};
    const run=new Function('FileReader','state','cloudApplying','window','confirm','parseCsvRows','parseImportNumber','excelDate','isSaneInventoryDate','uid','movement','save','render','toast','console','todayISO','daysBetween','dateObj',"const roundMoney=value=>{const number=Number(value);return Number.isFinite(number)?Math.round((number+Math.sign(number)*Number.EPSILON*Math.max(1,Math.abs(number)))*100)/100:0};"+quantityValidationSource+numberSource+importSource+'; return importLiveStock;')(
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

  const unitHeader='Product ID,Product Name,Manufacturer,Form / Model,Batch Number,Expiry Date,Current Quantity,Unit\r\n';
  const countable=makeRun(unitHeader+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,2.5,strips');
  assert.equal(countable.state.batches[0].currentQty,10,'CSV import must reject fractional strips.');
  const fractionalMl=makeRun(unitHeader+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,2.5,mL');
  assert.equal(fractionalMl.state.batches[0].currentQty,10,'CSV import must reject fractional mL too.');
  const validIndian=makeRun(unitHeader+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,"1,00,000",strips');
  assert.equal(validIndian.state.batches[0].currentQty,100000,'CSV import accepts Indian comma-grouped whole quantities.');
  const validMl=makeRun(unitHeader+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,2,mL');
  assert.equal(validMl.state.batches[0].currentQty,2,'CSV import accepts whole mL quantities.');
  const maxOk=makeRun(unitHeader+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,1000000,strips');
  assert.equal(maxOk.state.batches[0].currentQty,1000000,'CSV import must accept the exact maximum.');
  const maxBad=makeRun(unitHeader+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,1000001,strips');
  assert.equal(maxBad.state.batches[0].currentQty,10,'CSV import must reject 1,000,001.');
  const indianMaximum=makeRun(unitHeader+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,"10,00,000",strips');
  assert.equal(indianMaximum.state.batches[0].currentQty,1000000,'Live-stock CSV import accepts the Indian-grouped exact maximum.');
  const wrongGrouping=makeRun(unitHeader+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,"1,0,0",strips');
  assert.equal(wrongGrouping.state.batches[0].currentQty,10,'Live-stock CSV import rejects malformed comma grouping.');assert.equal(wrongGrouping.calls.movement,0);
  const indianOverLimit=makeRun(unitHeader+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,"10,00,001",strips');
  assert.equal(indianOverLimit.state.batches[0].currentQty,10,'Live-stock CSV import rejects Indian-grouped values above one million.');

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
      quantityValidationSource+dispatchSource+'; return submitStockAction;')(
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
    quantityValidationSource+movementSource+'; return movement;')(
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
      archiveState,()=>({name:'Paracetamol'}),message=>archiveMessages.push(message),()=>true,()=>true,()=>{},()=>{},null,'',''
    );
  archive('archive-1');
  assert.equal(archiveState.batches.length,1,'Archiving must preserve the batch record for stock history');
  assert.equal(archiveState.batches[0].status,'inactive','Archived batches must be excluded from live inventory');
  assert.ok(archiveMessages.some(message=>message.includes('historical links have been preserved')));
}

async function testSafetyGuards() {
  assert.ok(html.includes('EXPIRED STOCK / EXPIRES TODAY:')&&html.includes('this stock movement is blocked'));
  assert.ok(html.includes('FEFO warning:'));
  assert.ok(html.includes("b.status='inactive'"));
  assert.ok(html.includes('This batch still has '));
  assert.ok(html.includes("const badKeys=new Set(['__proto__','prototype','constructor'])"));
  assert.ok(html.includes('Cloud conflict detected. Automatic upload stopped'));
  assert.ok(html.includes('Demo data is disabled once real inventory exists'));
  assert.ok(html.includes('signInWithPassword(')&&!html.includes('signInWithOtp('),'Keep existing email/password sign-in while leaving OTP sign-in unavailable.');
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
  const validate=new Function('isSaneInventoryDate',quantityValidationSource+validatorSource+'; return validateBackupPayload;')(sane);
  const good={products:[{id:'p1',name:'Paracetamol'}],batches:[{id:'b1',productId:'p1',batchNumber:'LOT-1',expiryDate:'2027-12-31',mfgDate:'',currentQty:1}]};
  assert.equal(validate(good).batches.length,1);

  const fractionalLiquid={products:[{id:'p1',name:'Fluid'}],batches:[{id:'b1',productId:'p1',batchNumber:'LOT-ML',expiryDate:'2027-12-31',mfgDate:'',unit:'mL',openingQty:2.5,currentQty:2.5}]};
  assert.throws(()=>validate(fractionalLiquid),/whole number/,'Backup restore rejects fractional stock quantities for liquid units too.');
  const fractionalCount={products:[{id:'p1',name:'Tablet'}],batches:[{id:'b1',productId:'p1',batchNumber:'LOT-S',expiryDate:'2027-12-31',mfgDate:'',unit:'strips',openingQty:2.5,currentQty:2.5}]};
  assert.throws(()=>validate(fractionalCount),/whole number/);
  const oversized={products:[{id:'p1',name:'Tablet'}],batches:[{id:'b1',productId:'p1',batchNumber:'LOT-L',expiryDate:'2027-12-31',mfgDate:'',unit:'boxes',openingQty:1000001,currentQty:1000001}]};
  assert.throws(()=>validate(oversized),/1,000,000/);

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
  assert.ok(html.includes('function importExcel(e)')&&html.includes('isValidBatchQuantity(openingRaw,unit,true)'),'Excel imports must validate unit precision and batch limits.');
  assert.ok(html.includes('vendor/supabase.js')&&!html.includes('cdn.jsdelivr.net/npm/@supabase/supabase-js'),'Supabase must load locally.');
  assert.ok(html.includes('vendor/xlsx.full.min.js')&&!html.includes('cdn.jsdelivr.net/npm/xlsx@'),'SheetJS must be bundled locally for offline import.');
  assert.ok(html.includes('skipImportRow(\'Batches\'')&&html.includes('skipImportRow(\'Products\'')&&html.includes('showImportSkippedRows(file.name,skippedRows)'),'The general workbook importer must report every invalid product/batch row and its reason.');
  assert.ok(html.includes('const QUANTITY_INPUT_PATTERN=')&&html.includes('1,00,000'),'Quantity entry must support Indian comma grouping and whole-number validation.');
  assert.ok(html.includes('APP_LOCK_ATTEMPTS_STORAGE_KEY')&&html.includes('persistAppLockAttempts()'),'PIN failures and lockout time must persist across app restarts.');
  assert.ok(html.includes('data-action="restore-batch"')&&html.includes('function restoreBatch(id)'),'Archived batches must provide a restore action with balance validation.');
  assert.ok(html.includes('function canExportLiveStock()')&&html.includes('Sign in before exporting live stock.')&&html.includes('No records to export.'),'Live-stock export must require sign-in and non-empty inventory.');
  assert.ok(html.includes('const roundMoney='),'Prices and totals must round to two decimal places.');
  assert.ok(html.includes('data-action="save-reminder-settings"')&&html.includes('reminderSettingsDefaults()'),'Saved default reminder settings must feed the alert settings used for new batches.');
  assert.ok(html.includes('max-width:calc(100vw - 32px)')&&html.includes('left:50%')&&html.includes('word-wrap:break-word')&&html.includes('transform:translateX(-50%) translateY(0)'),'Toasts must stay centered and wrap within mobile viewport width.');
  assert.ok(html.includes('vendor/xlsx.full.min.js')&&!html.includes('cdn.jsdelivr.net/npm/xlsx@'),'SheetJS must load locally.');
  assert.ok(!html.includes('Expiry date is the only required field'));
  assert.ok(html.includes('expiryPastWarning')&&html.includes('Past expiry date.'),'New batches with past expiry dates must show a visible warning.');
  assert.ok(html.includes('function returnableQuantityForBatch(batch)')&&html.includes('Return quantity cannot exceed the outstanding dispatched quantity'),'Return quantities must be capped by outstanding dispatches.');
  assert.ok(html.includes('data-action="change-password"')&&html.includes('authSession?.user')&&html.includes('PASSWORD_RECOVERY')&&html.includes('Password reset email sent.'),'Signed-out password recovery and signed-in password updates must show accurate prompts and confirmations.');
  assert.ok(html.includes("directory:fs.Directory.Data")&&html.includes("path:'MedStockExports/'+name"),'Android exports must use persistent app-private storage, not a public or temporary directory.');
  assert.ok(!html.includes('Excel tools are unavailable offline. Saving the inventory as CSV instead.'),'Offline Excel exports must create real XLSX workbooks, not fall back to CSV.');
  assert.ok(html.includes('function buildOfflineXlsx(')&&html.includes('buildOfflineXlsx(sheets)'),'Full inventory export must use the built-in offline XLSX writer.');
  assert.ok(html.includes("directory:fs.Directory.Data")&&html.includes("path:'MedStockExports/'+name")&&html.includes("share.share({title:name")&&html.includes("reader.readAsText(file)"),'Android backup must save in persistent app-private storage, share the export, and support restore from the Android file picker.');
  assert.ok(html.includes("signInWithOAuth({provider:'google'")&&html.includes("function authRedirectUrl(){return shouldUseNativeGoogleOAuth()?'com.medstock.alert://login-callback':window.location.origin}")&&html.includes('const nativeRedirectTo=authRedirectUrl()')&&html.includes("authorizeUrl.searchParams.get('redirect_to')")&&html.includes("requestedRedirect!==nativeRedirectTo")&&html.includes("openNativeGoogleOAuth(window.MedStockBrowser,data.url)")&&html.includes("browser.addListener('browserFinished'")&&html.includes("Google sign-in ended before MedStock received its callback"),'Android Google sign-in must use the secure browser, request the native callback and diagnose a missing callback without claiming user cancellation.');
  assert.ok(html.includes('function refreshExpiryStateOnResume()'),'Expiry sweep must be available independently of page navigation.');
  assert.ok(html.includes('localBusinessISO(d.date)'),'Discard-date filtering must use India local date, not UTC date');
  assert.ok(html.includes('1 day')&&html.includes("'day':'days'"));
}


async function testNativeGoogleAuthCallback() {
  const source=extractFunction('let nativeGoogleOAuthPending=false,nativeGoogleOAuthListener=null,nativeGoogleOAuthCloseTimer=null;','\n  async function setupNativeDeepLinks()');
  const exchanged=[],shown=[],closed={value:0},messages=[],opened=[],listeners={},removals={value:0};
  const client={auth:{exchangeCodeForSession:async code=>{exchanged.push(code);return {error:null}},setSession:async tokens=>{shown.push(tokens);return {error:null}}}};
  const browser={
    addListener:async(name,callback)=>{listeners[name]=callback;return {remove:async()=>{removals.value++}}},
    open:async options=>{opened.push(options)},
    close:async()=>{closed.value++}
  };
  const timers=new Map();let nextTimerId=1;
  const fakeSetTimeout=(callback,delay)=>{const id=nextTimerId++;timers.set(id,{callback,delay});return id};
  const fakeClearTimeout=id=>timers.delete(id);
  const api=new Function('getSupabaseClient','window','toast','URL','URLSearchParams','setTimeout','clearTimeout',source+';return {handleNativeAuthCallback,openNativeGoogleOAuth,isPending:()=>nativeGoogleOAuthPending,getCloseTimer:()=>nativeGoogleOAuthCloseTimer};')(
    async()=>client,{MedStockBrowser:browser},message=>messages.push(message),URL,URLSearchParams,fakeSetTimeout,fakeClearTimeout
  );
  await api.openNativeGoogleOAuth(browser,'https://accounts.google.test/oauth');
  assert.equal(api.isPending(),true,'Google OAuth should be pending while the secure browser is open');
  assert.deepEqual(opened,[{url:'https://accounts.google.test/oauth'}]);
  listeners.browserFinished();
  assert.equal(api.isPending(),true,'Browser close must leave a short window for Android to deliver the deep-link callback');
  assert.equal(messages.length,0,'Browser close must not immediately claim that the user cancelled sign-in');
  const closeTimerId=api.getCloseTimer();
  assert.equal(timers.get(closeTimerId).delay,1800,'Browser close classification must allow time for the app deep-link event');
  timers.get(closeTimerId).callback();timers.delete(closeTimerId);
  assert.equal(api.isPending(),false,'Closing without a callback should eventually end the pending sign-in');
  assert.ok(messages.some(x=>x.includes('ended before MedStock received its callback')),'Missing callback must show a redirect/setup diagnostic, not a cancellation claim');
  assert.ok(!messages.some(x=>x.includes('was cancelled')),'Browser close must never be mislabeled as user cancellation');
  assert.equal(removals.value,1,'Closed browser must remove the native browser listener');
  messages.length=0;
  await api.openNativeGoogleOAuth(browser,'https://accounts.google.test/oauth');
  listeners.browserFinished();
  const callbackTimerId=api.getCloseTimer();
  assert.equal(await api.handleNativeAuthCallback('com.medstock.alert://login-callback?code=pkce-code-123'),true);
  assert.equal(timers.has(callbackTimerId),false,'A received callback must cancel the delayed browser-close diagnostic');
  assert.equal(api.isPending(),false,'Successful callback must clear pending OAuth state');
  assert.deepEqual(exchanged,['pkce-code-123'],'Supabase must receive the PKCE code, not the complete callback URL');
  assert.equal(closed.value,1,'The browser tab must close after successful session exchange');
  assert.ok(!messages.some(x=>x.includes('cancelled')),'A successful callback must not be reported as a cancellation');
  assert.equal(removals.value,2,'Successful callback must remove its browser listener');
  await assert.rejects(()=>api.handleNativeAuthCallback('com.medstock.alert://login-callback?error=access_denied&error_description=User%20cancelled'),/User cancelled/);
  assert.equal(await api.handleNativeAuthCallback('https://example.com/?code=ignored'),false,'Unrelated deep links must not be accepted');
  await assert.rejects(()=>api.handleNativeAuthCallback('com.medstock.alert://login-callback'),/without an authorisation code/);
  const tokenApi=new Function('getSupabaseClient','window','toast','URL','URLSearchParams','setTimeout','clearTimeout',source+';return {handleNativeAuthCallback};')(
    async()=>client,{MedStockBrowser:{close:async()=>{}}},()=>{},URL,URLSearchParams,fakeSetTimeout,fakeClearTimeout
  );
  assert.equal(await tokenApi.handleNativeAuthCallback('com.medstock.alert://login-callback#access_token=access&refresh_token=refresh'),true);
  assert.deepEqual(shown[shown.length-1],{access_token:'access',refresh_token:'refresh'});
}

async function testAndroidLocalhostOAuthGuard(){
  const source=extractFunction('function isAndroidUserAgent(){','\n  async function authGoogle()');
  const make=(userAgent,hostname,platform,browserAvailable)=>new Function('navigator','location','window',source+';return {isAndroidUserAgent,isLoopbackAuthOrigin,shouldUseNativeGoogleOAuth};')(
    {userAgent},{hostname},{Capacitor:{getPlatform:()=>platform},MedStockBrowser:browserAvailable?{open(){}}:null,MedStockApp:browserAvailable?{addListener(){}}:null}
  );
  const native=make('Mozilla/5.0 (Linux; Android 15)','localhost','android',true);
  assert.equal(native.shouldUseNativeGoogleOAuth(),true,'Android Capacitor APK must use the registered custom-scheme callback.');
  const bridgeFallback=make('Mozilla/5.0 (Linux; Android 15)','localhost','web',true);
  assert.equal(bridgeFallback.shouldUseNativeGoogleOAuth(),true,'Native Android plugins must take priority even if platform detection reports web.');
  const androidBrowser=make('Mozilla/5.0 (Linux; Android 15)','localhost','web',false);
  assert.equal(androidBrowser.isAndroidUserAgent(),true);
  assert.equal(androidBrowser.isLoopbackAuthOrigin(),true);
  assert.equal(androidBrowser.shouldUseNativeGoogleOAuth(),false);
  const desktop=make('Mozilla/5.0 (Windows NT 10.0)','localhost','web',false);
  assert.equal(desktop.isAndroidUserAgent(),false,'Desktop local development must retain normal web OAuth.');
  const hostedAndroid=make('Mozilla/5.0 (Linux; Android 15)','medstock.example.com','web',false);
  assert.equal(hostedAndroid.isLoopbackAuthOrigin(),false,'Hosted Android web apps may use their HTTPS callback.');
  assert.ok(html.includes('if(isAndroidUserAgent()&&isLoopbackAuthOrigin())throw new Error('),'Android localhost OAuth must stop before an unreachable callback.');
  assert.ok(html.includes("redirectTo:nativeRedirectTo"),'Native sign-in must keep the app deep-link callback.');
  assert.ok(html.includes('com.medstock.alert://login-callback')&&!html.includes('redirectTo:\'http://localhost:4173'),'OAuth redirects must use the configured native scheme on Android and a dynamic origin on web.');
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
  assert.ok(html.includes("setTimeout(()=>{if(!appLockLocked&&!dataRecoveryRequired)showNotificationOnboarding({showPrompt:true})"),'Normal first launch must run notification onboarding, but recovery mode must preserve its warning');
  assert.ok(html.includes('data-action="request-notifications"'),'The single banner and Settings control must provide the Allow action');
  assert.ok(!html.includes('data-action="allow-notifications-onboarding"')&&!html.includes('function openNotificationSetupPrompt()'),'The duplicate first-launch permission modal must be removed');
  assert.ok(html.includes("if(a==='dismiss-notification-banner'){localStorage.setItem(NOTIFICATION_BANNER_DISMISSED_KEY,'1');updateNotificationPermissionBanner(false)}"),'The single banner must be dismissible and remember dismissal');
  assert.ok(html.includes('id="permissionStatus"')&&html.includes('data-action="request-notifications"'),'Settings must retain a way to enable notifications after dismissing the banner');
  assert.ok(html.includes("const NOTIFICATION_BANNER_DISMISSED_KEY='medstock-alert-notification-banner-dismissed-v1'"),'Banner dismissal must persist on this device');
  assert.ok(html.includes("const visible=!!show&&localStorage.getItem(NOTIFICATION_BANNER_DISMISSED_KEY)!=='1'"),'The permission banner must stay hidden after dismissal');
  assert.ok(html.includes("permission=await plugin.requestPermissions()"),'Android OS permission must be requested, not silently assumed granted');
  assert.equal((html.match(/id="notificationPermissionBanner"/g)||[]).length,1,'The app must contain exactly one notification permission banner');
  const bannerSource=extractFunction("function updateNotificationPermissionBanner(show,permissionGranted=false){","\\n  async function showNotificationOnboarding");
  const classes={banner:false,body:false};
  const banner={classList:{toggle:(name,value)=>{classes.banner=!!value}}};
  const fakeDocument={body:{classList:{toggle:(name,value)=>{classes.body=!!value}}}};
  const values=new Map();
  const fakeStorage={getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,String(value))};
  const updateBanner=new Function('
  const promptKey='medstock-alert-notification-onboarding-v1',optOutKey='medstock-alert-notification-optout-v1';
  const makeHarness=(permission,opts={})=>{
    const values=new Map();if(opts.dismissed)values.set(promptKey,'dismissed');if(opts.optOut)values.set(optOutKey,'1');
    const localStorage={getItem:key=>values.has(key)?values.get(key):null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};
    const state={settings:{deviceNotificationsEnabled:!!opts.enabled,browserNotifications:!!opts.enabled}};
    const calls={banner:[],prompts:0,saves:0};
    const plugin={checkPermissions:async()=>({display:permission})};
    const fn=new Function('getNativeLocalNotifications','appLockLocked','localStorage','state','save','updateNotificationPermissionBanner','setTimeout','console','NOTIFICATION_PROMPT_KEY','NOTIFICATION_OPTOUT_KEY','NOTIFICATION_BANNER_DISMISSED_KEY',
      source+'; return showNotificationOnboarding;')(
      ()=>plugin,false,localStorage,state,()=>{calls.saves++},value=>calls.banner.push(value),()=>0,{warn(){}},promptKey,optOutKey,'medstock-alert-notification-banner-dismissed-v1'
    );
    return {fn,state,calls,localStorage};
  };
  const denied=makeHarness('denied');
  await denied.fn();
  assert.deepEqual(denied.calls.banner,[true],'A denied Android permission must leave a visible allow-notifications banner');
  assert.equal(denied.calls.prompts,0,'First launch must not show a second notification permission modal');
  denied.localStorage.setItem(promptKey,'dismissed');
  await denied.fn();
  assert.equal(denied.calls.prompts,0,'No duplicate permission modal may appear on later launches');
  assert.deepEqual(denied.calls.banner,[true,true],'The single permission banner remains the only onboarding surface while permission is denied');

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

  const enabled=makeHarness('granted',{enabled:true});
  await enabled.fn({scheduleIfGranted:false});
  assert.deepEqual(enabled.calls.banner,[false],'When reminders are enabled, the permission banner must remain hidden');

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
  const deletionPromptMatch=html.match(/const phrase=prompt\('([^']*PERMANENT ACCOUNT DELETION[^']*)'\);/);
  assert.ok(deletionPromptMatch,'Account deletion must retain its existing permanent-deletion confirmation prompt.');
  const deletionPrompt=new Function("return '"+deletionPromptMatch[1]+"'")();
  assert.equal(deletionPrompt.split('\n')[0],'PERMANENT ACCOUNT DELETION','The confirmation heading must remain unchanged.');
  assert.ok(deletionPrompt.includes('\nThis removes your MedStock Google account and its cloud membership.'),'The account-deletion explanation must start on a real new line.');
  assert.ok(deletionPrompt.includes('\n\nType DELETE ACCOUNT to continue:'),'The required typed confirmation must remain after a blank line.');
  assert.ok(!deletionPrompt.includes('\\n'),'The prompt must not display literal backslash-n text.');
  assert.ok(html.includes("if(phrase!=='DELETE ACCOUNT')"),'Account deletion must continue requiring the exact DELETE ACCOUNT confirmation.');
  assert.ok(html.includes("client.functions.invoke('delete-account'") && html.includes("phrase!=='DELETE ACCOUNT'"),'In-app deletion must call the authenticated server function and require typed confirmation.');
  assert.ok(html.includes('href="./privacy.html"') && html.includes('href="./delete-account.html"'),'In-app settings must link to both privacy and deletion pages.');
  assert.ok(!html.includes('href="./privacy.html" target="_blank"')&&!html.includes('href="./delete-account.html" target="_blank"'),'Internal privacy and deletion pages must open in the app WebView rather than an unsupported blank window.');
  assert.ok(html.includes('vendor/supabase.js')&&!html.includes('cdn.jsdelivr.net/npm/@supabase/supabase-js'),'The main app uses the locally bundled Supabase SDK.');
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
    assert.ok(content.includes('./vendor/supabase.js'),'The external deletion page uses the local Supabase SDK.');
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

  assert.ok((html.match(/data-action="add-equipment"/g)||[]).length===1,'Equipment care must have one Add equipment button, not duplicate reminder actions.');
  assert.ok(html.includes('name="manufacturer"')&&html.includes('name="model"')&&html.includes('name="location"'),'Equipment care form must include manufacturer, model and location alongside serial and care dates.');
  assert.ok(!html.includes('data-action="seed">＋ Load sample data</button><button class="btn btn-primary" data-action="add-stock"'),'Sample-data loading must not clutter the dashboard toolbar.');
  const desktopSidebar = html.match(/\.sidebar\{[^}]*\}/);
  assert.ok(desktopSidebar && /position:fixed/.test(desktopSidebar[0]) && /top:60px/.test(desktopSidebar[0]) && /bottom:0/.test(desktopSidebar[0]) && /overflow-y:auto/.test(desktopSidebar[0]),'Desktop sidebar must stay pinned below the header and remain independently scrollable.');
  assert.ok(html.includes('top:56px!important;left:0!important;right:auto!important;bottom:0!important')&&html.includes('width:min(86vw,320px)!important')&&html.includes('overflow-y:auto!important'),'Mobile navigation must open as a vertical off-canvas drawer below the header.');
  assert.ok(html.includes('id="mobileMenuToggle"')&&html.includes('.sidebar.open{transform:translateX(0)!important')&&html.includes('.sidebar-scrim.open{display:block}'),'Mobile navigation must open from the hamburger and dismiss through the outside scrim.');
  assert.ok(html.includes('id="appSidebar" aria-label="Main navigation"'),'Sidebar must expose a labelled navigation landmark.');
  assert.ok(!/async function brevoApi|function saveBrevoConfig|function saveWhatsAppApiConfig|function loadBrevoStatus|function loadWhatsAppStatus|api\.brevo\.com|graph\.facebook\.com|id="(?:whatsappAccessToken|whatsappPhoneNumberId|brevoApiKey|brevoSenderEmail)"/i.test(html),'Automated provider APIs and credential inputs must be absent from the app.');
  const desktopServer = fs.readFileSync(path.join(root,'server.js'),'utf8');
  assert.ok(!/api\.brevo\.com|graph\.facebook\.com/i.test(desktopServer) && desktopServer.includes('removeLegacyProviderFiles'),'Desktop server must not send provider messages and must clear legacy provider credential files.');


  assert.ok(html.includes('.notification-permission-banner{display:none;position:relative')&&html.includes('data-action="dismiss-notification-banner"')&&html.includes('data-action="request-notifications"'),'The notification permission notice must be in normal page flow, dismissible, and retain its Allow action.');
  const bannerIndex=html.indexOf('id="notificationPermissionBanner"'),layoutIndex=html.indexOf('<div class="layout">');
  assert.ok(bannerIndex>html.indexOf('</header>')&&bannerIndex<layoutIndex,'The permission notice must sit between the top bar and app layout, not overlay page controls.');
  assert.ok(html.includes("if(a==='dismiss-notification-banner')updateNotificationPermissionBanner(false)"),'Dismissing the notice must hide it without changing the notification permission state.');
  assert.ok(!html.includes('Exact-alarm permission is not requested by this app'));
  assert.ok(html.includes('deviceNotificationsEnabled:false'),'Notifications require an explicit user permission action');
  assert.ok(html.includes('isExactNotification:true')&&html.includes('allowWhileIdle:true'),'Android reminders must request exact and Doze-aware scheduling.');
  assert.ok(html.includes('changeExactNotificationSetting')&&html.includes('checkExactNotificationSetting'),'The enable-reminders action must check and request exact-alarm access.');
  assert.ok(html.includes('Unrestricted')&&html.includes('battery saver'),'The app must explain Android battery optimization limits for reminder delivery.');
  assert.ok(html.includes('.topbar{min-height:60px;height:60px'));
  const topbar=html.slice(html.indexOf('<header class="topbar">'),html.indexOf('</header>'));
  const sidebar=html.slice(html.indexOf('<aside class="sidebar" id="appSidebar"'),html.indexOf('</aside>'));
  assert.ok(html.includes('<div class="brand-name">MedStock Alert</div>'),'The complete MedStock Alert product name must remain in the header.');
  assert.ok(html.includes('font-size:clamp(13px,calc(13px * var(--app-font-scale,1)),17px)')&&html.includes('white-space:nowrap;max-width:none;overflow:visible;text-overflow:clip'),'The mobile brand title must scale with the selected font size without truncation or clipping.');
  assert.ok(topbar&&!/data-action="(?:watch-tour-video|start-quick-tour|open-notifications)"/.test(topbar),'Secondary topbar controls must not compete with the app title on narrow phones.');
  for(const action of ['watch-tour-video','start-quick-tour','open-notifications'])assert.ok(sidebar.includes('data-action="'+action+'"'),'The '+action+' shortcut must remain available inside the navigation drawer.');
  assert.ok(html.includes('aria-label="Sign in with Google"')&&html.includes('class="auth-label-full">Continue with Google</span><span class="auth-label-mobile">Sign in</span>'),'Sign-in must remain accessible with a compact mobile label.');
  assert.ok(html.includes('.top-right{flex:0 0 auto;width:auto;min-width:0;gap:4px;flex-wrap:nowrap}')&&html.includes('#authSignInBtn{padding:7px 9px;font-size:calc(10px * var(--app-font-scale,1));white-space:nowrap;flex:none}'),'The narrow-screen header actions must not squeeze the brand title.');


  assert.ok(html.includes('.alert-row{display:flex'));
  assert.ok(html.includes('.notification-card{display:block'));
  assert.ok(html.includes('src="media/medstock-app-tour.mp4"')&&html.includes('poster="media/medstock-app-tour-poster.png"'));
  assert.ok(html.includes('com.medstock.alert://login-callback'));
  assert.ok(html.includes('signInWithPassword(')&&!html.includes('signInWithOtp('),'Keep existing email/password sign-in while leaving OTP sign-in unavailable.');
}

function testFontSizePreference() {
  const defaultStateSnippet=html.slice(html.indexOf('const defaultState='),html.indexOf('\n  let state=load()',html.indexOf('const defaultState=')));
  assert.ok(defaultStateSnippet.includes("fontSize:'medium'"),'Medium must remain the default font size for new installations.');
  assert.ok(html.includes("const scales={small:.9,medium:1,large:1.12,'extra-large':1.25}"),'All four named font-size options must map to stable scale values.');

  const applySource=extractFunction('function applyFontSize(){',' function applyTheme(){');
  const scaleValues={small:'0.9',medium:'1',large:'1.12','extra-large':'1.25'};
  for(const [size,expected] of Object.entries(scaleValues)){
    const writes=[];
    const state={settings:{fontSize:size}};
    const document={documentElement:{style:{setProperty(name,value){writes.push([name,value])}}}};
    const apply=new Function('state','document',applySource+';return applyFontSize;')(state,document);
    apply();
    assert.deepEqual(writes,[['--app-font-scale',expected]],size+' must apply its exact scale to the app CSS.');
  }

  const saveSource=extractFunction('function saveSettings(e){','\n  async function download');
  class FakeFormData { constructor(form){this.values=form.values} get(name){return this.values[name]??''} }
  for(const size of ['small','medium','large','extra-large','invalid-size']){
    const state={settings:{orgName:'My Organisation',userName:'Operator',lowStockDefault:10,fontSize:'medium',theme:'light'},products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[]};
    let saved=null,applied=0,themed=0,rendered=0,notices=[];
    const save=()=>{saved=JSON.parse(JSON.stringify(state));return true};
    const saveSettings=new Function('FormData','state','save','applyFontSize','applyTheme','render','toast',saveSource+';return saveSettings;')(
      FakeFormData,state,save,()=>{applied++},()=>{themed++},()=>{rendered++},message=>notices.push(message)
    );
    saveSettings({preventDefault(){},target:{values:{orgName:'My Organisation',userName:'Operator',lowStockDefault:'10',fontSize:size,theme:'light'}}});
    const expected=size==='invalid-size'?'medium':size;
    assert.equal(state.settings.fontSize,expected,size+' must be validated and saved.');
    assert.equal(saved.settings.fontSize,expected,size+' must be persisted by the existing Settings save operation.');
    const loadSource=extractFunction('function load(){','\n  function save(){');
    const reloaded=new Function('KEY','localStorage','preserveDamagedData','defaultState',loadSource+';return load;')(
      'medstock-test',{getItem:()=>JSON.stringify(saved)},()=>{},()=>({settings:{fontSize:'medium'},products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[]})
    )();
    assert.equal(reloaded.settings.fontSize,expected,size+' must survive a fresh application load from saved local settings.');
    assert.equal(applied,1,'Saving Settings must immediately reapply the font-size preference.');
    assert.equal(themed,1,'Saving Settings must continue applying the selected theme.');
    assert.equal(rendered,1,'Saving Settings must rerender the interface with the new font size.');
    assert.ok(notices.includes('Settings saved.'),'The existing Settings save confirmation must remain.');
  }

  const unscaled=/font-size:\s*[0-9]+(?:\.[0-9]+)?px(?=\s*(?:[;}]|\\?["']|!important))/g;
  assert.equal([...html.matchAll(unscaled)].length,0,'No fixed-pixel font-size declarations may bypass the selected app scale.');
  const scaled=(html.match(/font-size:calc\([0-9]+(?:\.[0-9]+)?px \* var\(--app-font-scale,1\)\)/g)||[]).length;
  assert.ok(scaled>=100,'The scale must cover the app styles and generated inline text, not just the body element.');
  assert.ok(html.includes('Scales headings, labels, help text, buttons and form fields across the app.'),'Settings must explain that the font preference applies across the interface.');
  assert.ok(html.includes("state.settings.fontSize=['small','medium','large','extra-large'].includes(String(f.get('fontSize')))?String(f.get('fontSize')):'medium'"),'Invalid font-size values must safely fall back to Medium.');
  assert.ok(html.includes("localStorage.setItem(KEY,JSON.stringify(state))")&&html.includes('function save(){'),'The current Settings state must continue using the app persistence mechanism.');
}

function testMenuNavigationAfterSignInEveryRole() {
  assert.ok(html.includes("const $$=(sel,root=document)=>Array.from(root.querySelectorAll(sel))"),'Menu selection must return all matching items.');
  const htmlWithoutMultiSelect=html.replaceAll("$('.nav-btn').forEach",'');assert.equal(htmlWithoutMultiSelect.includes("$('.nav-btn').forEach"),false,'No menu loop may call forEach on querySelector.');
  assert.ok(html.includes('id="mobileMenuToggle"')&&html.includes('aria-controls="appSidebar"')&&html.includes('aria-expanded="false"'),'Phones must have an accessible hamburger menu toggle linked to the navigation drawer.');
  assert.ok(html.includes('id="sidebarScrim"')&&html.includes('id="sidebarCloseButton"'),'The mobile drawer must close using its outside scrim and an explicit close control.');
  assert.ok(html.includes('.sidebar.open{transform:translateX(0)!important;visibility:visible!important;opacity:1!important}')&&html.includes('.sidebar-scrim.open{display:block}'),'The mobile navigation must slide in over a dismissible scrim, not use a horizontal scrolling strip.');
  assert.ok(html.includes("window.MedStockApp?.addListener?.('backButton'"),'Android hardware Back must be connected.');
  const navStart=html.indexOf('const MENU_PAGES=new Set('),navEnd=html.indexOf('function pageHead',navStart);
  assert.ok(navStart>=0&&navEnd>navStart,'Navigation and Back functions must exist in the app.');
  const navSource=html.slice(navStart,navEnd);
  const menuPages=['dashboard','inventory','movements','discarded','alerts','notifications','equipment','reports','settings'];
  const roles=['staff','pharmacist','inventory_manager','admin','owner'];
  for(const role of roles){
    const makeNode=()=>{const classes=new Set(),attrs={},node={attrs,focused:false,classList:{toggle(name,force){if(force)classes.add(name);else classes.delete(name);if(name==='active')node.active=Boolean(force)},contains(name){return classes.has(name)}},setAttribute(name,value){attrs[name]=String(value)},removeAttribute(name){delete attrs[name]},getAttribute(name){return attrs[name]??null},focus(){node.focused=true},querySelector(selector){return selector==='.nav-btn.active'?buttons.find(button=>button.active)||null:null}};return node};
    const buttons=menuPages.map(page=>{const button=makeNode();button.dataset={page};button.active=page==='dashboard';button.classList.toggle('active',button.active);return button});
    const sidebar=makeNode(),scrim=makeNode(),toggle=makeNode(),modalBackdrop=makeNode(),body=makeNode();
    const nodes={'#appSidebar':sidebar,'#sidebarScrim':scrim,'#mobileMenuToggle':toggle,'#modalBackdrop':modalBackdrop};
    let renders=0,closed=0,delegated=null,keyHandler=null,mobile=true,modalOpen=false;
    const $$=selector=>{assert.equal(selector,'.nav-btn');return buttons};
    const $=selector=>selector==='#modalBackdrop'?{classList:{contains:()=>modalOpen}}:(nodes[selector]||null);
    const document={body,addEventListener(type,handler){if(type==='click')delegated=handler;if(type==='keydown')keyHandler=handler}};
    const window={matchMedia:query=>({matches:query==='(max-width:720px)'&&mobile})};
    const factory=new Function('initialPage','dataRecoveryRequired','$$','$','render','closeModal','document','window','let page=initialPage,pageHistory=[];'+navSource+';return {nav,goBack,handleApplicationBack,setMobileSidebarOpen,get page(){return page},get sidebarOpen(){return mobileSidebarOpen}};');
    const app=factory('dashboard',false,$$,$,()=>renders++,()=>{closed++;modalOpen=false},document,window);
    app.setMobileSidebarOpen(false,false);
    const dispatch=(selector,target)=>delegated({target:{closest:value=>value===selector?target:null},preventDefault(){}});
    assert.equal(buttons.length,menuPages.length,role+' must see every page available in the existing read-only/edit permission model.');
    for(const target of menuPages){const button=buttons.find(item=>item.dataset.page===target);dispatch('.nav-btn[data-page]',button);assert.equal(app.page,target,role+' must open '+target+'.');assert.equal(buttons.filter(item=>item.active).length,1,role+' must have exactly one active menu item.');assert.equal(button.getAttribute('aria-current'),'page',role+' active page must be announced accessibly.');}
    assert.ok(renders>=menuPages.length,role+' menu clicks must render the selected page.');
    app.nav('dashboard',{replace:true});
    dispatch('#mobileMenuToggle',toggle);
    assert.equal(app.sidebarOpen,true,role+' must open the sidebar from the hamburger button.');
    assert.equal(sidebar.classList.contains('open'),true);
    assert.equal(scrim.classList.contains('open'),true,'Outside scrim must appear while the drawer is open.');
    assert.equal(toggle.getAttribute('aria-expanded'),'true');
    assert.equal(sidebar.getAttribute('aria-hidden'),'false');
    assert.equal(body.classList.contains('mobile-nav-open'),true,'Background page scrolling must be locked while the drawer is open.');
    dispatch('#sidebarScrim',scrim);
    assert.equal(app.sidebarOpen,false,'An outside tap must close the drawer.');
    assert.equal(scrim.classList.contains('open'),false);
    assert.equal(toggle.getAttribute('aria-expanded'),'false');
    dispatch('#mobileMenuToggle',toggle);
    dispatch('#sidebarCloseButton',makeNode());
    assert.equal(app.sidebarOpen,false,'The drawer close control must close the sidebar.');
    dispatch('#mobileMenuToggle',toggle);
    const chosen=buttons.find(item=>item.dataset.page==='inventory');
    dispatch('.nav-btn[data-page]',chosen);
    assert.equal(app.page,'inventory');
    assert.equal(app.sidebarOpen,false,'Selecting a page must close the drawer.');
    assert.equal(toggle.getAttribute('aria-expanded'),'false');
    assert.equal(buttons.filter(item=>item.active).length,1);
    dispatch('#mobileMenuToggle',toggle);
    let prevented=false;keyHandler({key:'Escape',defaultPrevented:false,preventDefault(){prevented=true;this.defaultPrevented=true}});
    assert.equal(prevented,true,'Escape must be consumed while the drawer is open.');
    assert.equal(app.sidebarOpen,false,'Escape must close the drawer.');
    dispatch('#mobileMenuToggle',toggle);
    const beforeBackPage=app.page;
    assert.equal(app.handleApplicationBack(),'sidebar','Android Back must close the drawer before changing pages or exiting.');
    assert.equal(app.sidebarOpen,false);
    assert.equal(app.page,beforeBackPage);
    app.nav('dashboard',{replace:true});app.nav('inventory');app.nav('alerts');assert.equal(app.goBack(),true);assert.equal(app.page,'inventory');assert.equal(app.goBack(),true);assert.equal(app.page,'dashboard');assert.equal(app.goBack(),false);
    modalOpen=true;assert.equal(app.handleApplicationBack(),'modal','Back must close a modal before changing page.');assert.equal(closed,1);
    modalOpen=false;app.nav('inventory');assert.equal(app.handleApplicationBack(),'page');assert.equal(app.page,'dashboard');assert.equal(app.handleApplicationBack(),'exit');
    mobile=false;app.setMobileSidebarOpen(true,false);
    assert.equal(app.sidebarOpen,false,'Desktop sidebar remains permanently available and does not enter mobile drawer mode.');
    assert.equal(sidebar.getAttribute('aria-hidden'),'false');
    assert.ok(html.includes("cloudOrgRole==='staff'"),'Staff remains read-only while retaining the same permitted read pages.');
  }
  const accessMatch=html.match(/const canManageInventory=([^;]+);/);assert.ok(accessMatch,'Inventory role guard must exist.');
  const canManage=new Function('authSession','cloudOrgId','cloudOrgRole','return '+accessMatch[1]+';');
  for(const role of ['owner','admin','pharmacist','inventory_manager'])assert.equal(canManage({user:{id:'test'}},'org',role),true,role+' can edit inventory.');
  assert.equal(canManage({user:{id:'test'}},'org','staff'),false,'Staff stays read-only.');
  assert.equal(canManage(null,null,null),true,'Local mode retains normal menu access.');
}
(async()=>{

async function testGoogleSignInCopy() {
  assert.ok(html.includes('Continue with Google, then complete the authenticator verification step when prompted.'), 'Sign-in screen must explain Google sign-in and authenticator verification');
  assert.ok(!html.includes('Use Google or your verified email address.'), 'Outdated sign-in explanation must be removed');
  assert.ok(html.includes('data-action="auth-google"'), 'Existing Google sign-in action must remain');
  assert.ok(html.includes('id="authForm"') && html.includes('name="email"') && html.includes('name="password"'), 'Existing email form must remain unchanged; do not add or remove sign-in methods');
  assert.ok(html.includes('To begin, sign in with Google and complete the authenticator verification step when prompted.'), 'Tour must describe Google sign-in and authenticator verification');
  assert.ok(html.includes('async function submitEmailAuth(e)') && html.includes('signInWithPassword'), 'Existing email authentication implementation must remain unchanged');
}
  const tests=[
    ['Google sign-in wording and unchanged sign-in methods',testGoogleSignInCopy],
    ['Step 1: missed/expired alerts, first-launch notifications, batch reminders, expired-stock blocking and Indian CSV dates',testPhaseOneSafetyRequirements],
    ['Indian date and month/year parsing',testDates],
    ['Urgent, expired and missed reminder alerts',testCatchUpAlerts],
    ['500-batch Android reminder grouping',testNativeReminderGrouping],
    ['200-batch reminder coverage and Doze delivery',test200BatchNotificationCoverage],
    ['Add-stock validation, duplicate-batch and barcode guards',testAddStockGuards],
    ['Countable/fractional unit rules and one-million batch limit',testBatchQuantityRules],
    ['Offline CSV parsing and strict stock-number validation',testCsvParser],
    ['CSV formula-injection protection preserves real numeric values',testCsvFormulaProtection],
    ['Settings Excel import skips malformed rows individually and reports row numbers',testExcelBadRowsAreSkippedIndividually],
    ['Live-stock import protects balances from blank or malformed quantities',testImportRejectsMissingOrInvalidQuantities],
    ['One-time expired reminder survives scheduler refresh',testNativeOneShotReminderSurvivesRefresh],
    ['Offline XLSX workbook generation',testOfflineXlsxWriter],
    ['Backup validation and operational safety guards',testBackupAndOperationalGuards],
    ['Expired-stock dispatch block and history-preserving archive',testExpiredDispatchAndBatchArchive],
    ['Android Google PKCE callback exchange',testNativeGoogleAuthCallback],
    ['Android localhost OAuth callback guard',testAndroidLocalhostOAuthGuard],
    ['Android notification channel visibility',testNotificationChannelConfig],
    ['First-launch Android notification permission onboarding',testNotificationOnboarding],
    ['Play Store account deletion and privacy policy',testPlayStoreAccountDeletionAndPrivacy],
    ['Android manifest, OAuth deep-link and phone backup resources',testAndroidBuildResources],
    ['Settings, alerts and mobile layout',testSettingsAndMobileLayout],
    ['App font-size scaling, settings persistence and interface coverage',testFontSizePreference],
    ['Menu navigation, Android Back and all organisation roles',testMenuNavigationAfterSignInEveryRole],
    ['Medicine safety and security guards',testSafetyGuards]
  ];
  for(const [name,test] of tests){await test();process.stdout.write('PASS  '+name+'\\n')}
  process.stdout.write('All MedStock regression tests passed.\\n');
})().catch(error=>{process.stderr.write('FAIL  '+(error.stack||error.message||error)+'\\n');process.exitCode=1});
,'document','localStorage','NOTIFICATION_BANNER_DISMISSED_KEY',bannerSource+'; return updateNotificationPermissionBanner;')(
    selector=>selector==='#notificationPermissionBanner'?banner:null,fakeDocument,fakeStorage,'medstock-alert-notification-banner-dismissed-v1'
  );
  updateBanner(true);
  assert.equal(classes.banner,true,'The single banner must appear when notifications are off');
  updateBanner(false);
  assert.equal(classes.banner,false,'The banner must hide when notifications are on');
  fakeStorage.setItem('medstock-alert-notification-banner-dismissed-v1','1');
  updateBanner(true);
  assert.equal(classes.banner,false,'A dismissed banner must stay hidden on later app launches');
  assert.equal(classes.body,false,'A dismissed banner must not leave the page in notification-needed layout state');
  const source=extractFunction("async function showNotificationOnboarding(options={}){","\n  async function scheduleNotificationSetupConfirmation");
  const promptKey='medstock-alert-notification-onboarding-v1',optOutKey='medstock-alert-notification-optout-v1';
  const makeHarness=(permission,opts={})=>{
    const values=new Map();if(opts.dismissed)values.set(promptKey,'dismissed');if(opts.optOut)values.set(optOutKey,'1');
    const localStorage={getItem:key=>values.has(key)?values.get(key):null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};
    const state={settings:{deviceNotificationsEnabled:!!opts.enabled,browserNotifications:!!opts.enabled}};
    const calls={banner:[],prompts:0,saves:0};
    const plugin={checkPermissions:async()=>({display:permission})};
    const fn=new Function('getNativeLocalNotifications','appLockLocked','localStorage','state','save','updateNotificationPermissionBanner','setTimeout','console','NOTIFICATION_PROMPT_KEY','NOTIFICATION_OPTOUT_KEY','NOTIFICATION_BANNER_DISMISSED_KEY',
      source+'; return showNotificationOnboarding;')(
      ()=>plugin,false,localStorage,state,()=>{calls.saves++},value=>calls.banner.push(value),()=>0,{warn(){}},promptKey,optOutKey,'medstock-alert-notification-banner-dismissed-v1'
    );
    return {fn,state,calls,localStorage};
  };
  const denied=makeHarness('denied');
  await denied.fn();
  assert.deepEqual(denied.calls.banner,[true],'A denied Android permission must leave a visible allow-notifications banner');
  assert.equal(denied.calls.prompts,0,'First launch must not show a second notification permission modal');
  denied.localStorage.setItem(promptKey,'dismissed');
  await denied.fn();
  assert.equal(denied.calls.prompts,0,'No duplicate permission modal may appear on later launches');
  assert.deepEqual(denied.calls.banner,[true,true],'The single permission banner remains the only onboarding surface while permission is denied');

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
  const deletionPromptMatch=html.match(/const phrase=prompt\('([^']*PERMANENT ACCOUNT DELETION[^']*)'\);/);
  assert.ok(deletionPromptMatch,'Account deletion must retain its existing permanent-deletion confirmation prompt.');
  const deletionPrompt=new Function("return '"+deletionPromptMatch[1]+"'")();
  assert.equal(deletionPrompt.split('\n')[0],'PERMANENT ACCOUNT DELETION','The confirmation heading must remain unchanged.');
  assert.ok(deletionPrompt.includes('\nThis removes your MedStock Google account and its cloud membership.'),'The account-deletion explanation must start on a real new line.');
  assert.ok(deletionPrompt.includes('\n\nType DELETE ACCOUNT to continue:'),'The required typed confirmation must remain after a blank line.');
  assert.ok(!deletionPrompt.includes('\\n'),'The prompt must not display literal backslash-n text.');
  assert.ok(html.includes("if(phrase!=='DELETE ACCOUNT')"),'Account deletion must continue requiring the exact DELETE ACCOUNT confirmation.');
  assert.ok(html.includes("client.functions.invoke('delete-account'") && html.includes("phrase!=='DELETE ACCOUNT'"),'In-app deletion must call the authenticated server function and require typed confirmation.');
  assert.ok(html.includes('href="./privacy.html"') && html.includes('href="./delete-account.html"'),'In-app settings must link to both privacy and deletion pages.');
  assert.ok(!html.includes('href="./privacy.html" target="_blank"')&&!html.includes('href="./delete-account.html" target="_blank"'),'Internal privacy and deletion pages must open in the app WebView rather than an unsupported blank window.');
  assert.ok(html.includes('vendor/supabase.js')&&!html.includes('cdn.jsdelivr.net/npm/@supabase/supabase-js'),'The main app uses the locally bundled Supabase SDK.');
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
    assert.ok(content.includes('./vendor/supabase.js'),'The external deletion page uses the local Supabase SDK.');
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

  assert.ok((html.match(/data-action="add-equipment"/g)||[]).length===1,'Equipment care must have one Add equipment button, not duplicate reminder actions.');
  assert.ok(html.includes('name="manufacturer"')&&html.includes('name="model"')&&html.includes('name="location"'),'Equipment care form must include manufacturer, model and location alongside serial and care dates.');
  assert.ok(!html.includes('data-action="seed">＋ Load sample data</button><button class="btn btn-primary" data-action="add-stock"'),'Sample-data loading must not clutter the dashboard toolbar.');
  const desktopSidebar = html.match(/\.sidebar\{[^}]*\}/);
  assert.ok(desktopSidebar && /position:fixed/.test(desktopSidebar[0]) && /top:60px/.test(desktopSidebar[0]) && /bottom:0/.test(desktopSidebar[0]) && /overflow-y:auto/.test(desktopSidebar[0]),'Desktop sidebar must stay pinned below the header and remain independently scrollable.');
  assert.ok(html.includes('top:56px!important;left:0!important;right:auto!important;bottom:0!important')&&html.includes('width:min(86vw,320px)!important')&&html.includes('overflow-y:auto!important'),'Mobile navigation must open as a vertical off-canvas drawer below the header.');
  assert.ok(html.includes('id="mobileMenuToggle"')&&html.includes('.sidebar.open{transform:translateX(0)!important')&&html.includes('.sidebar-scrim.open{display:block}'),'Mobile navigation must open from the hamburger and dismiss through the outside scrim.');
  assert.ok(html.includes('id="appSidebar" aria-label="Main navigation"'),'Sidebar must expose a labelled navigation landmark.');
  assert.ok(!/async function brevoApi|function saveBrevoConfig|function saveWhatsAppApiConfig|function loadBrevoStatus|function loadWhatsAppStatus|api\.brevo\.com|graph\.facebook\.com|id="(?:whatsappAccessToken|whatsappPhoneNumberId|brevoApiKey|brevoSenderEmail)"/i.test(html),'Automated provider APIs and credential inputs must be absent from the app.');
  const desktopServer = fs.readFileSync(path.join(root,'server.js'),'utf8');
  assert.ok(!/api\.brevo\.com|graph\.facebook\.com/i.test(desktopServer) && desktopServer.includes('removeLegacyProviderFiles'),'Desktop server must not send provider messages and must clear legacy provider credential files.');


  assert.ok(html.includes('.notification-permission-banner{display:none;position:relative')&&html.includes('data-action="dismiss-notification-banner"')&&html.includes('data-action="request-notifications"'),'The notification permission notice must be in normal page flow, dismissible, and retain its Allow action.');
  const bannerIndex=html.indexOf('id="notificationPermissionBanner"'),layoutIndex=html.indexOf('<div class="layout">');
  assert.ok(bannerIndex>html.indexOf('</header>')&&bannerIndex<layoutIndex,'The permission notice must sit between the top bar and app layout, not overlay page controls.');
  assert.ok(html.includes("if(a==='dismiss-notification-banner')updateNotificationPermissionBanner(false)"),'Dismissing the notice must hide it without changing the notification permission state.');
  assert.ok(!html.includes('Exact-alarm permission is not requested by this app'));
  assert.ok(html.includes('deviceNotificationsEnabled:false'),'Notifications require an explicit user permission action');
  assert.ok(html.includes('isExactNotification:true')&&html.includes('allowWhileIdle:true'),'Android reminders must request exact and Doze-aware scheduling.');
  assert.ok(html.includes('changeExactNotificationSetting')&&html.includes('checkExactNotificationSetting'),'The enable-reminders action must check and request exact-alarm access.');
  assert.ok(html.includes('Unrestricted')&&html.includes('battery saver'),'The app must explain Android battery optimization limits for reminder delivery.');
  assert.ok(html.includes('.topbar{min-height:60px;height:60px'));
  const topbar=html.slice(html.indexOf('<header class="topbar">'),html.indexOf('</header>'));
  const sidebar=html.slice(html.indexOf('<aside class="sidebar" id="appSidebar"'),html.indexOf('</aside>'));
  assert.ok(html.includes('<div class="brand-name">MedStock Alert</div>'),'The complete MedStock Alert product name must remain in the header.');
  assert.ok(html.includes('font-size:clamp(13px,calc(13px * var(--app-font-scale,1)),17px)')&&html.includes('white-space:nowrap;max-width:none;overflow:visible;text-overflow:clip'),'The mobile brand title must scale with the selected font size without truncation or clipping.');
  assert.ok(topbar&&!/data-action="(?:watch-tour-video|start-quick-tour|open-notifications)"/.test(topbar),'Secondary topbar controls must not compete with the app title on narrow phones.');
  for(const action of ['watch-tour-video','start-quick-tour','open-notifications'])assert.ok(sidebar.includes('data-action="'+action+'"'),'The '+action+' shortcut must remain available inside the navigation drawer.');
  assert.ok(html.includes('aria-label="Sign in with Google"')&&html.includes('class="auth-label-full">Continue with Google</span><span class="auth-label-mobile">Sign in</span>'),'Sign-in must remain accessible with a compact mobile label.');
  assert.ok(html.includes('.top-right{flex:0 0 auto;width:auto;min-width:0;gap:4px;flex-wrap:nowrap}')&&html.includes('#authSignInBtn{padding:7px 9px;font-size:calc(10px * var(--app-font-scale,1));white-space:nowrap;flex:none}'),'The narrow-screen header actions must not squeeze the brand title.');


  assert.ok(html.includes('.alert-row{display:flex'));
  assert.ok(html.includes('.notification-card{display:block'));
  assert.ok(html.includes('src="media/medstock-app-tour.mp4"')&&html.includes('poster="media/medstock-app-tour-poster.png"'));
  assert.ok(html.includes('com.medstock.alert://login-callback'));
  assert.ok(html.includes('signInWithPassword(')&&!html.includes('signInWithOtp('),'Keep existing email/password sign-in while leaving OTP sign-in unavailable.');
}

function testFontSizePreference() {
  const defaultStateSnippet=html.slice(html.indexOf('const defaultState='),html.indexOf('\n  let state=load()',html.indexOf('const defaultState=')));
  assert.ok(defaultStateSnippet.includes("fontSize:'medium'"),'Medium must remain the default font size for new installations.');
  assert.ok(html.includes("const scales={small:.9,medium:1,large:1.12,'extra-large':1.25}"),'All four named font-size options must map to stable scale values.');

  const applySource=extractFunction('function applyFontSize(){',' function applyTheme(){');
  const scaleValues={small:'0.9',medium:'1',large:'1.12','extra-large':'1.25'};
  for(const [size,expected] of Object.entries(scaleValues)){
    const writes=[];
    const state={settings:{fontSize:size}};
    const document={documentElement:{style:{setProperty(name,value){writes.push([name,value])}}}};
    const apply=new Function('state','document',applySource+';return applyFontSize;')(state,document);
    apply();
    assert.deepEqual(writes,[['--app-font-scale',expected]],size+' must apply its exact scale to the app CSS.');
  }

  const saveSource=extractFunction('function saveSettings(e){','\n  async function download');
  class FakeFormData { constructor(form){this.values=form.values} get(name){return this.values[name]??''} }
  for(const size of ['small','medium','large','extra-large','invalid-size']){
    const state={settings:{orgName:'My Organisation',userName:'Operator',lowStockDefault:10,fontSize:'medium',theme:'light'},products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[]};
    let saved=null,applied=0,themed=0,rendered=0,notices=[];
    const save=()=>{saved=JSON.parse(JSON.stringify(state));return true};
    const saveSettings=new Function('FormData','state','save','applyFontSize','applyTheme','render','toast',saveSource+';return saveSettings;')(
      FakeFormData,state,save,()=>{applied++},()=>{themed++},()=>{rendered++},message=>notices.push(message)
    );
    saveSettings({preventDefault(){},target:{values:{orgName:'My Organisation',userName:'Operator',lowStockDefault:'10',fontSize:size,theme:'light'}}});
    const expected=size==='invalid-size'?'medium':size;
    assert.equal(state.settings.fontSize,expected,size+' must be validated and saved.');
    assert.equal(saved.settings.fontSize,expected,size+' must be persisted by the existing Settings save operation.');
    const loadSource=extractFunction('function load(){','\n  function save(){');
    const reloaded=new Function('KEY','localStorage','preserveDamagedData','defaultState',loadSource+';return load;')(
      'medstock-test',{getItem:()=>JSON.stringify(saved)},()=>{},()=>({settings:{fontSize:'medium'},products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[]})
    )();
    assert.equal(reloaded.settings.fontSize,expected,size+' must survive a fresh application load from saved local settings.');
    assert.equal(applied,1,'Saving Settings must immediately reapply the font-size preference.');
    assert.equal(themed,1,'Saving Settings must continue applying the selected theme.');
    assert.equal(rendered,1,'Saving Settings must rerender the interface with the new font size.');
    assert.ok(notices.includes('Settings saved.'),'The existing Settings save confirmation must remain.');
  }

  const unscaled=/font-size:\s*[0-9]+(?:\.[0-9]+)?px(?=\s*(?:[;}]|\\?["']|!important))/g;
  assert.equal([...html.matchAll(unscaled)].length,0,'No fixed-pixel font-size declarations may bypass the selected app scale.');
  const scaled=(html.match(/font-size:calc\([0-9]+(?:\.[0-9]+)?px \* var\(--app-font-scale,1\)\)/g)||[]).length;
  assert.ok(scaled>=100,'The scale must cover the app styles and generated inline text, not just the body element.');
  assert.ok(html.includes('Scales headings, labels, help text, buttons and form fields across the app.'),'Settings must explain that the font preference applies across the interface.');
  assert.ok(html.includes("state.settings.fontSize=['small','medium','large','extra-large'].includes(String(f.get('fontSize')))?String(f.get('fontSize')):'medium'"),'Invalid font-size values must safely fall back to Medium.');
  assert.ok(html.includes("localStorage.setItem(KEY,JSON.stringify(state))")&&html.includes('function save(){'),'The current Settings state must continue using the app persistence mechanism.');
}

function testMenuNavigationAfterSignInEveryRole() {
  assert.ok(html.includes("const $$=(sel,root=document)=>Array.from(root.querySelectorAll(sel))"),'Menu selection must return all matching items.');
  const htmlWithoutMultiSelect=html.replaceAll("$('.nav-btn').forEach",'');assert.equal(htmlWithoutMultiSelect.includes("$('.nav-btn').forEach"),false,'No menu loop may call forEach on querySelector.');
  assert.ok(html.includes('id="mobileMenuToggle"')&&html.includes('aria-controls="appSidebar"')&&html.includes('aria-expanded="false"'),'Phones must have an accessible hamburger menu toggle linked to the navigation drawer.');
  assert.ok(html.includes('id="sidebarScrim"')&&html.includes('id="sidebarCloseButton"'),'The mobile drawer must close using its outside scrim and an explicit close control.');
  assert.ok(html.includes('.sidebar.open{transform:translateX(0)!important;visibility:visible!important;opacity:1!important}')&&html.includes('.sidebar-scrim.open{display:block}'),'The mobile navigation must slide in over a dismissible scrim, not use a horizontal scrolling strip.');
  assert.ok(html.includes("window.MedStockApp?.addListener?.('backButton'"),'Android hardware Back must be connected.');
  const navStart=html.indexOf('const MENU_PAGES=new Set('),navEnd=html.indexOf('function pageHead',navStart);
  assert.ok(navStart>=0&&navEnd>navStart,'Navigation and Back functions must exist in the app.');
  const navSource=html.slice(navStart,navEnd);
  const menuPages=['dashboard','inventory','movements','discarded','alerts','notifications','equipment','reports','settings'];
  const roles=['staff','pharmacist','inventory_manager','admin','owner'];
  for(const role of roles){
    const makeNode=()=>{const classes=new Set(),attrs={},node={attrs,focused:false,classList:{toggle(name,force){if(force)classes.add(name);else classes.delete(name);if(name==='active')node.active=Boolean(force)},contains(name){return classes.has(name)}},setAttribute(name,value){attrs[name]=String(value)},removeAttribute(name){delete attrs[name]},getAttribute(name){return attrs[name]??null},focus(){node.focused=true},querySelector(selector){return selector==='.nav-btn.active'?buttons.find(button=>button.active)||null:null}};return node};
    const buttons=menuPages.map(page=>{const button=makeNode();button.dataset={page};button.active=page==='dashboard';button.classList.toggle('active',button.active);return button});
    const sidebar=makeNode(),scrim=makeNode(),toggle=makeNode(),modalBackdrop=makeNode(),body=makeNode();
    const nodes={'#appSidebar':sidebar,'#sidebarScrim':scrim,'#mobileMenuToggle':toggle,'#modalBackdrop':modalBackdrop};
    let renders=0,closed=0,delegated=null,keyHandler=null,mobile=true,modalOpen=false;
    const $$=selector=>{assert.equal(selector,'.nav-btn');return buttons};
    const $=selector=>selector==='#modalBackdrop'?{classList:{contains:()=>modalOpen}}:(nodes[selector]||null);
    const document={body,addEventListener(type,handler){if(type==='click')delegated=handler;if(type==='keydown')keyHandler=handler}};
    const window={matchMedia:query=>({matches:query==='(max-width:720px)'&&mobile})};
    const factory=new Function('initialPage','dataRecoveryRequired','$$','$','render','closeModal','document','window','let page=initialPage,pageHistory=[];'+navSource+';return {nav,goBack,handleApplicationBack,setMobileSidebarOpen,get page(){return page},get sidebarOpen(){return mobileSidebarOpen}};');
    const app=factory('dashboard',false,$$,$,()=>renders++,()=>{closed++;modalOpen=false},document,window);
    app.setMobileSidebarOpen(false,false);
    const dispatch=(selector,target)=>delegated({target:{closest:value=>value===selector?target:null},preventDefault(){}});
    assert.equal(buttons.length,menuPages.length,role+' must see every page available in the existing read-only/edit permission model.');
    for(const target of menuPages){const button=buttons.find(item=>item.dataset.page===target);dispatch('.nav-btn[data-page]',button);assert.equal(app.page,target,role+' must open '+target+'.');assert.equal(buttons.filter(item=>item.active).length,1,role+' must have exactly one active menu item.');assert.equal(button.getAttribute('aria-current'),'page',role+' active page must be announced accessibly.');}
    assert.ok(renders>=menuPages.length,role+' menu clicks must render the selected page.');
    app.nav('dashboard',{replace:true});
    dispatch('#mobileMenuToggle',toggle);
    assert.equal(app.sidebarOpen,true,role+' must open the sidebar from the hamburger button.');
    assert.equal(sidebar.classList.contains('open'),true);
    assert.equal(scrim.classList.contains('open'),true,'Outside scrim must appear while the drawer is open.');
    assert.equal(toggle.getAttribute('aria-expanded'),'true');
    assert.equal(sidebar.getAttribute('aria-hidden'),'false');
    assert.equal(body.classList.contains('mobile-nav-open'),true,'Background page scrolling must be locked while the drawer is open.');
    dispatch('#sidebarScrim',scrim);
    assert.equal(app.sidebarOpen,false,'An outside tap must close the drawer.');
    assert.equal(scrim.classList.contains('open'),false);
    assert.equal(toggle.getAttribute('aria-expanded'),'false');
    dispatch('#mobileMenuToggle',toggle);
    dispatch('#sidebarCloseButton',makeNode());
    assert.equal(app.sidebarOpen,false,'The drawer close control must close the sidebar.');
    dispatch('#mobileMenuToggle',toggle);
    const chosen=buttons.find(item=>item.dataset.page==='inventory');
    dispatch('.nav-btn[data-page]',chosen);
    assert.equal(app.page,'inventory');
    assert.equal(app.sidebarOpen,false,'Selecting a page must close the drawer.');
    assert.equal(toggle.getAttribute('aria-expanded'),'false');
    assert.equal(buttons.filter(item=>item.active).length,1);
    dispatch('#mobileMenuToggle',toggle);
    let prevented=false;keyHandler({key:'Escape',defaultPrevented:false,preventDefault(){prevented=true;this.defaultPrevented=true}});
    assert.equal(prevented,true,'Escape must be consumed while the drawer is open.');
    assert.equal(app.sidebarOpen,false,'Escape must close the drawer.');
    dispatch('#mobileMenuToggle',toggle);
    const beforeBackPage=app.page;
    assert.equal(app.handleApplicationBack(),'sidebar','Android Back must close the drawer before changing pages or exiting.');
    assert.equal(app.sidebarOpen,false);
    assert.equal(app.page,beforeBackPage);
    app.nav('dashboard',{replace:true});app.nav('inventory');app.nav('alerts');assert.equal(app.goBack(),true);assert.equal(app.page,'inventory');assert.equal(app.goBack(),true);assert.equal(app.page,'dashboard');assert.equal(app.goBack(),false);
    modalOpen=true;assert.equal(app.handleApplicationBack(),'modal','Back must close a modal before changing page.');assert.equal(closed,1);
    modalOpen=false;app.nav('inventory');assert.equal(app.handleApplicationBack(),'page');assert.equal(app.page,'dashboard');assert.equal(app.handleApplicationBack(),'exit');
    mobile=false;app.setMobileSidebarOpen(true,false);
    assert.equal(app.sidebarOpen,false,'Desktop sidebar remains permanently available and does not enter mobile drawer mode.');
    assert.equal(sidebar.getAttribute('aria-hidden'),'false');
    assert.ok(html.includes("cloudOrgRole==='staff'"),'Staff remains read-only while retaining the same permitted read pages.');
  }
  const accessMatch=html.match(/const canManageInventory=([^;]+);/);assert.ok(accessMatch,'Inventory role guard must exist.');
  const canManage=new Function('authSession','cloudOrgId','cloudOrgRole','return '+accessMatch[1]+';');
  for(const role of ['owner','admin','pharmacist','inventory_manager'])assert.equal(canManage({user:{id:'test'}},'org',role),true,role+' can edit inventory.');
  assert.equal(canManage({user:{id:'test'}},'org','staff'),false,'Staff stays read-only.');
  assert.equal(canManage(null,null,null),true,'Local mode retains normal menu access.');
}
(async()=>{

async function testGoogleSignInCopy() {
  assert.ok(html.includes('Continue with Google, then complete the authenticator verification step when prompted.'), 'Sign-in screen must explain Google sign-in and authenticator verification');
  assert.ok(!html.includes('Use Google or your verified email address.'), 'Outdated sign-in explanation must be removed');
  assert.ok(html.includes('data-action="auth-google"'), 'Existing Google sign-in action must remain');
  assert.ok(html.includes('id="authForm"') && html.includes('name="email"') && html.includes('name="password"'), 'Existing email form must remain unchanged; do not add or remove sign-in methods');
  assert.ok(html.includes('To begin, sign in with Google and complete the authenticator verification step when prompted.'), 'Tour must describe Google sign-in and authenticator verification');
  assert.ok(html.includes('async function submitEmailAuth(e)') && html.includes('signInWithPassword'), 'Existing email authentication implementation must remain unchanged');
}
  const tests=[
    ['Google sign-in wording and unchanged sign-in methods',testGoogleSignInCopy],
    ['Step 1: missed/expired alerts, first-launch notifications, batch reminders, expired-stock blocking and Indian CSV dates',testPhaseOneSafetyRequirements],
    ['Indian date and month/year parsing',testDates],
    ['Urgent, expired and missed reminder alerts',testCatchUpAlerts],
    ['500-batch Android reminder grouping',testNativeReminderGrouping],
    ['200-batch reminder coverage and Doze delivery',test200BatchNotificationCoverage],
    ['Add-stock validation, duplicate-batch and barcode guards',testAddStockGuards],
    ['Countable/fractional unit rules and one-million batch limit',testBatchQuantityRules],
    ['Offline CSV parsing and strict stock-number validation',testCsvParser],
    ['CSV formula-injection protection preserves real numeric values',testCsvFormulaProtection],
    ['Settings Excel import skips malformed rows individually and reports row numbers',testExcelBadRowsAreSkippedIndividually],
    ['Live-stock import protects balances from blank or malformed quantities',testImportRejectsMissingOrInvalidQuantities],
    ['One-time expired reminder survives scheduler refresh',testNativeOneShotReminderSurvivesRefresh],
    ['Offline XLSX workbook generation',testOfflineXlsxWriter],
    ['Backup validation and operational safety guards',testBackupAndOperationalGuards],
    ['Expired-stock dispatch block and history-preserving archive',testExpiredDispatchAndBatchArchive],
    ['Android Google PKCE callback exchange',testNativeGoogleAuthCallback],
    ['Android localhost OAuth callback guard',testAndroidLocalhostOAuthGuard],
    ['Android notification channel visibility',testNotificationChannelConfig],
    ['First-launch Android notification permission onboarding',testNotificationOnboarding],
    ['Play Store account deletion and privacy policy',testPlayStoreAccountDeletionAndPrivacy],
    ['Android manifest, OAuth deep-link and phone backup resources',testAndroidBuildResources],
    ['Settings, alerts and mobile layout',testSettingsAndMobileLayout],
    ['App font-size scaling, settings persistence and interface coverage',testFontSizePreference],
    ['Menu navigation, Android Back and all organisation roles',testMenuNavigationAfterSignInEveryRole],
    ['Medicine safety and security guards',testSafetyGuards]
  ];
  for(const [name,test] of tests){await test();process.stdout.write('PASS  '+name+'\\n')}
  process.stdout.write('All MedStock regression tests passed.\\n');
})().catch(error=>{process.stderr.write('FAIL  '+(error.stack||error.message||error)+'\\n');process.exitCode=1});
