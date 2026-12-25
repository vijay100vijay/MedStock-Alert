'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
function extract(start,end){
  const a=html.indexOf(start),b=html.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a,'Missing source '+start);
  return html.slice(a,b).trim();
}
function actualFunction(source,sandbox){return vm.runInNewContext('('+source+')',sandbox);}
async function main(){
  const identity=actualFunction(extract('function isGoogleAuthSession(session){','\n  function updateAuthButtons()'),{});
  assert.equal(identity({user:{app_metadata:{provider:'email',providers:['google','email']}}}),true);
  assert.equal(identity({user:{app_metadata:{provider:'google',providers:['google']}}}),true);
  assert.equal(identity({user:{app_metadata:{provider:'password',providers:['password']}}}),false);
  const requiresMfa=actualFunction(extract('function accountRequiresGoogleMfa(session=authSession){','\n  async function callDeviceApproval('),{});
  assert.equal(requiresMfa({user:{app_metadata:{providers:['google','email']}}}),true);
  assert.equal(requiresMfa({user:{app_metadata:{providers:['email']}}}),false);
  console.log('PASS linked Google/email identity and authenticator policy.');

  const labelSource=extract('function medstockDeviceLabel(){','\n  function accountRequiresGoogleMfa(');
  for(const [ua,name] of [['Edg/1','Edge'],['Chrome/1','Chrome'],['Firefox/1','Firefox'],['Safari/1','Safari']]){
    assert.equal(actualFunction(labelSource,{navigator:{userAgent:ua}})().endsWith(name),true);
  }
  console.log('PASS device labels for supported browsers.');

  let aal='aal1',enrollCount=0,challengeCount=0,verifiedCodes=[],modal='',status={textContent:''},closed=0,continued=0;
  const fakeClient={auth:{
    mfa:{
      getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:aal},error:null}),
      listFactors:async()=>({data:{totp:[{id:'verified-factor',status:'verified'}]},error:null}),
      enroll:async()=>{enrollCount++;return {data:{id:'new-factor',totp:{qr_code:'data:image/svg+xml;base64,QR',secret:'TESTSECRET'}},error:null}},
      unenroll:async()=>({error:null}),
      challenge:async({factorId})=>{challengeCount++;return {data:{id:'challenge-'+factorId},error:null}},
      verify:async(args)=>{
        verifiedCodes.push(args.code);
        if(args.code==='654321'){aal='aal2';return {error:null}}
        return {error:{message:'Wrong authenticator code'}};
      }
    },
    getSession:async()=>({data:{session:{user:{id:'test-user',app_metadata:{provider:'google',providers:['google']}}}},error:null})
  }};
  class FakeFormData{
    constructor(form){this.form=form}
    get(key){return this.form.fields[key]}
  }
  const sandbox={
    authSession:{user:{id:'test-user',app_metadata:{provider:'google',providers:['google']}}},
    googleMfaGatePromise:null,googleMfaPromptActive:false,googleMfaPendingFactorId:'',googleMfaPendingSecret:'',
    getSupabaseClient:async()=>fakeClient,
    openGoogleMfaModal:html=>{modal=html},esc:value=>String(value),
    showGoogleMfaSignOutButton:()=>'<button data-action="mfa-signout">Sign out</button>',
    $:selector=>selector==='#googleMfaStatus'?status:null,
    FormData:FakeFormData,closeModal:()=>closed++,updateAuthButtons:()=>{},
    toast:()=>{},handleCloudAuthChange:async()=>{continued++},console,URL,URLSearchParams
  };
  sandbox.accountRequiresGoogleMfa=requiresMfa;
  const challengeUi=extract('function showGoogleMfaChallenge(factor){','\n  async function ensureGoogleSecondFactor()');
  const enrollUi=extract('function showGoogleMfaEnrollment(data){','\n  function showGoogleMfaChallenge(');
  const gateSource=extract('async function ensureGoogleSecondFactor(){','\n  async function submitGoogleMfa(e)');
  sandbox.showGoogleMfaChallenge=actualFunction(challengeUi,sandbox);
  sandbox.showGoogleMfaEnrollment=actualFunction(enrollUi,sandbox);
  const gate=actualFunction(gateSource,sandbox);
  assert.equal(await gate(),false);
  assert.match(modal,/Enter your authenticator code/);
  assert.match(modal,/name="code"/);
  assert.equal(sandbox.googleMfaPendingFactorId,'verified-factor');
  console.log('PASS existing authenticator factor displays six-digit challenge.');

  sandbox.googleMfaPromptActive=false;
  sandbox.googleMfaGatePromise=null;
  fakeClient.auth.mfa.listFactors=async()=>({data:{totp:[]},error:null});
  assert.equal(await gate(),false);
  assert.match(modal,/Set up your authenticator/);
  assert.match(modal,/data:image\/svg\+xml/);
  assert.match(modal,/TESTSECRET/);
  assert.equal(enrollCount,1);
  assert.equal(sandbox.googleMfaPendingFactorId,'new-factor');
  console.log('PASS first-time TOTP enrollment displays QR code and manual key.');

  const submitSource=extract('async function submitGoogleMfa(e){','\n  async function signOutFromGoogleMfa()');
  const submit=actualFunction(submitSource,sandbox);
  const button={disabled:false,textContent:'Enable two-factor authentication'};
  async function enter(code,mode){
    const form={dataset:{factorId:mode==='enroll'?'new-factor':'verified-factor',mode},fields:{code},querySelector:()=>button};
    await submit({preventDefault(){},target:form});
  }
  for(const code of ['12345','1234567','letters','']){
    status.textContent='';
    await enter(code,'challenge');
    assert.equal(status.textContent,'Enter the six-digit code shown in your authenticator app.');
  }
  assert.equal(challengeCount,0);
  await enter('111111','enroll');
  assert.equal(status.textContent,'Wrong authenticator code');
  assert.equal(continued,0);
  await enter('654321','enroll');
  assert.deepEqual(verifiedCodes,['111111','654321']);
  assert.equal(continued,1);
  assert.equal(closed,1);
  console.log('PASS TOTP verification rejects malformed/wrong codes and advances only after AAL2.');

  const errorUi=actualFunction(extract('function showGoogleMfaError(message){','\n  function showGoogleMfaEnrollment('),sandbox);
  errorUi('Authenticator service unavailable');
  assert.match(modal,/data-action="mfa-retry"/);
  assert.match(modal,/data-action="mfa-signout"/);
  const retry=actualFunction(extract('async function retryGoogleMfa(){','\n  function stopAccountSessionHeartbeat()'),sandbox);
  const mfaSignOut=actualFunction(extract('async function signOutFromGoogleMfa(){','\n  async function signOutFromPinSetup()'),sandbox);
  let retryCalls=0,signOutCalls=0;
  sandbox.handleCloudAuthChange=async()=>{retryCalls++};
  sandbox.signOut=async skipSync=>{signOutCalls++;assert.equal(skipSync,true)};
  await retry();
  await mfaSignOut();
  assert.equal(retryCalls,1);
  assert.equal(signOutCalls,1);
  assert.ok(html.includes("if(a==='mfa-retry')retryGoogleMfa()"));
  assert.ok(html.includes("if(a==='mfa-signout')signOutFromGoogleMfa()"));
  assert.ok(html.includes("if(e.target.id==='googleMfaForm')submitGoogleMfa(e)"));
  console.log('PASS authenticator retry, sign-out and form event wiring.');

  const emailStatus={textContent:''};
  const emailToasts=[];
  const emailButton={disabled:false,textContent:'Sign in with email'};
  let loginError={message:'Invalid login credentials'};
  const client={auth:{
    signInWithPassword:async()=>loginError?{data:null,error:loginError}:{data:{session:{user:{id:'email-user'}}},error:null},
    signUp:async()=>({data:{session:null},error:null})
  }};
  const emailSandbox={
    FormData:FakeFormData,
    $:selector=>selector==='#authFormStatus'?emailStatus:null,
    authMode:'signin',requireAuthNetwork:()=>true,getSupabaseClient:async()=>client,
    authNetworkError:error=>/network/i.test(String(error.message||'')),
    handleCloudAuthChange:async()=>true,closeModal:()=>{},updateAuthButtons:()=>{},
    toast:message=>emailToasts.push(message),
    location:{origin:'https://medstock.invalid'},console
  };
  const emailSubmit=actualFunction(extract('async function submitEmailAuth(e){','\n  async function sendPasswordReset()'),emailSandbox);
  const emailForm={dataset:{},fields:{email:'test@example.com',password:'password123'},querySelector:()=>emailButton};
  await emailSubmit({preventDefault(){},target:emailForm});
  assert.match(emailStatus.textContent,/Invalid login credentials/);
  assert.equal(emailButton.disabled,false);
  loginError=null;
  emailStatus.textContent='';
  await emailSubmit({preventDefault(){},target:emailForm});
  assert.equal(emailButton.disabled,false);
  assert.equal(emailForm.dataset.submitting,'false');
  assert.ok(emailToasts.some(message=>/Signed in/.test(message)));
  console.log('PASS email sign-in reports invalid credentials and always resets the busy state.');

  const offlineStatus={textContent:''};
  const offlineButton={disabled:false,textContent:'Sign in with email'};
  const offlineSandbox={
    FormData:FakeFormData,
    $:selector=>selector==='#authFormStatus'?offlineStatus:null,
    authMode:'signin',requireAuthNetwork:()=>true,
    getSupabaseClient:async()=>({auth:{signInWithPassword:async()=>{throw new TypeError('Failed to fetch')}}}),
    authNetworkError:error=>error instanceof TypeError,
    handleCloudAuthChange:async()=>true,closeModal:()=>{},updateAuthButtons:()=>{},toast:()=>{},console,
    location:{origin:'https://medstock.invalid'}
  };
  const offlineSubmit=actualFunction(extract('async function submitEmailAuth(e){','\n  async function sendPasswordReset()'),offlineSandbox);
  await offlineSubmit({preventDefault(){},target:{dataset:{},fields:{email:'test@example.com',password:'password123'},querySelector:()=>offlineButton}});
  assert.match(offlineStatus.textContent,/No internet connection/);
  assert.equal(offlineButton.disabled,false);
  console.log('PASS offline email sign-in displays recoverable error and does not leave the form disabled.');

  const oauthSandbox={nativeGoogleOAuthPending:false,nativeGoogleOAuthListener:null,toast:message=>emailToasts.push(message)};
  const finish=actualFunction(extract('function finishNativeGoogleOAuth(){','\n  async function openNativeGoogleOAuth('),oauthSandbox);
  oauthSandbox.finishNativeGoogleOAuth=finish;
  const oauthOpen=actualFunction(extract('async function openNativeGoogleOAuth(browser,url){','\n  async function handleNativeAuthCallback(url)'),oauthSandbox);
  let finished=0,opened=0;
  const browser={addListener:async(_event,listener)=>{oauthSandbox.nativeGoogleOAuthListener={remove:async()=>{finished++}};oauthListener=listener;return oauthSandbox.nativeGoogleOAuthListener},open:async()=>{opened++}};
  let oauthListener=null;
  await oauthOpen(browser,'https://accounts.google.com/test');
  assert.equal(opened,1);
  assert.equal(oauthSandbox.nativeGoogleOAuthPending,true);
  await oauthListener();
  assert.equal(oauthSandbox.nativeGoogleOAuthPending,false);
  assert.equal(finished,1);
  assert.ok(emailToasts.some(message=>/Google sign-in was cancelled/.test(message)));
  console.log('PASS Android Google OAuth cancellation resets state and allows retry.');

  assert.ok(html.includes("Promise.resolve(handleCloudAuthChange(session)).catch"),'Auth-state listener must catch async workspace errors.');
  assert.ok(html.includes("callback.protocol!=='com.medstock.alert.audit:'"),'Android callback must keep audit package URI.');
  assert.ok(html.includes("await callDeviceApproval('release')")&&html.includes('startAccountSessionHeartbeat()'));
  assert.ok(html.includes('await ensureDeviceApproved()')&&html.includes('await bootstrapCloudWorkspace(false)'));
  console.log('PASS session crash guards: auth callback handling, device approval gate, heartbeat and logout release.');
}
main().catch(error=>{console.error(error);process.exitCode=1});
