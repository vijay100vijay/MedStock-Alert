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
 assert.deepEqual(parser.parseCustomReminderDays(''),{valid:true,values:[],invalid:[]});assert.equal(parser.parseCustomReminderDays('[5, 12]').valid,false);
 for(const bad of ['abc','500','-1','2.5']){const result=parser.parseCustomReminderDays(bad);assert.equal(result.valid,false);assert.ok(parser.customReminderDaysError(result).includes(bad));assert.ok(parser.customReminderDaysError(result).includes('1 to 365'))}
 const add=extract('function submitAddStock(e){','\n  function stockActionModal(id)');
 class FD{constructor(e){this.v=e.fields}get(k){return this.v[k]??''}has(k){return Object.prototype.hasOwnProperty.call(this.v,k)&&this.v[k]!==false}}
 const run=(value,state,messages,c)=>new Function('FormData','state','excelDate','isSaneInventoryDate','toast','uid','saveLocalWorkspace','closeModal','nav','currentOperator','authSession',"const roundMoney=value=>{const number=Number(value);return Number.isFinite(number)?Math.round((number+Math.sign(number)*Number.EPSILON*Math.max(1,Math.abs(number)))*100)/100:0};"+validation+add+';return submitAddStock;')(FD,state,(v,role)=>role==='expiry'?'2027-03-31':'',()=>true,m=>messages.push(m),()=> 'id-'+(++c.n),()=>{c.saved++;return true},()=>{},()=>{},()=> 'Tester',null)({preventDefault(){},target:{fields:{name:'Test medicine',manufacturer:'Maker',form:'500 mg tablet',batchNumber:'LOT-'+value,expiryDate:'2027-12-31',quantity:'10',unit:'strips',minStock:'0',customReminderDays:value},querySelector(){return {focus(){}}}}});
 for(const bad of ['abc','500','-1','2.5']){const s={settings:{customCategories:[]},products:[],batches:[],movements:[]},m=[],c={n:0,saved:0};run(bad,s,m,c);assert.equal(s.batches.length,0);assert.equal(s.products.length,0);assert.equal(c.saved,0);assert.ok(m.some(x=>x.includes(bad)&&x.includes('1 to 365')))}
 const s={settings:{customCategories:[]},products:[],batches:[],movements:[]},m=[],c={n:0,saved:0};run('5, 12',s,m,c);assert.deepEqual(s.batches[0].customReminderDays,[5,12]);assert.equal(c.saved,1);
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
function testEquipment(){
 const dateHelper=extract('function isValidEquipmentCareDate(value){','\n  function submitEquipment(e){');const source=dateHelper+'\n'+extract('function submitEquipment(e){','\n  function equipmentPage(){');
 class FD{constructor(e){this.v=e.fields}get(k){return this.v[k]??''}}
 let stored='',saves=0,uid=0;const state={equipment:[{id:'old',name:'Old meter'}],products:[{id:'p',name:'Medicine'}],batches:[{id:'b',productId:'p',currentQty:3}],movements:[{id:'m',quantity:3}]};
 const before={products:JSON.stringify(state.products),batches:JSON.stringify(state.batches),movements:JSON.stringify(state.movements)};
 const submit=new Function('FormData','state','toast','uid','saveLocalWorkspace','closeModal','render',source+';return submitEquipment;')(FD,state,()=>{},()=>'eq'+(++uid),()=>{saves++;stored=JSON.stringify(state);return true},()=>{},()=>{});
 submit({preventDefault(){},target:{dataset:{},fields:{name:'Digital balance',size:'10 kg',serialNumber:'SN-20',warrantyExpiry:'2027-01-02',calibrationDue:'2027-02-03',maintenanceDue:'2027-03-04'},querySelector(){return {focus(){}}}}});
 assert.equal(saves,1);assert.equal(state.equipment.length,2);assert.equal(state.equipment[1].size,'10 kg');assert.deepEqual([state.equipment[1].name,state.equipment[1].serialNumber,state.equipment[1].warrantyExpiry,state.equipment[1].calibrationDue,state.equipment[1].maintenanceDue],['Digital balance','SN-20','2027-01-02','2027-02-03','2027-03-04']);
 submit({preventDefault(){},target:{dataset:{},fields:{name:'Microscope'},querySelector(){return {focus(){}}}}});assert.equal(state.equipment.length,3);assert.deepEqual([state.equipment[2].serialNumber,state.equipment[2].warrantyExpiry,state.equipment[2].calibrationDue,state.equipment[2].maintenanceDue],['','','','']);assert.equal(saves,2);
 assert.equal(JSON.stringify(state.products),before.products);assert.equal(JSON.stringify(state.batches),before.batches);assert.equal(JSON.stringify(state.movements),before.movements);
 const loaded=new Function('localStorage','KEY','defaultState',extract('function load(){','\n  function save()')+';return load;')({getItem:k=>k==='medstock-alert-v1'?stored:null},'medstock-alert-v1',()=>({equipment:[],products:[],batches:[],movements:[],settings:{}}))();assert.equal(loaded.equipment.length,3);
 const page=extract('function equipmentPage(){','\n  function unitBreakdown');assert.ok(page.includes('data-action="add-equipment"'));assert.ok(page.includes('dateText(item.warrantyExpiry)')&&page.includes('dateText(item.calibrationDue)')&&page.includes('dateText(item.maintenanceDue)'));assert.ok(page.includes('legacyBatches'));
 assert.ok(html.includes("equipment:Array.isArray(data.equipment)?data.equipment:[]"));assert.ok(html.includes("add('Equipment Care',state.equipment)"));assert.ok(html.includes("const equipmentRows=rows('Equipment Care')"));
}
function testArchive(){
 const activeSource=extract('function batchHasAvailableStock(batch){','\n  function remainingDays');
 const active=new Function('state',activeSource+';return activeStockBatches;')({batches:[{id:'active',status:'active',currentQty:2},{id:'empty',status:'active',currentQty:0},{id:'archived',status:'inactive',currentQty:0}]});assert.deepEqual(active().map(x=>x.id),['active']);
 const archiveSource=extract('function deleteBatch(id){','\n  function saveSettings(e)'),s={batches:[{id:'full',productId:'p',batchNumber:'FULL',currentQty:2,unit:'strips',status:'active'},{id:'empty',productId:'p',batchNumber:'EMPTY',currentQty:0,status:'active'}],movements:[{id:'history'}]};
 let confirmation=0,saves=0;const messages=[];const archive=new Function('state','productOf','toast','confirm','save','closeModal','render','authSession','cloudOrgId','cloudOrgRole',archiveSource+';return deleteBatch;')(s,()=>({name:'Medicine'}),m=>messages.push(m),()=>{confirmation++;return true},()=>{saves++;return true},()=>{},()=>{},null,'','');
 archive('full');assert.equal(s.batches[0].status,'active');assert.equal(confirmation,0);assert.equal(saves,0);archive('empty');assert.equal(s.batches[1].status,'inactive');assert.ok(s.batches[1].archivedAt);assert.equal(confirmation,1);assert.equal(saves,1);assert.equal(s.movements.length,1);
 const staff={batches:[{id:'s',currentQty:0,status:'active'}],movements:[]};const denied=new Function('state','productOf','toast','confirm','save','closeModal','render','authSession','cloudOrgId','cloudOrgRole',archiveSource+';return deleteBatch;')(staff,()=>({name:'Medicine'}),m=>messages.push(m),()=>{throw Error('staff got confirmation')},()=>{throw Error('staff save')},()=>{},()=>{}, {user:{id:'x'}},'org','staff');denied('s');assert.equal(staff.batches[0].status,'active');assert.ok(messages.some(m=>m.includes('role does not allow')));
 const inv=extract('function inventory(){','\n  function movementsPage');assert.ok(inv.includes('<option value="empty">Empty / Archived</option>'));assert.ok(inv.includes("state.batches.filter(b=>b.status==='inactive'||Number(b.currentQty||0)<=0)"));assert.ok(inv.includes("label:'Archived'")&&inv.includes("label:'Empty'"));assert.ok(inv.includes('data-action="delete-batch"'));
 const alerts=extract('function getAlertStages(batch){','\n  function generateAlerts(options={})');assert.ok(alerts.includes("['inactive','archived','deleted'].includes(String(batch.status||'').toLowerCase())")&&alerts.includes('Number(batch.currentQty)<=0'));
}
(async()=>{testReminders();testImportRestore();testEquipment();testArchive();process.stdout.write('PASS Issues 13–15 regression suite\\n')})().catch(e=>{process.stderr.write('FAIL '+(e.stack||e.message||e)+'\\n');process.exitCode=1});
