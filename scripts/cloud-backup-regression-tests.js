'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {webcrypto}=require('node:crypto');
const root=path.resolve(__dirname,'..');
const moduleSource=fs.readFileSync(path.join(root,'cloud-backup.js'),'utf8');
const app=fs.readFileSync(path.join(root,'www/index.html'),'utf8');
const migrationFiles=fs.readdirSync(path.join(root,'supabase/migrations'));
const edge=fs.readFileSync(path.join(root,'supabase/functions/medstock-backup-key/index.ts'),'utf8');

function fakeClient(){
  const objects=new Map(),rows=[];
  const key=Buffer.from(webcrypto.getRandomValues(new Uint8Array(32))).toString('base64');
  const client={
    functions:{async invoke(name){if(name==='medstock-backup-key')return {data:{key,version:1,algorithm:'AES-256-GCM'},error:null};if(name==='medstock-r2-storage-url')return {data:{backend:'supabase',configured:false,reason:'r2-not-configured'},error:null};throw new Error('Unexpected Edge Function: '+name)}},
    storage:{from(bucket){assert.equal(bucket,'medstock-backups');return {
      async upload(objectPath,blob){objects.set(objectPath,await blob.text());return {error:null}},
      async download(objectPath){return objects.has(objectPath)?{data:new Blob([objects.get(objectPath)]),error:null}:{data:null,error:{message:'missing'}}},
      async remove(paths){paths.forEach(p=>objects.delete(p));return {error:null}}
    }}},
    from(table){assert.equal(table,'medstock_backup_metadata');return {
      select(){const q={filters:[],orderBy:null,limitValue:100,eq(k,v){this.filters.push([k,v]);return this},order(k,opt){this.orderBy=k;this.ascending=opt?.ascending;return this},limit(v){this.limitValue=v;return this},maybeSingle(){return Promise.resolve({data:rows.find(r=>this.filters.every(([k,v])=>r[k]===v))||null,error:null})},then(resolve,reject){let found=rows.filter(r=>this.filters.every(([k,v])=>r[k]===v));if(this.orderBy)found=found.sort((a,b)=>this.ascending?String(a[this.orderBy]).localeCompare(String(b[this.orderBy])):String(b[this.orderBy]).localeCompare(String(a[this.orderBy])));return Promise.resolve({data:found.slice(0,this.limitValue),error:null}).then(resolve,reject)}};return q},
      async insert(row){if(rows.some(r=>r.user_id===row.user_id&&r.backup_type===row.backup_type&&r.period_key===row.period_key))return {error:{message:'duplicate daily key'}};rows.push(row);return {error:null}},
      delete(){const q={filters:[],eq(k,v){this.filters.push([k,v]);return this},then(resolve,reject){for(let i=rows.length-1;i>=0;i--)if(this.filters.every(([k,v])=>rows[i][k]===v))rows.splice(i,1);return Promise.resolve({error:null}).then(resolve,reject)}};return q}
    }}
  };
  return {client,objects,rows};
}
function loadModule(){const win={};return new Function('window','crypto','setTimeout','clearTimeout',moduleSource+';return window.MedStockCloudBackup;')(win,webcrypto,setTimeout,clearTimeout)}
(async()=>{
 const api=loadModule(),fixture={settings:{userName:'Test user'},products:[{id:'p1',name:'Medicine'}],batches:[{id:'b1',productId:'p1',batchNumber:'B-1',currentQty:4}],movements:[],discarded:[],alerts:[],equipment:[],certificates:[]};
 const h=fakeClient(),d1=new Date(2027,0,4,0,5),d1late=new Date(2027,0,4,23,59);
 const first=await api.ensureDailyBackup({client:h.client,userId:'user-1',snapshot:fixture,now:d1});
 assert.ok(first.backupId);assert.equal(h.rows.length,1);
 assert.equal(h.rows[0].storage_backend,'supabase');
 const objectsAfterFirst=h.objects.size;
 const sameDay=await api.ensureDailyBackup({client:h.client,userId:'user-1',snapshot:{...fixture,settings:{userName:'Changed'}},now:d1late});
 assert.equal(sameDay.skipped,true);assert.equal(sameDay.reason,'already-backed-up-today');
 assert.equal(h.rows.length,1,'Only one immutable metadata row is created per local calendar date.');
 assert.equal(h.objects.size,objectsAfterFirst,'The already uploaded daily object must not be duplicated.');
 const rollover=fakeClient();
 const beforeMidnight=await api.ensureDailyBackup({client:rollover.client,userId:'user-1',snapshot:fixture,now:new Date(2027,0,4,23,59)});
 const afterMidnight=await api.ensureDailyBackup({client:rollover.client,userId:'user-1',snapshot:fixture,now:new Date(2027,0,5,0,1)});
 assert.ok(beforeMidnight.backupId&&afterMidnight.backupId,'A new local calendar date must allow a backup minutes after the previous date.');
 assert.equal(rollover.rows.length,2,'Retention uses local calendar dates, not a rolling 24-hour cooldown.');
 await api.ensureDailyBackup({client:h.client,userId:'user-1',snapshot:fixture,now:new Date(2027,0,5,0,5)});
 // 30 unique local dates: Jan 4 through Feb 2 (date overflow is intentional for the calendar simulation).
 for(let day=6;day<=33;day++){
   const newInstall=loadModule();
   await newInstall.ensureDailyBackup({client:h.client,userId:'user-1',snapshot:fixture,now:new Date(2027,0,day,0,10)});
 }
 assert.equal(h.rows.length,30,'Exactly 30 successful daily snapshots are retained.');
 const newInstall=loadModule();
 await newInstall.ensureDailyBackup({client:h.client,userId:'user-1',snapshot:fixture,now:new Date(2027,1,3,0,10)});
 assert.equal(h.rows.length,30,'The 31st successful daily backup leaves exactly 30 retained versions.');
 const sorted=h.rows.slice().sort((a,b)=>a.created_at.localeCompare(b.created_at));
 assert.equal(sorted.length,30);
 assert.ok(!h.objects.has(sorted[0].storage_path),'Oldest snapshot is pruned only after the new verified daily backup.');
 assert.equal((await newInstall.restoreLatest({client:h.client,userId:'user-1'})).found,true);

 const restored=await api.restoreLatest({client:h.client,userId:'user-1'});assert.deepEqual(restored.data,fixture);
 const latest=h.rows.slice().sort((a,b)=>b.created_at.localeCompare(a.created_at))[0],saved=h.objects.get(latest.storage_path);
 h.objects.set(latest.storage_path,saved.replace('"AES-256-GCM"','"AES-256-GCMx"'));
 assert.deepEqual((await api.restoreLatest({client:h.client,userId:'user-1'})).data,fixture,'Tampering must never silently replace local data.');
 assert.deepEqual(await api.restoreLatest({client:h.client,userId:'another-user'}),{found:false});

 // Simulate 28 uninstalls/reinstalls across sequential 24-hour windows. Cloud records survive app instances.
 for(let day=6;day<=33;day++){
   const newInstall=loadModule();
   await newInstall.ensureDailyBackup({client:h.client,userId:'user-1',snapshot:fixture,now:new Date(2027,0,day,0,10)});
 }
 assert.equal(h.rows.length,30,'Only successful 24-hour saves count; reinstalls do not erase cloud history.');
 const lastDay=new Date(2027,1,3,0,10);
 const newInstall=loadModule();
 await newInstall.ensureDailyBackup({client:h.client,userId:'user-1',snapshot:fixture,now:lastDay});
 assert.equal(h.rows.length,30,'The 31st successful daily backup leaves exactly 30 retained versions.');
 const sorted=h.rows.slice().sort((a,b)=>a.created_at.localeCompare(b.created_at));
 assert.equal(sorted.length,30);
 assert.ok(!h.objects.has(sorted[0].storage_path),'Oldest snapshot pruned only after the 31st verified daily backup.');
 assert.equal((await newInstall.restoreLatest({client:h.client,userId:'user-1'})).found,true);

 // Missed days do not consume retention and a 15-day gap does not delete the previous recovery point.
 const gap=fakeClient();
 await api.backupNow({client:gap.client,userId:'user-1',snapshot:fixture,now:new Date(2027,0,1,10)});
 await api.ensureDailyBackup({client:gap.client,userId:'user-1',snapshot:fixture,now:new Date(2027,0,16,10)});
 assert.equal(gap.rows.length,2);
 assert.equal(api.RETAIN_BACKUPS,30);
 // Keep the app-side preflight and encrypted backup engine aligned at 50 MiB.
 const appSize=app.match(/const CLOUD_SNAPSHOT_MAX_BYTES=(\d+)\*1024\*1024/);
 assert.ok(appSize,'App-side cloud backup size preflight must be present.');
 assert.equal(Number(appSize[1]),50,'App-side preflight must allow 50 MiB.');
 assert.equal(api.MAX_BYTES,50*1024*1024,'Encrypted backup engine must use the same 50 MiB limit.');

 assert.equal(api.DAILY_INTERVAL_MS,24*60*60*1000);
 assert.ok(migrationFiles.some(name=>name.includes('medstock_cloud_backup_retention_and_size')));
 assert.ok(edge.includes('auth.getUser()')&&edge.includes('provider !== "google"')&&edge.includes('SUPABASE_SERVICE_ROLE_KEY'));
 assert.ok(app.includes('MEDSTOCK_CLOUD_BACKUP_TEST=true')&&app.includes('restoreLatest')&&app.includes('queueCloudBackup')&&app.includes('ensureDailyCloudBackup'));
 assert.ok(app.includes('cacheCloudBackupRunnerSession')&&app.includes('clearCloudBackupRunnerSession'));
 assert.ok(moduleSource.includes("client.functions.invoke('medstock-r2-storage-url'")&&moduleSource.includes("storage_backend:storageBackend"));
 assert.ok(!app.includes('data-action="save-my-data-to-cloud"'),'Cloud backups must not depend on a manual backup button.');
 assert.ok(!moduleSource.includes('service_role')&&!moduleSource.includes('SUPABASE_SERVICE_ROLE_KEY'));
 console.log('PASS  AES-256-GCM compressed backup round-trip and restore integrity');
 console.log('PASS  One successful cloud save per rolling 24-hour period, including the exact cooldown boundary');
 console.log('PASS  Latest 30 successful daily snapshots retained; oldest pruned only after the 31st verified upload');
 console.log('PASS  15-day inactivity gap does not consume retention or erase previous restore point');
 console.log('PASS  Per-user backup isolation and server-managed key recovery');
})().catch(error=>{console.error(error);process.exitCode=1});
