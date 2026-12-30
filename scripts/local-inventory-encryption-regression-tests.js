'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createCipheriv,createDecipheriv,randomBytes}=require('node:crypto');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const javaPlugin=fs.readFileSync(path.join(root,'android-resources/java/MedStockSettingsPlugin.java.template'),'utf8');
const bridge=fs.readFileSync(path.join(root,'scripts/native-bridge-entry.js'),'utf8');
const resourceInstaller=fs.readFileSync(path.join(root,'scripts/add-android-resources.js'),'utf8');

function extract(start,end){
  const a=html.indexOf(start),b=html.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a,'Missing app source block: '+start);
  return html.slice(a,b).trim();
}
const encryptionSource=extract('const LOCAL_INVENTORY_ENCRYPTION_FORMAT=','function cloneLocalInventory(value){');
const loadSource=extract('async function load(){','async function persistLocalInventorySnapshot(snapshot){');
const persistSource=extract('async function persistLocalInventorySnapshot(snapshot){','async function save(){');
const KEY='medstock-alert-v1';
const DAMAGED_COPY_KEY='medstock-alert-damaged-copy-v1';

function defaultState(){
  return {settings:{orgName:'Test pharmacy',userName:'Test operator',reminderTime:'09:00'},
    products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[],certificates:[]};
}
function makeStorage(initialEntries=[]){
  const values=new Map(initialEntries);
  return {
    getItem(key){return values.has(key)?values.get(key):null},
    setItem(key,value){values.set(String(key),String(value))},
    removeItem(key){values.delete(String(key))},
    has(key){return values.has(key)},
    raw(key){return values.get(key)}
  };
}
function makeTestKeystorePlugin(){
  const key=randomBytes(32),counters={encrypt:0,decrypt:0};
  const plugin={
    failEncrypt:false,
    async encryptLocalInventory({plaintext}){
      if(this.failEncrypt)throw new Error('Simulated Android Keystore encryption failure.');
      counters.encrypt++;
      const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
      const body=Buffer.concat([cipher.update(String(plaintext),'utf8'),cipher.final()]);
      const ciphertext=Buffer.concat([body,cipher.getAuthTag()]);
      return {version:1,algorithm:'AES-256-GCM',iv:iv.toString('base64'),ciphertext:ciphertext.toString('base64')};
    },
    async decryptLocalInventory({envelope}){
      counters.decrypt++;
      const iv=Buffer.from(envelope.iv,'base64'),packed=Buffer.from(envelope.ciphertext,'base64');
      if(iv.length!==12||packed.length<16)throw new Error('Invalid AES-GCM payload.');
      const decipher=createDecipheriv('aes-256-gcm',key,iv);
      decipher.setAuthTag(packed.subarray(packed.length-16));
      return {plaintext:Buffer.concat([decipher.update(packed.subarray(0,packed.length-16)),decipher.final()]).toString('utf8')};
    }
  };
  return {plugin,counters};
}
function makeHarness({initialRaw=null,plugin}={}){
  const storage=makeStorage(initialRaw===null?[]:[[KEY,initialRaw]]),preserved=[];
  const window={Capacitor:{getPlatform:()=>'android'},MedStockSettings:plugin||null};
  const preserveDamagedData=async(raw,error,options={})=>{
    preserved.push({raw:String(raw??''),message:String(error?.message||error||''),options});
  };
  const factory=new Function('window','localStorage','KEY','DAMAGED_DATA_COPY_KEY','defaultState','preserveDamagedData','console',
    encryptionSource+'\n'+loadSource+'\n'+persistSource+
    '\nfunction cloneLocalInventory(value){return JSON.parse(JSON.stringify(value));}'+
    '\nlet secureWriteQueue=Promise.resolve();let lastPersistedState=defaultState();'+
    '\nreturn {load,persistLocalInventorySnapshot,encryptLocalInventoryText,decryptLocalInventoryText,isLocalInventoryEnvelope,getLastPersistedState:()=>lastPersistedState};'
  );
  const app=factory(window,storage,KEY,DAMAGED_COPY_KEY,defaultState,preserveDamagedData,{warn(){},error(){},log(){}});
  return {...app,storage,preserved,window};
}
function createLegacyInventory(){
  return {
    settings:{orgName:'Existing pharmacy',userName:'Existing operator',reminderTime:'14:35'},
    products:[{id:'p-legacy',name:'Sensitive Medicine Name',manufacturer:'Test manufacturer'}],
    batches:[{id:'b-legacy',productId:'p-legacy',batchNumber:'LOT-LEGACY-1',expiryDate:'2027-12-31',
      currentQty:42,unit:'strips',supplier:'Private supplier details'}],
    movements:[{id:'m-legacy',batchId:'b-legacy',type:'received',quantity:42}],
    discarded:[],alerts:[],
    equipment:[{id:'e-legacy',name:'Cold-chain refrigerator',expiryDate:'2028-01-01'}],
    certificates:[{id:'c-legacy',name:'Wholesale licence',expiryDate:'2028-02-01'}]
  };
}

async function testLegacyMigrationAndReload(){
  const legacy=createLegacyInventory(),{plugin,counters}=makeTestKeystorePlugin();
  const app=makeHarness({initialRaw:JSON.stringify(legacy),plugin});
  const loaded=await app.load();
  for(const key of ['products','batches','movements','equipment','certificates'])assert.deepEqual(loaded[key],legacy[key]);
  assert.equal(loaded.settings.reminderTime,'14:35');
  const raw=app.storage.raw(KEY),envelope=JSON.parse(raw);
  assert.equal(envelope.format,'medstock-encrypted-local-data');
  assert.equal(envelope.version,1);
  assert.equal(envelope.provider,'android-keystore');
  assert.equal(envelope.algorithm,'AES-256-GCM');
  assert.equal(Buffer.from(envelope.iv,'base64').length,12);
  assert.ok(Buffer.from(envelope.ciphertext,'base64').length>16);
  assert.ok(!raw.includes('Sensitive Medicine Name'));
  assert.ok(!raw.includes('Private supplier details'));
  assert.equal(app.storage.has(KEY+'.encrypted-migration'),false);
  assert.equal(counters.encrypt,1);
  const decoded=JSON.parse(await app.decryptLocalInventoryText(envelope));
  assert.deepEqual(decoded.products,legacy.products);
  assert.deepEqual(decoded.batches,legacy.batches);
  const reloaded=await app.load();
  assert.deepEqual(reloaded.products,legacy.products);
  assert.deepEqual(reloaded.batches,legacy.batches);
  assert.equal(counters.encrypt,1,'Already-encrypted data must not be encrypted again on each open.');
  assert.equal(counters.decrypt,2);
  assert.equal(app.preserved.length,0);
  console.log('PASS  Existing plaintext inventory migrates in place and reloads without data loss');
}
async function testTamperedCiphertextIsPreserved(){
  const {plugin}=makeTestKeystorePlugin(),app=makeHarness({initialRaw:JSON.stringify(createLegacyInventory()),plugin});
  await app.load();
  const envelope=JSON.parse(app.storage.raw(KEY)),first=envelope.ciphertext[0];
  envelope.ciphertext=(first==='A'?'B':'A')+envelope.ciphertext.slice(1);
  const damagedRaw=JSON.stringify(envelope);
  app.storage.setItem(KEY,damagedRaw);
  const loaded=await app.load();
  assert.deepEqual(loaded.products,[]);
  assert.deepEqual(loaded.batches,[]);
  assert.equal(app.storage.raw(KEY),damagedRaw,'An invalid authentication tag must never overwrite the only recoverable encrypted copy.');
  assert.equal(app.preserved.length,1);
  assert.equal(app.preserved[0].options.alreadyEncrypted,true);
  console.log('PASS  Tampered AES-GCM data fails closed and original ciphertext remains intact');
}
async function testMissingKeystorePreservesPlaintext(){
  const legacyRaw=JSON.stringify(createLegacyInventory()),app=makeHarness({initialRaw:legacyRaw,plugin:null});
  const loaded=await app.load();
  assert.deepEqual(loaded.products,[]);
  assert.equal(app.storage.raw(KEY),legacyRaw,'Missing Keystore access must not replace existing plaintext data.');
  assert.equal(app.preserved.length,1);
  assert.match(app.preserved[0].message,/Keystore encryption is unavailable/);
  console.log('PASS  Missing Keystore blocks migration without replacing existing user data');
}
async function testSerializedSavesAndFailureRollback(){
  const {plugin}=makeTestKeystorePlugin(),app=makeHarness({plugin});
  const first=createLegacyInventory();
  const second={...createLegacyInventory(),products:[{id:'p-next',name:'Next medicine'}],
    batches:[{id:'b-next',productId:'p-next',batchNumber:'LOT-NEXT',expiryDate:'2028-01-01',currentQty:8,unit:'strips'}]};
  await Promise.all([app.persistLocalInventorySnapshot(first),app.persistLocalInventorySnapshot(second)]);
  const envelope=JSON.parse(app.storage.raw(KEY));
  assert.equal(envelope.format,'medstock-encrypted-local-data');
  assert.deepEqual(JSON.parse(await app.decryptLocalInventoryText(envelope)),second);
  assert.deepEqual(app.getLastPersistedState(),second);
  const previousRaw=app.storage.raw(KEY),previousState=app.getLastPersistedState();
  plugin.failEncrypt=true;
  await assert.rejects(app.persistLocalInventorySnapshot({products:[{id:'p-fail'}],batches:[]}));
  assert.equal(app.storage.raw(KEY),previousRaw);
  assert.deepEqual(app.getLastPersistedState(),previousState);
  plugin.failEncrypt=false;
  const third={products:[{id:'p-third',name:'Third medicine'}],batches:[]};
  await app.persistLocalInventorySnapshot(third);
  assert.deepEqual(JSON.parse(await app.decryptLocalInventoryText(JSON.parse(app.storage.raw(KEY)))),third);
  console.log('PASS  Concurrent saves are serialized and failed encryption preserves the last valid snapshot');
}
function testNativeAndBrowserCryptoConfiguration(){
  assert.ok(javaPlugin.includes('KeyStore.getInstance("AndroidKeyStore")'));
  assert.ok(javaPlugin.includes('KeyGenerator.getInstance(')&&javaPlugin.includes('KeyProperties.KEY_ALGORITHM_AES'));
  assert.ok(javaPlugin.includes('setKeySize(256)'));
  assert.ok(javaPlugin.includes('setBlockModes(android.security.keystore.KeyProperties.BLOCK_MODE_GCM)'));
  assert.ok(javaPlugin.includes('setEncryptionPaddings(android.security.keystore.KeyProperties.ENCRYPTION_PADDING_NONE)'));
  assert.ok(javaPlugin.includes('setRandomizedEncryptionRequired(true)'));
  assert.ok(javaPlugin.includes('Cipher.getInstance("AES/GCM/NoPadding")'));
  assert.ok(javaPlugin.includes('GCMParameterSpec(128, iv)'));
  assert.ok(javaPlugin.includes('deleteEntry(INVENTORY_KEY_ALIAS)'));
  assert.ok(encryptionSource.includes("crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])"));
  assert.ok(encryptionSource.includes('LOCAL_INVENTORY_WEB_KEY_DB')&&encryptionSource.includes('store.put(generated,LOCAL_INVENTORY_WEB_KEY_NAME)'));
  assert.ok(encryptionSource.includes("crypto.subtle.encrypt({name:'AES-GCM',iv},key"));
  assert.ok(encryptionSource.includes("crypto.subtle.decrypt({name:'AES-GCM',iv},key"));
  assert.ok(bridge.includes("registerPlugin('MedStockSettings')")&&bridge.includes('window.MedStockSettings = MedStockSettings'));
  assert.ok(resourceInstaller.includes('MedStockSettingsPlugin.java.template')&&resourceInstaller.includes('this.registerPlugin(MedStockSettingsPlugin.class)'));
  assert.ok(!html.includes('localStorage.setItem(KEY,JSON.stringify(state))'));
  assert.ok(html.includes('localStorage.setItem(KEY,encrypted)'));
  assert.ok(html.includes('await deleteLocalInventoryEncryptionKey()'));
  console.log('PASS  Android Keystore and browser IndexedDB AES-GCM configuration');
}
async function main(){
  await testLegacyMigrationAndReload();
  await testTamperedCiphertextIsPreserved();
  await testMissingKeystorePreservesPlaintext();
  await testSerializedSavesAndFailureRollback();
  testNativeAndBrowserCryptoConfiguration();
  console.log('All local inventory encryption regression tests passed.');
}
main().catch(error=>{
  console.error('FAIL  Local inventory encryption: '+(error.stack||error.message||error));
  process.exitCode=1;
});
