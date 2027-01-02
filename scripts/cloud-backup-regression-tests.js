'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {webcrypto}=require('node:crypto');
const root=path.resolve(__dirname,'..');
const moduleSource=fs.readFileSync(path.join(root,'cloud-backup.js'),'utf8');
const app=fs.readFileSync(path.join(root,'index.html'),'utf8');
const migrationFiles=fs.readdirSync(path.join(root,'supabase/migrations'));
const edge=fs.readFileSync(path.join(root,'supabase/functions/medstock-backup-key/index.ts'),'utf8');

function fakeClient(userId='user-1'){
  const objects=new Map(),rows=[];
  const keyBytes=webcrypto.getRandomValues(new Uint8Array(32));
  const key=Buffer.from(keyBytes).toString('base64');
  const client={
    functions:{async invoke(name){assert.equal(name,'medstock-backup-key');return {data:{key,version:1,algorithm:'AES-256-GCM'},error:null}}},
    storage:{from(bucket){assert.equal(bucket,'medstock-backups');return {
      async upload(objectPath,blob){objects.set(objectPath,await blob.text());return {error:null}},
      async download(objectPath){if(!objects.has(objectPath))return {data:null,error:{message:'missing'}};return {data:new Blob([objects.get(objectPath)]),error:null}},
      async remove(paths){paths.forEach(objectPath=>objects.delete(objectPath));return {error:null}}
    }}},
    from(table){assert.equal(table,'medstock_backup_metadata');return {
      select(){const q={filters:[],orderBy:null,ascending:false,limitValue:100,eq(k,v){this.filters.push([k,v]);return this},order(k,opt){this.orderBy=k;this.ascending=opt?.ascending;return this},limit(v){this.limitValue=v;return this},maybeSingle(){const row=rows.find(r=>this.filters.every(([k,v])=>r[k]===v));return Promise.resolve({data:row||null,error:null})},then(resolve,reject){let found=rows.filter(r=>this.filters.every(([k,v])=>r[k]===v));if(this.orderBy)found=found.sort((a,b)=>this.ascending?String(a[this.orderBy]).localeCompare(String(b[this.orderBy])):String(b[this.orderBy]).localeCompare(String(a[this.orderBy])));return Promise.resolve({data:found.slice(0,this.limitValue),error:null}).then(resolve,reject)}};return q},
      async upsert(row){const index=rows.findIndex(r=>r.user_id===row.user_id&&r.backup_type===row.backup_type&&r.period_key===row.period_key);if(index>=0)rows[index]=row;else rows.push(row);return {error:null}},
      delete(){const q={filters:[],eq(k,v){this.filters.push([k,v]);return this},then(resolve,reject){for(let i=rows.length-1;i>=0;i--)if(this.filters.every(([k,v])=>rows[i][k]===v))rows.splice(i,1);return Promise.resolve({error:null}).then(resolve,reject)}};return q}
    }}
  };
  return {client,objects,rows,key,userId};
}
function loadModule(){
  const win={};
  const factory=new Function('window','crypto','setTimeout','clearTimeout',moduleSource+';return window.MedStockCloudBackup;');
  return factory(win,webcrypto,setTimeout,clearTimeout);
}
(async()=>{
  const api=loadModule(),fixture={settings:{userName:'Test user'},products:[{id:'p1',name:'Medicine'}],batches:[{id:'b1',productId:'p1',batchNumber:'B-1',currentQty:4}],movements:[],discarded:[],alerts:[],equipment:[],certificates:[]};
  const h=fakeClient(),start=new Date('2027-01-04T00:05:00Z');
  const first=await api.ensureBackupSlot({client:h.client,userId:h.userId,snapshot:fixture,now:start});
  assert.ok(first.backupId);
  assert.equal(h.rows.length,1,'A single 12-hour slot creates one backup.');
  const sameSlot=await api.ensureBackupSlot({client:h.client,userId:h.userId,snapshot:fixture,now:new Date('2027-01-04T11:59:00Z')});
  assert.equal(sameSlot.skipped,true,'The same 12-hour slot is not uploaded twice.');
  const nextSlot=await api.ensureBackupSlot({client:h.client,userId:h.userId,snapshot:fixture,now:new Date('2027-01-04T12:05:00Z')});
  assert.ok(nextSlot.backupId);
  assert.equal(h.rows.length,2,'A second backup can be created in the next 12-hour slot.');
  const restored=await api.restoreLatest({client:h.client,userId:h.userId});
  assert.equal(restored.found,true);
  assert.deepEqual(restored.data,fixture);
  const newest=h.rows.slice().sort((a,b)=>b.created_at.localeCompare(a.created_at))[0],original=h.objects.get(newest.storage_path);
  h.objects.set(newest.storage_path,original.replace('"AES-256-GCM"','"AES-256-GCMx"'));
  const afterTamper=await api.restoreLatest({client:h.client,userId:h.userId});
  assert.deepEqual(afterTamper.data,fixture,'A tampered latest backup falls back to a retained valid backup.');
  assert.deepEqual(await api.restoreLatest({client:h.client,userId:'other-user'}),{found:false},'A different account cannot discover this user backup metadata.');

  // A 14-day inactivity gap does not consume retention slots or delete the last good backup.
  const gap=fakeClient();
  await api.backupNow({client:gap.client,userId:gap.userId,snapshot:fixture,now:new Date('2027-01-01T09:00:00Z')});
  await api.ensureBackupSlot({client:gap.client,userId:gap.userId,snapshot:fixture,now:new Date('2027-01-15T09:00:00Z')});
  assert.equal(gap.rows.length,2,'After 14 days without use, the old backup remains alongside the first resumed backup.');
  await api.ensureBackupSlot({client:gap.client,userId:gap.userId,snapshot:fixture,now:new Date('2027-01-16T09:00:00Z')});
  assert.equal(gap.rows.length,3,'A 15-day gap does not cause calendar-based deletion.');

  // Simulate 28 successful 12-hour slots, then one more. Only the oldest is pruned.
  const retention=fakeClient();
  const base=new Date('2027-02-01T00:00:00Z');
  for(let i=0;i<28;i++)await api.backupNow({client:retention.client,userId:retention.userId,snapshot:fixture,now:new Date(base.getTime()+i*api.SLOT_MS)});
  assert.equal(retention.rows.length,28,'Exactly 28 successful snapshots are retained.');
  const oldest=retention.rows.slice().sort((a,b)=>a.created_at.localeCompare(b.created_at))[0];
  const oldestPath=oldest.storage_path;
  await api.backupNow({client:retention.client,userId:retention.userId,snapshot:fixture,now:new Date(base.getTime()+28*api.SLOT_MS)});
  assert.equal(retention.rows.length,28,'The 29th verified snapshot replaces only the oldest retained version.');
  assert.ok(!retention.objects.has(oldestPath),'The oldest object is deleted only after a newer verified backup is recorded.');
  const retentionRestore=await api.restoreLatest({client:retention.client,userId:retention.userId});
  assert.equal(retentionRestore.found,true);

  assert.ok(migrationFiles.some(name=>name.includes('medstock_cloud_backup_retention_and_size')));
  assert.ok(edge.includes('auth.getUser()')&&edge.includes('provider !== "google"')&&edge.includes('SUPABASE_SERVICE_ROLE_KEY'));
  assert.ok(app.includes('MEDSTOCK_CLOUD_BACKUP_TEST=true')&&app.includes('restoreLatest')&&app.includes('queueCloudBackup')&&app.includes('flushCloudBackup'));
  assert.ok(!moduleSource.includes('service_role')&&!moduleSource.includes('SUPABASE_SERVICE_ROLE_KEY'));
  assert.equal(api.RETAIN_BACKUPS,28);
  assert.equal(api.SLOT_MS,12*60*60*1000);
  console.log('PASS  AES-256-GCM compressed cloud backup round-trip and integrity fallback');
  console.log('PASS  Two 12-hour backup slots per day; repeated checks in a slot do not duplicate uploads');
  console.log('PASS  Inactivity gaps do not consume retention or delete older recovery points');
  console.log('PASS  Rolling retention keeps 28 verified versions and prunes only after replacement verification');
  console.log('PASS  Per-user isolation and server-only managed backup key');
})().catch(error=>{console.error(error);process.exitCode=1});
