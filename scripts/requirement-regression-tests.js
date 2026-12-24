'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const extract=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,'Missing '+a);return html.slice(i,j).trim()};
const today=()=>{const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),v=k=>p.find(x=>x.type===k).value;return v('year')+'-'+v('month')+'-'+v('day')};
const date=s=>{const [y,m,d]=String(s).split('-').map(Number);return new Date(y,m-1,d)},iso=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'),days=(a,b)=>Math.round((b-a)/86400000);

function testMissedCatchupShowsEveryStage(){
 const src=extract('function getAlertStages(batch){','\n  function generateAlerts'),state={alerts:[]};let now=today();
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
 const exp=stages(expired);assert.ok(exp.some(x=>x.key==='expired')&&exp.some(x=>x.key.startsWith('catchup_')));
}

function testCsvSkipReportAndTransactionalRowValidation(){
 const parser=new Function(extract('function parseCsvRows(text){','\n  function parseImportNumber')+';return parseCsvRows;')();
 const number=new Function(extract('function parseImportNumber(value){','\n  function showImportSkippedRows')+';return parseImportNumber;')();
 const excel=new Function('iso','window',extract("function excelDate(v,role='expiry')",'\n  function ')+';return excelDate;')(iso,{XLSX:null});
 const sane=new Function('todayISO',extract("function isSaneInventoryDate(expiry,mfg='')",'\n  const money=')+';return isSaneInventoryDate;')(today);
 const modal=[],esc=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
 const show=new Function('esc','openModal',extract('function showImportSkippedRows(fileName,skippedRows){','\n  function importLiveStock(e){')+';return showImportSkippedRows;')(esc,s=>modal.push(s));
 const src=extract('function importLiveStock(e){','\n  function excelDate');
 const state={settings:{userName:'Tester'},products:[{id:'p',name:'Existing',manufacturer:'Maker',form:'500 mg tablet',brand:'Original'}],batches:[],movements:[]};
 const csv=['Product Name,Manufacturer,Form / Model,Batch Number,Expiry Date,Current Quantity,Brand','Bad date,Maker,500 mg tablet,D1,31/02/2027,4,X','New medicine,Maker,500 mg tablet,N1,31/12/2027,bad,Y','Existing,Maker,500 mg tablet,E1,31/12/2027,bad,Changed'].join('\r\n');
 class Reader{readAsText(){this.result=csv;this.onload()}}
 const report=[],run=new Function('FileReader','state','cloudApplying','window','confirm','parseCsvRows','parseImportNumber','excelDate','isSaneInventoryDate','uid','movement','save','render','toast','console','todayISO','daysBetween','dateObj','showImportSkippedRows','isReusableEquipmentCategory','isQuantityOnlyHealthcareSupplyCategory','canEditOrganisationInventory',src+';return importLiveStock;')(
  Reader,state,false,{},()=>true,parser,number,excel,sane,()=> 'id',()=>true,()=>true,()=>{},m=>report.push(m),{error(){}},today,days,date,show,category=>['medical equipment','medical instrument'].includes(String(category||'').trim().toLowerCase()),category=>String(category||'').trim().toLowerCase()==='non-expiring healthcare supplies',()=>true
 );
 run({target:{files:[{name:'bad-rows.csv'}],value:'x'}});
 assert.equal(state.batches.length,0);assert.equal(state.products.length,1);assert.equal(state.products[0].brand,'Original');
 assert.equal(modal.length,1);assert.ok(modal[0].includes('<td>2</td>')&&modal[0].includes('Expiry date is missing'));
 assert.ok(modal[0].includes('<td>3</td>')&&modal[0].includes('Current quantity is missing or invalid'));
 assert.ok(modal[0].includes('<td>4</td>')&&modal[0].includes('Current quantity is missing or invalid'));
 assert.ok(report.some(x=>x.includes('3 skipped')));
 assert.equal(excel('05/03/2027'),'2027-03-05');assert.equal(excel('31/12/2027'),'2027-12-31');
}

async function testCloudVersionConflictStopsOverwrite(){
 const src=extract('async function pushCloudSnapshot(){','\n  function scheduleCloudSync()'),sql=fs.readFileSync(path.join(root,'supabase/migrations/20261223161343_move_privileged_organisation_rpc_logic_to_private_schema.sql'),'utf8');
 const calls=[],statuses=[],writes=[],local={products:[{id:'p',name:'Local'}]};
 const client={rpc:async(name,args)=>{calls.push({name,args});return {data:{ok:false,conflict:true,current_version:9},error:null}}};
 const push=new Function('authSession','cloudOrgId','cloudSyncBusy','getSupabaseClient','setCloudStatus','cloudPayload','cloudResponseValue','cloudVersion','writeCloudMeta',src+';return pushCloudSnapshot;')(
  {user:{id:'u'}},'org',false,async()=>client,s=>statuses.push(s),()=>JSON.parse(JSON.stringify(local)),x=>x,8,(...x)=>writes.push(x)
 );
 assert.equal(await push(),false);assert.equal(calls[0].name,'save_inventory_snapshot');assert.equal(calls[0].args.p_expected_version,8);
 assert.equal(local.products[0].name,'Local');assert.equal(writes.length,0);assert.ok(statuses.some(x=>x.includes('Cloud conflict detected')));
 assert.ok(/for update/i.test(sql));assert.ok(sql.includes('v_current<>coalesce(p_expected_version,0)'));assert.ok(sql.includes('unique_violation'));
}

function testDiscardedBatchNotInExpiryRisk(){
 const src=extract('function batchHasAvailableStock(batch){','\n  function remainingDays');
 const active=new Function('state',src+';return activeStockBatches;')({batches:[
  {id:'discarded-expired',status:'active',currentQty:0},{id:'expired-stock',status:'active',currentQty:2},{id:'inactive',status:'inactive',currentQty:8}
 ]});
 assert.deepEqual(active().map(x=>x.id),['expired-stock']);
 assert.ok(html.includes("const expired=active.filter(b=>expiryStatus(b).key==='expired')"));
 assert.ok(html.includes("const allBatches=activeStockBatches().filter(b=>b.expiryDate)"));
 assert.ok(html.includes("const dailyBatches=state.batches.filter(batch=>batch.status!=='inactive'&&Number(batch.currentQty||0)>0&&batch.expiryDate)"));
}

function testExistingLocalDataAndPermanentSigningSetup(){
 const saved={products:[{id:'keep',name:'Keep me'}],batches:[{id:'lot',productId:'keep',currentQty:11}],movements:[{id:'movement',quantity:11}]};
 const load=new Function('localStorage','KEY','defaultState',extract('function load(){','\n  function save()')+';return load;')(
  {getItem:k=>k==='medstock-alert-v1'?JSON.stringify(saved):null},'medstock-alert-v1',()=>({products:[],batches:[],movements:[],settings:{}})
 );
 const state=load();assert.deepEqual(state.products,saved.products);assert.deepEqual(state.batches,saved.batches);assert.deepEqual(state.movements,saved.movements);
 assert.ok(extract('function load(){','\n  function save()').includes('localStorage.getItem(KEY)'));assert.ok(html.includes("const KEY='medstock-alert-v1'"));
 assert.ok(fs.readFileSync(path.join(root,'service-worker.js'),'utf8').includes('medstock-alert-v12'));
 assert.ok(html.includes("protected stock information")&&html.includes("Sign in before opening protected stock information.")&&html.includes("$('.nav-btn').forEach"),'Protected stock navigation must require account sign-in and update every navigation item safely.');
 assert.ok(html.includes("deviceApprovalStatus!=='approved'")&&html.includes('ensureDeviceApproved()'),'Dashboard and stock screens must wait until this signed-in device is approved.');
 assert.ok(html.includes('data-action="seed">＋ Load demo data')&&html.includes('stock and expiry tracking only'),'Signed-out demo data must be explicitly opt-in and the app must display its inventory-only disclaimer.');
 assert.ok(html.includes('window.__MEDSTOCK_TOUR_PREVIEW__===true')&&html.includes('tour-preview-user')&&html.includes('function scheduleCloudSync(){if(window.__MEDSTOCK_TOUR_PREVIEW__===true'),'The generated tour must use isolated fake preview access without connecting to live accounts or cloud stock.');
 assert.ok(html.includes('function refreshTeamNotifications(')&&html.includes('record_organization_notification_action'),'The notification centre must load shared team alerts and use the audited server action RPC.');
 assert.ok(html.includes('function teamUnreadCount()')&&html.includes('New team alert:')&&html.includes('refreshTeamNotifications(true)},45000)'),'The foreground session must poll shared alerts, update the notification badge and display new team alerts.');
 assert.ok(html.includes('function canReadOrganisationData()')&&html.includes('if(!canReadOrganisationData())return false')&&html.includes('if(!canEditOrganisationInventory())return;const form=e.target'),'Backup and export must require an approved organisation account; imports and stock mutations must require edit permission.');
 assert.ok(html.includes('teamBackupUserSelect')&&html.includes('saveBackupSettings')&&html.includes('escalation_after_minutes'),'Organisation Owners and Admins must be able to configure a backup contact and escalation delay.');
 assert.ok(html.includes('data-action="team-alert-seen"')&&html.includes('data-action="team-alert-action"')&&html.includes('teamNotificationActionForm'),'Team alerts must have seen and action-taken confirmations with an action note.');
 const scheduler=fs.readFileSync(path.join(root,'supabase/functions/medstock-scheduler/index.ts'),'utf8');
 assert.ok(scheduler.includes('verify_medstock_scheduler_secret')&&scheduler.includes('organization_notifications')&&scheduler.includes('backup_escalation'),'The scheduled team alert worker must authenticate, create shared expiry alerts and escalate unacknowledged alerts.');
 assert.ok(scheduler.includes('stage: "catchup_" + latest.due')&&scheduler.includes('stage: "urgent7"')&&scheduler.includes('stage: "expired"'),'Cloud team reminders must mirror the app catch-up, urgent-seven-day and expired reminder stages.');
 const ignore=fs.readFileSync(path.join(root,'.gitignore'),'utf8').split(/\r?\n/);
 for(const x of ['*.jks','*.keystore','*.p12','*.pfx','key.properties'])assert.ok(ignore.includes(x));
 const wf=fs.readFileSync(path.join(root,'.github/workflows/android-release-aab.yml'),'utf8');
 for(const x of ['ANDROID_KEYSTORE_BASE64','ANDROID_KEYSTORE_PASSWORD','ANDROID_KEY_ALIAS','ANDROID_KEY_PASSWORD'])assert.ok(wf.includes('secrets.'+x));
 assert.ok(wf.includes('bundleRelease')&&wf.includes('jarsigner -verify')&&wf.includes('MEDSTOCK_VERSION_CODE=$((1000 + GITHUB_RUN_NUMBER))'));
 assert.ok(!fs.existsSync(path.join(root,'android/app/medstock-upload-key.jks')));
 assert.equal(JSON.parse(fs.readFileSync(path.join(root,'capacitor.config.json'),'utf8')).appId,'com.medstock.alert');
}

(async()=>{
 testMissedCatchupShowsEveryStage();process.stdout.write('PASS  Every missed reminder is listed on catch-up\n');
 testCsvSkipReportAndTransactionalRowValidation();process.stdout.write('PASS  CSV DD/MM/YYYY, row-specific skip report and no partial writes\n');
 await testCloudVersionConflictStopsOverwrite();process.stdout.write('PASS  Optimistic cloud-version conflict stops overwrite\n');
 testDiscardedBatchNotInExpiryRisk();process.stdout.write('PASS  Fully discarded batches excluded from expiry risk\n');
 testExistingLocalDataAndPermanentSigningSetup();process.stdout.write('PASS  Existing local data and external permanent signing setup\n');
 process.stdout.write('All requirement regression tests passed.\n');
})().catch(error=>{process.stderr.write('FAIL  '+(error.stack||error.message||error)+'\n');process.exitCode=1});
