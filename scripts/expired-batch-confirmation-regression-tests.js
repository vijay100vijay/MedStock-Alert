'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

process.env.TZ='Asia/Kolkata';
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
function extract(start,end){
  const a=html.indexOf(start),b=html.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a,'Missing source segment: '+start);
  return html.slice(a,b).trim();
}
const fixedInstant='2027-01-01T18:31:00.000Z'; // 02 Jan 2027, 00:01 in Asia/Kolkata.
class FixedDate extends Date {
  constructor(...args){super(...(args.length?args:[fixedInstant]))}
  static now(){return new Date(fixedInstant).getTime()}
}
const dateCode=extract('function deviceLocalISO','  const dateObj=');
const dateLib=new Function('Date',dateCode+';return {deviceLocalISO,isBatchExpiredOnDeviceDate};')(FixedDate);
const excelCode=extract("function excelDate(v,role='expiry'){",'  function importExcel');
const localIso=d=>String(d.getFullYear()).padStart(4,'0')+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const excelDate=new Function('window','iso','Date',excelCode+';return excelDate;')({},localIso,FixedDate);

function testDeviceLocalExpiryBoundaries(){
  assert.equal(dateLib.deviceLocalISO(new FixedDate()),'2027-01-02','The device date must use Asia/Kolkata local date just after midnight.');
  assert.equal(dateLib.isBatchExpiredOnDeviceDate('2027-01-01'),true,'Yesterday is expired.');
  assert.equal(dateLib.isBatchExpiredOnDeviceDate('2027-01-02'),false,'Expires today is not expired.');
  assert.equal(dateLib.isBatchExpiredOnDeviceDate('2027-01-03'),false,'Tomorrow is not expired.');
  const previousMonth=excelDate('2026-12','expiry');
  const currentMonth=excelDate('2027-01','expiry');
  assert.equal(previousMonth,'2026-12-31','Month/year must resolve to the final day of the month.');
  assert.equal(currentMonth,'2027-01-31','Current month/year must resolve to its final day.');
  assert.equal(dateLib.isBatchExpiredOnDeviceDate(previousMonth),true,'Last month is expired.');
  assert.equal(dateLib.isBatchExpiredOnDeviceDate(currentMonth),false,'Current month is not expired.');
  assert.equal(dateLib.isBatchExpiredOnDeviceDate('not-a-date'),false,'Invalid text must not be classified as expired.');
}

class FakeNode {
  constructor(){this.listeners={};this.style={};this.attributes={};this.nodes={};this.disabled=false;this.removed=false;this.html='';this.className=''}
  setAttribute(k,v){this.attributes[k]=v}
  set innerHTML(v){this.html=String(v)}
  get innerHTML(){return this.html}
  querySelector(selector){return this.nodes[selector]||(this.nodes[selector]=new FakeNode())}
  addEventListener(name,callback){this.listeners[name]=callback}
  remove(){this.removed=true}
  focus(){this.focused=true}
}
function makeDialog(){
  const body={child:null,appendChild(node){this.child=node;node.parentNode=this}};
  const document={body,createElement(){return new FakeNode()}};
  const code=extract('let activeExpiredBatchConfirmation=null;',"  $('#modalBackdrop').addEventListener");
  const api=new Function('document','esc','dateText','isBatchExpiredOnDeviceDate','deviceLocalISO',
    code+';return {confirmExpiredBatchesInApp,get active(){return activeExpiredBatchConfirmation}};')(
      document,s=>String(s??''),s=>s,dateLib.isBatchExpiredOnDeviceDate,dateLib.deviceLocalISO
    );
  return {api,body};
}
function testInAppDialogCancelAndDoubleConfirm(){
  const pair=makeDialog();const api=pair.api,body=pair.body;let saved=0,cancelled=0;
  api.confirmExpiredBatchesInApp([{productName:'Paracetamol',batchNumber:'LOT-OLD',expiryDate:'2027-01-01'}],()=>saved++,()=>cancelled++);
  const first=api.active;
  assert.ok(first);assert.equal(body.child,first.backdrop);
  assert.match(first.backdrop.html,/role="alertdialog"/);
  assert.match(first.backdrop.html,/Paracetamol/);
  assert.match(first.backdrop.html,/LOT-OLD/);
  assert.match(first.backdrop.html,/2027-01-01/);
  first.cancelButton.listeners.click({target:first.cancelButton});
  assert.equal(saved,0);assert.equal(cancelled,1);assert.equal(first.backdrop.removed,true);
  assert.equal(api.active,null);

  api.confirmExpiredBatchesInApp([{productName:'Paracetamol',batchNumber:'LOT-OLD',expiryDate:'2027-01-01'}],()=>saved++,()=>cancelled++);
  const second=api.active;
  second.confirmButton.listeners.click({target:second.confirmButton});
  second.confirmButton.listeners.click({target:second.confirmButton});
  assert.equal(saved,1,'A double-tap must invoke the save callback only once.');
  assert.equal(cancelled,1);
  assert.equal(api.active,null);
}

const formValues={
  name:'Paracetamol',manufacturer:'Acme Labs',form:'500 mg tablet',category:'Medicine',
  customCategory:'',brand:'',generic:'',barcode:'',batchNumber:'LOT-OLD',serialNumber:'',
  mfgDate:'2026-01-01',expiryDate:'2027-01-01',expiryMonthYear:'',quantity:'5',unit:'tablets',
  purchasePrice:'0',minStock:'0',supplier:'',warehouse:'Main store',warrantyExpiry:'',
  calibrationDue:'',maintenanceDue:'',notes:'test note',customReminderDays:''
};
class FakeFormData {
  constructor(target){this.values=target.values}
  get(name){return this.values[name]??''}
  has(){return false}
}
function makeAddHandler(expiry,monthYear=''){
  const state={settings:{customCategories:[]},products:[],batches:[],movements:[]},toasts=[];
  let saves=0,pending=null,id=0;
  const form={values:{...formValues,expiryDate:expiry,expiryMonthYear:monthYear},querySelector(){return {focus(){}}}};
  const source=extract('function submitAddStock(e){','  function stockActionModal');
  const handler=new Function('FormData','activeExpiredBatchConfirmation','canEditOrganisationInventory','toast','state','excelDate','isSaneInventoryDate','isReusableEquipmentCategory','isQuantityOnlyHealthcareSupplyCategory','uid','save','closeModal','nav','currentOperator','authSession','isBatchExpiredOnDeviceDate','confirmExpiredBatchesInApp',
    source+';return submitAddStock;')(
      FakeFormData,null,()=>true,message=>toasts.push(message),state,(v)=>v,()=>true,()=>false,()=>false,
      ()=>('id-'+(++id)),()=>{saves++;return true},()=>{},()=>{},()=>'Tester',{user:{id:'u',email:'tester@example.com'}},
      dateLib.isBatchExpiredOnDeviceDate,(items,onConfirm,onCancel)=>{pending={items,onConfirm,onCancel};return false},dateLib.isBatchExpiredOnDeviceDate
    );
  return {run:()=>handler({preventDefault(){},target:form}),state,toasts,form,get saves(){return saves},get pending(){return pending}};
}
function testAddBatchCancelConfirmAndNoWarningForTodayTomorrow(){
  const cancelled=makeAddHandler('2027-01-01');
  cancelled.run();
  assert.ok(cancelled.pending,'Yesterday must show the confirmation.');
  assert.deepEqual(cancelled.pending.items,[{productName:'Paracetamol',batchNumber:'LOT-OLD',expiryDate:'2027-01-01'}]);
  assert.equal(cancelled.state.products.length,0);
  assert.equal(cancelled.state.batches.length,0);
  assert.equal(cancelled.state.movements.length,0);
  cancelled.pending.onCancel();
  assert.equal(cancelled.saves,0);
  assert.equal(cancelled.state.products.length,0);
  assert.equal(cancelled.state.batches.length,0);
  assert.equal(cancelled.state.movements.length,0);
  assert.equal(cancelled.form.values.name,'Paracetamol','Cancel must leave the original form filled in.');
  assert.equal(cancelled.form.values.batchNumber,'LOT-OLD');

  const confirmed=makeAddHandler('2027-01-01');
  confirmed.run();
  confirmed.pending.onConfirm();
  confirmed.pending.onConfirm();
  assert.equal(confirmed.saves,1,'Confirm callback must save once even if invoked twice.');
  assert.equal(confirmed.state.products.length,1);
  assert.equal(confirmed.state.batches.length,1);
  assert.equal(confirmed.state.movements.length,1);
  assert.match(confirmed.toasts.at(-1),/Expired batch saved and marked as Expired/);

  const today=makeAddHandler('2027-01-02');
  today.run();
  assert.equal(today.pending,null,'Expiry today must not ask for confirmation.');
  assert.equal(today.state.batches.length,1);
  assert.match(today.toasts.at(-1),/saved successfully/);

  const tomorrow=makeAddHandler('2027-01-03');
  tomorrow.run();
  assert.equal(tomorrow.pending,null,'Tomorrow must not ask for confirmation.');
  assert.equal(tomorrow.state.batches.length,1);
}

function createLiveImport(expiry){
  let state={settings:{userName:'Tester'},products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[]};
  const toasts=[];let saves=0,pending=null,uid=0;
  const row={'Product Name':'Insulin','Manufacturer':'Acme Pharma','Form / Model':'100 IU/mL vial','Batch Number':'INS-OLD','Expiry Date':expiry,'MFG Date':'2026-01-01','Current Quantity':'5','Opening Quantity':'5','Category':'Medicine'};
  class Reader{readAsText(){this.result='csv';this.onload()}}
  const source=extract('function importLiveStock(e){','  function excelDate');
  const importer=new Function('canEditOrganisationInventory','state','FileReader','ensureXlsx','window','cloudApplying','parseCsvRows','XLSX','confirm','uid','isReusableEquipmentCategory','isQuantityOnlyHealthcareSupplyCategory','excelDate','isSaneInventoryDate','parseImportNumber','movement','save','render','toast','console','confirmExpiredBatchesInApp','showImportSkippedRows','isBatchExpiredOnDeviceDate',
    source+';return {run:importLiveStock,getState:()=>state};')(
      ()=>true,state,Reader,()=>{}, {},false,()=>[row],null,()=>true,()=>('live-'+(++uid)),()=>false,()=>false,
      value=>value,()=>true,value=>Number(value),()=>{throw new Error('Unexpected movement')},
      ()=>{saves++;return true},()=>{},message=>toasts.push(message),console,
      (items,onConfirm,onCancel)=>{pending={items,onConfirm,onCancel};return false},()=>{},dateLib.isBatchExpiredOnDeviceDate
    );
  const target={files:[{name:'stock.csv',size:100}],value:'selected'};
  importer.run({target});
  return {get state(){return importer.getState()},toasts,get pending(){return pending},get saves(){return saves},target};
}
function testLiveCsvImportExpiredCountAndConfirmCancel(){
  const cancelled=createLiveImport('2027-01-01');
  assert.ok(cancelled.pending);
  assert.equal(cancelled.pending.items.length,1);
  assert.equal(cancelled.pending.items[0].productName,'Insulin');
  assert.equal(cancelled.pending.items[0].batchNumber,'INS-OLD');
  assert.equal(cancelled.saves,0,'CSV import must wait for confirmation before persistent save.');
  cancelled.pending.onCancel();
  assert.equal(cancelled.state.batches.length,0);
  assert.equal(cancelled.state.movements.length,0);
  assert.equal(cancelled.saves,0);

  const confirmed=createLiveImport('2027-01-01');
  confirmed.pending.onConfirm();
  assert.equal(confirmed.saves,1);
  assert.equal(confirmed.state.batches.length,1);
  assert.match(confirmed.toasts.at(-1),/1 expired/);
  assert.equal(confirmed.target.value,'','Import file input is reset after processing.');
}

function createExcelImport(expiry){
  let state={settings:{userName:'Tester'},products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[]};
  const toasts=[];let saves=0,pending=null,uid=0;
  const rows={
    Products:[],
    Batches:[{productName:'Vaccine A',manufacturer:'ColdChain Labs',form:'5 mL vial',batchNumber:'VAC-OLD',expiryDate:expiry,mfgDate:'2026-01-01',openingQty:10,currentQty:10,unit:'vials'}],
    'Stock Movements':[],'Discarded History':[],'Alerts':[],'Equipment Care':[],'Settings':[]
  };
  const wb={SheetNames:['Batches'],Sheets:{}};
  for(const [name,data] of Object.entries(rows))wb.Sheets[name]={rows:data};
  const XLSX={read:()=>wb,utils:{sheet_to_json:sheet=>sheet.rows}};
  class Reader{readAsArrayBuffer(){this.result=new ArrayBuffer(8);this.onload()}}
  const source=extract('function importExcel(e){','  let nativeNotificationTimer');
  const importer=new Function('canEditOrganisationInventory','state','FileReader','ensureXlsx','window','XLSX','$','confirm','defaultState','uid','excelDate','isSaneInventoryDate','save','render','toast','console','confirmExpiredBatchesInApp','isBatchExpiredOnDeviceDate',
    source+';return {run:importExcel,getState:()=>state};')(
      ()=>true,state,Reader,()=>{},{XLSX},XLSX,selector=>selector==='#excelImportMode'?{value:'merge'}:null,
      ()=>true,()=>({settings:{},products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[]}),
      ()=>('excel-'+(++uid)),value=>value,()=>true,()=>{saves++;return true},()=>{},message=>toasts.push(message),console,
      (items,onConfirm,onCancel)=>{pending={items,onConfirm,onCancel};return false},dateLib.isBatchExpiredOnDeviceDate
    );
  const target={files:[{name:'live-stock.xlsx'}],value:'selected'};
  importer.run({target});
  return {get state(){return importer.getState()},toasts,get pending(){return pending},get saves(){return saves}};
}
function testExcelImportExpiredCountAndConfirmation(){
  const imported=createExcelImport('2027-01-01');
  assert.ok(imported.pending);
  assert.equal(imported.pending.items.length,1);
  assert.equal(imported.pending.items[0].productName,'Vaccine A');
  assert.equal(imported.pending.items[0].batchNumber,'VAC-OLD');
  assert.equal(imported.saves,0);
  imported.pending.onConfirm();
  assert.equal(imported.saves,1);
  assert.equal(imported.state.batches.length,1);
  assert.match(imported.toasts.at(-1),/1 expired/);
}
function testExpiryTodayExistingBehaviourUnaffected(){
  const status=extract('function expiryStatus(batch){','\n  function qtySum');
  assert.ok(status.includes("if(n===0)return {key:'critical',label:'Expires today'}"));
  assert.ok(status.includes("if(n<0)return {key:'expired',label:'Expired'}"));
}
for(const [name,test] of [
  ['Device-local date at midnight, yesterday/today/tomorrow and month/year final-day rules',testDeviceLocalExpiryBoundaries],
  ['Android in-app expired dialog identifies batches, preserves Cancel and de-duplicates Confirm',testInAppDialogCancelAndDoubleConfirm],
  ['Manual add cancellation/confirmation and today/tomorrow behaviour',testAddBatchCancelConfirmAndNoWarningForTodayTomorrow],
  ['CSV import expired count and confirm/cancel behaviour',testLiveCsvImportExpiredCountAndConfirmCancel],
  ['Excel import expired count and confirmation',testExcelImportExpiredCountAndConfirmation],
  ['Existing Expires today status remains unchanged',testExpiryTodayExistingBehaviourUnaffected]
]){
  test();
  process.stdout.write('PASS  '+name+'\n');
}
process.stdout.write('All expired-batch confirmation regression tests passed.\n');
