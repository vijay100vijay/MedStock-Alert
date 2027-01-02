'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const extract=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,'Missing '+a);return html.slice(i,j).trim()};
const quantityValidationSource=extract('const MAX_BATCH_QUANTITY=1000000;','\n  function movement');
const sampleMarkerSource=extract('function isSampleDataRecord(record){','\n  function batchHasAvailableStock');
const isSampleDataRecord=new Function(sampleMarkerSource+';return isSampleDataRecord;')();
const today=()=>{const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),v=k=>p.find(x=>x.type===k).value;return v('year')+'-'+v('month')+'-'+v('day')};
const date=s=>{const [y,m,d]=String(s).split('-').map(Number);return new Date(y,m-1,d)},iso=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'),days=(a,b)=>Math.round((b-a)/86400000);

function testMissedCatchupShowsEveryStage(){
 const src=extract('function getAlertStages(batch){','\n  function getRecordAlertStages('),state={alerts:[]};let now=today();
 const stages=new Function('state','remainingDays','dateObj','todayISO','iso','reminderSettingsFor',src+';return getAlertStages;')(
  state,b=>days(date(b.expiryDate),date(now))*(-1),date,()=>now,iso,()=>({'1d':true,'7d':true,'30d':true,'45d':true,'90d':true})
 );
 const batch={id:'b',expiryDate:iso(new Date(date(now).getTime()+40*86400000)),currentQty:4,status:'active'};
 const first=stages(batch).find(x=>x.key.startsWith('catchup_'));
 assert.deepEqual(first.missedStages,['90-day reminder','45-day reminder']);
 state.alerts.push({batchId:'b',stage:first.key,expiryDate:batch.expiryDate});
 now=iso(new Date(date(now).getTime()+16*86400000));
 const next=stages(batch).find(x=>x.key.startsWith('catchup_'));
 assert.deepEqual(next.missedStages,['90-day reminder','45-day reminder','30-day reminder']);
 const expired={id:'e',expiryDate:iso(new Date(date(now).getTime()-86400000)),currentQty:4,status:'active'};
 const exp=stages(expired);assert.equal(exp.length,1,'An expired item has only one active in-app alert.');assert.ok(exp.some(x=>x.key==='expired'));
}

async function testCsvSkipReportAndTransactionalRowValidation(){
 const parser=new Function(extract('function parseCsvRows(text){','\n  function parseImportNumber')+';return parseCsvRows;')();
 const number=new Function(quantityValidationSource+extract("function parseImportNumber(value,unit='units'){",'\n  function showImportSkippedRows')+';return parseImportNumber;')();
 const excel=new Function('iso','window',extract("function excelDate(v,role='expiry')",'\n  function ')+';return excelDate;')(iso,{XLSX:null});
 const sane=new Function('todayISO',extract("function isSaneInventoryDate(expiry,mfg='')",'\n  const money=')+';return isSaneInventoryDate;')(today);
 const modal=[],esc=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
 const show=new Function('esc','openModal',extract('function showImportSkippedRows(fileName,skippedRows){','\n  function importLiveStock(e){')+';return showImportSkippedRows;')(esc,s=>modal.push(s));
 const src=extract('function importLiveStock(e){','\n  function excelDate');
 const productNameKeySource=extract('function productNameKey(value){','\n  function productOf(batch)');
 const productNameKey=new Function(productNameKeySource+';return productNameKey;')();
 const state={settings:{userName:'Tester'},products:[{id:'p',name:'Existing',manufacturer:'Maker',form:'500 mg tablet',brand:'Original'}],batches:[],movements:[]};
 const csv=['Product Name,Manufacturer,Form / Model,Batch Number,Expiry Date,Current Quantity,Brand','Bad date,Maker,500 mg tablet,D1,31/02/2027,4,X','New medicine,Maker,500 mg tablet,N1,31/12/2027,bad,Y','Existing,Maker,500 mg tablet,E1,31/12/2027,bad,Changed'].join('\r\n');
 let readerInstance;class Reader{constructor(){readerInstance=this}readAsText(){this.result=csv;this.pending=Promise.resolve(this.onload())}}
 const report=[],run=new Function('FileReader','state','cloudApplying','window','confirm','parseCsvRows','parseImportNumber','excelDate','isSaneInventoryDate','uid','movement','save','render','toast','console','todayISO','daysBetween','dateObj','showImportSkippedRows','isSampleDataRecord','productNameKey',quantityValidationSource+src+';return importLiveStock;')(
  Reader,state,false,{},()=>true,parser,number,excel,sane,()=> 'id',()=>true,()=>true,()=>{},m=>report.push(m),{error(){}},today,days,date,show,isSampleDataRecord,productNameKey
 );
 run({target:{files:[{name:'bad-rows.csv'}],value:'x'}});await (readerInstance?.pending||Promise.resolve());
 assert.equal(state.batches.length,0);assert.equal(state.products.length,1);assert.equal(state.products[0].brand,'Original');
 assert.equal(modal.length,1);assert.ok(modal[0].includes('<td>2</td>')&&modal[0].includes('Expiry date is missing or invalid'));
 assert.ok(modal[0].includes('<td>3</td>')&&modal[0].includes('Current quantity is missing or invalid'));
 assert.ok(modal[0].includes('<td>4</td>')&&modal[0].includes('Current quantity is missing or invalid'));
 assert.ok(report.some(x=>x.includes('3 skipped')));
 assert.equal(excel('05/03/2027'),'2027-03-05');assert.equal(excel('31/12/2027'),'2027-12-31');
}

async function testCloudVersionConflictStopsOverwrite(){
  assert.ok(html.includes('const LOCAL_ONLY_WORKSPACE=true'));
  assert.ok(!html.includes('async function pushCloudSnapshot(')&&!html.includes('function scheduleCloudSync('));
  assert.ok(html.includes('async function save(){')&&html.includes('persistLocalInventorySnapshot(snapshot)')&&html.includes('queueNativeNotificationRefresh()'));
  const migration=fs.readFileSync(path.join(root,'supabase/migrations/20261229212213_disable_local_only_cloud_features.sql'),'utf8');
  assert.ok(migration.includes('revoke all on function')&&migration.includes('inventory_snapshots'));
  assert.ok(migration.includes('organization_members'),'Authenticated access to shared workspace data must be revoked.');
}
function testDiscardedBatchNotInExpiryRisk(){
 const src=extract('function batchHasAvailableStock(batch){','\n  function remainingDays');
 const active=new Function('state',src+';return activeStockBatches;')({batches:[
  {id:'discarded-expired',status:'active',currentQty:0},{id:'expired-stock',status:'active',currentQty:2},{id:'inactive',status:'inactive',currentQty:8}
 ]});
 assert.deepEqual(active().map(x=>x.id),['expired-stock']);
 assert.ok(html.includes("const expired=active.filter(b=>expiryStatus(b).key==='expired')"));
 assert.ok(html.includes("const allBatches=activeStockBatches().filter(b=>b.expiryDate)"));
 assert.ok(!html.includes('const dailyBatches=state.batches.filter('),'The removed daily stock-summary dataset must not be required for expiry risk.');
 assert.ok(html.includes('function batchHasAvailableStock(batch)')&&html.includes("Number(batch.currentQty||0)>0"),'Expiry risk must use active batches with positive available quantity.');
}

function testExistingLocalDataAndPermanentSigningSetup(){
 const load=extract('async function load(){','async function persistLocalInventorySnapshot(snapshot){');
 const persist=extract('async function persistLocalInventorySnapshot(snapshot){','async function save(){');
 const cryptoSource=extract('const LOCAL_INVENTORY_ENCRYPTION_FORMAT=','function cloneLocalInventory(value){');
 assert.ok(html.includes("const KEY='medstock-alert-v1'"),'Keep the original local-data key so existing installations migrate in place.');
 assert.ok(load.includes('localStorage.getItem(KEY)')&&load.includes('decryptLocalInventoryText(parsedEnvelope)'),'Encrypted local records must be decrypted on startup.');
 assert.ok(load.includes('if(!alreadyEncrypted)')&&load.includes('encryptLocalInventoryText(JSON.stringify(loaded))'),'Legacy data must be validated before migration to encryption.');
 assert.ok(persist.includes('encryptLocalInventoryText(serialized)')&&persist.includes('localStorage.setItem(KEY,encrypted)'),'New local saves must write encrypted snapshots.');
 assert.ok(cryptoSource.includes("crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])"),'Browser encryption keys must be non-extractable AES-256 keys.');
 const native=fs.readFileSync(path.join(root,'android-resources/java/MedStockSettingsPlugin.java.template'),'utf8');
 assert.ok(native.includes('KeyStore.getInstance("AndroidKeyStore")')&&native.includes('AES/GCM/NoPadding')&&native.includes('setKeySize(256)'));
 const bridge=fs.readFileSync(path.join(root,'scripts/native-bridge-entry.js'),'utf8');
 assert.ok(bridge.includes("registerPlugin('MedStockSettings')")&&bridge.includes('window.MedStockSettings = MedStockSettings'));
 const resources=fs.readFileSync(path.join(root,'scripts/add-android-resources.js'),'utf8');
 assert.ok(resources.includes('this.registerPlugin(MedStockSettingsPlugin.class)'));
 const serviceWorker=fs.readFileSync(path.join(root,'service-worker.js'),'utf8');
 assert.ok(serviceWorker.includes("const CACHE='medstock-alert-v23'"));
 assert.ok(!serviceWorker.includes("'./vendor/supabase.js'")&&!serviceWorker.includes("'./vendor/xlsx.full.min.js'"));
 const ignore=fs.readFileSync(path.join(root,'.gitignore'),'utf8');
 for(const x of ['*.jks','*.keystore','*.p12','*.pfx','key.properties'])assert.ok(ignore.includes(x));
 const wf=fs.readFileSync(path.join(root,'.github/workflows/android-release-aab.yml'),'utf8');
 for(const x of ['ANDROID_KEYSTORE_BASE64','ANDROID_KEYSTORE_PASSWORD','ANDROID_KEY_ALIAS','ANDROID_KEY_PASSWORD'])assert.ok(wf.includes('secrets.'+x));
 assert.ok(wf.includes('bundleRelease')&&wf.includes('jarsigner -verify')&&wf.includes('MEDSTOCK_VERSION_CODE=$((1000 + GITHUB_RUN_NUMBER))'));
 assert.ok(!fs.existsSync(path.join(root,'android/app/medstock-upload-key.jks')));
 assert.ok(JSON.parse(fs.readFileSync(path.join(root,'capacitor.config.json'),'utf8')).appId.includes('.'));
}
(async()=>{
 testMissedCatchupShowsEveryStage();process.stdout.write('PASS  Every missed reminder is listed on catch-up\n');
 await testCsvSkipReportAndTransactionalRowValidation();process.stdout.write('PASS  CSV DD/MM/YYYY, row-specific skip report and no partial writes\n');
 await testCloudVersionConflictStopsOverwrite();process.stdout.write('PASS  Local-only workspace disables cloud overwrite and keeps device persistence\n');
 testDiscardedBatchNotInExpiryRisk();process.stdout.write('PASS  Fully discarded batches excluded from expiry risk\n');
 testExistingLocalDataAndPermanentSigningSetup();process.stdout.write('PASS  Existing local data and external permanent signing setup\n');
 process.stdout.write('All requirement regression tests passed.\n');
})().catch(error=>{process.stderr.write('FAIL  '+(error.stack||error.message||error)+'\n');process.exitCode=1});
