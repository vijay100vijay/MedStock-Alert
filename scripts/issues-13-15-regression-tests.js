'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
function extract(start,end){const a=html.indexOf(start),b=html.indexOf(end,a+start.length);assert.ok(a>=0&&b>a,'Missing source range: '+start);return html.slice(a,b).trim()}
const validation=extract('const MAX_BATCH_QUANTITY=1000000;','\n  function movement');
const today=()=>{const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),v=k=>p.find(x=>x.type===k).value;return v('year')+'-'+v('month')+'-'+v('day')};
const sane=new Function('todayISO',extract("function isSaneInventoryDate(expiry,mfg='')","\n  const money=")+';return isSaneInventoryDate;')(today);
function testReminders(){
 const parser=new Function(validation+';return {parseCustomReminderDays,customReminderDaysError};')();
 assert.deepEqual(parser.parseCustomReminderDays('5, 12'),{valid:true,values:[5,12],invalid:[]});
 assert.deepEqual(parser.parseCustomReminderDays('5, 12, 5'),{valid:true,values:[5,12],invalid:[]});
 assert.deepEqual(parser.parseCustomReminderDays(''),{valid:true,values:[],invalid:[]});
 assert.equal(parser.parseCustomReminderDays('[5, 12]').valid,false);
 for(const bad of ['abc','500','-1','2.5']){const result=parser.parseCustomReminderDays(bad);assert.equal(result.valid,false);assert.ok(parser.customReminderDaysError(result).includes(bad));assert.ok(parser.customReminderDaysError(result).includes('1 to 365'))}
 const addForm=extract('function addStockModal(){','async function submitAddStock(e){');
 const addSubmit=extract('function submitAddStock(e){','\n  function returnableQuantityForBatch');
 assert.ok(!addForm.includes('customReminderDays')&&!addForm.includes('Additional custom reminder days'),'Add Stock must not display custom reminder days.');
 assert.ok(!addSubmit.includes('customReminderDays'),'Add Stock must not read or store custom reminder days.');
}
function testImportRestore(){
 const validator=extract('function validateBackupPayload(root){','\n  function restoreBackup(e)');
 const validate=new Function('isSaneInventoryDate',validation+validator+';return validateBackupPayload;')(sane);
 const payload=value=>({products:[{id:'p',name:'Medicine'}],batches:[{id:'b',productId:'p',batchNumber:'LOT-1',expiryDate:'2027-12-31',currentQty:5,customReminderDays:value}],equipment:[{id:'eq1',name:'Balance'}]});
 assert.deepEqual(validate(payload('5, 12')).batches[0].customReminderDays,[5,12]);assert.deepEqual(validate(payload('5,5,12')).batches[0].customReminderDays,[5,12]);assert.deepEqual(validate(payload('5, 12')).equipment,[{id:'eq1',name:'Balance'}]);
 for(const bad of ['abc','500','-1','2.5'])assert.throws(()=>validate(payload(bad)));
 const live=extract('function importLiveStock(e){','\n  function excelDate');assert.ok(live.includes("parseCustomReminderDays(val(raw,'Custom Reminder Days','customReminderDays','Additional custom reminder days'))"));assert.ok(live.includes("throw new Error('Row '+rowNumber+': '+customReminderDaysError(customReminderResult)+' Import cancelled.')"));assert.ok(!live.includes('skipRow(rowNumber,customReminderDaysError(customReminderResult)'));assert.ok(live.includes('customReminderDays:customReminderResult.values'));
 const excelHelper=extract('function collectExcelBatchReminderRows(','\n  function importExcel(e){');const excel=extract('function importExcel(e){','  let nativeNotificationTimer');assert.ok(excelHelper.includes('const customReminderValues=new Map()'));assert.ok(excel.includes('collectExcelBatchReminderRows(batchesIn,parseCustomReminderDays,customReminderDaysError,skipImportRow,rowFailure)'));assert.ok(excel.includes("parseCustomReminderDays(raw.customReminderDays??raw['Custom Reminder Days']??'')")||excelHelper.includes("parseCustomReminderDays(raw.customReminderDays??raw['Custom Reminder Days']??'')"));assert.ok(excel.includes('customReminderDays:customReminderValues.get(raw)||[]'));assert.ok(!excel.includes('rowIndex'));
 assert.ok(html.includes("'Custom Reminder Days'"));assert.ok(html.includes("parseCustomReminderDays(batch.customReminderDays??'')"));
}
async function testEquipment(){
 const dateHelper=extract('function isValidEquipmentDate(value){','\n  async function submitEquipment(e){');
 const source=dateHelper+'\n'+extract('async function submitEquipment(e){','\n  function equipmentPage(){');
 class FD{constructor(e){this.v=e.fields}get(k){return this.v[k]??''}}
 let stored='',saves=0,uid=0;
 const state={equipment:[{id:'old',name:'Old meter',warrantyExpiry:'2027-01-02',calibrationDue:'2027-02-03',maintenanceDue:'2027-03-04'}],products:[{id:'p',name:'Medicine'}],batches:[{id:'b',productId:'p',currentQty:3}],movements:[{id:'m',quantity:3}]};
 const submit=new Function('FormData','state','toast','uid','saveLocalWorkspace','closeModal','render',source+';return submitEquipment;')(FD,state,()=>{},()=>'eq'+(++uid),()=>{saves++;stored=JSON.stringify(state);return true},()=>{},()=>{});
 await submit({preventDefault(){},target:{dataset:{},fields:{name:'Digital balance',size:'10 kg',serialNumber:'SN-20',warrantyExpiry:'2027-01-02',calibrationDue:'2027-02-03',maintenanceDue:'2027-03-04'},querySelector(){return {focus(){}}}}});
 assert.equal(saves,1);assert.equal(state.equipment.length,2);assert.equal(state.equipment[1].size,'10 kg');
 assert.deepEqual([state.equipment[1].name,state.equipment[1].serialNumber,state.equipment[1].warrantyExpiry,state.equipment[1].calibrationDue,state.equipment[1].maintenanceDue],['Digital balance','SN-20',undefined,undefined,undefined]);
 await submit({preventDefault(){},target:{dataset:{id:'eq1'},fields:{name:'Digital balance updated',size:'12 kg',serialNumber:'SN-20'},querySelector(){return {focus(){}}}}});
 assert.equal(state.equipment.length,2);assert.equal(state.equipment[1].name,'Digital balance updated');assert.equal(state.equipment[1].warrantyExpiry,undefined);assert.equal(state.equipment[1].calibrationDue,undefined);assert.equal(state.equipment[1].maintenanceDue,undefined);assert.equal(saves,2);
 const page=extract('function equipmentPage(){','\n  function unitBreakdown');
 assert.ok(page.includes('data-action="add-equipment"'));assert.ok(!page.includes('warrantyExpiry')&&!page.includes('calibrationDue')&&!page.includes('maintenanceDue'));assert.ok(page.includes('legacyBatches'));
 const editor=extract('function equipmentModal(item=null){','\n  function addEquipmentModal(){');
 assert.ok(!editor.includes('warrantyExpiry')&&!editor.includes('calibrationDue')&&!editor.includes('maintenanceDue'));
 const equipmentExport=extract('async function exportRecordSheet(kind){','\n  function normalizeRecordSheetDate');
 const equipmentImport=extract('function importRecordSheet(event,kind){','\n  async function exportDiscardedExcel');
 assert.ok(equipmentExport.includes("isCertificate?'Certificates':'Equipment'")&&equipmentExport.includes('const {warrantyExpiry,calibrationDue,maintenanceDue,renewals,...equipment}=item;return equipment}')&&!equipmentExport.includes('item.warrantyExpiry')&&!equipmentExport.includes('item.calibrationDue')&&!equipmentExport.includes('item.maintenanceDue'));
 assert.ok(equipmentImport.includes("isCertificate?'Certificates':'Equipment'")&&!equipmentImport.includes('warrantyExpiry')&&!equipmentImport.includes('calibrationDue')&&!equipmentImport.includes('maintenanceDue'));
 assert.ok(html.includes("add('Equipment',state.equipment.map")&&html.includes("const equipmentRows=rows('Equipment').length?rows('Equipment'):rows('Equipment Care')"));
 const migration=extract('const base=defaultState(),loaded={...base,...parsed,settings:{...base.settings,...(parsed.settings||{})}};','for(const key of Object.keys(loaded.settings))');
  const loaded=new Function('parsed','defaultState',migration+';return loaded;')({products:[],batches:[{id:'batch',notes:'old',warrantyExpiry:'2027-01-02',calibrationDue:'2027-02-03',maintenanceDue:'2027-03-04'}],equipment:[{id:'old',name:'Old',warrantyExpiry:'2027-01-02',calibrationDue:'2027-02-03',maintenanceDue:'2027-03-04',renewals:[{field:'warrantyExpiry'}]}],settings:{}},()=>({equipment:[],batches:[],settings:{}}));
  assert.deepEqual(loaded.equipment,[{id:'old',name:'Old'}]);
  assert.deepEqual(loaded.batches,[{id:'batch'}]);}
async function testArchive(){
 const activeSource=extract('function batchHasAvailableStock(batch){','\n  function remainingDays');
 const active=new Function('state',activeSource+';return activeStockBatches;')({batches:[{id:'active',status:'active',currentQty:2},{id:'empty',status:'active',currentQty:0},{id:'archived',status:'inactive',currentQty:0}]});assert.deepEqual(active().map(x=>x.id),['active']);
 const archiveSource=extract('async function deleteBatch(id){','\n  async function saveSettings(e)'),s={batches:[{id:'full',productId:'p',batchNumber:'FULL',currentQty:2,unit:'strips',status:'active'},{id:'empty',productId:'p',batchNumber:'EMPTY',currentQty:0,status:'active'}],movements:[{id:'history'}]};
 let confirmation=0,saves=0;const messages=[];const archive=new Function('state','productOf','toast','confirm','save','closeModal','render','authSession','cloudOrgId','cloudOrgRole',archiveSource+';return deleteBatch;')(s,()=>({name:'Medicine'}),m=>messages.push(m),()=>{confirmation++;return true},()=>{saves++;return true},()=>{},()=>{},null,'','');
 await archive('full');assert.equal(s.batches[0].status,'active');assert.equal(confirmation,0);assert.equal(saves,0);await archive('empty');assert.equal(s.batches[1].status,'inactive');assert.ok(s.batches[1].archivedAt);assert.equal(confirmation,1);assert.equal(saves,1);assert.equal(s.movements.length,1);
 const staff={batches:[{id:'s',currentQty:0,status:'active'}],movements:[]};const denied=new Function('state','productOf','toast','confirm','save','closeModal','render','authSession','cloudOrgId','cloudOrgRole',archiveSource+';return deleteBatch;')(staff,()=>({name:'Medicine'}),m=>messages.push(m),()=>{throw Error('staff got confirmation')},()=>{throw Error('staff save')},()=>{},()=>{}, {user:{id:'x'}},'org','staff');await denied('s');assert.equal(staff.batches[0].status,'active');assert.ok(messages.some(m=>m.includes('role does not allow')));
 const inv=extract('function inventory(){','\n  function movementsPage');assert.ok(inv.includes('<option value="empty">Empty / Archived</option>'));assert.ok(inv.includes("state.batches.filter(b=>b.status==='inactive'||Number(b.currentQty||0)<=0)"));assert.ok(inv.includes("label:'Archived'")&&inv.includes("label:'Empty'"));assert.ok(inv.includes('data-action="delete-batch"'));
 const alerts=extract('function getAlertStages(batch){','\n  async function generateAlerts(options={}){');assert.ok(alerts.includes("['inactive','archived','deleted'].includes(String(batch.status||'').toLowerCase())")&&alerts.includes('Number(batch.currentQty)<=0'));
}
(async()=>{testReminders();testImportRestore();await testEquipment();await testArchive();process.stdout.write('PASS Issues 13–15 regression suite\n')})().catch(e=>{process.stderr.write('FAIL '+(e.stack||e.message||e)+'\n');process.exitCode=1});
