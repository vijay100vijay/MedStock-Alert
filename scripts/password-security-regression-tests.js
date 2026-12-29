'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const app=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
assert.ok(!app.includes('signInWithPassword(')&&!app.includes('submitEmailAuth(')&&!app.includes('sendPasswordReset('));
assert.ok(app.includes("signInWithOAuth({provider:'google'"));
assert.ok(app.includes('async function deriveAppPinHash(pin,saltText,iterations=180000)')&&app.includes("name:'PBKDF2'")&&app.includes("hash:'SHA-256'"));
assert.ok(app.includes('iterations=180000')&&app.includes('crypto.getRandomValues(new Uint8Array(16))'));
assert.ok(app.includes('pattern="[0-9]{4,12}"')&&app.includes('pinLength:pin.length')&&app.includes('const hash=await deriveAppPinHash(pin,saltText,iterations);'));
assert.ok(app.includes('APP_LOCK_STORAGE_KEY,JSON.stringify(config)')&&!app.includes('APP_LOCK_STORAGE_KEY,pin'));
assert.ok(app.includes("const input=$('#appUnlockPin'),length=Number(appLockConfig.pinLength)||9;"),'Unlock must honor each saved PIN length, retaining nine digits only for legacy configurations without a saved length.');
assert.ok(app.includes('async function verifyAppPin(pin)')&&app.includes('function lockApplication(focus=true,force=false)'));
assert.ok(app.includes('state.settings.lockOnOpen!==false')&&app.includes('id="lockOnOpen"'),'The optional lock-on-open setting must remain available.');
assert.ok(app.includes('async function forgotAppPin()')&&app.includes('data-action="forgot-pin"'),'Forgot PIN recovery must remain available from the lock screen.');
const pinRule=/^[0-9]{4,12}$/;
assert.equal(pinRule.test('1234'),true,'Four-digit PINs must be accepted.');
assert.equal(pinRule.test('123456789012'),true,'Twelve-digit PINs must be accepted.');
assert.equal(pinRule.test('123'),false,'Three-digit PINs must be rejected.');
assert.equal(pinRule.test('1234567890123'),false,'Thirteen-digit PINs must be rejected.');
const lockStart=app.indexOf('function lockApplication(focus=true,force=false){');
const lockEnd=app.indexOf('async function unlockApp(e){',lockStart);
assert.ok(lockStart>=0&&lockEnd>lockStart,'App lock handler must exist.');
const lockSource=app.slice(lockStart,lockEnd);
const factory=new Function('$','appLockConfig','toast','setTimeout','state',
  'let appLockLocked=false,appLockNeedsReauth=false;'+lockSource+
  ';return {lockApplication,get locked(){return appLockLocked},get needsReauth(){return appLockNeedsReauth}};'
);
for(const length of [4,12]){
  const input={value:'123',minLength:0,maxLength:0,pattern:'',setAttribute(){}};
  const overlay={classList:{added:false,removed:false,add(){this.added=true},remove(){this.removed=true}}};
  const copy={textContent:''},message={textContent:''};
  const nodes={'#appUnlockPin':input,'#appLockOverlay p':copy,'#appLockOverlay':overlay,'#appLockMessage':message};
  const appLock=factory(selector=>nodes[selector]||null,{pinLength:length},()=>{},fn=>fn(),{settings:{lockOnOpen:true}});
  appLock.lockApplication(false);
  assert.equal(input.minLength,length,'Unlock minimum must match saved PIN length.');
  assert.equal(input.maxLength,length,'Unlock maximum must match saved PIN length.');
  assert.equal(input.pattern,'[0-9]{'+length+'}','Unlock pattern must match saved PIN length.');
  assert.ok(copy.textContent.includes(length+'-digit app PIN'));
  assert.equal(overlay.classList.added,true);
  assert.equal(appLock.locked,true);
}
const disabledInput={value:'',minLength:0,maxLength:0,pattern:'',setAttribute(){}};
const disabledOverlay={classList:{added:false,removed:false,add(){this.added=true},remove(){this.removed=true}}};
const disabledNodes={'#appUnlockPin':disabledInput,'#appLockOverlay':disabledOverlay,'#appLockOverlay p':{textContent:''},'#appLockMessage':{textContent:''}};
const optionalLock=factory(selector=>disabledNodes[selector]||null,{pinLength:4},()=>{},fn=>fn(),{settings:{lockOnOpen:false}});
optionalLock.lockApplication(false);
assert.equal(optionalLock.locked,false,'Turning off lock-on-open must not lock the app on resume.');
assert.equal(disabledOverlay.classList.removed,true,'The lock overlay must remain hidden when lock-on-open is disabled.');
optionalLock.lockApplication(false,true);
assert.equal(optionalLock.locked,true,'The explicit Lock now action must still work when automatic locking is disabled.');
assert.equal(disabledOverlay.classList.added,true);
assert.ok(app.includes("dataset.theme=state?.settings?.theme==='dark'?'dark':'light'"));
console.log('PASS Google-only authentication, salted PBKDF2 4–12 digit PIN, PIN recovery and optional lock behavior.');
