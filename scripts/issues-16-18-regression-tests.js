'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const XLSX=require(path.join(__dirname,'..','node_modules','xlsx'));
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
function extract(start,end){
  const a=html.indexOf(start),b=html.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a,'Missing application source: '+start);
  return html.slice(a,b).trim();
}
function todayISO(){
  const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const get=k=>p.find(x=>x.type===k).value;
  return get('year')+'-'+get('month')+'-'+get('day');
}
function dateObj(v){const [y,m,d]=String(v).split('-').map(Number);return new Date(y,m-1,d)}
function iso(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function addMonths(d,n){return new Date(d.getFullYear(),d.getMonth()+n,d.getDate())}
function daysBetween(a,b){return Math.round((Date.UTC(b.getFullYear(),b.getMonth(),b.getDate())-Date.UTC(a.getFullYear(),a.getMonth(),a.getDate()))/86400000)}
function defaultState(){return {settings:{userName:'Test operator',lowStockDefault:10},products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[]}}

const quantityCore=extract('const MAX_BATCH_QUANTITY=1000000;','const CUSTOM_REMINDER_MIN_DAYS');
const reminderHelpers=extract('const CUSTOM_REMINDER_MIN_DAYS','function movement(batch,type,qty,reason,extra={})');
const saneSource=extract("function isSaneInventoryDate(expiry,mfg='')","const money=");
const isSaneInventoryDate=new Function('todayISO',saneSource+';return isSaneInventoryDate;')(todayISO);
const csvParserSource=extract('function parseCsvRows(text){',"function parseImportNumber(value,unit='units'){");
const parseCsvRows=new Function(csvParserSource+';return parseCsvRows;')();
const moneyParserSource=extract('function parseImportMoney(value){',"function parseImportNumber(value,unit='units'){");
const numberParserSource=extract("function parseImportNumber(value,unit='units'){",'function showImportSkippedRows');
const roundForImports=new Function(quantityCore+';return roundQuantity;')();
const roundMoneyForImports=value=>{const number=Number(value);return Number.isFinite(number)?Math.round((number+Math.sign(number)*Number.EPSILON*Math.max(1,Math.abs(number)))*100)/100:0};
const parseImportMoney=new Function('roundMoney',moneyParserSource+';return parseImportMoney;')(roundMoneyForImports);
const parseImportNumber=new Function('roundQuantity',quantityCore+numberParserSource+';return parseImportNumber;')(roundForImports);
const excelDateSource=extract("function excelDate(v,role='expiry')","function importExcel(e)");
const excelDate=new Function('iso','window',excelDateSource+';return excelDate;')(iso,{XLSX});
const seedSource=extract('async function seed(){','function repairSampleProductForms()');
const sampleMigrationSource=extract('function repairSampleProductForms(){','async function deleteSampleData()');
const sampleMarkerSource=extract('function isSampleDataRecord(record){','function batchHasAvailableStock');
const productNameKeySource=extract('function productNameKey(value){','function productOf(batch)');

async function makeSampleState(){
  const state=defaultState();let sequence=0;
  const seed=new Function('state','iso','addMonths','dateObj','todayISO','uid','REMINDER_DEFAULTS','roundQuantity','save','render','toast',
    "const reminderSettingsDefaults=()=>({...REMINDER_DEFAULTS});"+seedSource+';return seed;')(
      state,iso,addMonths,dateObj,todayISO,()=> 'demo-'+(++sequence),
      {'1d':true,'7d':true,'30d':true,'45d':true,'90d':true},roundForImports,()=>true,()=>{},()=>{}
    );
  await seed();
  return state;
}

async function testRecoveryDetectionAndSaveLock(){
  const loaderSource=extract('async function preserveDamagedData(raw,error,options={}){','async function save(){');
  const createLoader=initial=>{
    const values=new Map(Object.entries(initial||{}));
    const storage={getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k),values};
    const factory=new Function('localStorage','KEY','DAMAGED_DATA_COPY_KEY','defaultState','console','LOCAL_INVENTORY_ENCRYPTION_FORMAT','encryptLocalInventoryText','decryptLocalInventoryText','isLocalInventoryEnvelope',
      'let dataRecoveryRequired=false,damagedDataRaw="",damagedDataReason="",damagedDataCopyStored=false,damagedDataExported=false,recoveryWriteAllowed=false;'+
      loaderSource+
      'return {load,get required(){return dataRecoveryRequired},get raw(){return damagedDataRaw},get reason(){return damagedDataReason},get copyStored(){return damagedDataCopyStored}};'
    );
    return {storage,harness:factory(storage,'medstock-alert-v1','medstock-alert-damaged-copy-v1',defaultState,{warn(){}},'medstock-encrypted-local-data',async raw=>({format:'medstock-encrypted-local-data',ciphertext:'test-encrypted:'+raw}),async()=>{throw new Error('Unexpected encrypted test payload')},()=>false)};
  };
  const first=createLoader();
  assert.deepEqual((await first.harness.load()).products,[]);
  assert.equal(first.harness.required,false,'First-time install must not show a damaged-data warning.');
  const validRaw=JSON.stringify({products:[{id:'p1',name:'Medicine'}],batches:[],movements:[],settings:{}});
  const normal=createLoader({'medstock-alert-v1':validRaw});
  assert.equal((await normal.harness.load()).products.length,1);
  assert.equal(normal.harness.required,false,'Valid saved data must open normally.');
  const damagedRaw='{"products":[{"id":"p1","name":"Medicine"}],"batches":';
  const damaged=createLoader({'medstock-alert-v1':damagedRaw});
  assert.deepEqual((await damaged.harness.load()).products,[]);
  assert.equal(damaged.harness.required,true);
  assert.equal(damaged.harness.raw,damagedRaw);
  const damagedEnvelope=damaged.storage.getItem('medstock-alert-v1');
  assert.equal(JSON.parse(damagedEnvelope).format,'medstock-encrypted-local-data','Damaged source must be retained in encrypted local storage.');
  assert.equal(JSON.parse(damaged.storage.getItem('medstock-alert-damaged-copy-v1')).ciphertext,'test-encrypted:'+damagedRaw,'An encrypted separate copy must retain the original damaged source.');
  assert.equal(damaged.harness.copyStored,true);
  assert.ok(damaged.harness.reason);
  const malformedShape=createLoader({'medstock-alert-v1':JSON.stringify({products:{},batches:[]})});
  await malformedShape.harness.load();
  assert.equal(malformedShape.harness.required,true,'Structurally damaged state must also trigger recovery.');
  const malformedRecordRaw=JSON.stringify({products:[null],batches:[]});
  const malformedRecord=createLoader({'medstock-alert-v1':malformedRecordRaw});
  await malformedRecord.harness.load();
  assert.equal(malformedRecord.harness.required,true,'A null product row inside valid JSON must be treated as damaged storage.');
  assert.equal(JSON.parse(malformedRecord.storage.getItem('medstock-alert-v1')).format,'medstock-encrypted-local-data','Malformed row data must remain preserved in encrypted storage.');
  assert.equal(JSON.parse(malformedRecord.storage.getItem('medstock-alert-damaged-copy-v1')).ciphertext,'test-encrypted:'+malformedRecordRaw,'The encrypted recovery copy must retain the malformed row source.');
  const malformedHistory=createLoader({'medstock-alert-v1':JSON.stringify({products:[],batches:[],movements:[null]})});
  await malformedHistory.harness.load();
  assert.equal(malformedHistory.harness.required,true,'Malformed history rows must be detected before history views render.');
  const saveSource=extract('async function save(){','function updateHeader()');
  const save=new Function('dataRecoveryRequired','recoveryWriteAllowed','authSession','cloudOrgId','cloudOrgRole','cloudApplying','localStorage','KEY','CLOUD_LOCAL_EDIT_KEY','updateHeader','toast','console','scheduleCloudSync','queueNativeNotificationRefresh',
    saveSource+';return save;')(
      true,false,null,'','',false,damaged.storage,'medstock-alert-v1','cloud-edit',()=>{},()=>{},{error(){}},
      ()=>{throw Error('Cloud sync must remain blocked')},()=>{}
    );
  assert.equal(await save(),false);
  assert.equal(damaged.storage.getItem('medstock-alert-v1'),damagedEnvelope,'Save attempts must not overwrite the encrypted damaged-data copy.');
  assert.ok(html.includes('async function save(){')&&html.includes('if(dataRecoveryRequired&&!recoveryWriteAllowed)'),'Saving must remain blocked while damaged local data is awaiting recovery.');
  assert.ok(html.includes('function showDataRecoveryWarning(){')&&html.includes('if(!dataRecoveryRequired)return;'),'Damaged local data must continue to show the recovery warning.');
  assert.ok(!html.includes('function scheduleCloudSync(')&&!html.includes('async function checkCloudUpdates(')&&!html.includes('async function syncCloudNow('),'Cloud sync and update hooks must be absent in local-only mode.');
  assert.ok(html.includes('data-action="restore-damaged-backup"'));
  assert.ok(html.includes('data-action="export-damaged-data"'));
  assert.ok(html.includes('data-action="start-fresh-data"'));
  assert.ok(html.includes("if(!damagedDataCopyStored&&!damagedDataExported)"));
}

async function testBackupRestoreUnlocksRecovery(){
  const validatorSource=extract('function validateBackupPayload(root){','function restoreBackup(e)');
  const restoreSource=extract('function restoreBackup(e){','function csvCell(v)');
  const validator=new Function('isSaneInventoryDate',quantityCore+reminderHelpers+validatorSource+';return validateBackupPayload;')(isSaneInventoryDate);
  const body=[
    "let dataRecoveryRequired=true,recoveryWriteAllowed=false,state=defaultState(),saved=false,closed=false,rendered=false,authStarted=0,notices=[];",
    "const KEY='medstock-alert-v1',store=new Map([['medstock-alert-v1','DAMAGED ORIGINAL']]);",
    "const localStorage={setItem:(k,v)=>store.set(k,String(v)),getItem:k=>store.get(k)||null};",
    "let restorePending;const FileReader=class{readAsText(file){this.result=backupText;restorePending=this.onload()}};",
    "const confirm=()=>true,console={error(){}},closeModal=()=>{closed=true},render=()=>{rendered=true},initAuth=()=>{authStarted++},toast=x=>notices.push(x);",
    "function save(){if(dataRecoveryRequired&&!recoveryWriteAllowed)return false;store.set(KEY,JSON.stringify(state));saved=true;return true}",
    restoreSource,
    "restoreBackup({target:{files:[{size:backupText.length,name:'backup.json'}],value:'selected'}});await restorePending;",
    "return {state,dataRecoveryRequired,recoveryWriteAllowed,saved,closed,rendered,authStarted,notices,stored:store.get(KEY)};"
  ].join('\n');
  const run=new Function('backupText','defaultState','validateBackupPayload','return (async()=>{'+body+'})()');
  const valid=JSON.stringify({data:{products:[{id:'rescue1',name:'Recovered medicine'}],batches:[],movements:[],discarded:[],alerts:[],equipment:[],settings:{}}});
  const result=await run(valid,defaultState,validator);
  assert.equal(result.saved,true,'Validated restore must be allowed to save during recovery.');
  assert.equal(result.dataRecoveryRequired,false);
  assert.equal(result.recoveryWriteAllowed,false);
  assert.equal(result.state.products[0].id,'rescue1');
  assert.equal(result.closed,true);
  assert.equal(result.rendered,true);
  assert.equal(result.authStarted,1,'Cloud auth resumes only after successful restore.');
  assert.ok(JSON.parse(result.stored).products.some(p=>p.id==='rescue1'));
  const makeStockBackup=()=>({data:{products:[{id:'product1',name:'Recovered medicine'}],batches:[{id:'batch1',productId:'product1',batchNumber:'LOT-1',expiryDate:'2027-12-31',mfgDate:'',unit:'units',currentQty:5,openingQty:5,minStock:1,purchasePrice:10}],movements:[{id:'movement1',batchId:'batch1',productId:'product1',quantity:5}],discarded:[{id:'discard1',batchId:'batch1',productId:'product1',quantity:1}],alerts:[],equipment:[],settings:{}}});
  const negativeCases=[
    ['negative purchase price',d=>{d.data.batches[0].purchasePrice=-1}],
    ['negative movement quantity',d=>{d.data.movements[0].quantity=-1}],
    ['negative discard quantity',d=>{d.data.discarded[0].quantity=-1}],
    ['negative current stock',d=>{d.data.batches[0].currentQty=-1}],
    ['negative opening stock',d=>{d.data.batches[0].openingQty=-1}],
    ['negative minimum stock',d=>{d.data.batches[0].minStock=-1}],
    ['missing current stock',d=>{delete d.data.batches[0].currentQty}]
  ];
  for(const [label,mutate] of negativeCases){
    const bad=makeStockBackup();mutate(bad);
    const rejected=await run(JSON.stringify(bad),defaultState,validator);
    assert.equal(rejected.saved,false,label+' must be rejected before saving');
    assert.equal(rejected.stored,'DAMAGED ORIGINAL',label+' must not replace saved data');
    assert.equal(rejected.state.products.length,0,label+' must not mutate the live state');
    assert.ok(rejected.notices.some(x=>x.includes('Backup rejected for safety')),label+' must show a rejection notice');
  }
  const negativeDecimalCases=[
    ['negative fractional current stock',d=>{d.data.batches[0].unit='mL';d.data.batches[0].currentQty=-0.1}],
    ['negative fractional opening stock',d=>{d.data.batches[0].unit='L';d.data.batches[0].openingQty=-0.001}],
    ['negative fractional minimum stock',d=>{d.data.batches[0].unit='g';d.data.batches[0].minStock=-0.125}],
    ['negative fractional movement quantity',d=>{d.data.batches[0].unit='kg';d.data.movements[0].quantity=-0.001}],
    ['negative fractional movement before balance',d=>{d.data.batches[0].unit='mL';d.data.movements[0].before=-0.1}],
    ['negative fractional movement after balance',d=>{d.data.batches[0].unit='L';d.data.movements[0].after=-0.1}],
    ['negative fractional discarded quantity',d=>{d.data.batches[0].unit='g';d.data.discarded[0].quantity=-0.125}]
  ];
  for(const [label,mutate] of negativeDecimalCases){
    const bad=makeStockBackup();mutate(bad);
    const rejected=await run(JSON.stringify(bad),defaultState,validator);
    assert.equal(rejected.saved,false,label+' in an older backup must be rejected before saving');
    assert.equal(rejected.stored,'DAMAGED ORIGINAL',label+' must not replace saved data');
    assert.equal(rejected.state.products.length,0,label+' must not mutate live data');
    assert.ok(rejected.notices.some(x=>x.includes('Backup rejected for safety')),label+' must show a rejection notice');
  }
  const validStock=await run(JSON.stringify(makeStockBackup()),defaultState,validator);
  assert.equal(validStock.saved,true,'A valid backup with stock and history must still restore');
  assert.equal(validStock.state.batches[0].currentQty,5);
  assert.equal(validStock.state.movements[0].quantity,5);
  assert.equal(validStock.state.discarded[0].quantity,1);
  for(const fractionalUnit of ['mL','L','g','kg']){
    const decimalBackup=makeStockBackup();
    decimalBackup.data.batches[0].unit=fractionalUnit;decimalBackup.data.batches[0].currentQty=2.5;decimalBackup.data.batches[0].openingQty=2.5;decimalBackup.data.batches[0].minStock=0.125;
    decimalBackup.data.movements[0].quantity=0.3;decimalBackup.data.movements[0].before=2.8;decimalBackup.data.movements[0].after=2.5;
    decimalBackup.data.discarded[0].quantity=0.125;
    const restoredDecimals=await run(JSON.stringify(decimalBackup),defaultState,validator);
    assert.equal(restoredDecimals.saved,true,'Older backups with valid fractional '+fractionalUnit+' stock and history must restore.');
    assert.equal(restoredDecimals.state.batches[0].currentQty,2.5);
    assert.equal(restoredDecimals.state.batches[0].openingQty,2.5);
    assert.equal(restoredDecimals.state.batches[0].minStock,0.125);
    assert.equal(restoredDecimals.state.movements[0].quantity,0.3);
    assert.equal(restoredDecimals.state.discarded[0].quantity,0.125);
    const unwrappedLegacyBackup=JSON.parse(JSON.stringify(decimalBackup.data));
    assert.equal(unwrappedLegacyBackup.version,undefined,'Legacy unwrapped backup must remain versionless.');
    const restoredLegacy=await run(JSON.stringify(unwrappedLegacyBackup),defaultState,validator);
    assert.equal(restoredLegacy.saved,true,'Legacy unwrapped backup must restore valid fractional '+fractionalUnit+' stock.');
    assert.equal(restoredLegacy.state.batches[0].currentQty,2.5);
    assert.equal(restoredLegacy.state.movements[0].quantity,0.3);
  }
  const negativeLegacy=makeStockBackup().data;negativeLegacy.batches[0].unit='mL';negativeLegacy.batches[0].currentQty=-0.1;
  const rejectedNegativeLegacy=await run(JSON.stringify(negativeLegacy),defaultState,validator);
  assert.equal(rejectedNegativeLegacy.saved,false,'Legacy unwrapped backup must still reject negative fractional stock.');
  assert.equal(rejectedNegativeLegacy.stored,'DAMAGED ORIGINAL','Rejected legacy restore must not overwrite the saved data.');
  for(const invalidDecimal of [d=>{d.data.batches[0].unit='mL';d.data.batches[0].currentQty=1.2345},d=>{d.data.batches[0].unit='units';d.data.batches[0].currentQty=2.5},d=>{d.data.batches[0].unit='L';d.data.movements[0].quantity=1.2345}]){
    const invalid=makeStockBackup();invalidDecimal(invalid);
    const rejected=await run(JSON.stringify(invalid),defaultState,validator);
    assert.equal(rejected.saved,false,'Restore must reject excess decimal precision or fractional countable stock.');
    assert.equal(rejected.stored,'DAMAGED ORIGINAL','Invalid fractional backup must not overwrite saved data.');
  }
  const invalid=await run('{"broken":',defaultState,validator);
  assert.equal(invalid.dataRecoveryRequired,true,'Invalid restore must leave recovery mode active.');
  assert.equal(invalid.saved,false,'Invalid restore must not save.');
  assert.equal(invalid.stored,'DAMAGED ORIGINAL','Invalid restore must leave the saved damaged data unchanged.');
}

function makeImportState(){return {settings:{userName:'Test operator'},products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[]}}
async function createLiveCsvImporter(csv,state,sequence){
  const skipped=[],messages=[];
  let readerInstance;class Reader{constructor(){readerInstance=this}readAsText(){this.result=csv;this.pending=Promise.resolve(this.onload())}}
  const source=extract('function importLiveStock(e){','function excelDate');
  const importer=new Function('FileReader','state','cloudApplying','window','confirm','parseCsvRows','parseImportNumber','parseImportMoney','excelDate','isSaneInventoryDate','uid','movement','save','render','toast','console','todayISO','daysBetween','dateObj','showImportSkippedRows','ensureXlsx',
    quantityCore+reminderHelpers+sampleMarkerSource+productNameKeySource+source+';return importLiveStock;')(
      Reader,state,false,{XLSX:null},()=>true,parseCsvRows,parseImportNumber,parseImportMoney,excelDate,isSaneInventoryDate,
      ()=> 'csv-generated-'+(++sequence.value),()=>{throw Error('New batch import must not modify an existing batch.')},
      ()=>true,()=>{},m=>messages.push(m),{error:error=>{throw error}},todayISO,daysBetween,dateObj,
      (name,rows)=>skipped.push(...rows),()=>{}
    );
  importer({target:{files:[{name:'medstock-live-stock.csv'}],value:''}});
  await (readerInstance?.pending||Promise.resolve());
  return {skipped,messages};
}
async function createLiveStockExcelImporter(buffer,state,sequence,xlsxOverride=XLSX){
  const messages=[],skipped=[],errors=[],xlsx=xlsxOverride;
  let readerInstance;class Reader{constructor(){readerInstance=this}readAsArrayBuffer(){this.result=buffer;this.pending=Promise.resolve(this.onload())}}
  const source=extract('function importLiveStock(e){','function excelDate');
  const factory=new Function('FileReader','state','cloudApplying','window','XLSX','confirm','parseCsvRows','parseImportNumber','parseImportMoney','excelDate','isSaneInventoryDate','uid','movement','save','render','toast','console','todayISO','daysBetween','dateObj','showImportSkippedRows','ensureXlsx',
    quantityCore+reminderHelpers+sampleMarkerSource+productNameKeySource+source+';return importLiveStock;')(
      Reader,state,false,{XLSX:xlsx},xlsx,()=>true,parseCsvRows,parseImportNumber,parseImportMoney,excelDate,isSaneInventoryDate,
      ()=> 'live-xlsx-'+(++sequence.value),()=>true,()=>true,()=>{},m=>messages.push(m),
      {error:error=>errors.push(String(error?.message||error))},todayISO,daysBetween,dateObj,
      (name,rows)=>skipped.push(...rows),()=>{}
    );
  factory({target:{files:[{name:'medstock-live-stock.xlsx',size:buffer.length}],value:''}});
  await (readerInstance?.pending||Promise.resolve());
  return {messages,skipped,errors};
}
async function createXlsxImporter(buffer,state,sequence,xlsxOverride=XLSX){
  const messages=[],xlsx=xlsxOverride;
  let readerInstance;class Reader{constructor(){readerInstance=this}readAsArrayBuffer(){this.result=buffer;this.pending=Promise.resolve(this.onload())}}
  const reminderRowHelper=extract('function collectExcelBatchReminderRows(','function importExcel(e){');
  const source=extract('function importExcel(e){','let nativeNotificationTimer');
  const moneyParserSource=extract('function parseImportMoney(value){',"function parseImportNumber(value,unit='units'){");
  const factory=new Function('FileReader','state','window','XLSX','confirm','excelDate','isSaneInventoryDate','uid','save','render','toast','console','$','defaultState',
    "const roundMoney=value=>{const number=Number(value);return Number.isFinite(number)?Math.round((number+Math.sign(number)*Number.EPSILON*Math.max(1,Math.abs(number)))*100)/100:0};"+moneyParserSource+quantityCore+reminderHelpers+sampleMarkerSource+productNameKeySource+"const importSkippedReports=[];function showImportSkippedRows(name,rows){importSkippedReports.push({name,rows})};"+reminderRowHelper+source+';return {importExcel,importSkippedReports};')(
      Reader,state,{XLSX:xlsx},xlsx,()=>true,excelDate,isSaneInventoryDate,()=> 'xlsx-generated-'+(++sequence.value),
      ()=>true,()=>{},m=>messages.push(m),{error:error=>{throw error}},()=>null,defaultState
    );
  factory.importExcel({target:{files:[{name:'medstock-live-stock.xlsx',size:buffer.length}],value:''}});
  await (readerInstance?.pending||Promise.resolve());
  return {messages,skippedReports:factory.importSkippedReports};
}
async function exportSamples(state){
  const downloads=[];
  const download=async(name,content,type)=>{downloads.push({name,content,type});return true};
  const productOf=batch=>state.products.find(p=>p.id===batch.productId)||{};
  const reminderSettingsFor=batch=>({'1d':true,'7d':true,'30d':true,'45d':true,'90d':true,...(batch.reminderSettings||{})});
  const cellSource=extract('function csvCell(v){','async function exportCSV()');
  const csvSource=extract('async function exportCSV(){','async function exportMovements()');
  const exportCSV=new Function('state','productOf','reminderSettingsFor','todayISO','download','toast',
    sampleMarkerSource+cellSource+csvSource+';return exportCSV;')(state,productOf,reminderSettingsFor,todayISO,download,()=>{});
  await exportCSV();
  const excelSource=extract('async function exportLiveStockExcel(){','function parseCsvRows');
  const exportExcel=new Function('state','productOf','reminderSettingsFor','todayISO','download','toast','window','XLSX','canExportLiveStock',
    "const roundMoney=value=>{const number=Number(value);return Number.isFinite(number)?Math.round((number+Math.sign(number)*Number.EPSILON*Math.max(1,Math.abs(number)))*100)/100:0};"+sampleMarkerSource+excelSource+';return exportLiveStockExcel;')(state,productOf,reminderSettingsFor,todayISO,download,()=>{},{XLSX},XLSX,()=>true);
  await exportExcel();
  const csv=downloads.find(item=>item.name.endsWith('.csv')),xlsx=downloads.find(item=>item.name.endsWith('.xlsx'));
  assert.ok(csv&&xlsx,'CSV and XLSX exports must both be created.');
  return {csv:csv.content,xlsx:xlsx.content};
}

function makeAllDataWorkbook(state){
  const wb=XLSX.utils.book_new();
  const add=(name,rows)=>XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rows.length?rows:[{Note:'No records'}]),name);
  add('Products',state.products);
  add('Batches',state.batches.map(b=>({...b,productName:(state.products.find(p=>p.id===b.productId)||{}).name||'',manufacturer:(state.products.find(p=>p.id===b.productId)||{}).manufacturer||''})));
  add('Stock Movements',state.movements);
  add('Discarded History',state.discarded);
  add('Alerts',state.alerts);
  add('Equipment Care',state.equipment);
  add('Settings',[state.settings]);
  return XLSX.write(wb,{bookType:'xlsx',type:'array'});
}
function assertSevenSampleRecords(state,label){
  assert.equal(state.products.length,7,label+': seven products must import.');
  assert.equal(state.batches.length,7,label+': seven batches must import.');
  assert.ok(state.products.every(p=>p.isSample===true&&p.sampleTag==='medstock-demo'),label+': all seven products must retain sample markers.');
  assert.ok(state.batches.every(b=>b.isSample===true&&b.sampleTag==='medstock-demo'),label+': all seven batches must retain sample markers.');
}
async function deleteSamplesAndKeepRealInventory(state,label){
  state.products.push({id:'real-product-'+label,name:'Real inventory item',manufacturer:'Real manufacturer',form:'500 mg tablet'});
  state.batches.push({id:'real-batch-'+label,productId:'real-product-'+label,batchNumber:'REAL-'+label,expiryDate:'2028-12-31',currentQty:8});
  state.movements.push({id:'real-movement-'+label,batchId:'real-batch-'+label,productId:'real-product-'+label,type:'received',quantity:8});
  const removeSource=extract('async function deleteSampleData(){','const tourSteps');
  const remove=new Function('state','prompt','toast','save','render',removeSource+';return deleteSampleData;')(state,()=> 'DELETE SAMPLES',()=>{},()=>true,()=>{});
  await remove();
  assert.deepEqual(state.products.map(p=>p.id),['real-product-'+label],label+': Delete sample data must remove only sample products.');
  assert.deepEqual(state.batches.map(b=>b.id),['real-batch-'+label],label+': Delete sample data must remove only sample batches.');
  assert.deepEqual(state.movements.map(m=>m.id),['real-movement-'+label],label+': sample history deletion must preserve real movement history.');
}
async function testSampleFormsExportImportRoundTrip(){
  const sample=await makeSampleState();
  assert.equal(sample.products.length,7);
  assert.ok(sample.products.every(p=>String(p.form||'').trim()),'All sample products must have strength/form.');
  assert.equal(sample.products.find(p=>p.name==='Paracetamol 500 mg').form,'500 mg tablet');
  assert.equal(sample.products.find(p=>p.name==='Amoxicillin 500 mg').form,'500 mg capsule');
  assert.equal(sample.products.find(p=>p.name==='Sterile surgical gloves').form,'Powder-free nitrile examination gloves');
  assert.equal(sample.products.find(p=>p.name==='Digital BP monitor').form,'Automatic upper-arm digital blood pressure monitor');

  const migrateState={products:[
    {id:'sample-p1',name:'Paracetamol 500 mg',isSample:true,form:''},
    {id:'real-p1',name:'User product',form:''},
    {id:'sample-p2',name:'Amoxicillin 500 mg',sampleTag:'medstock-demo',form:''}
  ]};
  const migrate=new Function('state',sampleMigrationSource+';return repairSampleProductForms;')(migrateState);
  assert.equal(migrate(),true);
  assert.equal(migrateState.products[0].form,'500 mg tablet');
  assert.equal(migrateState.products[2].form,'500 mg capsule');
  assert.equal(migrateState.products[1].form,'','Real user records must not be altered.');

  const exports=await exportSamples(sample);
  const csvRows=parseCsvRows(exports.csv);
  assert.equal(csvRows.length,7);
  assert.ok(csvRows.every(row=>String(row['Form / Model']||'').trim()));
  assert.ok(csvRows.every(row=>String(row['Is Sample']).toLowerCase()==='true'&&row['Sample Tag']==='medstock-demo'),'Live stock CSV must preserve both sample markers.');
  const workbook=XLSX.read(exports.xlsx,{type:'array',cellDates:true});
  assert.ok(workbook.Sheets['Live Stock'],'XLSX export must contain the Live Stock sheet.');
  const excelRows=XLSX.utils.sheet_to_json(workbook.Sheets['Live Stock'],{defval:''});
  assert.equal(excelRows.length,7);
  assert.ok(excelRows.every(row=>String(row['Form / Model']||'').trim()));
  assert.ok(excelRows.every(row=>row['Is Sample']===true&&row['Sample Tag']==='medstock-demo'),'Live stock Excel export must preserve both sample markers on all seven rows.');

  const csvState=makeImportState(),csvSequence={value:0};
  let csvResult=await createLiveCsvImporter(exports.csv,csvState,csvSequence);
  assert.equal(csvResult.skipped.length,0,'CSV round-trip must skip zero rows.');
  assert.equal(csvState.products.length,7);
  assert.equal(csvState.batches.length,7);
  assertSevenSampleRecords(csvState,'Live-stock CSV importer');
  csvResult=await createLiveCsvImporter(exports.csv,csvState,csvSequence);
  assert.equal(csvResult.skipped.length,0);
  assert.equal(csvState.products.length,7,'Repeated CSV import must not duplicate products.');
  assert.equal(csvState.batches.length,7,'Repeated CSV import must not duplicate batches.');
  assertSevenSampleRecords(csvState,'Repeated live-stock CSV importer');
  await deleteSamplesAndKeepRealInventory(csvState,'CSV');

  const liveExcelState=makeImportState(),liveExcelSequence={value:0};
  const liveExcelResult=await createLiveStockExcelImporter(exports.xlsx,liveExcelState,liveExcelSequence);
  assert.equal(liveExcelResult.skipped.length,0,'Live-stock Excel importer must accept its own export without skipped rows.');
  assertSevenSampleRecords(liveExcelState,'Live-stock Excel importer');
  await createLiveStockExcelImporter(exports.xlsx,liveExcelState,liveExcelSequence);
  assertSevenSampleRecords(liveExcelState,'Repeated live-stock Excel importer');
  await deleteSamplesAndKeepRealInventory(liveExcelState,'LiveExcel');

  const excelState=makeImportState(),excelSequence={value:0};
  let excelResult=await createXlsxImporter(exports.xlsx,excelState,excelSequence);
  assert.equal(excelState.products.length,7,'All sample products must import from Excel.');
  assert.equal(excelState.batches.length,7,'All sample batches must import from Excel.');
  assertSevenSampleRecords(excelState,'All-data Excel importer receiving live-stock format');
  assert.ok(excelResult.messages.some(m=>m.includes('7 batch row(s) imported; 0 row(s) skipped')));
  excelResult=await createXlsxImporter(exports.xlsx,excelState,excelSequence);
  assert.equal(excelState.products.length,7,'Repeated XLSX import must not duplicate products.');
  assert.equal(excelState.batches.length,7,'Repeated XLSX import must not duplicate batches.');
  assertSevenSampleRecords(excelState,'Repeated all-data Excel importer receiving live-stock format');
  await deleteSamplesAndKeepRealInventory(excelState,'ExcelFallback');

  const allDataBuffer=makeAllDataWorkbook(sample);
  const allDataState=makeImportState(),allDataResult=await createXlsxImporter(allDataBuffer,allDataState,{value:0});
  assertSevenSampleRecords(allDataState,'All-data workbook importer');
  assert.ok(allDataResult.messages.some(m=>m.includes('7 batch row(s) imported; 0 row(s) skipped')),'All-data workbook summary must report seven rows imported.');
  await deleteSamplesAndKeepRealInventory(allDataState,'AllData');

  const collisionState=makeImportState();
  const sampleProduct=sample.products[0],sampleBatch=sample.batches[0];
  collisionState.products.push({...sampleProduct,id:'real-collision-product',isSample:false,sampleTag:''});
  collisionState.batches.push({...sampleBatch,id:'real-collision-batch',productId:'real-collision-product',isSample:false,sampleTag:''});
  collisionState.movements.push({id:'real-collision-movement',batchId:'real-collision-batch',productId:'real-collision-product',type:'received',quantity:8});
  await createXlsxImporter(allDataBuffer,collisionState,{value:0});
  assert.equal(collisionState.products.length,8,'Sample import must keep a same-named real product separate.');
  assert.equal(collisionState.batches.length,8,'Sample import must keep the real batch separate from the sample lot.');
  assert.equal(collisionState.products.find(p=>p.id==='real-collision-product').isSample,false,'Import must not reclassify real product as sample.');
  assert.equal(collisionState.batches.find(b=>b.id==='real-collision-batch').isSample,false,'Import must not reclassify real batch as sample.');
  assert.equal(collisionState.products.filter(p=>p.isSample===true&&p.sampleTag==='medstock-demo').length,7,'All seven imported samples must retain their tags beside duplicate real inventory.');
  assert.equal(collisionState.batches.filter(b=>b.isSample===true&&b.sampleTag==='medstock-demo').length,7,'All seven imported sample batches must remain independently tagged.');
  const collisionDelete=extract('async function deleteSampleData(){','const tourSteps');
  const removeCollisions=new Function('state','prompt','toast','save','render',collisionDelete+';return deleteSampleData;')(collisionState,()=> 'DELETE SAMPLES',()=>{},()=>true,()=>{});
  await removeCollisions();
  assert.deepEqual(collisionState.products.map(p=>p.id),['real-collision-product'],'Deleting imported samples must preserve the same-named real product.');
  assert.deepEqual(collisionState.batches.map(b=>b.id),['real-collision-batch'],'Deleting imported samples must preserve the real batch.');
  assert.deepEqual(collisionState.movements.map(m=>m.id),['real-collision-movement'],'Deleting imported samples must preserve real stock history.');


  const wrongFileState=makeImportState();
  wrongFileState.products.push({id:'keep-product',name:'Existing real medicine'});
  wrongFileState.batches.push({id:'keep-batch',productId:'keep-product',batchNumber:'KEEP-01',currentQty:9});
  const wrongFileResult=await createLiveStockExcelImporter(allDataBuffer,wrongFileState,{value:0});
  assert.ok(wrongFileResult.messages.some(m=>m.includes('Wrong Excel file')&&m.includes('All data backup workbook')&&m.includes('Settings')),'Live-stock importer must clearly identify an All data workbook and direct the user to the correct importer.');
  assert.equal(wrongFileState.products.length,1,'Wrong-file detection must not add or remove products.');
  assert.equal(wrongFileState.batches.length,1,'Wrong-file detection must not add or remove batches.');
}

function fractionalImportRows(){
  const common={manufacturer:'Test Labs',form:'5 mL vial',expiryDate:'2030-12-31',mfgDate:'',purchasePrice:1.5};
  return [
    {...common,productId:'frac-L',productName:'Fractional litre stock',batchId:'frac-L-batch',batchNumber:'LOT-L',openingQty:2.5,currentQty:2.5,unit:'L',minStock:0.5},
    {...common,productId:'frac-mL',productName:'Fractional millilitre stock',batchId:'frac-mL-batch',batchNumber:'LOT-ML',openingQty:2.5,currentQty:2.5,unit:'mL',minStock:0.5},
    {...common,productId:'frac-g',productName:'Fractional gram stock',batchId:'frac-g-batch',batchNumber:'LOT-G',openingQty:2.5,currentQty:2.5,unit:'g',minStock:0.5},
    {...common,productId:'frac-kg',productName:'Fractional kilogram stock',batchId:'frac-kg-batch',batchNumber:'LOT-KG',openingQty:2.5,currentQty:2.5,unit:'kg',minStock:0.5},
    {...common,productId:'frac-units',productName:'Fractional countable stock',batchId:'frac-units-batch',batchNumber:'LOT-UNITS',openingQty:2.5,currentQty:2.5,unit:'units',minStock:0},
    {...common,productId:'frac-precision',productName:'Excess decimal stock',batchId:'frac-precision-batch',batchNumber:'LOT-PRECISION',openingQty:1.2345,currentQty:1.2345,unit:'mL',minStock:0}
  ];
}
async function testFractionalStockImports(){
  const rows=fractionalImportRows();
  const csvHeader='Product ID,Product Name,Manufacturer,Form / Model,Batch ID,Batch Number,MFG Date,Expiry Date,Opening Quantity,Current Quantity,Unit,Purchase Price,Minimum Stock';
  const csv=[csvHeader,...rows.map(row=>[row.productId,row.productName,row.manufacturer,row.form,row.batchId,row.batchNumber,row.mfgDate,row.expiryDate,row.openingQty,row.currentQty,row.unit,row.purchasePrice,row.minStock].join(','))].join('\r\n');
  const csvState=makeImportState(),csvResult=await createLiveCsvImporter(csv,csvState,{value:0});
  assert.equal(csvState.batches.length,4,'Live-stock CSV must import valid fractional mL, L, g and kg rows.');
  assert.equal(csvState.batches[0].unit,'L');
  assert.equal(csvState.batches[0].currentQty,2.5);
  assert.equal(csvState.batches[0].openingQty,2.5);
  assert.equal(csvState.batches[0].minStock,0.5);
  assert.equal(csvResult.skipped.length,2,'Live-stock CSV must skip 2.5 units and 1.2345 mL.');
  assert.deepEqual(csvState.batches.map(batch=>batch.unit).sort(),['L','g','kg','mL'].sort());

  const workbook=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook,XLSX.utils.json_to_sheet(rows.map(row=>({
    'Product ID':row.productId,'Product Name':row.productName,'Manufacturer':row.manufacturer,'Form / Model':row.form,
    'Batch ID':row.batchId,'Batch Number':row.batchNumber,'MFG Date':row.mfgDate,'Expiry Date':row.expiryDate,
    'Opening Quantity':row.openingQty,'Current Quantity':row.currentQty,'Unit':row.unit,
    'Purchase Price':row.purchasePrice,'Minimum Stock':row.minStock
  }))), 'Live Stock');
  const liveExcelBuffer=XLSX.write(workbook,{bookType:'xlsx',type:'array'});
  const liveExcelState=makeImportState(),liveExcelResult=await createLiveStockExcelImporter(liveExcelBuffer,liveExcelState,{value:0});
  assert.equal(liveExcelState.batches.length,4,'Live-stock Excel must import valid fractional mL, L, g and kg rows.');
  assert.equal(liveExcelState.batches[0].currentQty,2.5);
  assert.equal(liveExcelState.batches[0].openingQty,2.5);
  assert.equal(liveExcelResult.skipped.length,2,'Live-stock Excel must reject fractional countable and over-precision rows.');
  assert.deepEqual(liveExcelState.batches.map(batch=>batch.unit).sort(),['L','g','kg','mL'].sort());

  const mockSheets={Batches:{rows:rows.map(row=>({...row}))}};
  const mockXlsx={read:()=>({Sheets:mockSheets,SheetNames:['Batches']}),utils:{sheet_to_json:sheet=>sheet.rows}};
  const fullState=makeImportState(),fullResult=await createXlsxImporter(new Uint8Array([1]),fullState,{value:0},mockXlsx);
  assert.equal(fullState.batches.length,4,'Settings all-data Excel import must import valid fractional mL, L, g and kg stock.');
  assert.equal(fullState.batches[0].currentQty,2.5);
  assert.equal(fullState.batches[0].openingQty,2.5);
  assert.equal(fullState.batches[0].minStock,0.5);
  assert.deepEqual(fullState.batches.map(batch=>batch.unit).sort(),['L','g','kg','mL'].sort());
  assert.ok(fullResult.messages.some(message=>message.includes('4 batch row(s) imported; 2 row(s) skipped')),'Settings all-data Excel import reports both invalid fractional rows.');
}
async function testExcelQuantityGroupingAndMaximum(){
  const valid={productName:'Indian maximum',manufacturer:'Test Labs',form:'500 mg tablet',batchNumber:'MAX-INDIA',expiryDate:'2027-12-31',openingQty:'10,00,000',currentQty:'10,00,000',minStock:'1,00,000',unit:'strips',purchasePrice:12.5};
  const malformed={productName:'Malformed grouping',manufacturer:'Test Labs',form:'500 mg tablet',batchNumber:'BAD-GROUP',expiryDate:'2027-12-31',openingQty:'1,0,0',currentQty:'1,0,0',minStock:0,unit:'strips',purchasePrice:12.5};
  const overLimit={productName:'Over the limit',manufacturer:'Test Labs',form:'500 mg tablet',batchNumber:'OVER-LIMIT',expiryDate:'2027-12-31',openingQty:1000001,currentQty:1000001,minStock:0,unit:'strips',purchasePrice:12.5};
  const rows=[valid,malformed,overLimit];
  const mockXlsx={read:()=>({Sheets:{Batches:{rows}},SheetNames:['Batches']}),utils:{sheet_to_json:sheet=>sheet.rows}};
  const state=makeImportState(),result=await createXlsxImporter(new Uint8Array([1]),state,{value:0},mockXlsx);
  assert.equal(state.batches.length,1,'Only the valid Indian-grouped maximum row should be imported from Excel.');
  assert.equal(state.batches[0].openingQty,1000000);
  assert.equal(state.batches[0].currentQty,1000000);
  assert.equal(state.batches[0].minStock,100000);
  const skipped=result.skippedReports.flatMap(report=>report.rows||[]);
  assert.deepEqual(skipped.map(item=>item.rowNumber),['Batches row 3','Batches row 4'],'Excel import should report both invalid worksheet rows.');
  assert.ok(skipped.every(item=>/whole number|1,000,000/.test(item.reason)),'Each invalid Excel quantity row must show a clear reason.');
}
async function testExcelImportSkipsOnlyTheBadRow(){
  const badRow={};Object.defineProperty(badRow,'productName',{get(){throw new ReferenceError('rowIndex is not defined')}});
  const goodRow={productName:'Valid medicine',manufacturer:'Test Labs',form:'500 mg tablet',batchNumber:'GOOD-01',expiryDate:'2027-12-31',openingQty:10,currentQty:10,minStock:0,unit:'strips',purchasePrice:12.5};
  const mockXlsx={read:()=>({Sheets:{Batches:{rows:[badRow,goodRow]}},SheetNames:['Batches']}),utils:{sheet_to_json:sheet=>sheet.rows}};
  const state=makeImportState(),result=await createXlsxImporter(new Uint8Array([1]),state,{value:0},mockXlsx);
  assert.equal(state.products.length,1,'Valid product after malformed row still imports.');
  assert.equal(state.batches.length,1,'Valid batch after malformed row still imports.');
  assert.equal(state.batches[0].currentQty,10,'Valid row quantity is preserved.');
  assert.ok(result.messages.some(message=>message.includes('1 batch row(s) imported; 1 row(s) skipped')),'Import summary reports valid and skipped rows.');
  const skipped=result.skippedReports.flatMap(report=>report.rows||[]);
  assert.equal(skipped.length,1,'Only the bad batch row is skipped.');
  assert.equal(skipped[0].rowNumber,'Batches row 2','The failed row number is displayed.');
  assert.ok(skipped[0].reason.includes('rowIndex is not defined'),'The actual row error reason is displayed.');
}
function testQuantityRoundingEveryPath(){
  const round=new Function(quantityCore+';return roundQuantity;')();
  assert.equal(round(0.1+0.2),0.3);
  assert.equal(round(0.7000000000000001),0.7);
  assert.equal(round(-0.0001),0);

  const movementSource=extract('function movement(batch,type,qty,reason,extra={}){','const nav=');
  const state={movements:[]},messages=[];
  const move=new Function('remainingDays','toast','state','uid','currentOperator','authSession','isExpiryQuarantineWarehouse',
    quantityCore+movementSource+';return movement;')(
      ()=>30,m=>messages.push(m),state,()=> 'movement-'+state.movements.length,()=> 'Test',null,()=>true
    );
  const batch={id:'whole-unit-batch',productId:'p1',batchNumber:'L-1',currentQty:10,unit:'strips',expiryDate:'2027-12-31'};
  assert.equal(move(batch,'dispatched',1,'test'),true);
  assert.equal(move(batch,'dispatched',1,'test'),true);
  assert.equal(move(batch,'dispatched',1,'test'),true);
  assert.equal(batch.currentQty,7,'Whole-number stock deductions must preserve exact balances.');
  assert.equal(move(batch,'returned',3,'return'),true);
  assert.equal(batch.currentQty,10,'Returning the outstanding dispatched whole quantity restores the balance.');
  assert.equal(move(batch,'returned',1,'excess-return'),false,'Returns beyond dispatched quantity are blocked.');
  assert.equal(move(batch,'dispatched',11,'over-dispatch'),false,'An over-dispatch must never create negative stock.');
  assert.equal(batch.currentQty,10,'Blocked movements must not mutate the stock balance.');
  const fractionalBatch={id:'fractional-L',productId:'p1',batchNumber:'L-FRACTION',currentQty:0,unit:'L',expiryDate:'2027-12-31'};
  assert.equal(move(fractionalBatch,'received',0.1,'fractional receipt'),true,'A 0.1 L stock receipt is accepted.');
  assert.equal(move(fractionalBatch,'received',0.2,'fractional receipt'),true,'A 0.2 L stock receipt is accepted.');
  assert.equal(fractionalBatch.currentQty,0.3,'0.1 + 0.2 is stored as exactly 0.3.');
  assert.equal(move(fractionalBatch,'dispatched',0.3,'fractional dispatch'),true,'The exact 0.3 L balance can be dispatched.');
  assert.equal(fractionalBatch.currentQty,0,'0.1 + 0.2 - 0.3 must leave exactly 0.');
  assert.equal(Object.is(fractionalBatch.currentQty,-0),false,'Zero balances must never be negative zero.');
  assert.equal(move(batch,'dispatched',0.5,'fractional'),false,'Stock actions reject decimal quantities for countable units.');

  const sumSource=extract('function qtySum(batches){','const REMINDER_DEFAULTS');
  const qtySum=new Function('roundQuantity',sumSource+';return qtySum;')(round);
  assert.equal(qtySum([{currentQty:0.1},{currentQty:0.2}]),0.3);
  const parser=new Function('roundQuantity',quantityCore+numberParserSource+';return parseImportNumber;')(round);
  assert.equal(parser(0.30000000000000004),null,'Default countable CSV quantity import must reject fractional quantities.');
  assert.equal(parser('0.3'),null,'Default countable string CSV quantities must also reject decimals.');
  assert.equal(parser('2.5','L'),2.5,'CSV numeric parser accepts 2.5 L.');
  assert.equal(parser('2.5','mL'),2.5,'CSV numeric parser accepts 2.5 mL.');
  assert.equal(parser('2.5','units'),null,'CSV numeric parser rejects 2.5 generic units.');
  assert.equal(parser('1.2345','mL'),null,'CSV numeric parser rejects more than three decimal places.');
  assert.equal(parser('1,00,000'),100000,'Indian grouping remains valid.');
  assert.equal(parser('10,00,000'),1000000,'Indian grouping accepts the maximum.');
  assert.equal(parser('1,000,000'),1000000,'International grouping remains valid.');
  assert.equal(parser('1,0,0'),null,'Malformed comma grouping is rejected.');
  assert.equal(parser('1,00,00'),null,'Incomplete Indian grouping is rejected.');
  assert.equal(parser('100,00,000'),null,'Three-digit leading Indian group is rejected.');
  assert.equal(parser('1000001'),null,'Import parser enforces the one-million cap.');
  assert.equal(parser(1000000),1000000,'Numeric Excel cell accepts exactly one million.');
  assert.equal(parser(1000001),null,'Numeric Excel cell cannot bypass the one-million cap.');
  const normalize=new Function(quantityCore+';return normalizedQuantityNumber;')();
  assert.ok(Number.isNaN(normalize('1,0,0')),'Excel normalization rejects malformed grouping.');
  assert.equal(normalize('1,00,000'),100000,'Excel normalization accepts Indian grouping.');
  assert.equal(normalize('10,00,000'),1000000,'Excel normalization accepts the Indian-grouped maximum.');
  assert.ok(Number.isNaN(normalize('1,00,00')),'Excel normalization rejects incomplete Indian grouping.');
  const unitSource=extract('function unitBreakdown(batches){','function reportsPage()');
  assert.ok(unitSource.includes('roundQuantity((by[u]||0)+roundQuantity(b.currentQty||0))'));
  const reports=extract('function reportsPage(){','function notificationDeliveryLabel');
  assert.ok(reports.includes('roundQuantity(n+roundQuantity(m.quantity||0))'));
  assert.ok(html.includes('Math.min(returnable,Math.max(0,MAX_BATCH_QUANTITY-available))'));
  assert.ok(html.includes('qty=normalizedQuantityNumber(qtyRaw)'));
  assert.ok(html.includes('quantity:actionQty,before,after:batch.currentQty'));
  const live=extract('function importLiveStock(e){','function excelDate');
  assert.ok(live.includes('desiredQty=parseImportNumber(desiredRaw,unit)')&&live.includes("parseImportNumber(openingRaw,unit)")&&live.includes("parseImportNumber(minimumStockRaw,unit)"));
  const excel=extract('function importExcel(e){','let nativeNotificationTimer');
  assert.ok(excel.includes("batchQuantityError(openingRaw,unit,'Opening quantity',true)")&&excel.includes("batchQuantityError(currentRaw,unit,'Current quantity',true)"));
}
function testApplicationSyntaxAndRecoveryStartup(){
  const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]).filter(s=>s.trim());
  assert.ok(scripts.length);
  for(const script of scripts)new Function(script);
  assert.ok(html.includes('if(!dataRecoveryRequired&&repairSampleProductForms())await save();await generateAlerts();setMobileSidebarOpen(false,false);render();if(dataRecoveryRequired)showDataRecoveryWarning();else if(!hasAcceptedPrivacyPolicy())showPrivacyAcceptance();else{initAuth();if(!appLockConfig){showWelcomeLogin();startNotificationPermissionFlow()}}'));
  assert.ok(html.includes('function showDataRecoveryWarning(){')&&html.includes('if(!dataRecoveryRequired)return;'));
  assert.ok(!html.includes('async function checkCloudUpdates(')&&!html.includes('function applyCloudPayload('),'Cloud restore/update code must be absent in local-only mode.');
  assert.ok(html.includes('function saveLocalWorkspace('),'Local workspace persistence must remain available.');
}
(async()=>{
  await testRecoveryDetectionAndSaveLock();
  await testBackupRestoreUnlocksRecovery();
  await testSampleFormsExportImportRoundTrip();
  await testFractionalStockImports();
  await testExcelQuantityGroupingAndMaximum();
  await testExcelImportSkipsOnlyTheBadRow();
  testQuantityRoundingEveryPath();
  testApplicationSyntaxAndRecoveryStartup();
  process.stdout.write('PASS Issue 16: damaged data warning, exact preservation, save/cloud lock and validated restore\n');
  process.stdout.write('PASS Issue 17: sample forms, actual SheetJS XLSX and CSV round-trips with zero skips and no duplicates\n');
  process.stdout.write('PASS Issue 18: integer stock actions, exact money rounding, strict imports and return limits\n');
  process.stdout.write('All Issues 16–18 regression tests passed.\n');
})().catch(error=>{process.stderr.write('FAIL '+(error.stack||error.message||error)+'\n');process.exitCode=1});
async function exportSamples(state){
  const downloads=[];
  const download=async(name,content,type)=>{downloads.push({name,content,type});return true};
  const productOf=batch=>state.products.find(p=>p.id===batch.productId)||{};
  const reminderSettingsFor=batch=>({'1d':true,'7d':true,'30d':true,'45d':true,'90d':true,...(batch.reminderSettings||{})});
  const cellSource=extract('function csvCell(v){','async function exportCSV()');
  const csvSource=extract('async function exportCSV(){','async function exportMovements()');
  const exportCSV=new Function('state','productOf','reminderSettingsFor','todayISO','download','toast',
    sampleMarkerSource+cellSource+csvSource+';return exportCSV;')(state,productOf,reminderSettingsFor,todayISO,download,()=>{});
  await exportCSV();
  const excelSource=extract('async function exportLiveStockExcel(){','function parseCsvRows');
  const exportExcel=new Function('state','productOf','reminderSettingsFor','todayISO','download','toast','window','XLSX','canExportLiveStock',
    "const roundMoney=value=>{const number=Number(value);return Number.isFinite(number)?Math.round((number+Math.sign(number)*Number.EPSILON*Math.max(1,Math.abs(number)))*100)/100:0};"+sampleMarkerSource+excelSource+';return exportLiveStockExcel;')(state,productOf,reminderSettingsFor,todayISO,download,()=>{},{XLSX},XLSX,()=>true);
  await exportExcel();
  const csv=downloads.find(item=>item.name.endsWith('.csv')),xlsx=downloads.find(item=>item.name.endsWith('.xlsx'));
  assert.ok(csv&&xlsx,'CSV and XLSX exports must both be created.');
  return {csv:csv.content,xlsx:xlsx.content};
}

async function testSampleFormsExportImportRoundTrip(){
  const sample=await makeSampleState();
  assert.equal(sample.products.length,7);
  assert.ok(sample.products.every(p=>String(p.form||'').trim()),'All sample products must have strength/form.');
  assert.equal(sample.products.find(p=>p.name==='Paracetamol 500 mg').form,'500 mg tablet');
  assert.equal(sample.products.find(p=>p.name==='Amoxicillin 500 mg').form,'500 mg capsule');
  assert.equal(sample.products.find(p=>p.name==='Sterile surgical gloves').form,'Powder-free nitrile examination gloves');
  assert.equal(sample.products.find(p=>p.name==='Digital BP monitor').form,'Automatic upper-arm digital blood pressure monitor');

  const migrateState={products:[
    {id:'sample-p1',name:'Paracetamol 500 mg',isSample:true,form:''},
    {id:'real-p1',name:'User product',form:''},
    {id:'sample-p2',name:'Amoxicillin 500 mg',sampleTag:'medstock-demo',form:''}
  ]};
  const migrate=new Function('state',sampleMigrationSource+';return repairSampleProductForms;')(migrateState);
  assert.equal(migrate(),true);
  assert.equal(migrateState.products[0].form,'500 mg tablet');
  assert.equal(migrateState.products[2].form,'500 mg capsule');
  assert.equal(migrateState.products[1].form,'','Real user records must not be altered.');

  const exports=await exportSamples(sample);
  const csvRows=parseCsvRows(exports.csv);
  assert.equal(csvRows.length,7);
  assert.ok(csvRows.every(row=>String(row['Form / Model']||'').trim()));
  assert.ok(csvRows.every(row=>String(row['Is Sample']).toLowerCase()==='true'&&row['Sample Tag']==='medstock-demo'),'Live stock CSV must preserve both sample markers.');
  const workbook=XLSX.read(exports.xlsx,{type:'array',cellDates:true});
  assert.ok(workbook.Sheets['Live Stock'],'XLSX export must contain the Live Stock sheet.');
  const excelRows=XLSX.utils.sheet_to_json(workbook.Sheets['Live Stock'],{defval:''});
  assert.equal(excelRows.length,7);
  assert.ok(excelRows.every(row=>String(row['Form / Model']||'').trim()));
  assert.ok(excelRows.every(row=>row['Is Sample']===true&&row['Sample Tag']==='medstock-demo'),'Live stock Excel export must preserve both sample markers on all seven rows.');

  const csvState=makeImportState(),csvSequence={value:0};
  let csvResult=await createLiveCsvImporter(exports.csv,csvState,csvSequence);
  assert.equal(csvResult.skipped.length,0,'CSV round-trip must skip zero rows.');
  assert.equal(csvState.products.length,7);
  assert.equal(csvState.batches.length,7);
  assertSevenSampleRecords(csvState,'Live-stock CSV importer');
  csvResult=await createLiveCsvImporter(exports.csv,csvState,csvSequence);
  assert.equal(csvResult.skipped.length,0);
  assert.equal(csvState.products.length,7,'Repeated CSV import must not duplicate products.');
  assert.equal(csvState.batches.length,7,'Repeated CSV import must not duplicate batches.');
  assertSevenSampleRecords(csvState,'Repeated live-stock CSV importer');
  deleteSamplesAndKeepRealInventory(csvState,'CSV');

  const liveExcelState=makeImportState(),liveExcelSequence={value:0};
  const liveExcelResult=await createLiveStockExcelImporter(exports.xlsx,liveExcelState,liveExcelSequence);
  assert.equal(liveExcelResult.skipped.length,0,'Live-stock Excel importer must accept its own export without skipped rows.');
  assertSevenSampleRecords(liveExcelState,'Live-stock Excel importer');
  await createLiveStockExcelImporter(exports.xlsx,liveExcelState,liveExcelSequence);
  assertSevenSampleRecords(liveExcelState,'Repeated live-stock Excel importer');
  deleteSamplesAndKeepRealInventory(liveExcelState,'LiveExcel');

  const excelState=makeImportState(),excelSequence={value:0};
  let excelResult=await createXlsxImporter(exports.xlsx,excelState,excelSequence);
  assert.equal(excelState.products.length,7,'All sample products must import from Excel.');
  assert.equal(excelState.batches.length,7,'All sample batches must import from Excel.');
  assertSevenSampleRecords(excelState,'All-data Excel importer receiving live-stock format');
  assert.ok(excelResult.messages.some(m=>m.includes('7 batch row(s) imported; 0 row(s) skipped')));
  excelResult=await createXlsxImporter(exports.xlsx,excelState,excelSequence);
  assert.equal(excelState.products.length,7,'Repeated XLSX import must not duplicate products.');
  assert.equal(excelState.batches.length,7,'Repeated XLSX import must not duplicate batches.');
  assertSevenSampleRecords(excelState,'Repeated all-data Excel importer receiving live-stock format');
  deleteSamplesAndKeepRealInventory(excelState,'ExcelFallback');

  const allDataBuffer=makeAllDataWorkbook(sample);
  const allDataState=makeImportState(),allDataResult=await createXlsxImporter(allDataBuffer,allDataState,{value:0});
  assertSevenSampleRecords(allDataState,'All-data workbook importer');
  assert.ok(allDataResult.messages.some(m=>m.includes('7 batch row(s) imported; 0 row(s) skipped')),'All-data workbook summary must report seven rows imported.');
  deleteSamplesAndKeepRealInventory(allDataState,'AllData');

  const collisionState=makeImportState();
  const sampleProduct=sample.products[0],sampleBatch=sample.batches[0];
  collisionState.products.push({...sampleProduct,id:'real-collision-product',isSample:false,sampleTag:''});
  collisionState.batches.push({...sampleBatch,id:'real-collision-batch',productId:'real-collision-product',isSample:false,sampleTag:''});
  collisionState.movements.push({id:'real-collision-movement',batchId:'real-collision-batch',productId:'real-collision-product',type:'received',quantity:8});
  await createXlsxImporter(allDataBuffer,collisionState,{value:0});
  assert.equal(collisionState.products.length,8,'Sample import must keep a same-named real product separate.');
  assert.equal(collisionState.batches.length,8,'Sample import must keep the real batch separate from the sample lot.');
  assert.equal(collisionState.products.find(p=>p.id==='real-collision-product').isSample,false,'Import must not reclassify real product as sample.');
  assert.equal(collisionState.batches.find(b=>b.id==='real-collision-batch').isSample,false,'Import must not reclassify real batch as sample.');
  assert.equal(collisionState.products.filter(p=>p.isSample===true&&p.sampleTag==='medstock-demo').length,7,'All seven imported samples must retain their tags beside duplicate real inventory.');
  assert.equal(collisionState.batches.filter(b=>b.isSample===true&&b.sampleTag==='medstock-demo').length,7,'All seven imported sample batches must remain independently tagged.');
  const collisionDelete=extract('async function deleteSampleData(){','const tourSteps');
  const removeCollisions=new Function('state','prompt','toast','save','render',collisionDelete+';return deleteSampleData;')(collisionState,()=> 'DELETE SAMPLES',()=>{},()=>true,()=>{});
  removeCollisions();
  assert.deepEqual(collisionState.products.map(p=>p.id),['real-collision-product'],'Deleting imported samples must preserve the same-named real product.');
  assert.deepEqual(collisionState.batches.map(b=>b.id),['real-collision-batch'],'Deleting imported samples must preserve the real batch.');
  assert.deepEqual(collisionState.movements.map(m=>m.id),['real-collision-movement'],'Deleting imported samples must preserve real stock history.');


  const wrongFileState=makeImportState();
  wrongFileState.products.push({id:'keep-product',name:'Existing real medicine'});
  wrongFileState.batches.push({id:'keep-batch',productId:'keep-product',batchNumber:'KEEP-01',currentQty:9});
  const wrongFileResult=await createLiveStockExcelImporter(allDataBuffer,wrongFileState,{value:0});
  assert.ok(wrongFileResult.messages.some(m=>m.includes('Wrong Excel file')&&m.includes('All data backup workbook')&&m.includes('Settings')),'Live-stock importer must clearly identify an All data workbook and direct the user to the correct importer.');
  assert.equal(wrongFileState.products.length,1,'Wrong-file detection must not add or remove products.');
  assert.equal(wrongFileState.batches.length,1,'Wrong-file detection must not add or remove batches.');
}

function testQuantityRoundingEveryPath(){
  const round=new Function(quantityCore+';return roundQuantity;')();
  assert.equal(round(0.1+0.2),0.3);
  assert.equal(round(0.7000000000000001),0.7);
  assert.equal(round(-0.0001),0);

  const movementSource=extract('function movement(batch,type,qty,reason,extra={}){','const nav=');
  const state={movements:[]},messages=[];
  const move=new Function('remainingDays','toast','state','uid','currentOperator','authSession','isExpiryQuarantineWarehouse',
    quantityCore+movementSource+';return movement;')(
      ()=>30,m=>messages.push(m),state,()=> 'movement-'+state.movements.length,()=> 'Test',null,()=>true
    );
  const batch={id:'whole-unit-batch',productId:'p1',batchNumber:'L-1',currentQty:10,unit:'strips',expiryDate:'2027-12-31'};
  assert.equal(move(batch,'dispatched',1,'test'),true);
  assert.equal(move(batch,'dispatched',1,'test'),true);
  assert.equal(move(batch,'dispatched',1,'test'),true);
  assert.equal(batch.currentQty,7,'Whole-number stock deductions must preserve exact balances.');
  assert.equal(move(batch,'returned',3,'return'),true);
  assert.equal(batch.currentQty,10,'Returning the outstanding dispatched whole quantity restores the balance.');
  assert.equal(move(batch,'returned',1,'excess-return'),false,'Returns beyond dispatched quantity are blocked.');
  assert.equal(move(batch,'dispatched',11,'over-dispatch'),false,'An over-dispatch must never create negative stock.');
  assert.equal(batch.currentQty,10,'Blocked movements must not mutate the stock balance.');
  const fractionalBatch={id:'fractional-L',productId:'p1',batchNumber:'L-FRACTION',currentQty:0,unit:'L',expiryDate:'2027-12-31'};
  assert.equal(move(fractionalBatch,'received',0.1,'fractional receipt'),true,'A 0.1 L stock receipt is accepted.');
  assert.equal(move(fractionalBatch,'received',0.2,'fractional receipt'),true,'A 0.2 L stock receipt is accepted.');
  assert.equal(fractionalBatch.currentQty,0.3,'0.1 + 0.2 is stored as exactly 0.3.');
  assert.equal(move(fractionalBatch,'dispatched',0.3,'fractional dispatch'),true,'The exact 0.3 L balance can be dispatched.');
  assert.equal(fractionalBatch.currentQty,0,'0.1 + 0.2 - 0.3 must leave exactly 0.');
  assert.equal(Object.is(fractionalBatch.currentQty,-0),false,'Zero balances must never be negative zero.');
  assert.equal(move(batch,'dispatched',0.5,'fractional'),false,'Stock actions reject decimal quantities for countable units.');

  const sumSource=extract('function qtySum(batches){','const REMINDER_DEFAULTS');
  const qtySum=new Function('roundQuantity',sumSource+';return qtySum;')(round);
  assert.equal(qtySum([{currentQty:0.1},{currentQty:0.2}]),0.3);
  const parser=new Function('roundQuantity',quantityCore+numberParserSource+';return parseImportNumber;')(round);
  assert.equal(parser(0.30000000000000004),null,'Quantity imports reject decimal numbers.');
  assert.equal(parser('0.3'),null,'Quantity imports reject decimal strings.');
  assert.equal(parser('1,00,000'),100000,'Quantity imports accept Indian comma grouping.');
  const unitSource=extract('function unitBreakdown(batches){','function reportsPage()');
  assert.ok(unitSource.includes('roundQuantity((by[u]||0)+roundQuantity(b.currentQty||0))'));
  const reports=extract('function reportsPage(){','function notificationDeliveryLabel');
  assert.ok(reports.includes('roundQuantity(n+roundQuantity(m.quantity||0))'));
  assert.ok(html.includes('Math.min(returnable,Math.max(0,MAX_BATCH_QUANTITY-available))'));
  assert.ok(html.includes('qty=normalizedQuantityNumber(qtyRaw)'));
  assert.ok(html.includes('quantity:actionQty,before,after:batch.currentQty'));
  const live=extract('function importLiveStock(e){','function excelDate');
  assert.ok(live.includes('desiredQty=parseImportNumber(desiredRaw,unit)')&&live.includes('parseImportMoney(purchaseRaw)'));
  const excel=extract('function importExcel(e){','let nativeNotificationTimer');
  assert.ok(excel.includes("batchQuantityError(openingRaw,unit,'Opening quantity',true)")&&excel.includes("batchQuantityError(currentRaw,unit,'Current quantity',true)"));
}
function testApplicationSyntaxAndRecoveryStartup(){
  const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]).filter(s=>s.trim());
  assert.ok(scripts.length);
  for(const script of scripts)new Function(script);
  assert.ok(html.includes('if(!dataRecoveryRequired&&repairSampleProductForms())await save();await generateAlerts();setMobileSidebarOpen(false,false);render();if(dataRecoveryRequired)showDataRecoveryWarning();else if(!hasAcceptedPrivacyPolicy())showPrivacyAcceptance();else{initAuth();if(!appLockConfig){showWelcomeLogin();startNotificationPermissionFlow()}}'));
  assert.ok(html.includes('function showDataRecoveryWarning(){')&&html.includes('if(!dataRecoveryRequired)return;'));
  assert.ok(!html.includes('async function checkCloudUpdates(')&&!html.includes('function applyCloudPayload('),'Cloud update and restore hooks must be absent in local-only mode.');
  assert.ok(html.includes('function saveLocalWorkspace('),'Local device workspace persistence must remain available.');
}
(async()=>{
  testRecoveryDetectionAndSaveLock();
  testBackupRestoreUnlocksRecovery();
  await testSampleFormsExportImportRoundTrip();
  await testFractionalStockImports();
  testQuantityRoundingEveryPath();
  testApplicationSyntaxAndRecoveryStartup();
  process.stdout.write('PASS Issue 16: damaged data warning, exact preservation, save/cloud lock and validated restore\n');
  process.stdout.write('PASS Issue 17: sample forms, actual SheetJS XLSX and CSV round-trips with zero skips and no duplicates\n');
  process.stdout.write('PASS Issue 18: integer stock actions, decimal-safe money totals, strict imports and return limits\n');
  process.stdout.write('All Issues 16–18 regression tests passed.\n');
})().catch(error=>{process.stderr.write('FAIL '+(error.stack||error.message||error)+'\n');process.exitCode=1});
