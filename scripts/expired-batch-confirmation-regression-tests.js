'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

process.env.TZ='Asia/Kolkata';
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');

function extract(start,end){
  const a=html.indexOf(start),b=html.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a,'Missing app source segment: '+start);
  return html.slice(a,b).trim();
}

const sampleMarkerSource=extract('function isSampleDataRecord(record){','\n  function batchHasAvailableStock');
const isSampleDataRecord=new Function(sampleMarkerSource+';return isSampleDataRecord;')();

const fixedInstant='2027-01-01T18:31:00.000Z'; // 02 Jan 2027, 00:01 in Asia/Kolkata.
class FixedDate extends Date{
  constructor(...args){super(...(args.length?args:[fixedInstant]))}
  static now(){return new Date(fixedInstant).getTime()}
}
const dateCode=extract('function deviceLocalISO','  const dateObj=');
const dateLib=new Function('Date',dateCode+';return {deviceLocalISO,isBatchExpiredOnDeviceDate};')(FixedDate);

function testDeviceLocalDateBoundaries(){
  assert.equal(dateLib.deviceLocalISO(new FixedDate()),'2027-01-02');
  assert.equal(dateLib.isBatchExpiredOnDeviceDate('2027-01-01'),true,'Yesterday is expired.');
  assert.equal(dateLib.isBatchExpiredOnDeviceDate('2027-01-02'),true,'Expiry today is expired and must require confirmation.');
  assert.equal(dateLib.isBatchExpiredOnDeviceDate('2027-01-03'),false,'Tomorrow must not require confirmation.');
  assert.equal(dateLib.isBatchExpiredOnDeviceDate('not-a-date'),false,'Invalid date text must not be treated as expired.');
}

class FakeNode{
  constructor(){this.listeners={};this.style={};this.attributes={};this.nodes={};this.disabled=false;this.removed=false;this.html='';this.className=''}
  setAttribute(key,value){this.attributes[key]=value}
  set innerHTML(value){this.html=String(value)}
  get innerHTML(){return this.html}
  querySelector(selector){return this.nodes[selector]||(this.nodes[selector]=new FakeNode())}
  addEventListener(name,callback){this.listeners[name]=callback}
  remove(){this.removed=true}
  focus(){this.focused=true}
}
function testConfirmationDialogCancelConfirmAndDoubleTap(){
  const body={child:null,appendChild(node){this.child=node;node.parentNode=this}};
  const document={body,createElement(){return new FakeNode()}};
  const source=extract('let activeExpiredBatchConfirmation=null;',"  $('#modalBackdrop').addEventListener");
  const api=new Function('document','esc','dateText','isBatchExpiredOnDeviceDate','deviceLocalISO',
    source+';return {confirmExpiredBatchesInApp,get active(){return activeExpiredBatchConfirmation}};')(
      document,value=>String(value??''),value=>value,dateLib.isBatchExpiredOnDeviceDate,dateLib.deviceLocalISO
    );
  let saved=0,cancelled=0;
  api.confirmExpiredBatchesInApp([{productName:'Paracetamol',batchNumber:'LOT-OLD',expiryDate:'2027-01-01'}],()=>saved++,()=>cancelled++);
  const first=api.active;
  assert.ok(first);
  assert.equal(body.child,first.backdrop);
  assert.match(first.backdrop.innerHTML,/role="alertdialog"/);
  assert.match(first.backdrop.innerHTML,/Paracetamol/);
  assert.match(first.backdrop.innerHTML,/LOT-OLD/);
  first.cancelButton.listeners.click({target:first.cancelButton});
  assert.equal(saved,0);
  assert.equal(cancelled,1);
  assert.equal(first.backdrop.removed,true);
  assert.equal(api.active,null);

  api.confirmExpiredBatchesInApp([{productName:'Paracetamol',batchNumber:'LOT-OLD',expiryDate:'2027-01-01'}],()=>saved++,()=>cancelled++);
  const second=api.active;
  second.confirmButton.listeners.click({target:second.confirmButton});
  second.confirmButton.listeners.click({target:second.confirmButton});
  assert.equal(saved,1,'A double tap must save only once.');
  assert.equal(cancelled,1);
  assert.equal(api.active,null);
}

const formValues={
  name:'Paracetamol',manufacturer:'Acme Labs',form:'500 mg tablet',category:'Medicine',
  customCategory:'',brand:'',generic:'',barcode:'',batchNumber:'LOT-OLD',serialNumber:'',
  mfgDate:'2026-01-01',expiryDate:'2027-01-01',expiryMonthYear:'',quantity:'5',unit:'tablets',
  purchasePrice:'0',minStock:'0',supplier:'',warehouse:'Main store',notes:'test note',
  customReminderDays:''
};
class FakeFormData{
  constructor(target){this.values=target.values}
  get(name){return this.values[name]??''}
  has(name){return Object.prototype.hasOwnProperty.call(this.values,name)&&this.values[name]!==false}
}
function makeAddHandler(expiry){
  const state={settings:{customCategories:[]},products:[],batches:[],movements:[]};
  const toasts=[];let saves=0,pending=null,id=0;
  const form={values:{...formValues,expiryDate:expiry},querySelector(){return {focus(){}}}};
  const source=extract('async function submitAddStock(e){','  function returnableQuantityForBatch');
  const handler=new Function(
    'FormData','activeExpiredBatchConfirmation','parseCustomReminderDays','customReminderDaysError',
    'toast','state','excelDate','isSaneInventoryDate','normalizedQuantityNumber','batchQuantityError',
    'isValidBatchQuantity','roundQuantity','roundMoney','parseImportMoney','uid','saveLocalWorkspace','closeModal','nav','currentOperator',
    'authSession','isBatchExpiredOnDeviceDate','confirmExpiredBatchesInApp',
    source+';return submitAddStock;'
  )(
    FakeFormData,null,()=>({valid:true,values:[]}),()=>'',message=>toasts.push(message),state,
    value=>value,()=>true,value=>Number(value),()=>'',()=>true,value=>Number(value),value=>Number(value),value=>Number(value),
    ()=>('id-'+(++id)),()=>{saves++;return true},()=>{},()=>{},()=>'Tester',
    {user:{id:'u',email:'tester@example.com'}},dateLib.isBatchExpiredOnDeviceDate,
    (items,onConfirm,onCancel)=>{pending={items,onConfirm,onCancel};return false}
  );
  return {
    run:()=>handler({preventDefault(){},target:form}),
    state,toasts,form,
    get saves(){return saves},
    get pending(){return pending}
  };
}
async function testManualAddCancelConfirmAndNonExpiredDates(){
  const cancelled=makeAddHandler('2027-01-01');
  await cancelled.run();
  assert.ok(cancelled.pending,'Yesterday must display the confirmation dialog.');
  assert.equal(cancelled.pending.items.length,1);
  assert.equal(cancelled.pending.items[0].productName,'Paracetamol');
  assert.equal(cancelled.pending.items[0].batchNumber,'LOT-OLD');
  assert.equal(cancelled.saves,0);
  assert.equal(cancelled.state.products.length,0);
  assert.equal(cancelled.state.batches.length,0);
  assert.equal(cancelled.state.movements.length,0);
  cancelled.pending.onCancel();
  assert.equal(cancelled.saves,0);
  assert.equal(cancelled.state.products.length,0);
  assert.equal(cancelled.state.batches.length,0);
  assert.equal(cancelled.state.movements.length,0);
  assert.equal(cancelled.form.values.name,'Paracetamol','Cancel leaves the form intact.');
  assert.equal(cancelled.form.values.batchNumber,'LOT-OLD');

  const confirmed=makeAddHandler('2027-01-01');
  await confirmed.run();
  await confirmed.pending.onConfirm();
  confirmed.pending.onConfirm();
  assert.equal(confirmed.saves,1,'Confirm callback must commit once.');
  assert.equal(confirmed.state.products.length,1);
  assert.equal(confirmed.state.batches.length,1);
  assert.equal(confirmed.state.movements.length,1);
  assert.match(confirmed.toasts.at(-1),/Expired batch saved and marked as Expired/);

  const today=makeAddHandler('2027-01-02');
  await today.run();
  assert.ok(today.pending,'Expiry today must require the expired-batch confirmation.');
  assert.equal(today.saves,0,'Do not save a batch expiring today before confirmation.');
  await today.pending.onConfirm();
  assert.equal(today.saves,1);
  assert.equal(today.state.batches.length,1);
  assert.match(today.toasts.at(-1),/Expired batch saved and marked as Expired/);

  const tomorrow=makeAddHandler('2027-01-03');
  await tomorrow.run();
  assert.equal(tomorrow.pending,null,'Tomorrow must not ask for confirmation.');
  assert.equal(tomorrow.saves,1);
  assert.equal(tomorrow.state.batches.length,1);
}

function createLiveImport(expiry){
  let state={settings:{userName:'Tester'},products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[]};
  const toasts=[];let saves=0,pending=null,uid=0;
  const row={'Product Name':'Insulin','Manufacturer':'Acme Pharma','Form / Model':'100 IU/mL vial','Batch Number':'INS-OLD','Expiry Date':expiry,'MFG Date':'2026-01-01','Current Quantity':'5','Opening Quantity':'5','Purchase Price':'0','Minimum Stock':'0','Unit':'vials','Category':'Medicine'};
  let readerInstance;class Reader{constructor(){readerInstance=this}readAsText(){this.result='csv';this.pending=Promise.resolve(this.onload())}}
  const source=extract('function importLiveStock(e){','  function excelDate');
  const importer=new Function(
    'state','FileReader','ensureXlsx','window','cloudApplying','parseCsvRows','XLSX','confirm','uid',
    'isReusableEquipmentCategory','isQuantityOnlyHealthcareSupplyCategory','excelDate','isSaneInventoryDate',
    'parseCustomReminderDays','customReminderDaysError','parseImportNumber','parseImportMoney','isValidBatchQuantity','batchQuantityError','roundQuantity',
    'roundMoney','movement','save','render','toast','console','confirmExpiredBatchesInApp',
    'showImportSkippedRows','isBatchExpiredOnDeviceDate','todayISO','dateObj','daysBetween','isSampleDataRecord',
    source+';return {run:importLiveStock,getState:()=>state};'
  )(
    state,Reader,()=>{},{},false,()=>[row],null,()=>true,()=>('live-'+(++uid)),()=>false,()=>false,
    value=>value,()=>true,()=>({valid:true,values:[]}),()=>'',value=>Number(value),value=>Number(value),()=>true,()=>'',value=>Number(value),
    value=>Number(value),()=>{throw new Error('Unexpected stock movement')},
    ()=>{saves++;return true},()=>{},message=>toasts.push(message),console,
    (items,onConfirm,onCancel)=>{pending={items,onConfirm,onCancel};return false},()=>{},
    dateLib.isBatchExpiredOnDeviceDate,()=> '2027-01-02',
    value=>{const [y,m,d]=String(value).split('-').map(Number);return new Date(y,m-1,d)},
    (from,to)=>Math.round((to-from)/86400000),isSampleDataRecord
  );
  const target={files:[{name:'stock.csv',size:100}],value:'selected'};
  importer.run({target});
  return {get state(){return importer.getState()},toasts,get pending(){return pending},get saves(){return saves},target,waitForImport:()=>readerInstance?.pending||Promise.resolve()};
}
async function testCsvLiveImportConfirmAndCancel(){
  const cancelled=createLiveImport('2027-01-01');
  await cancelled.waitForImport();
  assert.ok(cancelled.pending,'CSV import of an expired batch must wait for confirmation.');
  assert.equal(cancelled.pending.items[0].productName,'Insulin');
  assert.equal(cancelled.pending.items[0].batchNumber,'INS-OLD');
  assert.equal(cancelled.saves,0,'No CSV import save before confirmation.');
  cancelled.pending.onCancel();
  assert.equal(cancelled.state.products.length,0);
  assert.equal(cancelled.state.batches.length,0);
  assert.equal(cancelled.state.movements.length,0);
  assert.equal(cancelled.saves,0);

  const confirmed=createLiveImport('2027-01-01');
  await confirmed.waitForImport();
  await confirmed.pending.onConfirm();
  assert.equal(confirmed.saves,1);
  assert.equal(confirmed.state.products.length,1);
  assert.equal(confirmed.state.batches.length,1);
  assert.equal(confirmed.state.movements.length,1);
  assert.match(confirmed.toasts.at(-1),/1 expired/);

  const todayCancelled=createLiveImport('2027-01-02');
  await todayCancelled.waitForImport();
  assert.ok(todayCancelled.pending,'CSV import expiry today must require confirmation.');
  todayCancelled.pending.onCancel();
  assert.equal(todayCancelled.saves,0);
  assert.equal(todayCancelled.state.batches.length,0);
  const todayConfirmed=createLiveImport('2027-01-02');
  await todayConfirmed.waitForImport();
  assert.ok(todayConfirmed.pending);
  await todayConfirmed.pending.onConfirm();
  assert.equal(todayConfirmed.saves,1);
  assert.equal(todayConfirmed.state.batches.length,1);
  assert.match(todayConfirmed.toasts.at(-1),/1 expired/);
}

function createExcelImport(expiry){
  let state={settings:{userName:'Tester'},products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[]};
  const toasts=[];let saves=0,pending=null,uid=0;
  const batchRow={productName:'Vaccine A',manufacturer:'ColdChain Labs',form:'5 mL vial',batchNumber:'VAC-OLD',expiryDate:expiry,mfgDate:'2026-01-01',openingQty:10,currentQty:10,unit:'vials',purchasePrice:0,minStock:0};
  const sheets={Products:[],Batches:[batchRow],'Stock Movements':[],'Discarded History':[],'Alerts':[],'Equipment Care':[],'Settings':[]};
  const wb={SheetNames:['Batches'],Sheets:{}};
  for(const [name,rows] of Object.entries(sheets))wb.Sheets[name]={rows};
  const XLSX={read:()=>wb,utils:{sheet_to_json:sheet=>sheet.rows}};
  let readerInstance;class Reader{constructor(){readerInstance=this}readAsArrayBuffer(){this.result=new ArrayBuffer(8);this.pending=Promise.resolve(this.onload())}}
  const source=extract('function importExcel(e){','\n  let nativeNotificationTimer');
  const importer=new Function(
    'state','FileReader','ensureXlsx','window','XLSX','$','confirm','defaultState','uid','excelDate',
    'isSaneInventoryDate','collectExcelBatchReminderRows','parseCustomReminderDays','customReminderDaysError',
    'skipImportRow','rowFailure','isValidBatchQuantity','roundQuantity','normalizedQuantityNumber',
    'roundMoney','save','render','toast','console','confirmExpiredBatchesInApp','isBatchExpiredOnDeviceDate','isSampleDataRecord',
    source+';return {run:importExcel,getState:()=>state};'
  )(
    state,Reader,()=>{},{XLSX},XLSX,selector=>selector==='#excelImportMode'?{value:'merge'}:null,()=>true,
    ()=>({settings:{},products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[]}),
    ()=>('excel-'+(++uid)),value=>value,()=>true,
    batches=>({customReminderValues:new Map(batches.map(row=>[row,[]])),invalidReminderRows:new Set()}),
    ()=>({valid:true,values:[]}),()=>'',()=>{},error=>String(error?.message||error),
    ()=>true,value=>Number(value),value=>Number(value),value=>Number(value),
    ()=>{saves++;return true},()=>{},message=>toasts.push(message),console,
    (items,onConfirm,onCancel)=>{pending={items,onConfirm,onCancel};return false},dateLib.isBatchExpiredOnDeviceDate,isSampleDataRecord
  );
  const target={files:[{name:'live-stock.xlsx'}],value:'selected'};
  importer.run({target});
  return {get state(){return importer.getState()},toasts,get pending(){return pending},get saves(){return saves},waitForImport:()=>readerInstance?.pending||Promise.resolve()};
}
async function testExcelImportConfirmAndCancel(){
  const cancelled=createExcelImport('2027-01-01');
  await cancelled.waitForImport();
  assert.ok(cancelled.pending,'Excel import of an expired batch must wait for confirmation.');
  assert.equal(cancelled.pending.items[0].productName,'Vaccine A');
  assert.equal(cancelled.pending.items[0].batchNumber,'VAC-OLD');
  assert.equal(cancelled.saves,0);
  cancelled.pending.onCancel();
  assert.equal(cancelled.state.products.length,0);
  assert.equal(cancelled.state.batches.length,0);
  assert.equal(cancelled.state.movements.length,0);
  assert.equal(cancelled.saves,0);

  const confirmed=createExcelImport('2027-01-01');
  await confirmed.waitForImport();
  await confirmed.pending.onConfirm();
  assert.equal(confirmed.saves,1);
  assert.equal(confirmed.state.batches.length,1);
  assert.match(confirmed.toasts.at(-1),/1 expired/);

  const todayCancelled=createExcelImport('2027-01-02');
  await todayCancelled.waitForImport();
  assert.ok(todayCancelled.pending,'Excel import expiry today must require confirmation.');
  todayCancelled.pending.onCancel();
  assert.equal(todayCancelled.saves,0);
  assert.equal(todayCancelled.state.batches.length,0);
  const todayConfirmed=createExcelImport('2027-01-02');
  await todayConfirmed.waitForImport();
  assert.ok(todayConfirmed.pending);
  await todayConfirmed.pending.onConfirm();
  assert.equal(todayConfirmed.saves,1);
  assert.equal(todayConfirmed.state.batches.length,1);
  assert.match(todayConfirmed.toasts.at(-1),/1 expired/);
}
function testExpiryTodayStockMovementsAreBlocked(){
  const source=extract('function movement(batch,type,qty,reason,extra={})','  function setMobileSidebarOpen(');
  const messages=[];
  const move=new Function('remainingDays','toast',source+';return movement;')(
    ()=>0,message=>messages.push(message)
  );
  assert.equal(move({currentQty:5,unit:'tablets'},'dispatched',1,'Test'),false,
    'A batch expiring today must be blocked for stock issue/dispatch.');
  assert.match(messages.at(-1),/EXPIRED STOCK \/ EXPIRES TODAY/);
  messages.length=0;
  assert.equal(move({currentQty:5,unit:'tablets'},'received',1,'Test'),false,
    'A batch expiring today must be blocked for incoming stock receipt too.');
  assert.match(messages.at(-1),/EXPIRED STOCK \/ EXPIRES TODAY/);
}

function testExpiryTodayAlertStagesAndStatuses(){
  const today='2027-01-02';
  const dateObj=value=>{const [y,m,d]=String(value).split('-').map(Number);return new Date(y,m-1,d)};
  const daysBetween=(a,b)=>Math.round((Date.UTC(b.getFullYear(),b.getMonth(),b.getDate())-
    Date.UTC(a.getFullYear(),a.getMonth(),a.getDate()))/86400000);
  const dateHelpers=extract('function remainingDays(batch){','  function qtySum(');
  const status=new Function('todayISO','dateObj','daysBetween',dateHelpers+';return {remainingDays,expiryStatus};')(
    ()=>today,dateObj,daysBetween
  );
  assert.equal(status.remainingDays({expiryDate:today}),0);
  assert.equal(status.expiryStatus({expiryDate:today}).key,'expired',
    'The inventory status must call day-zero expiry expired.');
  assert.equal(status.expiryStatus({expiryDate:'2027-01-03'}).key,'critical',
    'Tomorrow is still upcoming, not expired.');

  const preferences=()=>({'90d':true,'45d':true,'30d':true,'7d':true,'1d':true});
  const stockSource=extract('function getAlertStages(batch){','function getRecordAlertStages(');
  const stockStages=new Function('state','remainingDays','dateObj','todayISO','iso','reminderSettingsFor',
    stockSource+';return getAlertStages;')(
      {alerts:[]},status.remainingDays,dateObj,()=>today,value=>value.getFullYear()+'-'+
      String(value.getMonth()+1).padStart(2,'0')+'-'+String(value.getDate()).padStart(2,'0'),preferences
    );
  const stock=stockStages({id:'today-stock',expiryDate:today,currentQty:10,status:'active'});
  assert.deepEqual(stock.map(stage=>stage.key),['expired'],'Stock expiring today must get an expired alert, not a 0d reminder.');

  const recordSource=extract('function getRecordAlertStages(','\n  async function generateAlerts(options={})');
  const recordStages=new Function('state','daysBetween','dateObj','todayISO','reminderSettingsFor',
    recordSource+';return getRecordAlertStages;')({alerts:[]},daysBetween,dateObj,()=>today,preferences);
  for(const type of ['Equipment','Certificate']){
    const stages=recordStages(type,{id:type+'-today',name:type,expiryDate:today},'Expiry',today);
    assert.deepEqual(stages.map(stage=>stage.key),['expired'],type+' expiring today must get an expired alert.');
  }
}

function testExpiryTodayStatusUnchanged(){
  assert.ok(html.includes("if(n<=0)return {key:'expired',label:'Expired'}"),'The central batch status must classify expiry today as expired.');
  assert.ok(html.includes("const expiredCount=allBatches.filter(b=>remainingDays(b)<=0).length"),'The expiry dashboard count must include batches expiring today.');
  assert.ok(html.includes("if(expiryWindow==='expired')return n<=0;if(n<=0)return false"),'The expired filter must include today and hide it from future-expiry filters.');
  assert.ok(html.includes('remaining>0&&remaining<=30'),'Equipment due-within-30-days metrics must not include expired records.');
  assert.ok(html.includes("certificateDaysLeft(item.expiryDate)<=0).length"),'Certificate expiry-today records must be counted as expired.');
}

const tests=[
  ['Device-local expiry boundary: yesterday, today, tomorrow and invalid dates',testDeviceLocalDateBoundaries],
  ['Expired-batch dialog identifies stock, cancel does not save, confirmation is one-shot',testConfirmationDialogCancelConfirmAndDoubleTap],
  ['Manual add requires confirmation only for expired batches and preserves form on cancel',testManualAddCancelConfirmAndNonExpiredDates],
  ['CSV live-stock import confirms expired batches before the only save',testCsvLiveImportConfirmAndCancel],
  ['Excel import confirms expired batches before the only save',testExcelImportConfirmAndCancel],
  ['Expiry-today stock movements are blocked',testExpiryTodayStockMovementsAreBlocked],
  ['Expiry-today stock/equipment/certificate statuses and alerts are expired',testExpiryTodayAlertStagesAndStatuses],
  ['Expiry-today dashboard, filters and labels use expired boundaries',testExpiryTodayStatusUnchanged]
];
(async()=>{
  for(const [name,test] of tests){
    await test();
    process.stdout.write('PASS  '+name+'\n');
  }
  process.stdout.write('All expired-batch confirmation regression tests passed.\n');
})().catch(error=>{console.error(error);process.exitCode=1});
