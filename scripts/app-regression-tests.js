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
  const makeSubmit=(state,toastMessages,saved,canEdit=true)=>{
    let counter=0;
    return new Function('FormData','state','excelDate','isSaneInventoryDate','toast','uid','save','closeModal','nav','currentOperator','authSession','canEditOrganisationInventory','isReusableEquipmentCategory','isQuantityOnlyHealthcareSupplyCategory',
      source+'; return submitAddStock;')(
      FakeFormData,state,(value,role)=>role==='expiry'?'2027-03-31':'',()=>true,
      message=>toastMessages.push(message),()=>('test-'+(++counter)),()=>{saved.count++;return true},()=>{},()=>{},()=> 'Test operator',null,()=>canEdit,category=>['medical equipment','medical instrument'].includes(String(category||'').trim().toLowerCase()),category=>String(category||'').trim().toLowerCase()==='non-expiring healthcare supplies'
    );
  };
  const lockedState={settings:{customCategories:[]},products:[],batches:[],movements:[]},lockedMessages=[],lockedSaved={count:0},lockedSubmit=makeSubmit(lockedState,lockedMessages,lockedSaved,false);
  lockedSubmit({preventDefault(){},target:{fields:{name:'Paracetamol',manufacturer:'Acme Labs',form:'500 mg tablet',batchNumber:'LOT-LOCKED',expiryDate:'2027-12-31',quantity:'10',barcode:'',category:'',customReminderDays:'',reminder_1d:true,reminder_7d:true,reminder_30d:true,reminder_45d:true,reminder_90d:true},querySelector(){return {focus(){}}}}});
  assert.equal(lockedState.products.length,0,'Stock addition must be blocked until the organisation account is authorised.');
  assert.equal(lockedState.batches.length,0,'A blocked unauthorised submit must not create a batch.');
  assert.equal(lockedSaved.count,0,'A blocked unauthorised submit must not save local stock.');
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
  const equipmentState={settings:{customCategories:[]},products:[],batches:[],movements:[]},equipmentMessages=[],equipmentSaved={count:0},equipmentSubmit=makeSubmit(equipmentState,equipmentMessages,equipmentSaved);
  equipmentSubmit({preventDefault(){},target:{fields:{...fields,name:'Digital BP monitor',form:'Automatic BP monitor',category:'Medical equipment',batchNumber:'',serialNumber:'BP-SN-001',expiryDate:'',expiryMonthYear:'',quantity:'1',warrantyExpiry:'2028-12-31',calibrationDue:'2027-02-01',maintenanceDue:'2027-03-01'},querySelector(){return {focus(){}}}}});
  assert.equal(equipmentState.products.length,1,'Reusable equipment can be added without a product expiry date.');
  assert.equal(equipmentState.batches.length,1);
  assert.equal(equipmentState.batches[0].batchNumber,'BP-SN-001','A serial number should serve as the unique asset identifier when there is no batch number.');
  assert.equal(equipmentState.batches[0].serialNumber,'BP-SN-001');
  assert.equal(equipmentState.batches[0].expiryDate,'','Non-expiring equipment must not receive a fabricated expiry date.');
  assert.equal(equipmentState.batches[0].warrantyExpiry,'2028-12-31');
  assert.equal(equipmentState.batches[0].calibrationDue,'2027-02-01');
  assert.equal(equipmentState.batches[0].maintenanceDue,'2027-03-01');
  assert.equal(equipmentSaved.count,1);
  const equipmentQtyState={settings:{customCategories:[]},products:[],batches:[],movements:[]},equipmentQtyMessages=[],equipmentQtySubmit=makeSubmit(equipmentQtyState,equipmentQtyMessages,{count:0});
  equipmentQtySubmit({preventDefault(){},target:{fields:{...fields,name:'Pulse oximeter',category:'Medical equipment',batchNumber:'',serialNumber:'POX-001',expiryDate:'',expiryMonthYear:'',quantity:'2'},querySelector(){return {focus(){}}}}});
  assert.equal(equipmentQtyState.batches.length,0,'Reusable equipment must be tracked one serial-numbered asset per record.');
  assert.ok(equipmentQtyMessages.some(message=>message.includes('quantity to 1')));
  const vaccineState={settings:{customCategories:[]},products:[],batches:[],movements:[]},vaccineMessages=[],vaccineSubmit=makeSubmit(vaccineState,vaccineMessages,{count:0});
  vaccineSubmit({preventDefault(){},target:{fields:{...fields,name:'Vaccine sample',category:'Vaccine & cold-chain',batchNumber:'VAX-01',expiryDate:'',expiryMonthYear:''},querySelector(){return {focus(){}}}}});
  assert.equal(vaccineState.batches.length,0,'Vaccine stock must still require its labelled expiry date.');
  assert.ok(vaccineMessages.some(message=>message.includes('labelled expiry')));
  const supplyState={settings:{customCategories:[]},products:[],batches:[],movements:[]},supplyMessages=[],supplySaved={count:0},supplySubmit=makeSubmit(supplyState,supplyMessages,supplySaved);
  supplySubmit({preventDefault(){},target:{fields:{...fields,name:'Non-sterile gauze rolls',form:'10 cm x 10 cm',category:'Non-expiring healthcare supplies',batchNumber:'',serialNumber:'',expiryDate:'',expiryMonthYear:'',quantity:'150',unit:'pieces'},querySelector(){return {focus(){}}}}});
  assert.equal(supplyState.products.length,1,'A non-expiring healthcare supply can be added without a labelled batch or expiry.');
  assert.equal(supplyState.batches.length,1);
  assert.match(supplyState.batches[0].batchNumber,/^QTY-/,'A quantity-only supply without a batch number receives an internal stock receipt ID.');
  assert.equal(supplyState.batches[0].expiryDate,'','No expiry date is invented for quantity-only stock.');
  assert.equal(supplyState.batches[0].currentQty,150);
  assert.equal(supplySaved.count,1);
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
  const makeRun=(csv,canEdit=true,initialState=null)=>{
    const product={id:'p1',name:'Paracetamol',manufacturer:'Acme Labs',form:'500 mg tablet',barcode:''},batch={id:'b1',productId:'p1',batchNumber:'LOT-1',expiryDate:'2027-12-31',mfgDate:'',currentQty:10,openingQty:10,status:'active'};
    const state=initialState||{settings:{userName:'Tester'},products:[product],batches:[batch],movements:[]},calls={movement:0,saved:0,messages:[]};
    class Reader{readAsText(){this.result=csv;this.onload()}}
    const movement=(target,type,quantity)=>{calls.movement++;target.currentQty+=type==='adjustment-in'?quantity:-quantity;return true};
    const run=new Function('FileReader','state','cloudApplying','window','confirm','parseCsvRows','parseImportNumber','excelDate','isSaneInventoryDate','uid','movement','save','render','toast','console','todayISO','daysBetween','dateObj','canEditOrganisationInventory','isReusableEquipmentCategory','isQuantityOnlyHealthcareSupplyCategory',importSource+'; return importLiveStock;')(
      Reader,state,false,{XLSX:null},()=>true,parseCsvRows,parseImportNumber,excelDate,()=>true,()=> 'test-id',movement,()=>{calls.saved++;return true},()=>{},message=>calls.messages.push(message),{error(){}},indiaTodayISO,daysBetween,dateObj,()=>canEdit,category=>['medical equipment','medical instrument'].includes(String(category||'').trim().toLowerCase()),category=>String(category||'').trim().toLowerCase()==='non-expiring healthcare supplies'
    );
    const fileInput={files:[{name:'inventory.csv'}],value:'inventory.csv'};
    run({target:fileInput});return {state,calls,fileInput};
  };
  const header='Product ID,Product Name,Manufacturer,Form / Model,Batch Number,Expiry Date,Current Quantity\r\n';
  const denied=makeRun(header+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,5',false);
  assert.equal(denied.state.batches[0].currentQty,10,'An unauthorised user must not change stock through import.');
  assert.equal(denied.calls.movement,0,'A blocked import must not create stock movements.');
  assert.equal(denied.calls.saved,0,'A blocked import must not save stock data.');
  assert.equal(denied.fileInput.value,'','A blocked import must clear the selected file input.');
  const blank=makeRun(header+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,');
  assert.equal(blank.state.batches[0].currentQty,10);assert.equal(blank.calls.movement,0);
  const malformed=makeRun(header+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,ten');
  assert.equal(malformed.state.batches[0].currentQty,10);assert.equal(malformed.calls.movement,0);
  const zero=makeRun(header+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,0');
  assert.equal(zero.state.batches[0].currentQty,0,'Import failed: '+JSON.stringify(zero.calls.messages));assert.equal(zero.calls.movement,1);
  const equipmentHeader='Product Name,Manufacturer,Form / Model,Batch Number,Serial Number,Category,Expiry Date,Current Quantity\r\n';
  const importedEquipment=makeRun(equipmentHeader+'Digital BP monitor,Vital Instruments,Automatic BP monitor,,BP-SN-002,Medical equipment,,1');
  assert.equal(importedEquipment.state.products.length,2,'Equipment import should create an equipment product.');
  assert.equal(importedEquipment.state.batches.length,2,'Equipment import should create its asset record.');
  assert.equal(importedEquipment.state.batches[1].serialNumber,'BP-SN-002');
  assert.equal(importedEquipment.state.batches[1].batchNumber,'BP-SN-002');
  assert.equal(importedEquipment.state.batches[1].expiryDate,'','Equipment without a product expiry must import without a fabricated date.');
  const existingEquipmentState={settings:{userName:'Tester'},products:[{id:'eq-existing',name:'Digital BP monitor',manufacturer:'Vital Instruments',form:'Automatic BP monitor',category:'Medical equipment',barcode:''}],batches:[{id:'eq-existing-batch',productId:'eq-existing',batchNumber:'BP-SN-009',serialNumber:'BP-SN-009',expiryDate:'',mfgDate:'',currentQty:1,openingQty:1,status:'active'}],movements:[]};
  const zeroEquipment=makeRun(equipmentHeader+'Digital BP monitor,Vital Instruments,Automatic BP monitor,,BP-SN-009,Medical equipment,,0',true,existingEquipmentState);
  assert.equal(zeroEquipment.state.batches[0].currentQty,0,'Import must support an existing equipment asset becoming unavailable/retired.');
  const quantityOnlyHeader='Product Name,Manufacturer,Form / Model,Batch Number,Category,Expiry Date,Current Quantity\r\n';
  const importedSupply=makeRun(quantityOnlyHeader+'Non-sterile gauze rolls,Health Supplies,10 cm x 10 cm,,Non-expiring healthcare supplies,,150');
  assert.equal(importedSupply.state.products.length,2,'Quantity-only healthcare supplies should import as products.');
  assert.equal(importedSupply.state.batches.length,2,'Quantity-only healthcare supplies should import with a stock record.');
  assert.match(importedSupply.state.batches[1].batchNumber,/^QTY-/);
  assert.equal(importedSupply.state.batches[1].expiryDate,'');
  assert.equal(importedSupply.state.batches[1].currentQty,150);
}



async function testExpiredDispatchAndBatchArchive() {
  const quarantineSource=extractFunction("function isExpiryQuarantineWarehouse(value){","\n  function movement");
  const isExpiryQuarantineWarehouse=new Function(quarantineSource+'; return isExpiryQuarantineWarehouse;')();
  const dispatchSource=extractFunction("function submitStockAction(e){","\n  function deleteBatch(id)");
  class FakeFormData { constructor(form){this.values=form.values} get(key){return this.values[key]??''} }
  const restrictedBatch={id:'role-locked',productId:'p1',batchNumber:'ROLE-LOT',currentQty:10,unit:'strips',expiryDate:'2027-12-31',status:'active'};
  const restrictedState={batches:[restrictedBatch],movements:[],discarded:[]},restrictedMessages=[],restrictedCounts={movement:0,saved:0};
  const restrictedDispatch=new Function('FormData','state','remainingDays','toast','movement','save','closeModal','render','productOf','confirm','uid','currentOperator','authSession','isExpiryQuarantineWarehouse','canEditOrganisationInventory',dispatchSource+'; return submitStockAction;')(
    FakeFormData,restrictedState,()=>10,message=>restrictedMessages.push(message),()=>{restrictedCounts.movement++},()=>{restrictedCounts.saved++;return true},()=>{},()=>{},()=>({name:'Paracetamol'}),()=>true,()=> 'new-id',()=> 'Tester',null,isExpiryQuarantineWarehouse,()=>false
  );
  restrictedDispatch({preventDefault(){},target:{dataset:{id:restrictedBatch.id},values:{type:'dispatched',quantity:'2',reason:'',reasonOther:'',warehouse:'',reference:''}}});
  assert.equal(restrictedBatch.currentQty,10,'A read-only staff member must not dispatch stock.');
  assert.equal(restrictedCounts.movement,0,'Blocked staff dispatch must not record a movement.');
  assert.equal(restrictedCounts.saved,0,'Blocked staff dispatch must not save inventory.');
  for(const blockedType of ['received','returned','dispatched','issued']){
    const batch={id:'expired-'+blockedType,productId:'p1',batchNumber:'EXP-LOT',currentQty:10,unit:'strips',expiryDate:'2026-01-01',status:'active'};
    const state={batches:[batch],movements:[],discarded:[]},messages=[],counts={movement:0,saved:0};
    const dispatch=new Function('FormData','state','remainingDays','toast','movement','save','closeModal','render','productOf','confirm','uid','currentOperator','authSession','isExpiryQuarantineWarehouse','canEditOrganisationInventory',
      dispatchSource+'; return submitStockAction;')(
        FakeFormData,state,()=>-1,message=>messages.push(message),()=>{counts.movement++},()=>{counts.saved++;return true},
        ()=>{},()=>{},()=>({name:'Paracetamol'}),()=>true,()=> 'new-id',()=> 'Tester',null,isExpiryQuarantineWarehouse,()=>true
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
  const archive=new Function('state','productOf','toast','confirm','save','closeModal','render','canEditOrganisationInventory',
    archiveSource+'; return deleteBatch;')(
      archiveState,()=>({name:'Paracetamol'}),message=>archiveMessages.push(message),()=>true,()=>true,()=>{},()=>{},()=>true
    );
  archive('archive-1');
  assert.equal(archiveState.batches.length,1,'Archiving must preserve the batch record for stock history');
  assert.equal(archiveState.batches[0].status,'inactive','Archived batches must be excluded from live inventory');
  assert.ok(archiveMessages.some(message=>message.includes('historical links have been preserved')));
  const lockedArchiveState={batches:[{id:'locked-archive',productId:'p1',batchNumber:'LOCKED-LOT',currentQty:0,status:'active'}]},lockedArchiveMessages=[],lockedArchiveSaves={count:0};
  const lockedArchive=new Function('state','productOf','toast','confirm','save','closeModal','render','canEditOrganisationInventory',archiveSource+'; return deleteBatch;')(
    lockedArchiveState,()=>({name:'Paracetamol'}),message=>lockedArchiveMessages.push(message),()=>true,()=>{lockedArchiveSaves.count++;return true},()=>{},()=>{},()=>false
  );
  lockedArchive('locked-archive');
  assert.equal(lockedArchiveState.batches[0].status,'active','Read-only staff must not archive a batch.');
  assert.equal(lockedArchiveSaves.count,0,'A blocked archive must not save changes.');
}

async function testSafetyGuards() {
  assert.ok(html.includes('EXPIRED STOCK / EXPIRES TODAY:')&&html.includes('this stock movement is blocked'));
  assert.ok(html.includes('FEFO warning:'));
  assert.ok(html.includes("b.status='inactive'"));
  assert.ok(html.includes('This batch still has '));
  assert.ok(html.includes("const badKeys=new Set(['__proto__','prototype','constructor'])"));
  assert.ok(html.includes('Cloud conflict detected. Automatic upload stopped'));
  assert.ok(html.includes('Demo data is disabled once real inventory exists'));
  assert.ok(html.includes('signInWithOAuth')&&html.includes('signInWithPassword(')&&html.includes('signUp('),'The app must support Google and email/password sign-in and email registration.');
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
  const quantitySource=extractFunction("function validateStoredQuantities(data,source='Backup'){","\n  function validateBackupPayload(root){");
  const validatorSource=quantitySource+'\n'+extractFunction("function validateBackupPayload(root){","\n  function restoreBackup(e)");
  const validate=new Function('isSaneInventoryDate','isReusableEquipmentCategory','isQuantityOnlyHealthcareSupplyCategory',validatorSource+'; return validateBackupPayload;')(sane,category=>['medical equipment','medical instrument'].includes(String(category||'').trim().toLowerCase()),category=>String(category||'').trim().toLowerCase()==='non-expiring healthcare supplies');
  const good={products:[{id:'p1',name:'Paracetamol'}],batches:[{id:'b1',productId:'p1',batchNumber:'LOT-1',expiryDate:'2027-12-31',mfgDate:'',openingQty:0,currentQty:0}]};
  assert.equal(validate(good).batches.length,1);
  const equipmentBackup={products:[{id:'eq1',name:'Digital BP monitor',category:'Medical equipment'}],batches:[{id:'eq-b1',productId:'eq1',batchNumber:'BP-SN-001',serialNumber:'BP-SN-001',expiryDate:'',mfgDate:'',currentQty:1,openingQty:1,warrantyExpiry:'2028-12-31',calibrationDue:'2027-02-01',maintenanceDue:'2027-03-01'}]};
  assert.equal(validate(equipmentBackup).batches[0].serialNumber,'BP-SN-001','Backups must restore non-expiring serialised equipment and its care dates.');
  const quantityOnlyBackup={products:[{id:'sup1',name:'Non-sterile gauze rolls',category:'Non-expiring healthcare supplies'}],batches:[{id:'sup-b1',productId:'sup1',batchNumber:'QTY-RECEIPT-1',expiryDate:'',currentQty:150,openingQty:150}]};
  assert.equal(validate(quantityOnlyBackup).batches[0].currentQty,150,'Backups must restore quantity-only healthcare supplies without adding an expiry date.');
  assert.throws(()=>validate({products:[{id:'eq2',name:'Pulse oximeter',category:'Medical equipment'}],batches:[{id:'eq-b2',productId:'eq2',batchNumber:'POX-01',expiryDate:'',currentQty:1}]}),/serial number and quantity of zero or one/,'Non-expiring equipment without a serial number must be rejected.');
  const retiredEquipmentBackup={products:[{id:'eq3',name:'Retired BP monitor',category:'Medical equipment'}],batches:[{id:'eq-b3',productId:'eq3',batchNumber:'BP-SN-003',serialNumber:'BP-SN-003',expiryDate:'',currentQty:0,openingQty:1,status:'inactive'}]};
  assert.equal(validate(retiredEquipmentBackup).batches[0].currentQty,0,'A retired or unavailable serialised asset with zero quantity must remain restorable.');
  assert.throws(()=>validate({products:[{id:'med1',name:'Paracetamol',category:'Medicine'}],batches:[{id:'med-b1',productId:'med1',batchNumber:'MED-01',expiryDate:'',currentQty:10}]}),/only valid for reusable equipment/,'Medicines must never bypass mandatory expiry validation.');
  const unsafeNested=JSON.parse('{"products":[{"id":"p1","name":"Paracetamol","extra":{"__proto__":{"admin":true}}}],"batches":[]}');
  assert.throws(()=>validate(unsafeNested),/Unsafe backup property/);
  assert.throws(()=>validate(JSON.parse('{"products":[],"batches":[],"__proto__":{"admin":true}}')),/Unsupported backup section/);
  assert.throws(()=>validate({products:[{id:'p1',name:'  '}],batches:[]}),/valid item name/);
  assert.throws(()=>validate({products:[{id:'p1',name:'<custom-widget onload=alert(1)>'}],batches:[]}),/HTML or executable content/);
  assert.throws(()=>validate({products:[{id:'p1',name:'<math href=javascript:alert(1)>'}],batches:[]}),/HTML or executable content/);
  assert.throws(()=>validate({products:[{id:'p1',name:'Paracetamol',notes:'data:text/html;base64,PHNjcmlwdD4='}],batches:[]}),/HTML or executable content/);
  assert.ok(html.includes('EXPIRED STOCK / EXPIRES TODAY:')&&html.includes('this stock movement is blocked'));
  assert.ok(html.includes('const barcodeOwner=barcode&&state.products.find'));
  assert.ok(html.includes("if(!name||!manufacturer||!form||(!reusableEquipment&&!quantityOnlySupply&&!batchNo)||(reusableEquipment&&!serialNumber))"),"Reusable equipment is validated by serial number, quantity-only supplies may omit batch/expiry, and expirable stock needs a batch.");
  assert.ok(html.includes("b.status='inactive'"));
  assert.ok(html.includes('This batch still has '));
  assert.ok(html.includes("const badKeys=new Set(['__proto__','prototype','constructor'])"));
  assert.ok(html.includes('Cloud conflict detected. Automatic upload stopped'));
  assert.ok(html.includes('Demo data is disabled once real inventory exists'));
  assert.ok(html.includes('expiryMonthYear'));
  assert.ok(html.includes('function lockApplication'));
  assert.ok(html.includes('function scanBarcodeForAddStock'));
  assert.ok(html.includes("isQuantityOnlyHealthcareSupplyCategory(category)"));
  assert.ok(html.includes("'Non-expiring healthcare supplies'"));
  assert.ok(html.includes('if(!availability?.isAvailable)'),'Barcode availability must read the ML Kit isAvailable property.');
  assert.ok(html.includes("const barcode=String(raw.barcode||raw.Barcode||raw['Barcode / GTIN']||'').trim()"),'Excel product import must define the barcode field.');
  assert.ok(html.includes("if(barcode)product.barcode=barcode"),'Live-stock import must update the existing product barcode.');
  assert.ok(html.includes("if(barcode&&state.products.some(p=>String(p.barcode||'').trim()===barcode&&p.id!==product?.id))"),'Live-stock import must reject duplicate product barcodes.');
  assert.ok(html.includes("form,barcode,createdAt:new Date().toISOString()"),'New stock-imported products must retain their barcode.');
  assert.ok(html.includes('Equipment name, manufacturer, form/model and serial number are required.')&&html.includes('Product name, manufacturer, strength/form and batch/lot number are required.'),'Validation messages must distinguish reusable equipment from expirable stock.');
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

async function testAppPinSetupAndChangeGuards() {
  const firstSource=extractFunction("async function submitFirstAppPin(e){","\n  function openGoogleMfaModal(");
  const saveSource=extractFunction("async function saveAppLock(){","\n  async function disableAppLock(");
  const slash=String.fromCharCode(92);
  assert.ok(firstSource.includes('/^'+slash+'d{9}$/')&&!firstSource.includes('/^'+slash+slash+'d{9}$/'),'The real submitFirstAppPin() code must use a single-backslash nine-digit regex.');
  assert.ok(saveSource.includes('/^'+slash+'d{9}$/'),'Changing a PIN must continue to require exactly nine digits.');
  assert.ok(saveSource.includes("if(!authSession?.user||deviceApprovalStatus!=='approved')"),'Changing a PIN must require sign-in and device approval.');
  assert.ok(saveSource.includes("prompt('Enter your current nine-digit device PIN to change it:')")&&saveSource.includes('if(!await verifyAppPin(currentPin))'),'Changing an existing PIN must require and verify the current PIN.');
  class TestFormData { constructor(target){this.fields=target.fields||{}} get(name){return this.fields[name]} }
  async function runFirst({pin,confirmPin,authenticated=true,approval='approved'}) {
    const calls={stored:[],closed:0,cloud:0},status={textContent:''},settings={textContent:''},button={disabled:false,textContent:'Save PIN and continue'};
    const elements={'#firstAppPinStatus':status,'#appLockSettingsStatus':settings,'#appLockOverlay':{classList:{remove(){calls.overlayRemoved=true}}}};
    const factory=new Function('$','authSession','deviceApprovalStatus','FormData','storeAppPin','closeModal','toast','handleCloudAuthChange',
      firstSource+'\nlet pinSetupModalActive=true,appLockLocked=true,appLockNeedsReauth=true;return {run:submitFirstAppPin,state:()=>({pinSetupModalActive,appLockLocked,appLockNeedsReauth})};')(
      selector=>elements[selector]||null,authenticated?{user:{id:'pin-test-user'}}:null,approval,TestFormData,
      async value=>calls.stored.push(value),()=>calls.closed++,()=>{},async()=>calls.cloud++);
    const event={prevented:false,preventDefault(){this.prevented=true},target:{fields:{pin,confirmPin},querySelector(){return button}}};
    await factory.run(event);return {calls,status:status.textContent,state:factory.state(),button,event};
  }
  const accepted=await runFirst({pin:'123456789',confirmPin:'123456789'});
  assert.deepEqual(accepted.calls.stored,['123456789']);assert.equal(accepted.calls.closed,1);assert.equal(accepted.calls.cloud,1);
  assert.deepEqual(accepted.state,{pinSetupModalActive:false,appLockLocked:false,appLockNeedsReauth:false});assert.equal(accepted.event.prevented,true);assert.equal(accepted.button.disabled,false);
  for(const [label,pin] of [['8 digits','12345678'],['10 digits','1234567890'],['letters','12345abcd']]){const x=await runFirst({pin,confirmPin:pin});assert.deepEqual(x.calls.stored,[],label+' must not save');assert.equal(x.status,'Enter exactly nine digits.',label+' must be rejected');}
  const mismatch=await runFirst({pin:'123456789',confirmPin:'987654321'});assert.deepEqual(mismatch.calls.stored,[]);assert.equal(mismatch.status,'The two PIN entries do not match.');
  const noSignIn=await runFirst({pin:'123456789',confirmPin:'123456789',authenticated:false});assert.deepEqual(noSignIn.calls.stored,[]);assert.equal(noSignIn.status,'Your account session is not ready. Sign in again.');
  const noApproval=await runFirst({pin:'123456789',confirmPin:'123456789',approval:'mfa_required'});assert.deepEqual(noApproval.calls.stored,[]);assert.equal(noApproval.status,'Your account session is not ready. Sign in again.');
  async function runChange({authenticated=true,approval='approved',hasExistingPin=true,currentPin='111111111',currentPinValid=true}={}){
    const calls={prompts:0,verified:[],stored:[],locked:0},messages=[],fields={'#appLockNewPin':{value:'222333444'},'#appLockConfirmPin':{value:'222333444'},'#appLockSettingsStatus':{textContent:''}};
    const fn=new Function('$','authSession','deviceApprovalStatus','appLockConfig','prompt','verifyAppPin','storeAppPin','toast','lockApplication',saveSource+'\nreturn saveAppLock;')(
      selector=>fields[selector]||null,authenticated?{user:{id:'pin-test-user'}}:null,approval,hasExistingPin?{salt:'old',hash:'old',length:9}:null,
      ()=>{calls.prompts++;return currentPin},async value=>{calls.verified.push(value);return currentPinValid},async value=>calls.stored.push(value),
      message=>messages.push(message),()=>calls.locked++);
    await fn();return {calls,messages};
  }
  const noAuth=await runChange({authenticated:false});assert.deepEqual(noAuth.calls.stored,[]);assert.equal(noAuth.calls.prompts,0);assert.ok(noAuth.messages[0].includes('Sign in'));
  const noDevice=await runChange({approval:'pending'});assert.deepEqual(noDevice.calls.stored,[]);assert.equal(noDevice.calls.prompts,0);assert.ok(noDevice.messages[0].includes('authenticator verification'));
  const wrongCurrent=await runChange({currentPinValid:false});assert.equal(wrongCurrent.calls.prompts,1);assert.deepEqual(wrongCurrent.calls.verified,['111111111']);assert.deepEqual(wrongCurrent.calls.stored,[]);assert.ok(wrongCurrent.messages[0].includes('Incorrect current PIN'));
  const changed=await runChange({currentPinValid:true});assert.equal(changed.calls.prompts,1);assert.deepEqual(changed.calls.verified,['111111111']);assert.deepEqual(changed.calls.stored,['222333444']);assert.equal(changed.calls.locked,1);
}

async function testNotificationOnboarding() {
  assert.ok(html.includes("initAuth().finally(()=>{render();if(authSession?.user&&cloudOrgId&&window.__MEDSTOCK_TOUR_PREVIEW__!==true)refreshTeamNotifications(true);if(!appLockLocked&&!googleMfaPromptActive)setTimeout(()=>showNotificationOnboarding({showPrompt:true})"),'The first app launch must run notification onboarding after account authentication has initialized, without interrupting the required authenticator or PIN setup.');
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
  const scheduleSource=extractFunction("async function scheduleNotificationSetupConfirmation(){","\n  function notificationPermissionLabel()");
  const scheduleTest=new Function('localStorage','NOTIFICATION_TEST_KEY','NOTIFICATION_TEST_ID','NATIVE_NOTIFICATION_IDS_KEY','console','MEDSTOCK_NOTIFICATION_CHANNEL_ID',
    scheduleSource+'; return scheduleNotificationSetupConfirmation;')(
      localStorage,'medstock-alert-notification-test-v1',2147482999,'medstock-alert-native-notification-ids-v1',{warn(){}},'medstock-expiry-alerts-private-v2'
    );
  const mockPlugin={schedule:async value=>{scheduledNotifications.push(...(value.notifications||[]));return {}}};
  assert.equal(await scheduleTest(),false,'Notification setup must not schedule an automatic test notification');
  assert.equal(scheduledNotifications.length,0,'No surprise confirmation notification may be scheduled');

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
  const packageJson=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
  assert.equal(packageJson.dependencies['@supabase/supabase-js'],'2.121.0','The app must pin @supabase/supabase-js to exact version 2.121.0.');
  assert.ok(html.includes("sc.src='./vendor/supabase.min.js'")&&!html.includes('cdn.jsdelivr.net/npm/@supabase/supabase-js'),'The main app must load Supabase from its bundled local file, not a CDN.');
  assert.ok(html.includes('No internet connection. Connect and try again.'),'Email and Google sign-in must display the required offline message.');
  assert.ok(fs.existsSync(path.join(root,'vendor/supabase.min.js'))&&fs.statSync(path.join(root,'vendor/supabase.min.js')).size>10000,'The bundled Supabase browser SDK must be present.');
  const serviceWorker=fs.readFileSync(path.join(root,'service-worker.js'),'utf8');
  assert.ok(serviceWorker.includes("'./vendor/supabase.min.js'"),'The service worker must precache the bundled Supabase SDK.');
  assert.ok(serviceWorker.includes('medstock-alert-v13'),'The service worker cache must be versioned for the newly added SDK asset.');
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
    assert.ok(content.includes('Privacy Policy')&&content.includes('local storage available to the Application'),'Privacy policy must disclose the local data store.');
    assert.ok(content.includes('Supabase')&&content.includes('Google')&&content.includes('pre-filled draft')&&content.includes('does not store a user\'s Google account password'),'Privacy policy must disclose user-directed sharing and confirm provider credentials are not stored.');
    assert.ok(content.includes('delete-account.html'),'Privacy policy must link to account deletion.');
  }
  for(const relative of ['delete-account.html','www/delete-account.html','public/delete-account.html']){
    const file=path.join(root,relative);
    assert.ok(fs.existsSync(file),'Missing external account deletion page: '+relative);
    const content=fs.readFileSync(file,'utf8');
    assert.ok(content.includes('DELETE ACCOUNT')&&content.includes("functions.invoke('delete-account'"),'External deletion page must require confirmation and call the deletion service.');
    assert.ok(content.includes('signInWithOAuth')&&content.includes("provider: 'google'")&&content.includes('signInWithPassword('),'External deletion must support Google and verified email/password accounts.');
    assert.ok(content.includes('src="./vendor/supabase.min.js"')&&!content.includes('cdn.jsdelivr.net/npm/@supabase/supabase-js'),'External deletion must load the local Supabase bundle.');
  }
  const edge=fs.readFileSync(path.join(root,'supabase/functions/delete-account/index.ts'),'utf8');
  assert.ok(edge.includes('admin.auth.getUser(token)')&&edge.includes('admin.auth.admin.deleteUser(user.id)'),'Deletion service must authenticate the bearer token and delete only that user.');
  assert.ok(edge.includes("providers.some((item: unknown) => !['google', 'email'].includes(String(item)))")&&edge.includes("['google', 'email']"),'Deletion service must accept Google/email linked credentials and reject every other provider.');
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

function testDashboardActionCoverage() {
  const actions=new Set([...html.matchAll(/data-action=["']([^"']+)["']/g)].map(match=>match[1]));
  const handlers=new Set([...html.matchAll(/(?:a|action)\s*===?\s*['"]([^'"]+)['"]/g)].map(match=>match[1]));
  assert.ok(actions.size>0,'The app must expose actionable controls.');
  for(const action of actions)assert.ok(handlers.has(action),'Every visible data-action button must have a matching delegated click handler: '+action);
  const pages=new Set([...html.matchAll(/data-page=["']([^"']+)["']/g)].map(match=>match[1]));
  const pageMap=html.slice(html.indexOf('const html={dashboard:'),html.indexOf('};main.innerHTML=html',html.indexOf('const html={dashboard:')));
  for(const page of pages)assert.ok(pageMap.includes(page+':')||pageMap.includes(page+','),'Every navigation page must have a rendered page template: '+page);
  for(const form of ['addStockForm','stockActionForm','firstOrganisationForm','googleMfaForm','firstAppPinForm','appUnlockForm']){
    assert.ok(html.includes('id="'+form+'"'),'Required form must be present: '+form);
    assert.ok(html.includes("e.target.id==='"+form+"'"),'Required form must have a delegated submit handler: '+form);
  }
  assert.ok(html.includes('function submitAddStock(e)')&&html.includes('function submitStockAction(e)'),'Add-stock and stock-action submissions must route to their validated operations.');
}
 
async function testSettingsAndMobileLayout() {
  assert.ok(html.includes('Enable device reminders'),'The dashboard must visibly prompt users to enable Android reminders');
  assert.ok(html.includes('id="notificationPermissionBanner"')&&html.includes('function showNotificationOnboarding'),'Android permission must have a persistent banner and first-launch onboarding.');
  assert.ok(html.includes('data-action="allow-notifications-onboarding"')&&html.includes('data-action="dismiss-notification-onboarding"'),'The first-launch permission screen must have Allow and Not now actions.');
  assert.ok(html.includes('scheduleNotificationSetupConfirmation')&&!html.includes('new Date(Date.now()+6000)')&&!html.includes('6-second test notification'),'Notification permission must never schedule an automatic test alert.');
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
  assert.ok(html.includes('pattern="[0-9]{9}"')&&html.includes('Choose a nine-digit numeric PIN'),'The app lock must require a nine-digit PIN.');
  assert.ok(html.includes('create_organisation_profile')&&html.includes('firstOrganisationForm'),'First-time use must collect organisation and operator details before the cloud dashboard.');
  assert.ok(html.includes("functions.invoke('device-approval'")&&html.includes('client.auth.mfa.challenge')&&html.includes('client.auth.mfa.verify'),'Google-linked new-device sessions must complete authenticator two-factor verification before cloud inventory opens; no approval email is used.');
  assert.ok(html.includes('data-action="start-full-tour"')&&html.includes('Full app tour'),'The complete Full Tour must remain available alongside Quick Tour.');
  assert.ok(html.includes('applyTheme')&&html.includes('name="theme"'),'Theme selection must be stored and applied.');
  assert.ok(html.includes('signInWithOAuth')&&html.includes('signInWithPassword(')&&html.includes('signUp('),'The app must support Google and email/password sign-in and email registration.');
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
    ['Actual first-time nine-digit PIN and change-PIN security checks',testAppPinSetupAndChangeGuards],
    ['First-launch Android notification permission onboarding',testNotificationOnboarding],
    ['Play Store account deletion and privacy policy',testPlayStoreAccountDeletionAndPrivacy],
    ['Android manifest, OAuth deep-link and phone backup resources',testAndroidBuildResources],
    ['Settings, alerts and mobile layout',testSettingsAndMobileLayout],
    ['Dashboard button and stock-operation handler coverage',testDashboardActionCoverage],
    ['Medicine safety and security guards',testSafetyGuards]
  ];
  for(const [name,test] of tests){await test();process.stdout.write('PASS  '+name+'\\n')}
  process.stdout.write('All MedStock regression tests passed.\\n');
})().catch(error=>{process.stderr.write('FAIL  '+(error.stack||error.message||error)+'\\n');process.exitCode=1});
