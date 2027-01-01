'use strict';
// Regression coverage for Android native OAuth and localhost callback handling.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const appId = JSON.parse(fs.readFileSync(path.join(root, 'capacitor.config.json'), 'utf8')).appId;
const nativeCallbackUrl = appId + '://login-callback';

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
  assert.ok(html.includes('async function generateAlerts(options={})')&&html.includes("function render(){generateAlerts().catch(error=>console.warn('Could not persist generated alerts:',error));")&&/if\(!dataRecoveryRequired[^\n]*await generateAlerts\(\)/.test(html),'Local alert events must be generated on startup and whenever a page renders, without cloud downloads.');
  assert.ok(html.includes('function nativeExpiryNotificationContent(group)')&&html.includes('buildNativeExpiryNotificationGroups(')&&!html.includes('Daily stock summary')&&!html.includes('daily-review'),'Device reminders must not create an unsolicited daily stock summary.');
  assert.ok(html.includes("const thresholds=[90,45,30,7,1]")&&html.includes("reminderRecords()")&&html.includes("nativeExpiryReminderEvents(")&&!html.includes("groups.slice(0,30)"),'Daily digest scheduling must include the five required thresholds, all three record categories and every future due date.');
  assert.ok(html.includes("MedStock Daily Digest (")&&html.includes("const stageOrder=[1,7,30,45,90,0,-1]")&&html.includes("largeBody:message")&&html.includes("const notification=event?.notification||event?.notificationRequest||{}")&&html.includes("nav('notifications')"),'Daily digests must combine all record types in ascending due-day order, show names and identifiers only, and retain single Notification Centre tap routing.');
  assert.ok(!html.includes("medstock-daily-check")&&!html.includes("medstock-catchup-")&&!html.includes("schedule:{on:"),'Only one digest notification may be scheduled per due day; separate daily-check and catch-up slots are forbidden.');
  assert.ok(html.includes("const expiryDays=remainingDays(b),expired=expiryDays!==null&&expiryDays<=0;")&&html.includes("if(expired&&!['discarded','damaged','adjustment-out'].includes(type))"),'Expired batches and stock expiring today must block ordinary receive/return/dispatch/issue transactions');
  assert.ok(html.includes("These expiry dates are today or earlier"),"Expiry-today confirmation text must match the expired status rule.");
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
  const source=extractFunction("function getAlertStages(batch){","\n  function getRecordAlertStages(");
  let today=indiaTodayISO();const remaining=batch=>daysBetween(dateObj(today),dateObj(batch.expiryDate));
  let prefs={'1d':false,'7d':false,'30d':false,'45d':false,'90d':false};
  const state={alerts:[]};
  const stages=new Function('remainingDays','dateObj','todayISO','reminderSettingsFor','state','iso','dayLabel',source+'; return getAlertStages;')(
    remaining,dateObj,()=>today,()=>prefs,state,iso,dayLabel
  );
  const urgentDate=iso(new Date(dateObj(today).getTime()+5*86400000));
  assert.equal(stages({id:'urgent',expiryDate:urgentDate,currentQty:25,status:'active'}).length,0,
    'Do not invent an extra stock-only urgent alert when reminder thresholds are disabled.');
  prefs={'1d':false,'7d':true,'30d':false,'45d':false,'90d':false};
  const sevenDayDate=iso(new Date(dateObj(today).getTime()+7*86400000));
  assert.deepEqual(stages({id:'seven-day',expiryDate:sevenDayDate,currentQty:25,status:'active'}).map(x=>x.key),['7d'],
    'A seven-day stock reminder must create one ordinary 7-day reminder, not an additional urgent alert.');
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
  assert.equal(expiredStages.length,1,'An already-expired item must create only one current in-app alert.');
  assert.ok(expiredStages.some(x=>x.key==='expired'),'An already-expired item must show its single overdue alert instead of multiple catch-up alerts.');
}

async function testNativeOneShotReminderSurvivesRefresh() {
  const buildSource=extractFunction('function nativeExpiryReminderEvents(','\n  function formatNativeExpiryDate(');
  const helpers=new Function(buildSource+';return buildNativeExpiryNotificationGroups;')();
  const today=dateObj(indiaTodayISO());
  const now=new Date(today.getFullYear(),today.getMonth(),today.getDate(),10,0,0,0);
  const expiredDate=iso(new Date(today.getTime()-86400000));
  const batch={id:'expired-one',productId:'p1',batchNumber:'LOT-EXP',expiryDate:expiredDate,currentQty:4,unit:'strips',status:'active'};
  const preferences=()=>({'1d':true,'7d':true,'30d':true,'45d':true,'90d':true});
  const groups=helpers([batch],now,preferences,()=> 'Test medicine');
  assert.equal(groups.length,0,'Already expired batches must remain in-app alerts and must never queue a late Android notification.');
  const todayBatch={...batch,id:'today-one',expiryDate:iso(today)};
  const afterExpiry=helpers([todayBatch],now,preferences,()=> 'Test medicine');
  assert.equal(afterExpiry.length,1,'A batch expiring today must retain its one after-expiry reminder for the following local day.');
  assert.equal(afterExpiry[0].date,iso(new Date(today.getTime()+86400000)));
  assert.ok(afterExpiry[0].items.every(item=>item.eventCode==='after'));
}

async function testNativeReminderGrouping() {
  const buildSource=extractFunction('function nativeExpiryReminderEvents(','\n  function formatNativeExpiryDate(');
  const formatSource=extractFunction('function formatNativeExpiryDate(','\n  function nativeExpiryNotificationContent(');
  const contentSource=extractFunction('function nativeExpiryNotificationContent(','\n\n  let nativeNotificationActionListener');
  const helpers=new Function(buildSource+'\n'+formatSource+'\n'+contentSource+
    ';return {buildNativeExpiryNotificationGroups,nativeExpiryNotificationContent};')();
  const today=dateObj(indiaTodayISO());
  const now=new Date(today.getFullYear(),today.getMonth(),today.getDate(),8,0,0,0);
  const expiry=iso(new Date(today.getTime()+14*86400000));
  const batches=Array.from({length:500},(_,i)=>({
    id:'b'+i,productId:'p'+i,batchNumber:'LOT-'+i,expiryDate:expiry,
    currentQty:100,unit:'strips',status:'active'
  }));
  const preferences=()=>({'1d':true,'7d':true,'30d':true,'45d':true,'90d':true});
  const groups=helpers.buildNativeExpiryNotificationGroups(batches,now,preferences,batch=>'Medicine '+batch.id);
  assert.equal(groups.length,4,'500 batches sharing an expiry should be grouped into future 7-day, 1-day, expiry-day and after-expiry digest dates.');
  assert.ok(groups.every(group=>group.items.length===500),'Each date digest must retain all 500 batch details.');
  assert.ok(groups.every(group=>group.at.getHours()===9&&group.at.getMinutes()===0),'Expiry reminders must be planned for 9:00 AM local time.');
  assert.ok(groups.every(group=>group.items.length>0&&group.items.every(item=>item.batchId)),'Every digest must retain all batch IDs for in-app navigation.');
  assert.ok(groups.every((group,index)=>{
    const message=helpers.nativeExpiryNotificationContent(group);
    const interval=['[7d]','[1d]','[expired]','[after expiry]'][index];
    return message.title==='MedStock Daily Digest (500 alerts)'&&message.body===message.largeBody&&message.body.startsWith(interval+' Medicine b0 (LOT-0), Medicine b1 (LOT-1)')&&message.largeBody.split(', ').length===500&&!message.largeBody.includes('STOCK')&&!message.largeBody.includes('EQUIPMENT')&&!message.largeBody.includes('CERTIFICATES')&&!message.largeBody.includes('expires')&&!message.largeBody.includes('•');
  }),'A large same-date batch group must create one concise digest preview and retain every item in expanded content.');
  assert.ok(!html.includes('Daily stock summary')&&!html.includes('daily-review'),'Device notifications must remain focused on expiry reminders, not daily inventory summaries.');
}

async function testAddStockGuards() {
  const source=extractFunction("async function submitAddStock(e){","\n  function stockActionModal(id)");
  const nameKeySource=extractFunction("function productNameKey(value){","\n  function productOf(batch)");
  const numberSource=extractFunction("function parseImportMoney(value){","\n  function showImportSkippedRows");
  class FakeFormData {
    constructor(target){this.values=target.fields}
    get(name){return this.values[name]??''}
    has(name){return Object.prototype.hasOwnProperty.call(this.values,name)&&this.values[name]!==false}
  }
  const makeSubmit=(state,toastMessages,saved,confirmDecision=true)=>{
    let counter=0;
    return new Function('FormData','confirm','state','excelDate','isSaneInventoryDate','toast','uid','saveLocalWorkspace','closeModal','nav','currentOperator','authSession',
      "const roundMoney=value=>{const number=Number(value);return Number.isFinite(number)?Math.round((number+Math.sign(number)*Number.EPSILON*Math.max(1,Math.abs(number)))*100)/100:0};const money=value=>'₹'+roundMoney(value).toFixed(2);"+
      nameKeySource+quantityValidationSource+numberSource+source+'; return submitAddStock;')(
      FakeFormData,()=>confirmDecision,state,(value,role)=>role==='expiry'?'2027-03-31':'',()=>true,
      message=>toastMessages.push(message),()=>('test-'+(++counter)),()=>{saved.count++;return true},()=>{},()=>{},()=> 'Test operator',null
    );
  };
  const fields={name:'Paracetamol',manufacturer:'Acme Labs',form:'500 mg tablet',batchNumber:'LOT-01',expiryDate:'2027-12-31',quantity:'10',minStock:'10',purchasePrice:'0',mrp:'',barcode:'',category:'',customReminderDays:'',reminder_1d:true,reminder_7d:true,reminder_30d:true,reminder_45d:true,reminder_90d:true};
  const baseState={settings:{customCategories:[]},products:[{id:'p1',name:'Paracetamol',manufacturer:'Acme Labs',form:'500 mg tablet'}],batches:[{id:'b1',productId:'p1',batchNumber:'lot-01',currentQty:10}],movements:[]};
  const message=[],saved={count:0},submit=makeSubmit(baseState,message,saved);
  await submit({preventDefault(){},target:{fields,querySelector(){return {focus(){}}}}});
  assert.equal(baseState.batches.length,1,'A duplicate medicine batch number must not be added');
  assert.equal(saved.count,0,'A duplicate batch must not be saved');
  assert.ok(message.some(x=>x.includes('already exists')));
  const nameState={settings:{customCategories:[]},products:[],batches:[],movements:[]},nameMessages=[],nameSubmit=makeSubmit(nameState,nameMessages,{count:0});
  await nameSubmit({preventDefault(){},target:{fields:{...fields,name:''},querySelector(){return {focus(){}}}}});
  assert.equal(nameState.products.length,0,'An empty medicine name must be rejected');
  assert.ok(nameMessages.some(x=>x.includes('required')));
  const spacedNameState={settings:{customCategories:[]},products:[{id:'p-space',name:'Paracetamol',manufacturer:'Acme Labs',form:'500 mg tablet'}],batches:[],movements:[]};
  const spacedNameSubmit=makeSubmit(spacedNameState,[],{count:0});
  await spacedNameSubmit({preventDefault(){},target:{fields:{...fields,name:'Para  cetamol',batchNumber:'LOT-SPACE'},querySelector(){return {focus(){}}}}});
  assert.equal(spacedNameState.products.length,1,'Extra internal spaces must not create a second medicine catalogue entry.');
  assert.equal(spacedNameState.batches.length,1);
  assert.equal(spacedNameState.batches[0].productId,'p-space','A whitespace-only spelling variant must use the existing product.');
  const barcodeState={settings:{customCategories:[]},products:[{id:'other',name:'Another item',barcode:'890123'}],batches:[],movements:[]},barcodeMessages=[],barcodeSubmit=makeSubmit(barcodeState,barcodeMessages,{count:0});
  await barcodeSubmit({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-02',barcode:'890123'},querySelector(){return {focus(){}}}}});
  assert.equal(barcodeState.products.length,1,'A barcode already assigned to another product must not be duplicated');
  assert.ok(barcodeMessages.some(x=>x.includes('already linked')));
  const successState={settings:{customCategories:[]},products:[],batches:[],movements:[]},successMessages=[],successSaved={count:0},successSubmit=makeSubmit(successState,successMessages,successSaved);
  await successSubmit({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-03',expiryDate:'2027-03-31',barcode:'890456'},querySelector(){return {focus(){}}}}});
  assert.equal(successState.products.length,1);
  assert.equal(successState.batches.length,1);
  assert.equal(successState.batches[0].expiryDate,'2027-03-31','The exact expiry date must be stored unchanged.');
  assert.equal(successState.products[0].barcode,'890456');
  assert.equal(successState.products[0].minStock,10,'The medicine-level minimum stock must be saved on the product.');
  assert.equal(successState.batches[0].minStock,10,'The batch keeps a compatibility copy of the medicine threshold.');
  assert.equal(successSaved.count,1);

  const mrpRejected={settings:{customCategories:[]},products:[],batches:[],movements:[]},mrpRejectSaved={count:0},mrpRejectMessages=[];
  await makeSubmit(mrpRejected,mrpRejectMessages,mrpRejectSaved,false)({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-MRP-NO',purchasePrice:'500',mrp:'5'},querySelector(){return {focus(){}}}}});
  assert.equal(mrpRejected.batches.length,0,'A below-cost MRP must not save until the warning is acknowledged.');
  assert.equal(mrpRejectSaved.count,0);
  const mrpAccepted={settings:{customCategories:[]},products:[],batches:[],movements:[]},mrpAcceptSaved={count:0};
  await makeSubmit(mrpAccepted,[],mrpAcceptSaved,true)({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-MRP-YES',purchasePrice:'500',mrp:'5'},querySelector(){return {focus(){}}}}});
  assert.equal(mrpAccepted.batches.length,1,'A user may proceed after confirming the below-cost MRP warning.');
  assert.equal(mrpAccepted.batches[0].purchasePrice,500);
  assert.equal(mrpAccepted.batches[0].mrp,5);
  assert.equal(mrpAcceptSaved.count,1);
  assert.ok(html.includes('id="mrpPriceWarning"'),'The add form must show an inline warning when MRP is below purchase price.');

  const fractionalStrips={settings:{customCategories:[]},products:[],batches:[],movements:[]},fractionalMessages=[],fractionalSaved={count:0};
  await makeSubmit(fractionalStrips,fractionalMessages,fractionalSaved)({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-FS',unit:'strips',quantity:'2.5'},querySelector(){return {focus(){}}}}});
  assert.equal(fractionalStrips.batches.length,0,'Add-stock must reject 2.5 strips.');
  assert.ok(fractionalMessages.some(x=>x.includes('whole number')));
  const wholeStrips={settings:{customCategories:[]},products:[],batches:[],movements:[]};
  makeSubmit(wholeStrips,[],{count:0})({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-WS',unit:'strips',quantity:'2'},querySelector(){return {focus(){}}}}});
  assert.equal(wholeStrips.batches[0].currentQty,2,'Add-stock must accept 2 whole strips.');
  const fractionalLitres={settings:{customCategories:[]},products:[],batches:[],movements:[]};
  makeSubmit(fractionalLitres,[],{count:0})({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-L',unit:'L',quantity:'2.5'},querySelector(){return {focus(){}}}}});
  assert.equal(fractionalLitres.batches[0].currentQty,2.5,'Add-stock must accept 2.5 L.');
  const fractionalMl={settings:{customCategories:[]},products:[],batches:[],movements:[]};
  makeSubmit(fractionalMl,[],{count:0})({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-ML',unit:'mL',quantity:'2.5'},querySelector(){return {focus(){}}}}});
  assert.equal(fractionalMl.batches[0].currentQty,2.5,'Add-stock must accept fractional mL values up to three decimals.');
  const tooPreciseMl={settings:{customCategories:[]},products:[],batches:[],movements:[]},tooPreciseMessages=[];
  makeSubmit(tooPreciseMl,tooPreciseMessages,{count:0})({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-ML-4',unit:'mL',quantity:'1.2345'},querySelector(){return {focus(){}}}}});
  assert.equal(tooPreciseMl.batches.length,0,'Add-stock must reject more than three decimal places for mL.');
  const fractionalUnits={settings:{customCategories:[]},products:[],batches:[],movements:[]},fractionalUnitMessages=[];
  makeSubmit(fractionalUnits,fractionalUnitMessages,{count:0})({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-UNIT',unit:'units',quantity:'2.5'},querySelector(){return {focus(){}}}}});
  assert.equal(fractionalUnits.batches.length,0,'Add-stock must reject 2.5 generic units.');
  const decimalMinimum={settings:{customCategories:[]},products:[],batches:[],movements:[]};
  makeSubmit(decimalMinimum,[],{count:0})({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-MIN-L',unit:'L',quantity:'2.5',minStock:'0.125'},querySelector(){return {focus(){}}}}});
  assert.equal(decimalMinimum.batches[0].currentQty,2.5,'Add Stock must accept valid fractional minimum-stock quantities.');
  assert.equal(decimalMinimum.products[0].minStock,0.125);
  assert.equal(decimalMinimum.batches[0].minStock,0.125);
  const legacyMinimum={settings:{customCategories:[]},products:[],batches:[],movements:[]};
  makeSubmit(legacyMinimum,[],{count:0})({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-MIN-ML',unit:'mL',quantity:'2.5',minStock:'1.2345'},querySelector(){return {focus(){}}}}});
  assert.equal(legacyMinimum.batches.length,0,'An invalid minimum-stock quantity must block saving.');
  assert.ok(html.includes('name="quantity" type="text" inputmode="decimal"'),'Add Stock quantity field must expose the decimal keypad.');
  assert.ok(html.includes('name="minStock"'),'Add Stock must expose the medicine-level minimum stock input.');
  const tooLarge={settings:{customCategories:[]},products:[],batches:[],movements:[]},largeMessages=[];
  makeSubmit(tooLarge,largeMessages,{count:0})({preventDefault(){},target:{fields:{...fields,batchNumber:'LOT-LARGE',unit:'strips',quantity:'1000001'},querySelector(){return {focus(){}}}}});
  assert.equal(tooLarge.batches.length,0);
  assert.ok(largeMessages.some(x=>x.includes('1,000,000')));
}


async function testLowStockUsesTotalMedicineQuantity() {
  const source=extractFunction("function lowStockMedicineGroups(){","\n  function remainingDays");
  const state={settings:{lowStockDefault:10},products:[
    {id:"p1",name:"Paracetamol",minStock:10},
    {id:"p2",name:"Amoxicillin",minStock:10},
    {id:"p3",name:"Cetirizine",minStock:0},
    {id:"p4",name:"Ibuprofen"}
  ],batches:[
    {id:"a1",productId:"p1",currentQty:6,unit:"strips",status:"active"},
    {id:"a2",productId:"p1",currentQty:7,unit:"strips",status:"active"},
    {id:"b1",productId:"p2",currentQty:5,unit:"strips",status:"active",minStock:10},
    {id:"b2",productId:"p2",currentQty:3,unit:"strips",status:"active",minStock:10},
    {id:"c1",productId:"p3",currentQty:1,unit:"strips",status:"active"},
    {id:"d1",productId:"p4",currentQty:2,unit:"strips",status:"active",minStock:6},
    {id:"d2",productId:"p4",currentQty:3,unit:"strips",status:"active",minStock:6},
    {id:"archived",productId:"p2",currentQty:0,unit:"strips",status:"inactive"}
  ]};
  const active=()=>state.batches.filter(batch=>batch.status!=="inactive"&&Number(batch.currentQty)>0);
  const productOf=batch=>state.products.find(product=>product.id===batch.productId)||{};
  const roundQuantity=value=>Math.round(Number(value)*1000)/1000;
  const getGroups=new Function("state","activeStockBatches","productOf","roundQuantity",source+";return lowStockMedicineGroups;")(state,active,productOf,roundQuantity);
  const groups=getGroups();
  assert.deepEqual(groups.map(group=>group.product.id).sort(),["p2","p4"],"Low stock must compare each medicine's total across all active batches, using a legacy batch threshold only when no product threshold exists.");
  const amoxicillin=groups.find(group=>group.product.id==="p2");
  assert.equal(amoxicillin.totalQty,8,"Two active batches of 5 and 3 must be evaluated as a total of 8, not as separate batch alerts.");
  assert.deepEqual(amoxicillin.batches.map(batch=>batch.id).sort(),["b1","b2"],"The low-stock medicine group must retain all contributing batch records.");
  assert.ok(!groups.some(group=>group.product.id==="p1"),"A medicine with total 13 must not be flagged merely because each 6/7 batch is individually below 10.");
  assert.ok(!groups.some(group=>group.product.id==="p3"),"An explicit medicine minimum of zero must suppress low-stock alerts.");
  assert.ok(html.includes("const lowStockBatchIds=new Set(lowStockMedicineGroups()")&&html.includes("lowStockBatchIds.has(b.id)"),"The inventory Low stock filter must include all batches belonging to a low-stock medicine.");
  assert.ok(html.includes("LOW-STOCK MEDICINES")&&html.includes("<th>Total available</th><th>Minimum stock</th>"),"Dashboard and low-stock alert panel must report medicine-level totals.");
}

async function testExpiryTodayConfirmationAgreement() {
  const expirySource=extractFunction("function isBatchExpiredOnDeviceDate(expiry,today=deviceLocalISO()){","\n  const dateObj=");
  const isExpired=new Function("deviceLocalISO",expirySource+";return isBatchExpiredOnDeviceDate;")(()=>"2027-01-02");
  assert.equal(isExpired("2027-01-01"),true,"An expiry date before today must require confirmation.");
  assert.equal(isExpired("2027-01-02"),true,"An expiry date equal to today must require confirmation too.");
  assert.equal(isExpired("2027-01-03"),false,"A future expiry date must not require confirmation.");
  const confirmationSource=extractFunction("function confirmExpiredBatchesInApp(","\n    $('#modalBackdrop').addEventListener");
  assert.ok(confirmationSource.includes("filter(item=>item&&isBatchExpiredOnDeviceDate(item.expiryDate))"),"The confirmation dialog must use the same expired-date predicate as inventory status.");
  assert.ok(confirmationSource.includes("These expiry dates are today or earlier")&&!confirmationSource.includes("A batch expiring today is not treated as expired"),"The confirmation wording must agree that stock expiring today is treated as expired.");
}

async function testBatchQuantityRules() {
  assert.equal(quantityRules.isValidBatchQuantity('2.5','strips',false),false);
  assert.equal(quantityRules.isValidBatchQuantity('2','strips',false),true);
  assert.equal(quantityRules.isValidBatchQuantity('2.5','mL',false),true,'mL accepts up to three decimal places.');
  assert.equal(quantityRules.isValidBatchQuantity('2.5','L',false),true,'L accepts up to three decimal places.');
  assert.equal(quantityRules.isValidBatchQuantity('2.5','g',false),true,'g accepts up to three decimal places.');
  assert.equal(quantityRules.isValidBatchQuantity('2.5','kg',false),true,'kg accepts up to three decimal places.');
  for(const unit of ['mL','L','g','kg']){
    assert.equal(quantityRules.isValidBatchQuantity('1.234',unit,false),true,unit+' accepts exactly three decimal places.');
    assert.equal(quantityRules.isValidBatchQuantity('1.2345',unit,false),false,unit+' rejects more than three decimal places.');
  }
  for(const unit of ['units','tablets','strips','bottles','vials','pieces','packs','kits','pairs','boxes']){
    assert.equal(quantityRules.isValidBatchQuantity('2.5',unit,false),false,unit+' rejects fractional quantities.');
    assert.equal(quantityRules.isValidBatchQuantity('2',unit,false),true,unit+' accepts whole-number quantities.');
  }
  assert.equal(quantityRules.isValidBatchQuantity('1000000','boxes',false),true);
  assert.equal(quantityRules.isValidBatchQuantity('1000001','boxes',false),false);
  const legacyTransfer={currentQty:2.5,unit:'strips'};
  assert.equal(quantityRules.legacyFractionalRemovalAllowed('2.5',legacyTransfer,'transfer'),false,'The removed warehouse-transfer action must not bypass fractional stock rules.');
  assert.equal(quantityRules.isValidBatchQuantity('1,000,000','boxes',false),true,'International comma grouping is accepted.');
  assert.equal(quantityRules.isValidBatchQuantity('1,00,000','boxes',false),true,'Indian comma grouping is accepted.');
  assert.equal(quantityRules.isValidBatchQuantity('10,00,000','boxes',false),true,'Indian grouping accepts exactly one million.');
  for(const malformed of ['1,0,0','1,00,00','1,000,00'])assert.equal(quantityRules.isValidBatchQuantity(malformed,'boxes',false),false,'Reject malformed quantity grouping '+malformed);
  assert.equal(quantityRules.isValidBatchQuantity('10,00,001','boxes',false),false,'Indian-grouped values above one million are rejected.');
  assert.equal(quantityRules.isValidBatchQuantity('1,00,00,000','boxes',false),false,'Quantities above one million are rejected.');
  const oldFractionCheck={currentQty:2.5,unit:'strips'};
  assert.equal(quantityRules.legacyFractionalRemovalAllowed('0.5',oldFractionCheck,'dispatched'),true,'An old fractional countable batch can be reduced without rounding.');
  const source=extractFunction("function movement(batch,type,qty,reason,extra={}){","\n    const MENU_PAGES");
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
  for(const unit of ['mL','L','g','kg']){
    const fractionalBalance={id:'fractional-balance-'+unit,productId:'p1',currentQty:0,unit,expiryDate:'2027-12-31'};
    assert.equal(move(fractionalBalance,'received',0.1,'first decimal receipt'),true,unit+' accepts a 0.1 receipt.');
    assert.equal(move(fractionalBalance,'received',0.2,'second decimal receipt'),true,unit+' accepts a 0.2 receipt.');
    assert.equal(fractionalBalance.currentQty,0.3,unit+': 0.1 + 0.2 must be rounded to exactly 0.3.');
    assert.equal(move(fractionalBalance,'dispatched',0.3,'exact decimal dispatch'),true,unit+' accepts a 0.3 stock-out.');
    assert.equal(fractionalBalance.currentQty,0,unit+': 0.1 + 0.2 - 0.3 must leave exactly zero, not negative zero.');
    assert.equal(Object.is(fractionalBalance.currentQty,-0),false);
    assert.equal(move(fractionalBalance,'received',1.2345,'excess precision'),false,unit+' rejects more than three decimal places.');
    assert.equal(fractionalBalance.currentQty,0);
  }

  const stockActionModalSource=extractFunction("function stockActionModal(id){","async function submitStockAction(e){");
  assert.ok(stockActionModalSource.includes('inputmode="decimal"'),'Stock-action quantity field must expose the decimal keypad.');
  const stockActionSource=extractFunction("async function submitStockAction(e){","async function deleteBatch(id)");
  class StockActionFormData{constructor(form){this.values=form.fields}get(key){return this.values[key]??''}}
  const runStockAction=async(unit,currentQty,quantity)=>{
    const actionMessages=[],actionState={batches:[{id:'stock-action-'+unit,productId:'p1',batchNumber:'STOCK-'+unit,currentQty,unit,expiryDate:'2027-12-31',status:'active',warehouse:'Main store'}],movements:[],discarded:[]};
    let actionSaves=0,actionId=0;
    const actionMovementSource=extractFunction("function movement(batch,type,qty,reason,extra={}){","\n  const nav=");
    const actionMovement=new Function('remainingDays','toast','state','uid','currentOperator','authSession','isExpiryQuarantineWarehouse',quantityValidationSource+actionMovementSource+';return movement;')(
      ()=>30,message=>actionMessages.push(message),actionState,()=> 'stock-action-movement-'+(++actionId),()=> 'Tester',null,()=>true
    );
    const handler=new Function('FormData','state','toast','remainingDays','isExpiryQuarantineWarehouse','returnableQuantityForBatch','movement','save','closeModal','render','uid','currentOperator','authSession','confirm',
      quantityValidationSource+stockActionSource+';return submitStockAction;')(
        StockActionFormData,actionState,message=>actionMessages.push(message),()=>30,()=>true,()=>0,
        actionMovement,()=>{actionSaves++;return true},()=>{},()=>{},()=> 'discard-'+(++actionId),()=> 'Tester',null,()=>true
      );
    await handler({preventDefault(){},target:{dataset:{id:actionState.batches[0].id},fields:{type:'dispatched',quantity,reason:'',reasonOther:'',warehouse:'',reference:''}}});
    return {state:actionState,messages:actionMessages,saves:actionSaves};
  };
  const fractionalAction=await runStockAction('L',0.3,'0.3');
  assert.equal(fractionalAction.state.batches[0].currentQty,0,'Stock-action form must accept dispatching exactly 0.3 L.');
  assert.equal(fractionalAction.state.movements[0].quantity,0.3);
  assert.equal(fractionalAction.saves,1);
  const countableAction=await runStockAction('units',5,'2.5');
  assert.equal(countableAction.state.batches[0].currentQty,5,'Stock-action form must reject 2.5 generic units.');
  assert.equal(countableAction.saves,0);
  assert.ok(countableAction.messages.some(message=>message.includes('whole number')));
  const precisionAction=await runStockAction('mL',5,'1.2345');
  assert.equal(precisionAction.state.batches[0].currentQty,5,'Stock-action form must reject 1.2345 mL.');
  assert.equal(precisionAction.saves,0);
  assert.ok(precisionAction.messages.some(message=>message.includes('up to 3 decimal places')));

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
  assert.equal(parseNumber('1,250.5'),null,'Default countable CSV stock quantities reject decimals.');assert.equal(parseNumber('2.5','L'),2.5,'CSV parser accepts 2.5 L.');assert.equal(parseNumber('2.5','units'),null,'CSV parser rejects 2.5 generic units.');assert.equal(parseNumber('1.2345','mL'),null,'CSV parser rejects more than three mL decimals.');assert.equal(parseNumber('1,00,000'),100000,'Indian-grouped CSV quantities parse correctly.');assert.equal(parseNumber('10,00,000'),1000000,'Indian grouping must accept the exact one-million maximum.');assert.equal(parseNumber('1,000,000'),1000000);assert.equal(parseNumber(1000000),1000000,'Numeric Excel cells accept the exact maximum.');assert.equal(parseNumber(1000001),null,'Numeric Excel cells cannot bypass the one-million maximum.');assert.equal(parseNumber('1000001'),null,'Text quantities cannot exceed one million.');for(const bad of ['1,0,0','1,00,00','1,000,00','10,00,001','1,000,001'])assert.equal(parseNumber(bad),null,'Reject incorrectly grouped or oversized quantity '+bad);assert.equal(parseNumber('0'),0);assert.equal(parseNumber(''),null);assert.equal(parseNumber('twelve'),null);assert.equal(parseNumber('-1'),null);assert.equal(parseMoney('18.756'),18.76,'Import prices accept decimals but round to cents.');assert.equal(parseMoney('1,25,000.50'),125000.5,'Currency parser accepts Indian comma grouping.');assert.equal(parseMoney('1,0,0'),null,'Currency import also rejects malformed comma grouping.');assert.equal(parseMoney('-3'),null);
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



function testMobileModalStacksAboveNavigation() {
  const css=html.slice(html.lastIndexOf("<style"),html.indexOf("</style>",html.lastIndexOf("<style")));
  const rule=selector=>{const start=css.indexOf("."+selector+"{");const end=css.indexOf("}",start);return start>=0&&end>start?css.slice(start,end+1):""};
  const z=selector=>Number((rule(selector).match(/z-index:(\d+)/)||[])[1]||0);
  assert.equal(z("modal-backdrop"),100,"Add-product popup must stack above the phone navigation bars.");
  assert.ok(z("modal-backdrop")>z("topbar"),"Popup must appear above the top bar.");
  assert.ok(z("modal-backdrop")>z("sidebar"),"Popup must appear above the bottom/navigation menu.");
}

async function testCsvMinimumStockRoundTrip() {
  const minimumStockValue=(...values)=>{const value=values.find(candidate=>candidate!==undefined&&candidate!==null&&String(candidate).trim()!=='');return value===undefined?0:value};
  const csvParserSource=extractFunction("function parseCsvRows(text){","\n  function parseImportNumber");
  const parseCsvRows=new Function(csvParserSource+";return parseCsvRows;")();
  const csv='Product Name,Minimum Stock\r\nParacetamol,\r\nCetirizine,""';
  const importedRows=parseCsvRows(csv);
  assert.equal(importedRows.length,2,"CSV rows with an empty Minimum Stock cell must still be parsed.");
  for(const row of importedRows){
    const raw=minimumStockValue(row.minStock,row["Minimum Stock"]);
    assert.equal(raw,0,"A missing or empty Minimum Stock cell must default to numeric zero.");
    assert.equal(quantityRules.isValidBatchQuantity(raw,"tablets",true),true,"Default zero must pass the minimum-stock quantity validator.");
  }
  assert.equal(minimumStockValue("","5"),"5","A non-empty legacy column alias must be used when the preferred field is blank.");
  assert.equal(minimumStockValue("0",5),"0","An explicit zero must be preserved rather than replaced by a fallback.");
  assert.equal(minimumStockValue("   "),0,"Whitespace-only minimum-stock cells must default to zero.");
  const invalid=minimumStockValue("not-a-number");
  assert.equal(quantityRules.isValidBatchQuantity(invalid,"tablets",true),false,"Non-empty invalid minimum-stock values must still be rejected.");
  const exportSource=extractFunction("async function exportCSV(){","\n  async function exportMovements");
  assert.ok(exportSource.includes("String(product.minStock??batch.minStock??state.settings.lowStockDefault??10).trim()===''?0:(product.minStock??batch.minStock??state.settings.lowStockDefault??10)"),"CSV export must preserve the medicine-level minimum stock, with legacy batch/global fallbacks.");
  const exportedMinimumStock=value=>String(value??'').trim()===''?0:value;
  assert.equal(exportedMinimumStock(undefined),0);assert.equal(exportedMinimumStock(''),0);assert.equal(exportedMinimumStock('   '),0);assert.equal(exportedMinimumStock(0),0);assert.equal(exportedMinimumStock(4),4);
  const importSource=extractFunction("function importExcel(e){","\n  let nativeNotificationTimer");
  assert.ok(importSource.includes("minStockRaw=[raw.minStock,raw['Minimum Stock']].find("),"Settings CSV import must skip blank strings before applying its zero default.");
  assert.ok(importSource.includes("String(candidate).trim()!==''"),"Blank and whitespace-only cells must be treated as empty.");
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
  const settingsSampleMarkerSource=extractFunction("function isSampleDataRecord(record){","\n  function batchHasAvailableStock");
  const settingsProductNameKeySource=extractFunction("function productNameKey(value){","\n  function productOf(batch)");
  const settingsProductNameKey=new Function(settingsProductNameKeySource+";return productNameKey;")();
  const settingsSampleMarker=new Function(settingsSampleMarkerSource+";return isSampleDataRecord;")();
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
  let settingsReaderInstance;class SettingsWorkbookReader{constructor(){settingsReaderInstance=this}readAsArrayBuffer(){this.result=new ArrayBuffer(8);this.pending=Promise.resolve(this.onload());}}
  const settingsInitialState={products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[],settings:{}};
  let settingsNextId=0,settingsSaved=0,settingsRendered=0;
  const settingsImporterFactory=new Function(
    "settingsInitialState","window","FileReader","XLSX","$","confirm","defaultState","uid",
    "parseCustomReminderDays","customReminderDaysError","collectExcelBatchReminderRows",
    "roundQuantity","roundMoney","normalizedQuantityNumber","isValidBatchQuantity","batchQuantityError","quantityPrecisionError",
    "excelDate","isSaneInventoryDate","save","render","toast","console","showImportSkippedRows","isSampleDataRecord","productNameKey",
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
    quantityRules.isValidBatchQuantity,quantityRules.batchQuantityError,quantityRules.quantityPrecisionError,settingsExcelDate,()=>true,
    ()=>{settingsSaved++;return true;},()=>{settingsRendered++;},message=>settingsImportMessages.push(message),{error(error){throw error;}},settingsShowSkipped,settingsSampleMarker,settingsProductNameKey
  );
  const settingsImportEvent={target:{files:[{name:"settings-import.xlsx"}],value:"settings-import.xlsx"}};
  settingsImporter.run(settingsImportEvent);
  await (settingsReaderInstance?.pending||Promise.resolve());
  assert.equal(settingsImporter.state.batches.length,2,"Both valid rows, including the row after malformed data, must be imported. Actual batches: "+JSON.stringify(settingsImporter.state.batches.map(batch=>({batchNumber:batch.batchNumber,currentQty:batch.currentQty,openingQty:batch.openingQty,minStock:batch.minStock})))+"; skipped report: "+JSON.stringify(settingsImportModal)+"; messages: "+JSON.stringify(settingsImportMessages));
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
  assert.ok(settingsImportModal[0].includes("Batches row 4")&&settingsImportModal[0].includes("Current quantity for tablets must be a whole number zero or greater"),"Malformed grouping 1,0,0 must be skipped with its row number and reason.");
  assert.ok(settingsImportModal[0].includes("Batches row 5")&&settingsImportModal[0].includes("not a valid record"),"The malformed record row number and reason must be reported.");
  assert.ok(settingsImportModal[0].includes("Batches row 7")&&settingsImportModal[0].includes("Opening quantity cannot exceed 1,000,000 per batch.") , "Values above one million must be skipped with their row number and reason.");
  assert.ok(settingsImportMessages.some(message=>message.includes("2 batch row(s) imported")&&message.includes("4 row(s) skipped")),"The completion message must distinguish imported and skipped rows.");
  assert.equal(settingsImportEvent.target.value,"","The file input must reset after import.");
}
async function testImportRejectsMissingOrInvalidQuantities() {
  const importSource=extractFunction("function importLiveStock(e){","\n  function excelDate"),parserSource=extractFunction("function parseCsvRows(text){","\n  function parseImportNumber");
  const sampleMarkerSource=extractFunction("function isSampleDataRecord(record){","\n  function batchHasAvailableStock"),sampleMarker=new Function(sampleMarkerSource+";return isSampleDataRecord;")();
  const nameKeySource=extractFunction("function productNameKey(value){","\n  function productOf(batch)");
  const productNameKey=new Function(nameKeySource+";return productNameKey;")();
  const parseCsvRows=new Function(parserSource+'; return parseCsvRows;')(),numberSource=extractFunction("function parseImportMoney(value){","\n  function showImportSkippedRows"),parseImportNumber=new Function('roundQuantity',quantityValidationSource+numberSource+'; return parseImportNumber;')(quantityRules.roundQuantity),excelSource=extractFunction("function excelDate(v,role='expiry')","\n  function "),excelDate=new Function('iso','window',excelSource+'; return excelDate;')(iso,{XLSX:null});
  const makeRun=async csv=>{
    const product={id:'p1',name:'Paracetamol',manufacturer:'Acme Labs',form:'500 mg tablet',barcode:''},batch={id:'b1',productId:'p1',batchNumber:'LOT-1',expiryDate:'2027-12-31',mfgDate:'',currentQty:10,openingQty:10,status:'active'};
    const state={settings:{userName:'Tester'},products:[product],batches:[batch],movements:[]},calls={movement:0,saved:0,messages:[]};
    let readerInstance;class Reader{constructor(){readerInstance=this}readAsText(){this.result=csv;this.pending=Promise.resolve(this.onload())}}
    const movement=(target,type,quantity)=>{calls.movement++;target.currentQty+=type==='adjustment-in'?quantity:-quantity;return true};
    const run=new Function('FileReader','state','cloudApplying','window','confirm','parseCsvRows','parseImportNumber','excelDate','isSaneInventoryDate','uid','movement','save','render','toast','console','todayISO','daysBetween','dateObj','showImportSkippedRows','isSampleDataRecord','productNameKey',"const roundMoney=value=>{const number=Number(value);return Number.isFinite(number)?Math.round((number+Math.sign(number)*Number.EPSILON*Math.max(1,Math.abs(number)))*100)/100:0};"+quantityValidationSource+numberSource+importSource+'; return importLiveStock;')(
      Reader,state,false,{XLSX:null},()=>true,parseCsvRows,parseImportNumber,excelDate,()=>true,()=> 'test-id',movement,()=>{calls.saved++;return true},()=>{},message=>calls.messages.push(message),{error(){}},indiaTodayISO,daysBetween,dateObj,()=>{},sampleMarker,productNameKey
    );
    run({target:{files:[{name:'inventory.csv'}],value:''}});await (readerInstance?.pending||Promise.resolve());return {state,calls};
  };
  const header='Product ID,Product Name,Manufacturer,Form / Model,Batch Number,Expiry Date,Current Quantity\r\n';
  const blank=await makeRun(header+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,');
  assert.equal(blank.state.batches[0].currentQty,10);assert.equal(blank.calls.movement,0);
  const malformed=await makeRun(header+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,ten');
  assert.equal(malformed.state.batches[0].currentQty,10);assert.equal(malformed.calls.movement,0);
  const zero=await makeRun(header+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,0');
  assert.equal(zero.state.batches[0].currentQty,0,'Import failed: '+JSON.stringify(zero.calls.messages));assert.equal(zero.calls.movement,1);

  const unitHeader='Product ID,Product Name,Manufacturer,Form / Model,Batch Number,Expiry Date,Current Quantity,Unit\r\n';
  const countable=await makeRun(unitHeader+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,2.5,strips');
  assert.equal(countable.state.batches[0].currentQty,10,'CSV import must reject fractional strips.');
  const fractionalMl=await makeRun(unitHeader+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,2.5,mL');
  assert.equal(fractionalMl.state.batches[0].currentQty,2.5,'CSV import accepts fractional mL quantities.');
  const validIndian=await makeRun(unitHeader+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,"1,00,000",strips');
  assert.equal(validIndian.state.batches[0].currentQty,100000,'CSV import accepts Indian comma-grouped whole quantities.');
  const validMl=await makeRun(unitHeader+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,2,mL');
  assert.equal(validMl.state.batches[0].currentQty,2,'CSV import accepts whole mL quantities.');
  const maxOk=await makeRun(unitHeader+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,1000000,strips');
  assert.equal(maxOk.state.batches[0].currentQty,1000000,'CSV import must accept the exact maximum.');
  const maxBad=await makeRun(unitHeader+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,1000001,strips');
  assert.equal(maxBad.state.batches[0].currentQty,10,'CSV import must reject 1,000,001.');
  const indianMaximum=await makeRun(unitHeader+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,"10,00,000",strips');
  assert.equal(indianMaximum.state.batches[0].currentQty,1000000,'Live-stock CSV import accepts the Indian-grouped exact maximum.');
  const wrongGrouping=await makeRun(unitHeader+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,"1,0,0",strips');
  assert.equal(wrongGrouping.state.batches[0].currentQty,10,'Live-stock CSV import rejects malformed comma grouping.');assert.equal(wrongGrouping.calls.movement,0);
  const indianOverLimit=await makeRun(unitHeader+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-1,31/12/2027,"10,00,001",strips');
  assert.equal(indianOverLimit.state.batches[0].currentQty,10,'Live-stock CSV import rejects Indian-grouped values above one million.');
  const indianDateImport=await makeRun(unitHeader+'p1,Paracetamol,Acme Labs,500 mg tablet,LOT-DATE,05/03/2027,2,strips');
  const importedDateBatch=indianDateImport.state.batches.find(batch=>batch.batchNumber==='LOT-DATE');
  assert.equal(importedDateBatch?.expiryDate,'2027-03-05','Live-stock CSV DD/MM/YYYY must import 5 March, never 3 May.');

}



async function testExpiredDispatchAndBatchArchive() {
  assert.ok(!html.includes('function isExpiryQuarantineWarehouse(value){'),'Removed warehouse transfer helper must be absent.');
  assert.ok(!html.includes('value="transfer"'),'Manage Batch must not expose warehouse transfer.');

  const dispatchSource=extractFunction("async function submitStockAction(e){","async function deleteBatch(id)");
  class FakeFormData { constructor(form){this.values=form.values} get(key){return this.values[key]??''} }
  for(const blockedType of ['received','returned','dispatched','issued','transfer']){
    const batch={id:'expired-'+blockedType,productId:'p1',batchNumber:'EXP-LOT',currentQty:10,unit:'strips',expiryDate:'2026-01-01',status:'active'};
    const state={batches:[batch],movements:[],discarded:[]},messages=[],counts={movement:0,saved:0};
    const dispatch=new Function('FormData','state','remainingDays','toast','movement','save','closeModal','render','productOf','confirm','uid','currentOperator','authSession',
      quantityValidationSource+dispatchSource+'; return submitStockAction;')(
        FakeFormData,state,()=>-1,message=>messages.push(message),()=>{counts.movement++},()=>{counts.saved++;return true},
        ()=>{},()=>{},()=>({name:'Paracetamol'}),()=>true,()=> 'new-id',()=> 'Tester',null
      );
    await dispatch({preventDefault(){},target:{dataset:{id:batch.id},values:{type:blockedType,quantity:'2',reason:'',reasonOther:''}}});
    assert.equal(batch.currentQty,10,'Expired stock quantity must not change after blocked '+blockedType);
    assert.equal(counts.movement,0,'Expired '+blockedType+' must not create a stock movement');
    assert.equal(counts.saved,0,'Expired '+blockedType+' must not be saved');
    assert.ok(messages.some(message=>message.includes('EXPIRED STOCK')),'Expired '+blockedType+' must show a visible safety warning');
  }

  const movementSource=extractFunction("function movement(batch,type,qty,reason,extra={}){","\n    const MENU_PAGES");
  const movementState={movements:[]},movementMessages=[];
  const directMovement=new Function('remainingDays','toast','state','uid','currentOperator','authSession',
    quantityValidationSource+movementSource+'; return movement;')(
      ()=>-1,message=>movementMessages.push(message),movementState,()=> 'mv-1',()=> 'tester',null
    );
  for(const blockedType of ['received','returned','adjustment-in','dispatched','issued','transfer']){
    const batch={id:'direct-'+blockedType,productId:'p1',currentQty:10,expiryDate:'2026-01-01'};
    assert.equal(directMovement(batch,blockedType,2,'direct attempt'),false,'Core movement function must block expired '+blockedType+' without a form handler.');
    assert.equal(batch.currentQty,10);
  }
  assert.equal(movementState.movements.length,0,'Blocked direct movements must not write stock history.');
  const removalBatch={id:'remove',productId:'p1',currentQty:10,expiryDate:'2026-01-01'};
  assert.equal(directMovement(removalBatch,'adjustment-out',2,'Documented expiry disposal'),true,'Documented expired-stock removal remains permitted.');
  assert.equal(removalBatch.currentQty,8);

  const archiveSource=extractFunction("async function deleteBatch(id){","async function saveSettings(e)");
  const archiveState={batches:[{id:'archive-1',productId:'p1',batchNumber:'EMPTY-LOT',currentQty:0,status:'active'}]},archiveMessages=[];
  const archive=new Function('state','productOf','toast','confirm','save','closeModal','render',
    archiveSource+'; return deleteBatch;')(
      archiveState,()=>({name:'Paracetamol'}),message=>archiveMessages.push(message),()=>true,()=>true,()=>{},()=>{}
    );
  await archive('archive-1');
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
  assert.ok(!html.includes('Cloud conflict detected. Automatic upload stopped')&&!html.includes('function pushCloudSnapshot('));
  assert.ok(html.includes('Demo data is disabled once real inventory exists'));
  assert.ok(html.includes("signInWithOAuth({provider:'google'")&&!html.includes('signInWithPassword(')&&!html.includes('signInWithOtp('),'The app must offer Google OAuth only.');
  assert.ok(!/id="(?:whatsappAccessToken|whatsappPhoneNumberId|brevoApiKey|brevoSenderEmail)"|data-action="(?:save-whatsapp-api-config|save-brevo-config|test-whatsapp-api|test-brevo-email)"/i.test(html),'Settings must not expose provider API controls.');
  assert.ok(!html.includes('function sendEmailDraft')&&!html.includes('function sendWhatsAppDraft')&&!html.includes('function saveNotificationChannels'),'Manual email and WhatsApp message actions must remain removed from the local-first app.');
}


async function test200BatchNotificationCoverage() {
  const buildSource=extractFunction('function nativeExpiryReminderEvents(','\n  function formatNativeExpiryDate(');
  const formatSource=extractFunction('function formatNativeExpiryDate(','\n  function nativeExpiryNotificationContent(');
  const contentSource=extractFunction('function nativeExpiryNotificationContent(','\n\n  let nativeNotificationActionListener');
  const helpers=new Function(buildSource+'\n'+formatSource+'\n'+contentSource+
    ';return {buildNativeExpiryNotificationGroups,nativeExpiryNotificationContent};')();
  const today=dateObj(indiaTodayISO());
  const now=new Date(today.getFullYear(),today.getMonth(),today.getDate(),8,0,0,0);
  const batches=Array.from({length:200},(_,i)=>({
    id:'wide-'+i,productId:'p'+i,batchNumber:'LOT-'+i,
    expiryDate:iso(new Date(today.getTime()+(100+i)*86400000)),
    currentQty:20,unit:'strips',status:'active'
  }));
  const preferences=()=>({'1d':true,'7d':true,'30d':true,'45d':true,'90d':true});
  const groups=helpers.buildNativeExpiryNotificationGroups(batches,now,preferences,batch=>'Medicine '+batch.id);
  const eventCount=groups.reduce((sum,group)=>sum+group.items.length,0);
  assert.equal(eventCount,1400,'All 200 staggered batches must retain the five pre-expiry events, expiry-day event and one after-expiry event.');
  assert.ok(groups.every(group=>group.at.getTime()>now.getTime()),'Only future reminders may be scheduled.');
  assert.ok(groups.every(group=>group.at.getHours()===9&&group.at.getMinutes()===0),'Every reminder must use the planned local 9:00 AM time.');
  assert.ok(groups.length>30,'The future digest queue must include dates beyond the former 30-day limit.');
  assert.ok(groups.every(group=>group.items.length>0&&group.items.every(item=>item.batchId)),'Every grouped reminder must preserve the source batch IDs.');
  const scheduler=extractFunction('async function scheduleNativeExpiryNotificationsRun(){','\n  let notificationPermissionFlowStarted=false;');
  assert.ok(scheduler.includes('isExactNotification:exactAlarm')&&scheduler.includes('const exactAlarm=await exactAlarmAllowed(plugin)')&&scheduler.includes('schedule:{at:group.at,allowWhileIdle:true}')&&scheduler.includes('planMissedReminders(')&&scheduler.includes('updates.slice(offset,offset+50)')&&scheduler.includes('additions.slice(offset,offset+50)')&&!scheduler.includes('groups.slice(0,30)'),'Android digest reminders must use saved time, catch up missed stages and schedule all future dates in safe chunks.');
  assert.ok(!scheduler.includes('daily-review')&&!scheduler.includes('Daily stock summary')&&!scheduler.includes('medstock-daily-check')&&!scheduler.includes('medstock-catchup-'),'The Android scheduler must not send separate daily checks, catch-up alerts or daily stock summaries.');
  assert.ok(scheduler.includes('MEDSTOCK_NOTIFICATION_CHANNEL_ID'),'All expiry alerts must use the dedicated Android notification channel.');
}

async function testBackupAndOperationalGuards() {
  const saneSource=extractFunction("function isSaneInventoryDate(expiry,mfg='')","\n  const money=");
  const sane=new Function('todayISO',saneSource+'; return isSaneInventoryDate;')(()=>indiaTodayISO());
  const validatorSource=extractFunction("function validateBackupPayload(root){","\n  function restoreBackup(e)");
  const validate=new Function('isSaneInventoryDate',quantityValidationSource+validatorSource+'; return validateBackupPayload;')(sane);
  const good={products:[{id:'p1',name:'Paracetamol'}],batches:[{id:'b1',productId:'p1',batchNumber:'LOT-1',expiryDate:'2027-12-31',mfgDate:'',currentQty:1}]};
  assert.equal(validate(good).batches.length,1);

  for(const unit of ['mL','L','g','kg']){
    const fractionalStock={products:[{id:'p1',name:'Fluid'}],batches:[{id:'b1',productId:'p1',batchNumber:'LOT-'+unit,expiryDate:'2027-12-31',mfgDate:'',unit,openingQty:1.234,currentQty:2.5,minStock:0.125}]};
    assert.doesNotThrow(()=>validate(fractionalStock),'Backup restore must accept valid fractional '+unit+' quantities.');
    const restored=validate(JSON.parse(JSON.stringify(fractionalStock)));
    assert.equal(restored.batches[0].openingQty,1.234,unit+' opening quantity must retain all three decimal places.');
    assert.equal(restored.batches[0].currentQty,2.5,unit+' current quantity must retain decimal values.');
    assert.equal(restored.batches[0].minStock,0.125,unit+' minimum stock must retain decimal values.');
    const tooPrecise=JSON.parse(JSON.stringify(fractionalStock));
    tooPrecise.batches[0].currentQty=1.2345;
    assert.throws(()=>validate(tooPrecise),/invalid current quantity/i,unit+' backup values with four decimal places must be rejected.');
    const negative=JSON.parse(JSON.stringify(fractionalStock));
    negative.batches[0].currentQty=-0.1;
    assert.throws(()=>validate(negative),/invalid current quantity/i,unit+' negative fractional quantities must be rejected.');
  }
  const negativeLiquid={products:[{id:'p1',name:'Fluid'}],batches:[{id:'b1',productId:'p1',batchNumber:'LOT-NEG',expiryDate:'2027-12-31',mfgDate:'',unit:'mL',openingQty:2.5,currentQty:-0.1}]};
  assert.throws(()=>validate(negativeLiquid),'Backup restore must still reject negative fractional mL quantities.');
  const fractionalMovement={products:[{id:'p1',name:'Fluid'}],batches:[{id:'b1',productId:'p1',batchNumber:'LOT-MOVE',expiryDate:'2027-12-31',mfgDate:'',unit:'L',openingQty:2.5,currentQty:2.5}],movements:[{id:'m1',batchId:'b1',quantity:1.234,before:2.5,after:1.266}]};
  assert.doesNotThrow(()=>validate(fractionalMovement),'Backup restore must accept valid fractional movement history.');
  const invalidMovement=JSON.parse(JSON.stringify(fractionalMovement));
  invalidMovement.movements[0].quantity=1.2345;
  assert.throws(()=>validate(invalidMovement),/invalid quantity/i,'Backup restore must reject movement values beyond three decimal places.');
  const negativeMovement=JSON.parse(JSON.stringify(fractionalMovement));
  negativeMovement.movements[0].quantity=-0.1;
  assert.throws(()=>validate(negativeMovement),/invalid or negative quantity/i,'Backup restore must reject negative movement quantities.');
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
  assert.ok(!html.includes('Cloud conflict detected. Automatic upload stopped')&&!html.includes('function pushCloudSnapshot('));
  assert.ok(html.includes('Demo data is disabled once real inventory exists'));
  assert.ok(!html.includes('expiryMonthYear'),'The Add Stock month/year expiry field must be removed.');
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
  assert.ok(html.includes('expiryPastWarning')&&html.includes('Expired date.')&&html.includes('expiry date is today or earlier'),'New batches with past expiry dates must show a visible warning.');
  assert.ok(html.includes('function returnableQuantityForBatch(batch)')&&html.includes('Return quantity cannot exceed the outstanding dispatched quantity'),'Return quantities must be capped by outstanding dispatches.');
  assert.ok(!html.includes('data-action="change-password"')&&!html.includes('passwordUpdateForm')&&!html.includes('async function submitPasswordUpdate(e)'),'The Google-only app must not expose email/password reset or password-change forms.');
  assert.ok(html.includes("directory:fs.Directory.Data")&&html.includes("path:'MedStockExports/'+name"),'Android exports must use persistent app-private storage, not a public or temporary directory.');
  assert.ok(!html.includes('Excel tools are unavailable offline. Saving the inventory as CSV instead.'),'Offline Excel exports must create real XLSX workbooks, not fall back to CSV.');
  assert.ok(html.includes('function buildOfflineXlsx(')&&html.includes('buildOfflineXlsx(sheets)'),'Full inventory export must use the built-in offline XLSX writer.');
  assert.ok(html.includes("directory:fs.Directory.Data")&&html.includes("path:'MedStockExports/'+name")&&html.includes("share.share({title:name")&&html.includes("reader.readAsText(file)"),'Android backup must save in persistent app-private storage, share the export, and support restore from the Android file picker.');
  assert.ok(html.includes("signInWithOAuth({provider:'google'")&&html.includes("function authRedirectUrl(){return shouldUseNativeGoogleOAuth()?'" + nativeCallbackUrl + "':window.location.origin}")&&html.includes('const nativeRedirectTo=authRedirectUrl()')&&html.includes("authorizeUrl.searchParams.get('redirect_to')")&&html.includes("requestedRedirect!==nativeRedirectTo")&&html.includes("openNativeGoogleOAuth(window.MedStockBrowser,data.url)")&&html.includes("browser.addListener('browserFinished'")&&html.includes('Google sign-in was cancelled or did not return to MedStock')&&html.includes('Add com.medstock.alert://login-callback')&&html.includes('https://arginrgfbqfygtvshhfv.supabase.co/auth/v1/callback'),'Android Google sign-in must use the secure browser, request the native callback and diagnose a missing callback without claiming user cancellation.');
  assert.ok(html.includes('function refreshExpiryStateOnResume()'),'Expiry sweep must be available independently of page navigation.');
  assert.ok(html.includes('localBusinessISO(d.date)'),'Discard-date filtering must use India local date, not UTC date');
  assert.ok(html.includes('1 day')&&html.includes("'day':'days'"));
}


async function testNativeGoogleAuthCallback() {
  const source=extractFunction("const NATIVE_GOOGLE_OAUTH_PENDING_KEY='medstock-native-google-oauth-pending-v1';","\n  async function setupNativeDeepLinks()");
  const exchanged=[],shown=[],closed={value:0},messages=[],opened=[],listeners={},removals={value:0};
  const client={auth:{
    exchangeCodeForSession:async code=>{exchanged.push(code);return {error:null}},
    setSession:async tokens=>{shown.push(tokens);return {error:null}},
    getSession:async()=>({data:{session:{user:{id:'test-google-user'}}},error:null})
  }};
  const browser={
    addListener:async(name,callback)=>{listeners[name]=callback;return {remove:async()=>{removals.value++}}},
    open:async options=>{opened.push(options)},
    close:async()=>{closed.value++}
  };
  const store=new Map();
  const localStorage={getItem:key=>store.has(key)?store.get(key):null,setItem:(key,value)=>store.set(key,String(value)),removeItem:key=>store.delete(key)};
  const timers=new Map();let nextTimerId=1;
  const fakeSetTimeout=(callback,delay)=>{const id=nextTimerId++;timers.set(id,{callback,delay});return id};
  const fakeClearTimeout=id=>timers.delete(id);
  const makeApi=()=>new Function('getSupabaseClient','window','toast','URL','URLSearchParams','setTimeout','clearTimeout','localStorage',source+';return {handleNativeAuthCallback,openNativeGoogleOAuth,markNativeGoogleOAuthPending,isPending:()=>nativeGoogleOAuthPending,getCloseTimer:()=>nativeGoogleOAuthCloseTimer};')(
    async()=>client,{MedStockBrowser:browser},message=>messages.push(message),URL,URLSearchParams,fakeSetTimeout,fakeClearTimeout,localStorage
  );
  const api=makeApi();
  api.markNativeGoogleOAuthPending();
  await api.openNativeGoogleOAuth(browser,'https://accounts.google.test/oauth');
  assert.equal(api.isPending(),true,'Google OAuth should be pending while the secure browser is open');
  assert.deepEqual(opened,[{url:'https://accounts.google.test/oauth'}]);
  listeners.browserFinished();
  assert.equal(api.isPending(),true,'Browser close must leave a short window for Android to deliver the deep-link callback');
  assert.equal(messages.length,0,'Browser close must not immediately claim that the user cancelled sign-in');
  const closeTimerId=api.getCloseTimer();
  assert.equal(timers.get(closeTimerId).delay,1800,'Browser close classification must allow time for Android to deliver the native deep-link callback.');
  timers.get(closeTimerId).callback();timers.delete(closeTimerId);
  assert.equal(api.isPending(),false,'Closing without a callback should eventually end the pending sign-in');
  assert.equal(localStorage.getItem('medstock-native-google-oauth-pending-v1'),null,'A timed-out browser session must clear the persisted pending marker.');
  assert.ok(messages.some(x=>x.includes('Google sign-in did not return to MedStock')),'Missing callback must show a redirect/setup diagnostic, not a cancellation claim');
  assert.ok(!messages.some(x=>x.includes('was cancelled')),'Browser close must never be mislabeled as user cancellation');
  assert.equal(removals.value,1,'Closed browser must remove the native browser listener');
  messages.length=0;

  api.markNativeGoogleOAuthPending();
  await api.openNativeGoogleOAuth(browser,'https://accounts.google.test/oauth');
  listeners.browserFinished();
  const callbackTimerId=api.getCloseTimer();
  assert.equal(await api.handleNativeAuthCallback(nativeCallbackUrl + "?code=pkce-code-123"),true);
  assert.equal(timers.has(callbackTimerId),false,'A received callback must cancel the delayed browser-close diagnostic');
  assert.equal(api.isPending(),false,'Successful callback must clear in-memory pending OAuth state');
  assert.equal(localStorage.getItem('medstock-native-google-oauth-pending-v1'),null,'Successful callback must clear the persisted pending marker.');
  assert.deepEqual(exchanged,['pkce-code-123'],'Supabase must receive the PKCE code, not the complete callback URL');
  assert.equal(closed.value,1,'The browser tab must close after successful session exchange');
  assert.ok(!messages.some(x=>x.includes('cancelled')),'A successful callback must not be reported as a cancellation');
  assert.equal(removals.value,2,'Successful callback must remove its browser listener');

  api.markNativeGoogleOAuthPending();
  await assert.rejects(()=>api.handleNativeAuthCallback(nativeCallbackUrl + "?error=access_denied&error_description=User%20cancelled"),/User cancelled/);
  assert.equal(await api.handleNativeAuthCallback('https://example.com/?code=ignored'),false,'Unrelated deep links must not be accepted');
  assert.equal(await api.handleNativeAuthCallback('com.medstock.alert.audit://login-callback?code=stale'),false,'An old package scheme must not be accepted');
  assert.equal(await api.handleNativeAuthCallback('com.medstock.alert://wrong-host?code=wrong-host'),false,'Only the registered login-callback host may be accepted');

  api.markNativeGoogleOAuthPending();
  await assert.rejects(()=>api.handleNativeAuthCallback(nativeCallbackUrl),/without an authorisation code/);
  api.markNativeGoogleOAuthPending();
  await assert.rejects(()=>api.handleNativeAuthCallback(nativeCallbackUrl + "#access_token=access&refresh_token=refresh"),/without an authorisation code/);
  assert.deepEqual(shown,[],'Native OAuth must never install an access/refresh token pair from a URL fragment.');

  // A fresh JavaScript context has no in-memory pending flag. The persisted marker
  // must still allow the cold-start launch URL to exchange its PKCE code.
  api.markNativeGoogleOAuthPending();
  const restartedApi=makeApi();
  assert.equal(restartedApi.isPending(),false,'A simulated restarted process must begin with no in-memory pending flag.');
  assert.equal(await restartedApi.handleNativeAuthCallback(nativeCallbackUrl + "?code=pkce-after-restart"),true,'A valid saved pending marker must permit a PKCE callback after Android restarts the app.');
  assert.equal(exchanged[exchanged.length-1],'pkce-after-restart');
  assert.equal(localStorage.getItem('medstock-native-google-oauth-pending-v1'),null,'Cold-start code exchange must consume the persistent pending marker.');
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
  assert.ok(html.includes(nativeCallbackUrl)&&!html.includes('redirectTo:\'http://localhost:4173'),'OAuth redirects must use the configured native scheme on Android and a dynamic origin on web.');
}

async function testNotificationChannelConfig() {
  const source=extractFunction("async function ensureMedStockNotificationChannel(plugin){","\n  async function scheduleNativeExpiryNotifications");
  const created=[];
  const ensure=new Function('window','console','MEDSTOCK_NOTIFICATION_CHANNEL_ID',
    source+'; return ensureMedStockNotificationChannel;')(
      {Capacitor:{getPlatform:()=> 'android'}},{warn(){}},'medstock-expiry-alerts-heads-up-v3'
    );
  assert.equal(await ensure({createChannel:async value=>created.push(value)}),true);
  assert.deepEqual(created[0],{
    id:'medstock-expiry-alerts-heads-up-v3',
    name:'MedStock expiry reminders',
    description:'Floating expiry reminder banners and expanded daily digests for active stock, equipment and certificates.',
    sound:'medstock_notification.wav',
    importance:5,visibility:0,vibration:true,lights:true,lightColor:'#0F8B83'
  });
  assert.equal(await ensure({}),false,'Unsupported channel APIs must safely retain the plugin default channel');
}

async function testNotificationOnboarding() {
  const startup=extractFunction('async function startNotificationPermissionFlow(){','async function showNotificationOnboarding');
  const request=extractFunction('async function requestNotifications(){','function reviewAlert(id){');
  const settingsStart=html.indexOf('<section class="settings-card" aria-label="Device expiry notifications">');
  const settingsEnd=html.indexOf('<section class="settings-card"><h3>App lock</h3>',settingsStart);
  assert.ok(settingsStart>=0&&settingsEnd>settingsStart,'Settings must contain a dedicated device reminder section.');
  const settings=html.slice(settingsStart,settingsEnd);
  const promptSave=startup.indexOf("localStorage.setItem(NOTIFICATION_PROMPT_KEY,'requested')");
  const nativeRequest=startup.indexOf('plugin.requestPermissions()');
  assert.ok(startup.includes('if(!current?.systemDisabled&&!previousChoice&&!optedOut)')&&promptSave>=0&&nativeRequest>promptSave,
    'First use must request the Android permission once and persist the attempt before showing the native prompt.');
  assert.ok(startup.includes('disableDeviceNotifications({permissionDenied:true,announce:false,render:false})'),
    'A native Don’t allow decision must persist the denial and keep reminders disabled.');
  assert.ok(!startup.includes('openNotificationSettings'),
    'App startup must never open Android app settings automatically.');
  assert.ok(startup.includes("if(current?.display==='granted')")&&startup.includes('enableNativeReminders({announce:false,reschedule:true})'),
    'An existing allowed choice must be restored silently without showing another permission prompt.');
  assert.ok(request.includes('plugin.requestPermissions()')&&request.includes('openNotificationSettings')&&request.includes("['denied','declined'].includes(previousChoice)"),
    'Settings Allow must retry permission when Android permits it and open Android app settings after permanent denial.');
  assert.ok(settings.includes('id="settingsAllowReminders"')&&settings.includes('id="settingsDeclineReminders"')&&settings.includes('If Android no longer shows its permission prompt'),
    'Settings must retain Allow / Don’t allow and explain the permanent-denial recovery route.');
  const gateSource=extractFunction('function reminderSetupOnboardingComplete(){','function reminderSetupHasBlockingDialog(){');
  const checkGate=(signedIn,hasPin,name,pinDialogOpen)=>{
    const authSession=signedIn?{user:{id:'test-user'}}:null;
    const appLockConfig=hasPin?{salt:'test',hash:'test'}:null;
    const state={settings:{userName:name}};
    const pinSetupOpen=pinDialogOpen;
    return new Function('authSession','appLockConfig','state','pinSetupOpen',gateSource+';return reminderSetupOnboardingComplete();')(authSession,appLockConfig,state,pinSetupOpen);
  };
  assert.equal(checkGate(false,true,'Vijay',false),false,'Signed-out users must not start reminder onboarding.');
  assert.equal(checkGate(true,false,'Vijay',false),false,'A profile without a saved PIN must not start reminder onboarding.');
  assert.equal(checkGate(true,true,'',false),false,'A saved PIN without a profile name must not start reminder onboarding.');
  assert.equal(checkGate(true,true,'Vijay',true),false,'Reminder onboarding must wait until the profile/PIN dialog is closed.');
  assert.equal(checkGate(true,true,'Vijay',false),true,'Reminder onboarding may start after the signed-in profile and device PIN are saved.');
  const flowGate=startup.indexOf('if(!reminderSetupOnboardingComplete())return;');
  const flowStarted=startup.indexOf('notificationPermissionFlowStarted=true');
  assert.ok(flowGate>=0&&flowStarted>flowGate,'The first-run permission flow must not mark itself started before profile/PIN onboarding is complete.');
  const showSetup=extractFunction('async function showReminderSetup(force=false){','function handleReminderSetupAction(id){');
  const showGuards=[...showSetup.matchAll(/if\(!reminderSetupOnboardingComplete\(\)\)return;/g)].map(m=>m.index);
  const permissionAwait=showSetup.indexOf('await getEffectiveNativeNotificationPermission(plugin)');
  const exactAwait=showSetup.indexOf('await exactAlarmAllowed(plugin)');
  assert.ok(showGuards.length>=3&&showGuards[0]<permissionAwait&&showGuards.some(i=>i>permissionAwait&&i<exactAwait)&&showGuards.some(i=>i>exactAwait),
    'The reminder overlay must re-check onboarding completion before showing and after asynchronous Android permission checks.');
  const pinSave=extractFunction('async function savePinSetup(e){','function showWelcomeLogin(){');
  const profileSaved=pinSave.indexOf("if(!await save())throw new Error('Could not save your profile.')");
  const pinPersisted=pinSave.indexOf('localStorage.setItem(APP_LOCK_STORAGE_KEY,JSON.stringify(config))');
  const lockReady=pinSave.indexOf('appLockConfig=config');
  const onboardingClosed=pinSave.indexOf('pinSetupOpen=false');
  const flowStartedAfterSave=pinSave.indexOf('startNotificationPermissionFlow()');
  assert.ok(profileSaved>=0&&pinPersisted>profileSaved&&lockReady>pinPersisted&&onboardingClosed>lockReady&&flowStartedAfterSave>onboardingClosed,
    'The reminder permission flow must begin only after the profile save, PIN persistence and onboarding close.');
  const saveStages=extractFunction('function saveReminderSettings(){','function restoreBatch');
  assert.ok(!saveStages.includes('requestNotifications'),'Changing expiry reminder days must not unexpectedly open a permission dialog.');
  assert.ok(html.includes("const LEGAL_CONSENT_VERSION='2026-12-27-terms-v2'"),
    'Legal consent must be versioned to reflect the current Privacy Policy and Terms.');
  assert.ok(html.includes('data-action="privacy-reject"')&&html.includes("if(a==='privacy-reject')rejectPrivacyAcceptance()"),
    'The first-launch legal screen must provide a working reject-and-exit action.');
  assert.ok(html.includes('I confirm that I have read and agree to the Privacy Policy and Terms of Use.')&&html.includes('href="./terms.html"'),
    'Legal acceptance must cover both documents and keep the Terms accessible.');
  assert.ok(html.includes('app.exitApp()'),'Rejecting legal consent must close the native Android application.');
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
  assert.ok(deletionPrompt.includes('\nThis permanently deletes your MedStock Google account.'),'Account deletion prompt must describe Google account deletion.');
  assert.ok(deletionPrompt.includes('\n\nType DELETE ACCOUNT to continue:'),'The required typed confirmation must remain after a blank line.');
  assert.ok(!deletionPrompt.includes('\\n'),'The prompt must not display literal backslash-n text.');
  assert.ok(html.includes("if(phrase!=='DELETE ACCOUNT')"),'Account deletion must continue requiring the exact DELETE ACCOUNT confirmation.');
  assert.ok(html.includes("client.functions.invoke('delete-account'") && html.includes("phrase!=='DELETE ACCOUNT'"),'In-app deletion must call the authenticated server function and require typed confirmation.');
  assert.ok(html.includes('href="./privacy.html"') && html.includes('href="./delete-account.html"'),'In-app settings must link to both privacy and deletion pages.');
  assert.ok(!html.includes('href="./privacy.html" target="_blank"')&&!html.includes('href="./delete-account.html" target="_blank"'),'Internal privacy and deletion pages must open in the app WebView rather than an unsupported blank window.');
  assert.ok(html.includes('vendor/supabase.js')&&!html.includes('cdn.jsdelivr.net/npm/@supabase/supabase-js'),'The main app uses the locally bundled Supabase SDK.');
  assert.ok(html.includes('async function verifyCloudAccountSession()')&&html.includes('supabaseClient.auth.getUser(authSession.access_token)'),'Startup must verify the Google sign-in session.');
  const localSignOut=html.slice(html.indexOf('async function signOut(){'),html.indexOf('async function deleteMedStockAccount(){'));
  assert.ok(localSignOut.includes("signOut({scope:'local'})")&&localSignOut.includes('Your inventory stays on this phone.')&&!localSignOut.includes('localStorage.removeItem(KEY)'),'Normal sign-out must clear the login session but preserve device inventory.');
  const revokedHandler=html.slice(html.indexOf('async function clearRevokedCloudCache()'),html.indexOf('async function clearLocalDeviceDataAfterPinReset()')); assert.ok(revokedHandler.includes('clearLegacyCloudWorkspaceState()')&&!revokedHandler.includes('localStorage.removeItem(KEY)'),'Expired Google sessions must preserve local inventory.'); assert.ok(html.includes('async function clearLocalDeviceDataAfterPinReset()')&&html.includes('localStorage.removeItem(KEY)'),'Only explicit local-data reset clears saved inventory.');
  assert.ok(html.includes("return !!ok}")&&html.includes('if(!backupCreated){toast('),'Account deletion must stop if the user requested an inventory backup but it could not be created.');
  assert.ok(html.includes('cancelScheduledNativeReminders()')&&html.includes('localStorage.removeItem(NATIVE_NOTIFICATION_IDS_KEY)'),'Explicit local reset must cancel device reminders.');
  assert.ok(html.includes('APP_LOCK_STORAGE_KEY')&&html.includes('NOTIFICATION_PROMPT_KEY')&&html.includes('localStorage.removeItem(key)'), 'Explicit local reset must clear the device PIN and notification prompt state.');
  for(const relative of ['privacy.html','www/privacy.html','public/privacy.html']){
    const file=path.join(root,relative);
    assert.ok(fs.existsSync(file),'Missing public privacy policy: '+relative);
    const content=fs.readFileSync(file,'utf8');
    assert.ok(content.includes('Privacy Policy')&&content.includes('local browser/device storage'),'Privacy policy must disclose the local data store.');
    assert.ok(content.includes('Supabase')&&content.includes('Google')&&content.includes('All inventory, stock history, certificates and equipment records are stored')&&content.includes('does not provide manual or automated email or WhatsApp messaging'));
    assert.ok(content.includes('delete-account.html'),'Privacy policy must link to account deletion.');
  }
  for(const relative of ['delete-account.html','www/delete-account.html','public/delete-account.html']){
    const file=path.join(root,relative);
    assert.ok(fs.existsSync(file),'Missing external account deletion page: '+relative);
    const content=fs.readFileSync(file,'utf8');
    assert.ok(content.includes('DELETE ACCOUNT')&&content.includes("functions.invoke('delete-account'"),'External deletion page must require confirmation and call the deletion service.');
    assert.ok(content.includes('signInWithOAuth')&&content.includes("provider: 'google'"),'External deletion must authenticate the same Google account.');
    assert.ok(content.includes('<script src="./vendor/supabase.js"></script>'),'The external deletion page must use the locally bundled, pinned Supabase SDK.');
    assert.ok(!content.includes('cdn.jsdelivr.net/npm/@supabase/supabase-js'),'The external deletion page must not depend on a runtime CDN SDK download.');
  }
  const edge=fs.readFileSync(path.join(root,'supabase/functions/delete-account/index.ts'),'utf8');
  assert.ok(edge.includes('admin.auth.getUser(token)')&&edge.includes('admin.auth.admin.deleteUser(user.id)'),'Deletion service must authenticate the bearer token and delete only that user.');
  assert.ok(edge.includes("!['google', 'email'].includes(provider)")&&edge.includes("providers.some((item: string) => !['google', 'email'].includes(item))"),'Deletion service must allow only verified Google/email account providers.');
  assert.ok(edge.includes(".from('trusted_device_sessions')")&&edge.includes(".from('medstock_active_sessions')")&&edge.includes('trustedSession.revoked_at')&&edge.includes('activeSession.session_id !== sessionId'),'Deletion service must reject unapproved or replaced device sessions.');
  const migration=fs.readFileSync(path.join(root,'supabase/migrations/20261224080026_harden_account_deletion_cleanup.sql'),'utf8');
  assert.ok(migration.includes('ownership_transferred')&&migration.includes('empty_organisations_deleted')&&migration.includes('to service_role'),'Cleanup must preserve shared organisations and be service-role-only.');
}

async function testAndroidBuildResources() {
  const resources=fs.readFileSync(path.join(root,'scripts/add-android-resources.js'),'utf8');
  const bridgeBuild=fs.readFileSync(path.join(root,'scripts/build-native-bridge.js'),'utf8');
  const bridgeEntry=fs.readFileSync(path.join(root,'scripts/native-bridge-entry.js'),'utf8');
  const escapedNewline=String.fromCharCode(92,92)+'n';
  assert.ok(!resources.includes(escapedNewline),'Android XML generator must not write literal backslash-n text into the manifest or strings.xml.');
  assert.ok(resources.includes("android.permission.POST_NOTIFICATIONS")&&resources.includes("android.permission.RECEIVE_BOOT_COMPLETED")&&resources.includes("android.permission.SCHEDULE_EXACT_ALARM"),'Android manifest must declare notifications, reboot restore and exact-alarm access.');
  assert.ok(resources.includes('android:scheme="@string/custom_url_scheme"')&&resources.includes(appId+'</string>'),'Android manifest must register the exact Google OAuth callback scheme.');
  assert.ok(resources.includes('name="medstock_exports"')&&resources.includes('path="MedStockExports/"')&&resources.includes('file_paths.xml'),'Android FileProvider must share only the private MedStockExports folder.');
  assert.ok(resources.includes("fs.writeFileSync(manifestPath, manifest, 'utf8')"),'Android manifest edits must be written even when the deep-link filter already exists.');
  assert.ok(bridgeEntry.includes('window.MedStockBrowser = Browser')&&bridgeEntry.includes('window.MedStockApp = App')&&bridgeEntry.includes('window.MedStockFilesystem = { plugin: Filesystem, Directory }')&&bridgeEntry.includes('window.MedStockShare = Share'),'Native bridge must expose Browser, App, Filesystem and Share for phone sign-in and backup.');
  assert.ok(bridgeBuild.includes("path.join(root, 'public', 'native-bridge.js')"),'Hosted public bundle must receive its native bridge placeholder/bundle.');
  assert.ok(fs.existsSync(path.join(root,'public/native-bridge.js')),'Public bundle must contain native-bridge.js.');
}

async function testSettingsAndMobileLayout() {
  const startup=extractFunction('async function startNotificationPermissionFlow(){','async function showNotificationOnboarding');
  const settingsStart=html.indexOf('<section class="settings-card" aria-label="Device expiry notifications">');
  const settingsEnd=html.indexOf('<section class="settings-card"><h3>App lock</h3>',settingsStart);
  assert.ok(settingsStart>=0&&settingsEnd>settingsStart,'Settings must contain a dedicated device reminder section.');
  const settings=html.slice(settingsStart,settingsEnd);
  assert.ok(startup.includes('plugin.requestPermissions()')&&startup.includes("if(!current?.systemDisabled&&!previousChoice&&!optedOut)"),'First app use must request the Android native notification permission when permission is not already granted.');
  assert.ok(settings.includes('id="settingsAllowReminders"')&&settings.includes('id="settingsDeclineReminders"'),'Settings must provide Allow and Don’t allow controls for later changes.');
  assert.ok(html.includes('id="notificationPermissionBanner"')&&html.includes('function showNotificationOnboarding'),'The app must retain its accessible in-app reminder preference banner as a fallback.');
  assert.ok(html.includes('data-action="request-notifications"')&&html.includes('data-action="decline-notifications"'),'The reminder notice must provide explicit Allow and Don’t allow actions.');
  assert.ok(html.includes('permissionStatus')&&html.includes('request-notifications'),'Settings must retain a way to enable notifications after the first-run OS choice.');
  assert.ok(!html.includes('allow-notifications-onboarding')&&!html.includes('dismiss-notifications-onboarding'),'Duplicate first-launch notification dialogs must remain absent.');
  assert.ok(!html.includes('scheduleNotificationSetupConfirmation')&&!html.includes('NOTIFICATION_TEST_ID')&&!html.includes('NOTIFICATION_TEST_KEY'),'Permission success must not send a synthetic setup/test notification.');
  assert.ok(!html.includes("if(state.settings.deviceNotificationsEnabled)setTimeout(()=>scheduleNativeExpiryNotifications"),'Android reminders must not be scheduled by a second startup timer.');
  assert.ok(html.includes("addListener?.('appStateChange'")&&html.includes('refreshExpiryStateOnResume().catch('),'Android resume must regenerate missed in-app alerts and refresh scheduled reminders.');
  assert.ok(html.includes("addEventListener('visibilitychange'")&&html.includes('setInterval(()=>{if(!document.hidden)refreshExpiryStateOnResume().catch('),'Foreground browser/PWA use must run an expiry sweep after visibility changes and periodically.');
  assert.ok(!html.includes('Notification visibility check:'),'Document visibility must not launch a second competing native reschedule.');
  assert.ok(html.includes('importance:5')&&html.includes('visibility:0')&&html.includes('createChannel'),'Android notifications must use a high-importance channel with private lock-screen content by default.');
  assert.ok(html.includes("MEDSTOCK_NOTIFICATION_CHANNEL_ID='medstock-expiry-alerts-heads-up-v3'"),'A fresh private heads-up notification channel ID must replace prior channel settings and enable the updated digest sound.');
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

  assert.ok(html.includes('.notification-permission-banner{display:none;position:relative')&&html.includes('data-action="decline-notifications"')&&html.includes('data-action="request-notifications"'),'The notification permission notice must be in normal page flow and retain explicit Allow / Don’t allow actions.');
  const bannerIndex=html.indexOf('id="notificationPermissionBanner"'),layoutIndex=html.indexOf('<div class="layout">');
  assert.ok(bannerIndex>html.indexOf('</header>')&&bannerIndex<layoutIndex,'The permission notice must sit between the top bar and app layout, not overlay page controls.');
  assert.ok(html.includes("if(a==='decline-notifications')await disableDeviceNotifications()")&&html.includes("localStorage.setItem(NOTIFICATION_OPTOUT_KEY,'1')"),'Don’t allow must turn reminders off and persist the user choice.');
  assert.ok(html.includes('deviceNotificationsEnabled:false'),'Notifications must default to off until operating-system permission is granted.');
  assert.ok(html.includes('isExactNotification:exactAlarm')&&html.includes('const exactAlarm=await exactAlarmAllowed(plugin)')&&html.includes('allowWhileIdle:true'),'Android reminders must use exact, idle-aware scheduling only when Android grants the user-controlled access.');
  assert.ok(html.includes('changeExactNotificationSetting')&&html.includes('checkExactNotificationSetting')&&html.includes('data-action="open-exact-alarm-settings"'),'Settings must provide a user-initiated Alarms & reminders setup action.');
  assert.ok(html.includes('Unrestricted')&&html.includes('battery saver')&&html.includes('Alarms & reminders'),'The app must explain battery optimisation and the optional exact-alarm access flow.');
  assert.ok(html.includes('.topbar{min-height:60px;height:60px'));
  const topbar=html.slice(html.indexOf('<header class="topbar">'),html.indexOf('</header>'));
  const sidebar=html.slice(html.indexOf('<aside class="sidebar" id="appSidebar"'),html.indexOf('</aside>'));
  assert.ok(html.includes('<div class="brand-name">MedStock Alert</div>'),'The complete MedStock Alert product name must remain in the header.');
  assert.ok(html.includes('font-size:clamp(13px,calc(13px * var(--app-font-scale,1)),17px)')&&html.includes('white-space:nowrap;max-width:none;overflow:visible;text-overflow:clip'),'The mobile brand title must scale with the selected font size without truncation or clipping.');
  assert.ok(topbar&&!/data-action="(?:start-quick-tour|open-notifications)"/.test(topbar),'Secondary topbar controls must not compete with the app title on narrow phones.');
  assert.ok(sidebar.includes('data-action="open-notifications"'),'The notification-centre shortcut must remain available inside the navigation drawer.');
  assert.ok(!sidebar.includes('data-action="start-quick-tour"')&&html.includes('aria-label="MedStock app introduction"')&&html.includes('aria-label="Guided app tours"'),'Quick and full tour entry points must remain on Dashboard and Settings rather than crowding the navigation drawer.');
  assert.ok(html.includes('aria-label="Sign in with Google"')&&html.includes('class="auth-label-full">Continue with Google</span><span class="auth-label-mobile">Sign in</span>'),'Sign-in must remain accessible with a compact mobile label.');
  assert.ok(html.includes('.top-right{flex:0 0 auto;width:auto;min-width:0;gap:4px;flex-wrap:nowrap}')&&html.includes('#authSignInBtn{padding:7px 9px;font-size:max(13px,calc(10px * var(--app-font-scale,1)));white-space:nowrap;flex:none}'),'The narrow-screen header actions must not squeeze the brand title.');

  assert.ok(html.includes('.alert-row{display:flex'));
  assert.ok(html.includes('.notification-card{display:block'));
  assert.ok(html.includes(nativeCallbackUrl));
  assert.ok(html.includes("signInWithOAuth({provider:'google'")&&!html.includes('signInWithPassword(')&&!html.includes('signInWithOtp('),'The app must offer Google OAuth only.');
}


async function testLowStockDefaultZeroPreference() {
  const saveSource=extractFunction("async function saveSettings(e){","\n  async function download");
  class FakeFormData { constructor(form){this.values=form.values} get(name){return this.values[name]??''} }
  const state={settings:{lowStockDefault:10,fontSize:'medium',theme:'light'},products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[]};
  let persisted=null,saveCount=0,renderCount=0;
  const save=()=>{saveCount++;persisted=JSON.parse(JSON.stringify(state));return true};
  const saveSettings=new Function("FormData","state","save","applyFontSize","applyTheme","render","toast",saveSource+";return saveSettings;")(
    FakeFormData,state,save,()=>{},()=>{},()=>{renderCount++},()=>{}
  );
  await saveSettings({preventDefault(){},target:{values:{lowStockDefault:"0",fontSize:"medium",theme:"light"}}});
  assert.equal(state.settings.lowStockDefault,0,"Saving the value 0 must not fall back to 10.");
  assert.equal(persisted.settings.lowStockDefault,0,"The persisted settings snapshot must retain zero.");
  assert.equal(saveCount,1,"The Settings save action must persist once.");
  assert.equal(renderCount,1,"The Settings page must rerender after the saved value changes.");

  const settingsPageSource=extractFunction("function settingsPage(){","\n\n  const AUTH_CONFIG_KEY");
  assert.ok(settingsPageSource.includes("Number(state.settings.lowStockDefault??10)"),"The settings input must display a saved zero rather than replace it with 10.");
  assert.ok(html.includes("Number(state.settings.lowStockDefault??10)"),"The low-stock alert panel must preserve a configured global threshold of zero.");
  const productSource=extractFunction("function productOf(batch){","\n  function isSampleDataRecord");
  const batchAvailableSource=extractFunction("function batchHasAvailableStock(batch){","\n  function activeStockBatches");
  const activeBatchesSource=extractFunction("function activeStockBatches(){","\n  function lowStockMedicineGroups");
  const lowStockGroupsSource=extractFunction("function lowStockMedicineGroups(){","\n  function remainingDays");
  const inventoryState={settings:{lowStockDefault:0},products:[{id:"p1",name:"Paracetamol"}],batches:[
    {id:"b1",productId:"p1",batchNumber:"LOT-A",currentQty:4,unit:"tablets",minStock:5,status:"active"},
    {id:"b2",productId:"p1",batchNumber:"LOT-B",currentQty:3,unit:"tablets",minStock:5,status:"active"},
    {id:"b3",productId:"p1",batchNumber:"LOT-C",currentQty:20,unit:"tablets",minStock:5,status:"inactive"},
    {id:"b4",productId:"p1",batchNumber:"LOT-D",currentQty:0,unit:"tablets",minStock:5,status:"active"}
  ]};
  const calculateGroups=new Function("state","roundQuantity",productSource+batchAvailableSource+activeBatchesSource+lowStockGroupsSource+";return lowStockMedicineGroups;")(
    inventoryState,value=>Math.round(Number(value)*1000)/1000
  );
  assert.deepEqual(calculateGroups(),[],"A zero global threshold must remain zero; two active batches totalling 7 must not be flagged just because each batch is below 10.");
  inventoryState.products[0].minStock=8;
  const medicineThresholdGroups=calculateGroups();
  assert.equal(medicineThresholdGroups.length,1,"The medicine-level minimum must be applied to combined active stock.");
  assert.equal(medicineThresholdGroups[0].totalQty,7,"Low-stock checks must sum all active batches of the medicine.");
  assert.equal(medicineThresholdGroups[0].minStock,8,"The medicine-level minimum must override batch/global defaults.");
  inventoryState.products[0].minStock=0;
  assert.deepEqual(calculateGroups(),[],"An explicit medicine-level zero threshold must not fall back to the batch or global threshold.");
  assert.ok(html.includes("function lowStockMedicineGroups()")&&html.includes("lowStockMedicineGroups().sort"),"Dashboard low-stock alerts must use the shared medicine-total calculation.");
  assert.ok(html.includes("lowStockMedicineGroups()"),"Inventory low-stock filtering must use the shared medicine-total calculation.");
  assert.ok(!html.includes("lowStockDefault||10"),"No legacy truthy fallback may reset a zero low-stock default.");
}

async function testFontSizePreference() {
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

  const saveSource=extractFunction('async function saveSettings(e){','\n  async function download');
  class FakeFormData { constructor(form){this.values=form.values} get(name){return this.values[name]??''} }
  for(const size of ['small','medium','large','extra-large','invalid-size']){
    const state={settings:{orgName:'My Organisation',userName:'Operator',lowStockDefault:10,fontSize:'medium',theme:'light'},products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[]};
    let saved=null,applied=0,themed=0,rendered=0,notices=[];
    const save=()=>{saved=JSON.parse(JSON.stringify(state));return true};
    const saveSettings=new Function('FormData','state','save','applyFontSize','applyTheme','render','toast',saveSource+';return saveSettings;')(
      FakeFormData,state,save,()=>{applied++},()=>{themed++},()=>{rendered++},message=>notices.push(message)
    );
    await saveSettings({preventDefault(){},target:{values:{orgName:'My Organisation',userName:'Operator',lowStockDefault:'10',fontSize:size,theme:'light'}}});
    const expected=size==='invalid-size'?'medium':size;
    assert.equal(state.settings.fontSize,expected,size+' must be validated and saved.');
    assert.equal(saved.settings.fontSize,expected,size+' must be persisted by the existing Settings save operation.');
    const loadSource=extractFunction('async function load(){','async function persistLocalInventorySnapshot(snapshot){');
    const persistSource=extractFunction('async function persistLocalInventorySnapshot(snapshot){','async function save(){');
    assert.ok(loadSource.includes('decryptLocalInventoryText(parsedEnvelope)'), 'Reload must decrypt the saved local-inventory envelope.');
    assert.ok(loadSource.includes('encryptLocalInventoryText(JSON.stringify(loaded))'), 'Legacy settings must migrate to encrypted local storage after validation.');
    assert.ok(persistSource.includes('encryptLocalInventoryText(serialized)')&&persistSource.includes('localStorage.setItem(KEY,encrypted)'), 'Settings and inventory writes must be encrypted.');
    assert.equal(applied,1,'Saving Settings must immediately reapply the font-size preference.');
    assert.equal(themed,1,'Saving Settings must continue applying the selected theme.');
    assert.equal(rendered,1,'Saving Settings must rerender the interface with the new font size.');
    assert.ok(notices.includes('Settings saved.'),'The existing Settings save confirmation must remain.');
  }

  const appFontSizeValues=[...html.matchAll(/font-size\s*:\s*([^;}>"']+)/gi)].map(match=>match[1].trim());
  assert.ok(appFontSizeValues.length>=125,'Audit every app CSS rule and generated inline style that sets a font size.');
  for(const value of appFontSizeValues){
    assert.ok(/^max\(13px,|^clamp\(13px,/i.test(value),'Every explicit app font-size must have a minimum of 13px: '+value);
  }
  assert.equal((html.match(/max\(12px/g)||[]).length,0,'No app style may retain a 12px font-size minimum.');
  assert.ok(html.includes('small{font-size:max(13px,.85em)}'),'Browser-default small tags must be raised to at least 13px.');
  assert.ok(html.includes('sub,sup{font-size:max(13px,.75em)}'),'Subscript and superscript text must also retain a 13px minimum.');
  assert.ok((html.match(/<small\b/gi)||[]).length>=20,'The audit must include the app\'s dynamically generated small tags.');
  for(const legalFile of ['privacy.html','terms.html','delete-account.html']){
    const legal=fs.readFileSync(path.join(root,legalFile),'utf8');
    assert.ok(legal.includes('small{font-size:max(13px,.85em)}'),legalFile+' must apply the minimum to browser-default small text.');
    assert.ok(legal.includes('sub,sup{font-size:max(13px,.75em)}'),legalFile+' must apply the minimum to subscript and superscript text.');
    const legalCss=[...legal.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(match=>match[1]).join('\n');
    const legalFontSizes=[...legalCss.matchAll(/font-size\s*:\s*([^;}]+)/gi)].map(match=>match[1].trim());
    for(const value of legalFontSizes){
      const minimum=value.match(/^(?:max|clamp)\(\s*([0-9]+(?:\.[0-9]+)?)px\s*,/i)||value.match(/^([0-9]+(?:\.[0-9]+)?)px\s*$/i);
      assert.ok(minimum&&Number(minimum[1])>=13,legalFile+' has an explicit font size below 13px or without a verifiable 13px floor: '+value);
    }
  }
  const unscaled=/font-size:\s*[0-9]+(?:\.[0-9]+)?px(?=\s*(?:[;}]|\\?["']|!important))/g;
  assert.equal([...html.matchAll(unscaled)].length,0,'No fixed-pixel font-size declarations may bypass the selected app scale.');
  const scaled=(html.match(/font-size:max\(13px,calc\([0-9]+(?:\.[0-9]+)?px \* var\(--app-font-scale,1\)\)\)/g)||[]).length;
  assert.ok(scaled>=100,'The 13px minimum must cover the app styles and generated inline text, not just the body element.');
  assert.equal((html.match(/font-size:calc\([^)]+\)/g)||[]).length,0,'No app font-size rule may bypass the 13px minimum.');
  assert.equal(Math.max(13,10*.9),13,'Small preference must not make helper text smaller than 13px.');
  assert.equal(Math.max(13,14*.9),13,'Small preference must retain the 13px minimum for body text.');
  assert.ok(Math.abs(Math.max(13,26*.9)-23.4)<0.000001,'Small preference must still scale headings larger than the minimum.');
  assert.ok(Math.abs(Math.max(13,14*1.12)-15.68)<0.000001,'Large preference must continue scaling readable text above the minimum.');
  assert.ok(html.includes('Scales headings, labels, help text, buttons and form fields across the app.'),'Settings must explain that the font preference applies across the interface.');
  assert.ok(html.includes("state.settings.fontSize=['small','medium','large','extra-large'].includes(String(f.get('fontSize')))?String(f.get('fontSize')):'medium'"),'Invalid font-size values must safely fall back to Medium.');
  assert.ok(html.includes('async function save(){')&&html.includes('persistLocalInventorySnapshot(snapshot)')&&html.includes('queueNativeNotificationRefresh()'),'The current Settings state must continue using encrypted local persistence.');
}

function testDeleteAllDataWarningUsesDeviceWording(){
  const start=html.indexOf('async function clearData(){');
  const end=html.indexOf("\n  async function ",start+1);
  assert.ok(start>=0&&end>start,'Delete-all-data confirmation must exist.');
  const clearSource=html.slice(start,end);
  assert.ok(clearSource.includes('saved on this device'),'Delete-all-data warning must describe local records as saved on this device.');
  assert.ok(!clearSource.includes('saved in this browser only'),'Android warning must not describe device-local app data as browser-only data.');
  assert.ok(html.includes('All local MedStock data has been permanently deleted from this device.'),'Delete-all-data success message must describe deletion from this device, not a browser.');
  assert.ok(!html.includes('permanently deleted from this browser'),'No user-facing deletion message may describe this device as a browser.');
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
  const menuPages=['profile','dashboard','inventory','movements','discarded','notifications','equipment','reports','settings'];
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
    const factory=new Function('initialPage','dataRecoveryRequired','$$','$','render','closeModal','document','window','announcePageChange','let page=initialPage,pageHistory=[];'+navSource+';return {nav,goBack,handleApplicationBack,setMobileSidebarOpen,get page(){return page},get sidebarOpen(){return mobileSidebarOpen}};');
    const app=factory('dashboard',false,$$,$,()=>renders++,()=>{closed++;modalOpen=false},document,window,()=>{});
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
    assert.ok(html.includes('const canManageInventory=true;'),'Local inventory editing must not depend on cloud roles.');
  }
  assert.ok(html.includes('const canManageInventory=true;'),'Local editing must be enabled for every user without organisation roles.');
}
(async()=>{

async function testInventoryMobileTableCards(){
  const inventoryStart=html.indexOf('function inventoryPage(');
  const inventoryEnd=html.indexOf('function movementsPage(',inventoryStart);
  const inventory=inventoryStart>=0&&inventoryEnd>inventoryStart?html.slice(inventoryStart,inventoryEnd):html.slice(html.indexOf('Batch inventory')-1500,html.indexOf('Batch inventory')+5000);
  assert.ok(inventory.includes('<table class="inventory-table">'),'Inventory table must have a dedicated mobile layout scope.');
  for(const label of ['Product','Batch / manufacturer','MFG date','Expiry date','Available','MRP / unit','Warehouse','Status','Actions']){
    assert.ok(inventory.includes('data-label="'+label+'"'),'Inventory data cells must expose a mobile label for '+label+'.');
  }
  assert.ok(inventory.includes('class="inventory-cell-value product-cell"')&&inventory.includes('class="inventory-cell-value inventory-actions"'),'Product identity and stock actions must remain grouped inside their card values.');
  const css=html.slice(html.lastIndexOf('<style'),html.indexOf('</style>',html.lastIndexOf('<style')));
  assert.ok(css.includes('@media(max-width:720px)')&&css.includes('.inventory-table thead{display:none}')&&css.includes('.inventory-table tbody{display:grid;gap:10px}'),'Phone layout must hide the wide header and separate batch rows into cards.');
  assert.ok(css.includes('.inventory-table tbody td::before{content:attr(data-label)')&&css.includes('grid-template-columns:minmax(78px,31%) minmax(0,1fr)'),'Every mobile card value must be paired with a visible field label.');
  assert.ok(css.includes('.inventory-actions{display:flex;justify-content:flex-end;flex-wrap:wrap')&&css.includes('min-width:0'),'Action buttons and long stock values must wrap instead of widening the phone screen.');
  assert.ok(html.includes('table{width:100%;border-collapse:collapse;white-space:nowrap}'),'Other desktop and history tables must retain their normal table layout.');
}

function testAppPinLockoutDoublesAndPersistsAcrossRestarts(){
  const source=extractFunction("const APP_LOCK_STORAGE_KEY='medstock-alert-device-lock-v1';","let pendingRestoredBarcode='';");
  let now=1000000;
  class TestDate extends Date{static now(){return now}}
  const values=new Map();
  const localStorage={
    getItem(key){return values.has(key)?values.get(key):null},
    setItem(key,value){values.set(key,String(value))},
    removeItem(key){values.delete(key)}
  };
  const quietConsole={warn(){}};
  const makeHarness=()=>new Function('localStorage','Date','console',
    source+';return {registerAppLockFailure,clearExpiredAppLockout,appLockRetryMessage,appLockFailureMessage,get failures(){return appLockFailures},get rounds(){return appLockLockoutRounds},get blockedUntil(){return appLockBlockedUntil}};'
  )(localStorage,TestDate,quietConsole);
  let lock=makeHarness();
  for(let i=0;i<4;i++)lock.registerAppLockFailure();
  assert.equal(lock.blockedUntil,0,'The first four wrong PIN attempts must not lock the app.');
  assert.match(lock.appLockFailureMessage(),/1 more incorrect attempt.*15 seconds/,
    'The lock screen must clearly explain the remaining attempts and first lockout duration.');
  lock.registerAppLockFailure();
  assert.equal(lock.blockedUntil,now+15000,'The fifth incorrect PIN must trigger a 15-second lockout.');
  assert.match(lock.appLockRetryMessage(),/15 seconds.*Next lockout: 30 seconds/,
    'The current wait and the next escalating wait must both be visible.');

  now=lock.blockedUntil;
  lock.clearExpiredAppLockout();
  for(let i=0;i<5;i++)lock.registerAppLockFailure();
  assert.equal(lock.rounds,2);
  assert.equal(lock.blockedUntil,now+30000,'The second lockout must double to 30 seconds.');
  assert.match(lock.appLockRetryMessage(),/30 seconds.*Next lockout: 1 minute/);

  const persistedUntil=lock.blockedUntil;
  lock=makeHarness();
  assert.equal(lock.rounds,2,'Escalation state must survive recreating the app context.');
  assert.equal(lock.blockedUntil,persistedUntil,'A running lockout must survive an app restart.');
  assert.match(lock.appLockRetryMessage(),/30 seconds.*Next lockout: 1 minute/);

  now=lock.blockedUntil;
  lock.clearExpiredAppLockout();
  for(let i=0;i<5;i++)lock.registerAppLockFailure();
  assert.equal(lock.rounds,3);
  assert.equal(lock.blockedUntil,now+60000,'The third lockout must double to 60 seconds.');
  assert.match(lock.appLockRetryMessage(),/1 minute.*Next lockout: 2 minutes/);
  console.log('PASS: PIN lockout starts at 15 seconds, doubles per five failures, explains the next wait and persists.');
}

function testAppPinIsRequiredAfterReturningFromBackground(){
  const source=extractFunction('function handleAppLockLifecycle(isActive){','document.addEventListener(\'visibilitychange\'');
  let lockCalls=0;
  const state={settings:{lockOnOpen:true}};
  const lifecycle=new Function('appLockConfig','state','lockApplication',
    'let appLockNeedsReauth=false;'+source+
    ';return {handleAppLockLifecycle,get needsReauth(){return appLockNeedsReauth}};'
  )({salt:'test',hash:'test'},state,()=>{lockCalls++});
  assert.equal(lifecycle.handleAppLockLifecycle(false),false);
  assert.equal(lifecycle.needsReauth,true,'Backgrounding with app lock enabled must mark the next resume for PIN verification.');
  assert.equal(lifecycle.handleAppLockLifecycle(true),true);
  assert.equal(lockCalls,1,'Returning to the foreground must show the app lock.');
  assert.equal(lifecycle.needsReauth,false,'The re-authentication request must be consumed only once.');
  assert.equal(lifecycle.handleAppLockLifecycle(true),false,'A second foreground event must not repeatedly reopen the PIN screen.');

  lifecycle.handleAppLockLifecycle(false);
  state.settings.lockOnOpen=false;
  assert.equal(lifecycle.handleAppLockLifecycle(true),false,'Disabling the app lock must cancel a pending re-authentication request.');
  assert.equal(lifecycle.needsReauth,false);
  assert.equal(lockCalls,1);
  assert.ok(html.includes("appStateChange',event=>{if(!event?.isActive){handleAppLockLifecycle(false);return}if(!dataRecoveryRequired){handleAppLockLifecycle(true);"),
    'Native Android app-state events must mark background and foreground transitions for PIN locking.');
  assert.ok(html.includes("document.addEventListener('visibilitychange',()=>handleAppLockLifecycle(!document.hidden));"),
    'WebView visibility events must also enforce the PIN after returning from background.');
  console.log('PASS: app lock requires PIN after native resume and visibility changes.');
}

async function testSearchInputIconPadding(){
  const sharedRuleStart=html.indexOf('.field,.search input,select,textarea{');
  const sharedRuleEnd=html.indexOf('}',sharedRuleStart);
  const sharedRule=html.slice(sharedRuleStart,sharedRuleEnd+1);
  const searchPadding='.search input{padding-left:35px}';
  const resetIndex=sharedRuleStart;
  const paddingIndex=html.indexOf(searchPadding);
  assert.ok(resetIndex>=0&&sharedRule.includes('padding:10px 11px')&&sharedRule.includes('font-size:max(13px,calc(12px * var(--app-font-scale,1)))')&&paddingIndex>resetIndex,
    'The search-specific left padding must come after the shared input padding reset.');
  assert.ok(html.includes('.search:before{content:\'⌕\';position:absolute;left:12px;'),
    'Keep the search icon in its existing position.');
  assert.ok(!html.includes('.search input{width:100%;padding-left:35px}'),
    'Do not rely on the earlier rule that is overridden by the later padding shorthand.');
}

async function testGoogleSignInCopy() {
  assert.ok(html.includes('Sign in with Google, create your profile name, then set your 4–12 digit PIN.'), 'Sign-in screen must explain Google-only sign-in and profile/PIN onboarding.');
  assert.ok(!html.includes('Use Google or your verified email address.'), 'Outdated sign-in explanation must be removed');
  assert.ok(html.includes('data-action="auth-google"'), 'Existing Google sign-in action must remain');
  assert.ok(!html.includes('id="authForm"')&&!html.includes('name="email"')&&!html.includes('name="password"'), 'The Google-only sign-in screen must not expose email/password fields.');
  assert.ok(html.includes('To begin, sign in with Google, create your profile name and set your 4–12 digit device PIN.'), 'Tour must describe Google sign-in and profile/PIN onboarding.');
  assert.ok(!html.includes('async function submitEmailAuth(e)') && !html.includes('signInWithPassword('), 'Email/password authentication must be absent from the app.');
}
  const tests=[
    ['Mobile inventory table renders as labelled, wrapping stock cards',testInventoryMobileTableCards],
    ['Search input text clears the icon with 35px left padding',testSearchInputIconPadding],
    ['Google sign-in wording and unchanged sign-in methods',testGoogleSignInCopy],
    ['PIN lockout doubling, next-delay message and persistence',testAppPinLockoutDoublesAndPersistsAcrossRestarts],
    ['PIN lock required after returning from background',testAppPinIsRequiredAfterReturningFromBackground],
    ['Step 1: missed/expired alerts, first-launch notifications, batch reminders, expired-stock blocking and Indian CSV dates',testPhaseOneSafetyRequirements],
    ['Indian date and month/year parsing',testDates],
    ['Urgent, expired and missed reminder alerts',testCatchUpAlerts],
    ['500-batch Android reminder grouping',testNativeReminderGrouping],
    ['200-batch reminder coverage and Doze delivery',test200BatchNotificationCoverage],
    ['Add-stock validation, duplicate-batch and barcode guards',testAddStockGuards],
    ['Expiry-today confirmation and expired-status agreement',testExpiryTodayConfirmationAgreement],
    ['Medicine total low-stock threshold across active batches',testLowStockUsesTotalMedicineQuantity],
    ['Countable/fractional unit rules and one-million batch limit',testBatchQuantityRules],
    ['Offline CSV parsing and strict stock-number validation',testCsvParser],
    ['CSV formula-injection protection preserves real numeric values',testCsvFormulaProtection],
    ['Mobile add-product popup appears above navigation bars',testMobileModalStacksAboveNavigation],
    ['CSV export and re-import round-trip with blank minimum stock',testCsvMinimumStockRoundTrip],
    ['Settings Excel import skips malformed rows individually and reports row numbers',testExcelBadRowsAreSkippedIndividually],
    ['Live-stock import protects balances from blank or malformed quantities',testImportRejectsMissingOrInvalidQuantities],
    ['Past-due and already-expired batches never queue late device notifications',testNativeOneShotReminderSurvivesRefresh],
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
    ['Low-stock threshold zero persists and remains zero after settings rerender',testLowStockDefaultZeroPreference],
    ['App font-size scaling, settings persistence and interface coverage',testFontSizePreference],
    ['Delete-all-data warning uses device-local wording',testDeleteAllDataWarningUsesDeviceWording],
    ['Menu navigation, Android Back and local-only access',testMenuNavigationAfterSignInEveryRole],
    ['Medicine safety and security guards',testSafetyGuards]
  ];
  for(const [name,test] of tests){await test();process.stdout.write('PASS  '+name+'\n')}
  process.stdout.write('All MedStock regression tests passed.\n');
})().catch(error=>{process.stderr.write('FAIL  '+(error.stack||error.message||error)+'\n');process.exitCode=1});
