'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {webcrypto}=require('node:crypto');
const root=path.resolve(__dirname,'..');
const moduleSource=fs.readFileSync(path.join(root,'cloud-backup.js'),'utf8');
const app=fs.readFileSync(path.join(root,'index.html'),'utf8');
const migration=fs.readFileSync(path.join(root,'supabase/migrations/20270102090000_medstock_personal_cloud_backups.sql'),'utf8');
const edge=fs.readFileSync(path.join(root,'supabase/functions/medstock-backup-key/index.ts'),'utf8');

function fakeClient(userId='user-1'){
  const objects=new Map(),rows=[];
  const keyBytes=webcrypto.getRandomValues(new Uint8Array(32));
  const key=Buffer.from(keyBytes).toString('base64');
  const client={
    functions:{async invoke(name){assert.equal(name,'medstock-backup-key');return {data:{key,version:1,algorithm:'AES-256-GCM'},error:null}}},
    storage:{from(bucket){assert.equal(bucket,'medstock-backups');return {
      async upload(path,blob){objects.set(path,await blob.text());return {error:null}},
      async download(path){if(!objects.has(path))return {data:null,error:{message:'missing'}};return {data:new Blob([objects.get(path)]),error:null}},
      async remove(paths){paths.forEach(path=>objects.delete(path));return {error:null}}
    }}},
    from(table){assert.equal(table,'medstock_backup_metadata');return {
      select(){const q={filters:[],orderBy:null,limitValue:100,eq(k,v){this.filters.push([k,v]);return this},order(k,opt){this.orderBy=k;this.ascending=opt?.ascending;return this},limit(v){this.limitValue=v;return this},maybeSingle(){const row=rows.find(r=>this.filters.every(([k,v])=>r[k]===v));return Promise.resolve({data:row||null,error:null})},then(resolve,reject){let found=rows.filter(r=>this.filters.every(([k,v])=>r[k]===v));if(this.orderBy)found=found.sort((a,b)=>this.ascending?String(a[this.orderBy]).localeCompare(String(b[this.orderBy])):String(b[this.orderBy]).localeCompare(String(a[this.orderBy])));return Promise.resolve({data:found.slice(0,this.limitValue),error:null}).then(resolve,reject)}};return q},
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
  const h=fakeClient();
  const saved=await api.backupNow({client:h.client,userId:h.userId,snapshot:fixture,now:new Date('2027-01-04T09:00:00Z')});
  assert.ok(saved.daily.backupId);
  assert.ok(saved.weekly.backupId,'The first backup in a week creates a weekly recovery point.');
  assert.equal(h.rows.length,2);
  const dailyCheck=await api.ensureDailyBackup({client:h.client,userId:h.userId,snapshot:fixture,now:new Date('2027-01-04T10:00:00Z')});
  assert.equal(dailyCheck.skipped,true,'Foreground check must not create a second daily snapshot for the same local date.');
    const second=await api.backupNow({client:h.client,userId:h.userId,snapshot:fixture,now:new Date('2027-01-05T09:00:00Z')});
  assert.equal(second.weekly,null,'Weekly recovery point is not overwritten each day.');
  assert.equal(h.rows.filter(r=>r.backup_type==='weekly').length,1);
  const restored=await api.restoreLatest({client:h.client,userId:h.userId});
  assert.equal(restored.found,true);
  assert.deepEqual(restored.data,fixture);
  const newest=h.rows[0],original=h.objects.get(newest.storage_path);
  h.objects.set(newest.storage_path,original.replace('"AES-256-GCM"','"AES-256-GCMx"'));
  const afterTamper=await api.restoreLatest({client:h.client,userId:h.userId});
  assert.deepEqual(afterTamper.data,fixture,'A tampered latest backup falls back to a retained valid backup.');
  assert.deepEqual(await api.restoreLatest({client:h.client,userId:'other-user'}),{found:false},'A different account must not discover this user backup metadata.');
  const retention=fakeClient();
  const firstWeek=new Date('2027-01-04T09:00:00Z');
  for(let i=0;i<9;i++){
    const date=new Date(firstWeek.getTime()+i*7*86400000);
    await api.backupNow({client:retention.client,userId:retention.userId,snapshot:fixture,now:date});
  }
  assert.equal(retention.rows.filter(row=>row.backup_type==='daily').length,7,'Retention keeps seven daily snapshots.');
  assert.equal(retention.rows.filter(row=>row.backup_type==='weekly').length,4,'Retention keeps four weekly snapshots.');
  assert.equal(retention.rows.length,11,'Retention keeps exactly eleven verified recovery points.');
  assert.ok(migration.includes("medstock_backup_metadata")&&migration.includes("medstock-backups")&&migration.includes("auth.uid()"));
  assert.ok(migration.includes("medstock_get_backup_data_key")&&migration.includes("vault.decrypted_secrets")&&migration.includes("service_role"));
  assert.ok(edge.includes('auth.getUser()')&&edge.includes('provider !== "google"')&&edge.includes('SUPABASE_SERVICE_ROLE_KEY'));
  assert.ok(app.includes('MEDSTOCK_CLOUD_BACKUP_TEST=true')&&app.includes('restoreLatest')&&app.includes('queueCloudBackup')&&app.includes('flushCloudBackup'));
  assert.ok(!moduleSource.includes('service_role')&&!moduleSource.includes('SUPABASE_SERVICE_ROLE_KEY'));
  console.log('PASS  AES-256-GCM cloud backup round-trip and authenticated key recovery');
  console.log('PASS  Daily + weekly snapshots, integrity fallback, and per-user isolation');
  console.log('PASS  Vault-wrapped key is server-only; no service-role secret in app code');
})().catch(error=>{console.error(error);process.exitCode=1});
