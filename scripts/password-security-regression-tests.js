'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const app=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
assert.ok(!app.includes('signInWithPassword(')&&!app.includes('submitEmailAuth(')&&!app.includes('sendPasswordReset('));
assert.ok(app.includes("signInWithOAuth({provider:'google'"));
assert.ok(app.includes('async function deriveAppPinHash(pin,saltText,iterations=180000)')&&app.includes("name:'PBKDF2'")&&app.includes("hash:'SHA-256'"));
assert.ok(app.includes('iterations=180000')&&app.includes('crypto.getRandomValues(new Uint8Array(16))'));
assert.ok(app.includes('pattern="[0-9]{4,9}"')&&app.includes('pinLength:pin.length')&&app.includes('const hash=await deriveAppPinHash(pin,saltText,iterations);'));
assert.ok(app.includes('APP_LOCK_STORAGE_KEY,JSON.stringify(config)')&&!app.includes('APP_LOCK_STORAGE_KEY,pin'));
assert.ok(app.includes("const input=$('#appUnlockPin'),length=Number(appLockConfig.pinLength)||9;"),'Unlock must honor the saved PIN length, with nine digits only as the legacy fallback.');
assert.ok(app.includes('async function verifyAppPin(pin)')&&app.includes('function lockApplication(focus=true,force=false)'));
const pinRule=/^\d{4,9}$/;
assert.equal(pinRule.test('1234'),true,'Four-digit PINs must be accepted.');
assert.equal(pinRule.test('123456789'),true,'Nine-digit PINs must be accepted.');
assert.equal(pinRule.test('123'),false,'Three-digit PINs must be rejected.');
assert.equal(pinRule.test('1234567890'),false,'Ten-digit PINs must be rejected.');
const lockStart=app.indexOf('function lockApplication(focus=true,force=false){'),lockEnd=app.indexOf('async function unlockApp(e){',lockStart);
assert.ok(lockStart>=0&&lockEnd>lockStart,'App lock handler must exist.');
const lockSource=app.slice(lockStart,lockEnd);
for(const length of [4,9]){
  const input={value:'123',minLength:0,maxLength:0,pattern:'',attributes:{},setAttribute(name,value){this.attributes[name]=value}};
  const copy={textContent:''},overlay={classList:{added:false,add(){this.added=true}}},message={textContent:''};
  const nodes={'#appUnlockPin':input,'#appLockOverlay p':copy,'#appLockOverlay':overlay,'#appLockMessage':message};
  const factory=new Function('
  appLock.lockApplication(false);
  assert.equal(input.minLength,length,'Unlock minimum must match saved PIN length.');
  assert.equal(input.maxLength,length,'Unlock maximum must match saved PIN length.');
  assert.equal(input.pattern,'[0-9]{'+length+'}','Unlock pattern must match saved PIN length.');
  assert.ok(copy.textContent.includes(length+'-digit app PIN'));
  assert.equal(overlay.classList.added,true);
  assert.equal(appLock.locked,true);
}
const disabledNodes={
  '#appUnlockPin':{value:'',minLength:0,maxLength:0,pattern:'',setAttribute(){}},
  '#appLockOverlay':{classList:{removed:false,add(){},remove(){this.removed=true}}},
  '#appLockOverlay p':{textContent:''},
  '#appLockMessage':{textContent:''}
};
const optionalLock=factory(selector=>disabledNodes[selector]||null,{pinLength:4},()=>{},fn=>fn(),{settings:{lockOnOpen:false}});
optionalLock.lockApplication(false);
assert.equal(optionalLock.locked,false,'Turning off lock-on-open must not unexpectedly lock the app on resume.');
assert.equal(disabledNodes['#appLockOverlay'].classList.removed,true,'The lock overlay must remain hidden when lock-on-open is disabled.');
optionalLock.lockApplication(false,true);
assert.equal(optionalLock.locked,true,'The explicit Lock now action must still work when automatic locking is disabled.');
assert.ok(app.includes("dataset.theme=state?.settings?.theme==='dark'?'dark':'light'"));
console.log('PASS Google-only authentication, salted PBKDF2 4–9 digit device PIN, unlock guard and theme retention.');
,'appLockConfig','toast','setTimeout','state','let appLockLocked=false,appLockNeedsReauth=false;'+lockSource+';return {lockApplication,get locked(){return appLockLocked},get needsReauth(){return appLockNeedsReauth}};');
  const appLock=factory(selector=>nodes[selector]||null,{pinLength:length},()=>{},fn=>fn(),{settings:{lockOnOpen:true}});
  appLock.lockApplication(false);
  assert.equal(input.minLength,length,'Unlock minimum must match saved PIN length.');
  assert.equal(input.maxLength,length,'Unlock maximum must match saved PIN length.');
  assert.equal(input.pattern,'[0-9]{'+length+'}','Unlock pattern must match saved PIN length.');
  assert.ok(copy.textContent.includes(length+'-digit app PIN'));
  assert.equal(overlay.classList.added,true);
  assert.equal(appLock.locked,true);
}
assert.ok(app.includes("dataset.theme=state?.settings?.theme==='dark'?'dark':'light'"));
console.log('PASS Google-only authentication, salted PBKDF2 4–9 digit device PIN, unlock guard and theme retention.');
