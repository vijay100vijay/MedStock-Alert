'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
function extract(start,end){const a=html.indexOf(start),b=html.indexOf(end,a+start.length);assert.ok(a>=0&&b>a,'Missing source '+start);return html.slice(a,b).trim();}
function actualFunction(source,sandbox){return vm.runInNewContext('('+source+')',sandbox);}
async function main(){
 const slash=String.fromCharCode(92);
 const browserSource=extract('function medstockDeviceLabel(){','\n  function accountRequiresGoogleMfa(');
 for(const name of ['Edg','Chrome','Firefox','Safari'])assert.ok(browserSource.includes('/'+name+slash+'/i'));
 const browser=actualFunction(browserSource,{navigator:{userAgent:'Edg/1'}});
 for(const [ua,name] of [['Edg/1','Edge'],['Chrome/1','Chrome'],['Firefox/1','Firefox'],['Safari/1','Safari']])assert.ok(actualFunction(browserSource,{navigator:{userAgent:ua}})().endsWith(name));
 console.log('PASS browser labels: Edge, Chrome, Firefox and Safari.');

 let aal='aal1',challengeCalls=0,verifyCalls=[],status={textContent:''},button={disabled:false,textContent:'Verify and continue'},next=false,closed=0;
 const server={auth:{
  mfa:{
   getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:aal},error:null}),
   listFactors:async()=>({data:{totp:[{id:'factor-1',status:'verified'}]},error:null}),
   challenge:async()=>{challengeCalls++;return {data:{id:'challenge-1'},error:null}},
   verify:async args=>{verifyCalls.push(args);return args.code==='654321'?{error:null}:{error:{message:'Wrong authenticator code'}}}
  },
  getSession:async()=>({data:{session:{user:{id:'google-user',app_metadata:{providers:['google']}}}},error:null})
 }};
 class FakeFormData{constructor(form){this.form=form}get(k){return this.form.fields[k]}}
 const sandbox={
  authSession:{user:{id:'google-user',app_metadata:{providers:['google']}}},googleMfaGatePromise:null,googleMfaPromptActive:false,
  googleMfaPendingFactorId:'',googleMfaPendingSecret:'',getSupabaseClient:async()=>server,
  openGoogleMfaModal:value=>{sandbox.modal=value},esc:value=>String(value),
  showGoogleMfaSignOutButton:()=>'<button data-action="mfa-signout">Sign out</button>',
  $:selector=>selector==='#googleMfaStatus'?status:null,FormData:FakeFormData,
  closeModal:()=>closed++,updateAuthButtons:()=>{},toast:()=>{},handleCloudAuthChange:async()=>{next=true},
  console,URL,URLSearchParams
 };
 const challengeUi=extract('function showGoogleMfaChallenge(factor){','\n  async function ensureGoogleSecondFactor()');
 const gateSource=extract('async function ensureGoogleSecondFactor(){','\n  async function submitGoogleMfa(e)');
 sandbox.accountRequiresGoogleMfa=()=>true;
 sandbox.showGoogleMfaChallenge=actualFunction(challengeUi,sandbox);
 const gate=actualFunction(gateSource,sandbox);
 assert.equal(await gate(),false);
 assert.match(sandbox.modal,/Enter your authenticator code/);
 assert.match(sandbox.modal,/name="code"/);
 assert.equal(sandbox.googleMfaPendingFactorId,'factor-1');
 console.log('PASS Google MFA gate: actual code displays six-digit challenge.');

 const submitSource=extract('async function submitGoogleMfa(e){','\n  async function signOutFromGoogleMfa()');
 assert.ok(submitSource.includes('/^'+slash+'d{6}$/'));
 const submit=actualFunction(submitSource,sandbox);
 async function enter(code){await submit({preventDefault(){},target:{dataset:{factorId:'factor-1',mode:'challenge'},fields:{code},querySelector:()=>button}});}
 for(const code of ['12345','1234567','letters','']){status.textContent='';await enter(code);assert.equal(status.textContent,'Enter the six-digit code shown in your authenticator app.');}
 assert.equal(challengeCalls,0,'Malformed codes must not call the fake server.');
 await enter('111111');assert.equal(status.textContent,'Wrong authenticator code');assert.equal(next,false);
 aal='aal2';await enter('654321');assert.equal(verifyCalls.at(-1).code,'654321');assert.equal(next,true);assert.equal(closed,1);
 console.log('PASS authenticator validation: 5/7 digits, letters and blank rejected; wrong code rejected; valid code proceeds.');

 const errorSource=extract('function showGoogleMfaError(message){','\n  function showGoogleMfaEnrollment(');
 sandbox.openGoogleMfaModal=value=>{sandbox.modal=value};
 const showError=actualFunction(errorSource,sandbox);
 showError('Try again test');
 assert.match(sandbox.modal,/data-action="mfa-retry"/);
 assert.match(sandbox.modal,/data-action="mfa-signout"/);
 const retry=actualFunction(extract('async function retryGoogleMfa(){','\n  function stopAccountSessionHeartbeat()'),sandbox);
 const signOut=actualFunction(extract('async function signOutFromGoogleMfa(){','\n  async function retryGoogleMfa()'),sandbox);
 let retryCount=0,signOutCount=0;sandbox.handleCloudAuthChange=async()=>{retryCount++};sandbox.signOut=async()=>{signOutCount++};
 await retry();await signOut();
 assert.equal(retryCount,1);assert.equal(signOutCount,1);
 assert.ok(html.includes("if(a==='mfa-retry')retryGoogleMfa()")&&html.includes("if(a==='mfa-signout')signOutFromGoogleMfa()"));
 console.log('PASS authenticator actions: actual Try again and Sign out handlers.');

 
 const read=extract('function readAppLockConfig(){','\n  function bytesToBase64(');
 const bytes=extract('function bytesToBase64(bytes){','\n  async function deriveAppPinHash(');
 const derive=extract('async function deriveAppPinHash(pin,saltText,iterations=180000){','\n  async function verifyAppPin(');
 const verify=extract('async function verifyAppPin(pin){','\n  function lockApplication(');
 const lock=extract('function lockApplication(focus=true){','\n  async function unlockApp(');
 const unlock=extract('async function unlockApp(e){','\n  async function saveAppLock(');
 const store=extract('async function storeAppPin(pin){','\n  async function submitFirstAppPin(');
 const crypto=require('node:crypto').webcrypto,values=new Map();
 const localStorage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)};
 const input={value:'123456789',select(){}},message={textContent:''},overlay={classList:{add(){this.visible=true},remove(){this.visible=false}}};
 const elements={'#appUnlockPin':input,'#appLockMessage':message,'#appLockOverlay':overlay};
 const pinSandbox={crypto,window:{crypto},TextEncoder,btoa,atob,localStorage,APP_LOCK_STORAGE_KEY:'medstock-alert-device-lock-v1',
  appLockConfig:null,appLockLocked:false,appLockNeedsReauth:false,appLockFailures:0,appLockBlockedUntil:0,
  legacyPinVerifiedThisLaunch:false,authSession:null,deviceApprovalStatus:'unknown',pendingRestoredBarcode:'',page:'dashboard',
  $:selector=>elements[selector]||null,toast:()=>{},showNotificationOnboarding:async()=>{},console,setTimeout:()=>0,
  addStockModal:()=>{},setScannedBarcode:()=>{}};
 pinSandbox.readAppLockConfig=actualFunction(read,pinSandbox);
 pinSandbox.bytesToBase64=actualFunction(bytes,pinSandbox);
 pinSandbox.base64ToBytes=actualFunction(extract('function base64ToBytes(value){','\n  async function deriveAppPinHash('),pinSandbox);
 pinSandbox.deriveAppPinHash=actualFunction(derive,pinSandbox);
 pinSandbox.verifyAppPin=actualFunction(verify,pinSandbox);
 pinSandbox.lockApplication=actualFunction(lock,pinSandbox);
 pinSandbox.unlockApp=actualFunction(unlock,pinSandbox);
 pinSandbox.storeAppPin=actualFunction(store,pinSandbox);
 await pinSandbox.storeAppPin('123456789');
 const saved=JSON.parse(localStorage.getItem('medstock-alert-device-lock-v1'));
 assert.equal(saved.length,9);assert.ok(saved.salt&&saved.hash&&!JSON.stringify(saved).includes('123456789'));
 pinSandbox.appLockConfig=pinSandbox.readAppLockConfig();
 pinSandbox.lockApplication();assert.equal(overlay.visible,true);
 input.value='123456789';await pinSandbox.unlockApp({preventDefault(){}});
 assert.equal(pinSandbox.appLockLocked,false);assert.equal(overlay.visible,false);
 console.log('PASS F: real PBKDF2 PIN persists in localStorage and unlocks after simulated app restart.');

 // Existing auth-session suite separately checks email signup/sign-in, device approval, mandatory PIN gating and saved PIN initialization.
 assert.ok(html.includes('signUp({email,password')&&html.includes('signInWithPassword({email,password})'));
 assert.ok(html.includes("if(!appLockConfig){showFirstAppPinSetup();return}")&&html.includes("if(deviceApprovalStatus!=='approved')"));
 assert.ok(html.includes('if(appLockConfig)lockApplication()')&&html.includes('async function unlockApp(e)'));
 console.log('PASS email/device/PIN guard source checks. Production server and physical phone checks remain separate.');
}
main().catch(error=>{console.error(error);process.exitCode=1});
