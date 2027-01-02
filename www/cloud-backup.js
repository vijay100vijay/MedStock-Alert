(function(root){
  'use strict';
  const BUCKET='medstock-backups';
  const TABLE='medstock_backup_metadata';
  const FORMAT='medstock-cloud-backup';
  const MAX_BYTES=50*1024*1024;
  const RETAIN_BACKUPS=30;
  const DAILY_INTERVAL_MS=24*60*60*1000;

  function bytesToBase64(bytes){
    let binary='';
    for(let offset=0;offset<bytes.length;offset+=0x8000){
      binary+=String.fromCharCode(...bytes.subarray(offset,Math.min(offset+0x8000,bytes.length)));
    }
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
  function slotKey(date=new Date()){
    const year=date.getFullYear(),month=String(date.getMonth()+1).padStart(2,'0'),day=String(date.getDate()).padStart(2,'0');
    return 'daily-'+year+'-'+month+'-'+day;
  }
  async function compressPayload(bytes){
    if(typeof CompressionStream==='undefined')return {bytes,compression:'none'};
    try{
      const stream=new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
      return {bytes:new Uint8Array(await new Response(stream).arrayBuffer()),compression:'gzip'};
    }catch(error){
      console.warn('Cloud backup compression unavailable; using uncompressed encrypted data.',error);
      return {bytes,compression:'none'};
    }
  }
  async function decompressPayload(bytes,compression){
    if(!compression||compression==='none')return bytes;
    if(compression!=='gzip'||typeof DecompressionStream==='undefined')throw new Error('This device cannot decompress this cloud backup. Update MedStock Alert and try again.');
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function getKey(client){
    const {data,error}=await client.functions.invoke('medstock-backup-key',{body:{}});
    if(error)throw new Error('Secure cloud key recovery failed: '+(error.message||'request failed'));
    const raw=base64ToBytes(String(data?.key||''));
    if(raw.length!==32)throw new Error('The recovered cloud backup key is invalid.');
    return crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt','decrypt']);
  }
  async function encrypt(client,userId,payload){
    const key=await getKey(client),iv=crypto.getRandomValues(new Uint8Array(12));
    const aad=new TextEncoder().encode(FORMAT+':v2:'+userId);
    const jsonBytes=new TextEncoder().encode(JSON.stringify({schemaVersion:1,userId,data:payload}));
    const packed=await compressPayload(jsonBytes);
    const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},key,packed.bytes);
    const envelope={format:FORMAT,version:2,algorithm:'AES-256-GCM',compression:packed.compression,userId,iv:bytesToBase64(iv),ciphertext:bytesToBase64(new Uint8Array(ciphertext)),createdAt:new Date().toISOString()};
    const text=JSON.stringify(envelope),bytes=new TextEncoder().encode(text);
    if(bytes.byteLength>MAX_BYTES)throw new Error('This encrypted backup is larger than the current cloud upload allowance. Your on-device inventory is safe; no data was removed. Try again after cloud storage is available or export an encrypted local backup.');
    return {text,sha256:await digestHex(bytes),byteSize:bytes.byteLength};
  }
  async function decrypt(client,userId,text,expectedHash){
    const bytes=new TextEncoder().encode(text);
    if(bytes.byteLength>MAX_BYTES)throw new Error('Cloud backup exceeds the supported upload size.');
    if(expectedHash&&await digestHex(bytes)!==expectedHash)throw new Error('Cloud backup integrity check failed.');
    const envelope=JSON.parse(text);
    if(envelope?.format!==FORMAT||![1,2].includes(envelope.version)||envelope.algorithm!=='AES-256-GCM'||envelope.userId!==userId)throw new Error('Cloud backup format or account does not match.');
    const version=envelope.version;
    const key=await getKey(client),iv=base64ToBytes(envelope.iv),ciphertext=base64ToBytes(envelope.ciphertext);
    if(iv.length!==12||ciphertext.length<16)throw new Error('Cloud backup encryption data is incomplete.');
    const aad=new TextEncoder().encode(FORMAT+':v'+version+':'+userId);
    let plaintext= new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad,tagLength:128},key,ciphertext));
    if(version===2)plaintext=await decompressPayload(plaintext,envelope.compression);
    const decoded=JSON.parse(new TextDecoder().decode(plaintext));
    if(decoded?.schemaVersion!==1||decoded.userId!==userId||!decoded.data||typeof decoded.data!=='object')throw new Error('Cloud backup contents are invalid.');
    return decoded.data;
  }
  async function requestR2Access(client,userId,operation,objectPath){
    const {data,error}=await client.functions.invoke('medstock-r2-storage-url',{body:{operation,key:objectPath}});
    if(error)throw new Error('Secure cloud storage access could not be prepared: '+(error.message||'request failed'));
    if(data?.backend==='supabase'&&data?.configured===false)return null;
    if(data?.backend!=='r2'||data?.configured!==true||typeof data.url!=='string'||data.operation!==operation||data.key!==objectPath)throw new Error('Cloud storage returned an invalid signed operation.');
    let signed;
    try{signed=new URL(data.url)}catch{throw new Error('Cloud storage returned an invalid signed URL.')}
    if(signed.protocol!=='https:'||!signed.hostname.endsWith('.r2.cloudflarestorage.com'))throw new Error('Cloud storage signed URL is not an approved R2 endpoint.');
    return data.url;
  }
  async function uploadObject(client,userId,objectPath,blob,upsert=false){
    const signedUrl=await requestR2Access(client,userId,'put',objectPath);
    if(signedUrl){
      const response=await fetch(signedUrl,{method:'PUT',headers:{'Content-Type':'application/octet-stream','Cache-Control':'no-store'},body:blob});
      if(!response.ok)throw new Error('Encrypted R2 upload failed with HTTP '+response.status+'.');
      return 'r2';
    }
    const {error}=await client.storage.from(BUCKET).upload(objectPath,blob,{contentType:'application/octet-stream',upsert,cacheControl:'no-store'});
    if(error)throw new Error('Cloud backup upload failed: '+error.message);
    return 'supabase';
  }
  async function downloadObject(client,userId,objectPath,backend='supabase'){
    if(backend==='r2'){
      const signedUrl=await requestR2Access(client,userId,'get',objectPath);
      if(!signedUrl)throw new Error('This backup is stored in R2, but R2 access is not configured. The existing backup was not changed.');
      const response=await fetch(signedUrl,{method:'GET'});
      if(!response.ok)throw new Error('Encrypted R2 download failed with HTTP '+response.status+'.');
      return await response.blob();
    }
    const {data,error}=await client.storage.from(BUCKET).download(objectPath);
    if(error||!data)throw new Error(error?.message||'Cloud backup download failed.');
    return data;
  }
  async function removeObject(client,userId,objectPath,backend='supabase'){
    if(backend==='r2'){
      const signedUrl=await requestR2Access(client,userId,'delete',objectPath);
      if(!signedUrl)throw new Error('This backup is stored in R2, but R2 access is not configured. It was not deleted.');
      const response=await fetch(signedUrl,{method:'DELETE'});
      if(!response.ok)throw new Error('Encrypted R2 deletion failed with HTTP '+response.status+'.');
      return;
    }
    const {error}=await client.storage.from(BUCKET).remove([objectPath]);
    if(error)throw new Error(error.message);
  }
  async function deleteMetadataAndObject(client,row){
    await removeObject(client,row.user_id,row.storage_path,row.storage_backend||'supabase').catch(error=>{throw new Error('Could not safely remove an old encrypted backup file: '+error.message)});
    const {error}=await client.from(TABLE).delete().eq('backup_id',row.backup_id).eq('user_id',row.user_id);
    if(error)throw new Error('Could not remove an old backup record: '+error.message);
  }
  async function prune(client,userId){
    const {data,error}=await client.from(TABLE).select('backup_id,user_id,storage_path,storage_backend,created_at').eq('user_id',userId).eq('backup_type','daily').order('created_at',{ascending:false});
    if(error)throw new Error('Could not read backup retention history: '+error.message);
    const rows=Array.isArray(data)?data:[];
    // Keep the latest 30 successful daily snapshots. Missing days do not consume slots.
    for(const row of rows.slice(RETAIN_BACKUPS))await deleteMetadataAndObject(client,row);
    return Math.min(rows.length,RETAIN_BACKUPS);
  }
  async function createOne(client,userId,snapshot,period,createdAt=new Date(),prepared=null){
    const {data:previous,error:previousError}=await client.from(TABLE).select('backup_id,user_id,storage_path').eq('user_id',userId).eq('backup_type','daily').eq('period_key',period).maybeSingle();
    if(previousError)throw new Error('Could not inspect the existing backup: '+previousError.message);
    if(previous)return {skipped:true,reason:'already-backed-up-today',backupId:previous.backup_id};
    const encrypted=prepared||await encrypt(client,userId,snapshot);
    const backupId=crypto.randomUUID();
    const path=userId+'/daily/'+period+'/'+backupId+'.msbak';
    const storageBackend=await uploadObject(client,userId,path,new Blob([encrypted.text],{type:'application/octet-stream'}));
    let uploadedBlob;
    try{uploadedBlob=await downloadObject(client,userId,path,storageBackend)}catch(error){await removeObject(client,userId,path,storageBackend).catch(()=>{});throw new Error('Uploaded cloud backup could not be verified: '+error.message)}
    const uploadedText=await uploadedBlob.text();
    if(await digestHex(new TextEncoder().encode(uploadedText))!==encrypted.sha256){
      await removeObject(client,userId,path,storageBackend).catch(()=>{});
      throw new Error('Uploaded cloud backup failed its integrity verification.');
    }
    const row={backup_id:backupId,user_id:userId,backup_type:'daily',period_key:period,storage_path:path,storage_backend:storageBackend,sha256:encrypted.sha256,byte_size:encrypted.byteSize,schema_version:1,created_at:createdAt.toISOString()};
    const {error:metadataError}=await client.from(TABLE).insert(row);
    if(metadataError){
      await removeObject(client,userId,path,storageBackend).catch(()=>{});
      // Another signed-in device may have completed today's immutable snapshot
      // between our preflight check and insert. Keep that first verified copy.
      const {data:existing,error:lookupError}=await client.from(TABLE).select('backup_id').eq('user_id',userId).eq('backup_type','daily').eq('period_key',period).maybeSingle();
      if(!lookupError&&existing)return {skipped:true,reason:'already-backed-up-today',backupId:existing.backup_id};
      throw new Error('Cloud backup could not be verified in backup history: '+metadataError.message);
    }
    // The daily key is immutable: repeated installs or sign-ins on the same day
    // never replace that day's first verified recovery point.
    await prune(client,userId);
    return {backupId,type:'daily',period,createdAt:row.created_at,byteSize:row.byte_size};
  }
  async function uploadLatestSnapshot(client,userId,encrypted){
    const latestPath=userId+'/latest/'+crypto.randomUUID()+'.msbak';
    const storageBackend=await uploadObject(client,userId,latestPath,new Blob([encrypted.text],{type:'application/octet-stream'}),false);
    try{
      const uploaded=await downloadObject(client,userId,latestPath,storageBackend);
      const uploadedBytes=new Uint8Array(await uploaded.arrayBuffer());
      if(await digestHex(uploadedBytes)!==encrypted.sha256)throw new Error('The latest encrypted cloud snapshot failed SHA-256 verification.');
    }catch(error){
      await removeObject(client,userId,latestPath,storageBackend).catch(()=>{});
      throw new Error('The latest cloud snapshot could not be verified: '+error.message);
    }
    const timezoneName=(()=>{try{return Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'}catch{return 'UTC'}})();
    const {data:previous,error:previousError}=await client.from('medstock_backup_preferences')
      .select('latest_storage_path,latest_storage_backend').eq('user_id',userId).maybeSingle();
    if(previousError){
      await removeObject(client,userId,latestPath,storageBackend).catch(()=>{});
      throw new Error('Could not inspect the previous latest snapshot pointer: '+previousError.message);
    }
    const {error:preferenceError}=await client.from('medstock_backup_preferences').upsert({
      user_id:userId,
      timezone_name:timezoneName,
      latest_storage_backend:storageBackend,
      latest_storage_path:latestPath,
      latest_sha256:encrypted.sha256,
      latest_byte_size:encrypted.byteSize
    },{onConflict:'user_id'});
    if(preferenceError){
      await removeObject(client,userId,latestPath,storageBackend).catch(()=>{});
      throw new Error('The latest encrypted snapshot is uploaded but its safe recovery pointer could not be updated: '+preferenceError.message);
    }
    const previousPath=previous?.latest_storage_path;
    const previousBackend=previous?.latest_storage_backend||'supabase';
    if(previousPath&&previousPath!==latestPath){
      await removeObject(client,userId,previousPath,previousBackend).catch(error=>console.warn('Old latest snapshot cleanup will be retried later:',error.message));
    }
    return {storageBackend,storagePath:latestPath,byteSize:encrypted.byteSize,sha256:encrypted.sha256};
  }
  async function saveLatestSnapshot({client,userId,snapshot}){
    if(!client||!userId||!snapshot)throw new Error('A signed-in Google account and inventory snapshot are required for automatic cloud backup.');
    const encrypted=await encrypt(client,userId,snapshot);
    const uploaded=await uploadLatestSnapshot(client,userId,encrypted);
    return {saved:true,backend:uploaded.storageBackend,byteSize:uploaded.byteSize,sha256:uploaded.sha256};
  }
  async function backupNow({client,userId,snapshot,now=new Date()}){
    if(!client||!userId||!snapshot)throw new Error('A signed-in user and inventory snapshot are required for cloud backup.');
    const encrypted=await encrypt(client,userId,snapshot);
    await uploadLatestSnapshot(client,userId,encrypted);
    return createOne(client,userId,snapshot,slotKey(now),now,encrypted);
  }
  async function ensureBackupSlot({client,userId,snapshot,now=new Date()}){
    if(!client||!userId||!snapshot)throw new Error('A signed-in user and inventory snapshot are required for cloud backup.');
    const period=slotKey(now);
    const encrypted=await encrypt(client,userId,snapshot);
    await uploadLatestSnapshot(client,userId,encrypted);
    const {data,error}=await client.from(TABLE).select('backup_id,created_at').eq('user_id',userId).eq('backup_type','daily').eq('period_key',period).maybeSingle();
    if(error)throw new Error('Could not check the current daily cloud backup: '+error.message);
    if(data)return {skipped:true,reason:'already-backed-up-today',backupId:data.backup_id};
    return createOne(client,userId,snapshot,period,now,encrypted);
  }
  async function hasAnyBackup({client,userId}){
    if(!client||!userId)throw new Error('A signed-in Google account is required to check cloud backup history.');
    const {data:latest,error:latestError}=await client.from('medstock_backup_preferences')
      .select('latest_storage_path').eq('user_id',userId).maybeSingle();
    if(latestError)throw new Error('Could not check latest cloud snapshot history: '+latestError.message);
    if(latest?.latest_storage_path)return true;
    const {data,error}=await client.from(TABLE).select('backup_id').eq('user_id',userId).order('created_at',{ascending:false}).limit(1);
    if(error)throw new Error('Could not check cloud backup history: '+error.message);
    return Array.isArray(data)&&data.length>0;
  }
  async function restoreLatest({client,userId}){
    if(!client||!userId)throw new Error('A signed-in Google account is required to restore cloud backup.');
    let lastError=null;
    const {data:latest,error:latestError}=await client.from('medstock_backup_preferences')
      .select('latest_storage_path,latest_storage_backend,latest_sha256,latest_uploaded_at')
      .eq('user_id',userId).maybeSingle();
    if(latestError)throw new Error('Could not check the latest encrypted cloud snapshot: '+latestError.message);
    if(latest?.latest_storage_path){
      try{
        const blob=await downloadObject(client,userId,latest.latest_storage_path,latest.latest_storage_backend||'supabase');
        const data=await decrypt(client,userId,await blob.text(),latest.latest_sha256);
        return {found:true,data,backup:{type:'latest',createdAt:latest.latest_uploaded_at||null,backupId:null}};
      }catch(error){
        lastError=error;
        console.warn('Latest cloud snapshot failed verification; checking retained daily backups.',error.message);
      }
    }
    const {data:rows,error}=await client.from(TABLE).select('backup_id,user_id,storage_path,storage_backend,backup_type,period_key,sha256,byte_size,schema_version,created_at').eq('user_id',userId).order('created_at',{ascending:false}).limit(RETAIN_BACKUPS);
    if(error)throw new Error('Could not check cloud backup history: '+error.message);
    if(!rows?.length){
      if(lastError)throw new Error('Latest cloud snapshot could not be verified and no daily recovery copy exists. '+lastError.message);
      return {found:false};
    }
    for(const row of rows){
      try{
        const blob=await downloadObject(client,userId,row.storage_path,row.storage_backend||'supabase');
        const data=await decrypt(client,userId,await blob.text(),row.sha256);
        return {found:true,data,backup:{type:row.backup_type,createdAt:row.created_at,backupId:row.backup_id}};
      }catch(error){lastError=error;console.warn('A cloud backup version failed verification; checking the next retained version.',error.message)}
    }
    throw new Error('No retained cloud backup could be verified. '+(lastError?.message||''));
  }
  root.MedStockCloudBackup=Object.freeze({saveLatestSnapshot,backupNow,ensureBackupSlot,ensureDailyBackup:ensureBackupSlot,hasAnyBackup,restoreLatest,FORMAT,MAX_BYTES,RETAIN_BACKUPS,DAILY_INTERVAL_MS});
})(typeof window!=='undefined'?window:globalThis);
