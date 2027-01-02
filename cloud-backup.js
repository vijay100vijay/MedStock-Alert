(function(root){
  'use strict';
  const BUCKET='medstock-backups';
  const TABLE='medstock_backup_metadata';
  const FORMAT='medstock-cloud-backup';
  const MAX_BYTES=8*1024*1024;
  let timer=null,pending=null,waiters=[],queue=Promise.resolve();

  function bytesToBase64(bytes){
    let binary='';for(let i=0;i<bytes.length;i++)binary+=String.fromCharCode(bytes[i]);
    return btoa(binary);
  }
  function base64ToBytes(value){
    const binary=atob(String(value||'')),bytes=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    return bytes;
  }
  async function digestHex(bytes){
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    return Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('');
  }
  function dateKey(date=new Date()){
    return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
  }
  function isoWeekKey(date=new Date()){
    const d=new Date(Date.UTC(date.getFullYear(),date.getMonth(),date.getDate()));
    const day=d.getUTCDay()||7;d.setUTCDate(d.getUTCDate()+4-day);
    const yearStart=new Date(Date.UTC(d.getUTCFullYear(),0,1));
    const week=Math.ceil((((d-yearStart)/86400000)+1)/7);
    return d.getUTCFullYear()+'-W'+String(week).padStart(2,'0');
  }
  async function getKey(client){
    const {data,error}=await client.functions.invoke('medstock-backup-key',{body:{}});
    if(error)throw new Error('Secure cloud key recovery failed: '+(error.message||'request failed'));
    const encoded=String(data?.key||'');
    const raw=base64ToBytes(encoded);
    if(raw.length!==32)throw new Error('The recovered cloud backup key is invalid.');
    return crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt','decrypt']);
  }
  async function encrypt(client,userId,payload){
    const key=await getKey(client),iv=crypto.getRandomValues(new Uint8Array(12));
    const aad=new TextEncoder().encode(FORMAT+':v1:'+userId);
    const plaintext=new TextEncoder().encode(JSON.stringify({schemaVersion:1,userId,data:payload}));
    const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},key,plaintext);
    const envelope={format:FORMAT,version:1,algorithm:'AES-256-GCM',userId,iv:bytesToBase64(iv),ciphertext:bytesToBase64(new Uint8Array(ciphertext)),createdAt:new Date().toISOString()};
    const text=JSON.stringify(envelope),bytes=new TextEncoder().encode(text);
    if(bytes.byteLength>MAX_BYTES)throw new Error('Cloud backup is larger than the 8 MB safety limit.');
    return {text,sha256:await digestHex(bytes),byteSize:bytes.byteLength};
  }
  async function decrypt(client,userId,text,expectedHash){
    const bytes=new TextEncoder().encode(text);
    if(bytes.byteLength>MAX_BYTES)throw new Error('Cloud backup exceeds the 8 MB safety limit.');
    if(expectedHash&&await digestHex(bytes)!==expectedHash)throw new Error('Cloud backup integrity check failed.');
    const envelope=JSON.parse(text);
    if(envelope?.format!==FORMAT||envelope.version!==1||envelope.algorithm!=='AES-256-GCM'||envelope.userId!==userId)throw new Error('Cloud backup format or account does not match.');
    const key=await getKey(client),iv=base64ToBytes(envelope.iv),ciphertext=base64ToBytes(envelope.ciphertext);
    if(iv.length!==12||ciphertext.length<16)throw new Error('Cloud backup encryption data is incomplete.');
    const aad=new TextEncoder().encode(FORMAT+':v1:'+userId);
    const plaintext=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},key,ciphertext);
    const decoded=JSON.parse(new TextDecoder().decode(plaintext));
    if(decoded?.schemaVersion!==1||decoded.userId!==userId||!decoded.data||typeof decoded.data!=='object')throw new Error('Cloud backup contents are invalid.');
    return decoded.data;
  }
  async function deleteMetadataAndObject(client,row){
    const {error:storageError}=await client.storage.from(BUCKET).remove([row.storage_path]);
    if(storageError)throw new Error('Could not safely remove an expired encrypted backup file: '+storageError.message);
    const {error}=await client.from(TABLE).delete().eq('backup_id',row.backup_id).eq('user_id',row.user_id);
    if(error)throw new Error('Could not remove an expired backup record: '+error.message);
  }
  async function prune(client,userId){
    const {data,error}=await client.from(TABLE).select('backup_id,user_id,storage_path,backup_type,created_at').eq('user_id',userId).order('created_at',{ascending:false});
    if(error)throw new Error('Could not read backup retention history: '+error.message);
    const rows=Array.isArray(data)?data:[],keep=new Set();
    for(const type of ['daily','weekly']){
      const limit=type==='daily'?7:4;
      rows.filter(row=>row.backup_type===type).slice(0,limit).forEach(row=>keep.add(row.backup_id));
    }
    for(const row of rows)if(!keep.has(row.backup_id))await deleteMetadataAndObject(client,row);
  }
  async function createOne(client,userId,snapshot,type,period){
    const {data:previous,error:previousError}=await client.from(TABLE).select('backup_id,user_id,storage_path').eq('user_id',userId).eq('backup_type',type).eq('period_key',period).maybeSingle();
    if(previousError)throw new Error('Could not inspect the existing backup: '+previousError.message);
    const encrypted=await encrypt(client,userId,snapshot);
    const backupId=crypto.randomUUID();
    const path=userId+'/'+type+'/'+period+'/'+backupId+'.msbak';
    const {error:uploadError}=await client.storage.from(BUCKET).upload(path,new Blob([encrypted.text],{type:'application/octet-stream'}),{contentType:'application/octet-stream',upsert:false});
    if(uploadError)throw new Error('Cloud backup upload failed: '+uploadError.message);
    const {data:uploadedBlob,error:verifyError}=await client.storage.from(BUCKET).download(path);
    if(verifyError||!uploadedBlob) {
      await client.storage.from(BUCKET).remove([path]);
      throw new Error('Uploaded cloud backup could not be verified: '+(verifyError?.message||'missing object'));
    }
    const uploadedText=await uploadedBlob.text();
    const uploadedHash=await digestHex(new TextEncoder().encode(uploadedText));
    if(uploadedHash!==encrypted.sha256) {
      await client.storage.from(BUCKET).remove([path]);
      throw new Error('Uploaded cloud backup failed its integrity verification.');
    }
    const row={backup_id:backupId,user_id:userId,backup_type:type,period_key:period,storage_path:path,sha256:encrypted.sha256,byte_size:encrypted.byteSize,schema_version:1,created_at:new Date().toISOString()};
    const {error:metadataError}=await client.from(TABLE).upsert(row,{onConflict:'user_id,backup_type,period_key'});
    if(metadataError){
      await client.storage.from(BUCKET).remove([path]).catch(()=>{});
      throw new Error('Cloud backup could not be verified in backup history: '+metadataError.message);
    }
    if(previous?.storage_path&&previous.storage_path!==path){
      const {error:oldDeleteError}=await client.storage.from(BUCKET).remove([previous.storage_path]);
      if(oldDeleteError)console.warn('Previous backup revision remains temporarily stored:',oldDeleteError.message);
    }
    await prune(client,userId);
    return {backupId,type,createdAt:row.created_at,byteSize:row.byte_size};
  }
  async function backupNow({client,userId,snapshot,now=new Date()}){
    if(!client||!userId||!snapshot)throw new Error('A signed-in user and inventory snapshot are required for cloud backup.');
    const daily=await createOne(client,userId,snapshot,'daily',dateKey(now));
    const weekKey=isoWeekKey(now);
    const {data:existingWeekly,error:weeklyError}=await client.from(TABLE).select('backup_id').eq('user_id',userId).eq('backup_type','weekly').eq('period_key',weekKey).maybeSingle();
    if(weeklyError)throw new Error('Could not inspect weekly backup history: '+weeklyError.message);
    const weekly=existingWeekly?null:await createOne(client,userId,snapshot,'weekly',weekKey);
    return {daily,weekly};
  }
  async function ensureDailyBackup({client,userId,snapshot,now=new Date()}){
    if(!client||!userId||!snapshot)throw new Error('A signed-in user and inventory snapshot are required for cloud backup.');
    const period=dateKey(now);
    const {data,error}=await client.from(TABLE).select('backup_id').eq('user_id',userId).eq('backup_type','daily').eq('period_key',period).maybeSingle();
    if(error)throw new Error('Could not check today’s cloud backup: '+error.message);
    if(data)return {skipped:true,reason:'already-backed-up-today'};
    return backupNow({client,userId,snapshot,now});
  }
  async function restoreLatest({client,userId}){
    if(!client||!userId)throw new Error('A signed-in Google account is required to restore cloud backup.');
    const {data:rows,error}=await client.from(TABLE).select('backup_id,user_id,storage_path,backup_type,period_key,sha256,byte_size,schema_version,created_at').eq('user_id',userId).order('created_at',{ascending:false}).limit(11);
    if(error)throw new Error('Could not check cloud backup history: '+error.message);
    if(!rows?.length)return {found:false};
    let lastError=null;
    for(const row of rows){
      try{
        const {data:blob,error:downloadError}=await client.storage.from(BUCKET).download(row.storage_path);
        if(downloadError)throw new Error(downloadError.message||'download failed');
        const data=await decrypt(client,userId,await blob.text(),row.sha256);
        return {found:true,data,backup:{type:row.backup_type,createdAt:row.created_at,backupId:row.backup_id}};
      }catch(error){lastError=error;console.warn('A cloud backup version failed verification; checking the next retained version.',error.message)}
    }
    throw new Error('No retained cloud backup could be verified. '+(lastError?.message||''));
  }
  function runPending(){
    if(timer!==null){clearTimeout(timer);timer=null}
    if(!pending)return queue;
    const current=pending,callbacks=waiters.splice(0);pending=null;
    const work=queue.then(()=>backupNow(current));
    queue=work.catch(()=>{});
    work.then(result=>callbacks.forEach(x=>x.resolve(result)),error=>callbacks.forEach(x=>x.reject(error)));
    return work;
  }
  function schedule(options){
    pending=options;
    if(timer!==null)clearTimeout(timer);
    const promise=new Promise((resolve,reject)=>waiters.push({resolve,reject}));
    timer=setTimeout(()=>{runPending().catch(()=>{})},2200);
    return promise;
  }
  function flush(){return runPending()}
  root.MedStockCloudBackup=Object.freeze({backupNow,ensureDailyBackup,restoreLatest,schedule,flush,FORMAT,MAX_BYTES});
})(typeof window!=='undefined'?window:globalThis);
