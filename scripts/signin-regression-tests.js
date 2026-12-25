'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
function extract(a,b){const s=html.indexOf(a),e=html.indexOf(b,s+a.length);assert.ok(s>=0&&e>s,'Missing real source '+a);return html.slice(s,e).trim();}
async function main(){
 const slash=String.fromCharCode(92);
 const browser=extract('function medstockDeviceLabel(){','\n  function accountRequiresGoogleMfa(');
 for(const n of ['Edg','Chrome','Firefox','Safari'])assert.ok(browser.includes('/'+n+slash+'/i'));
 const browserFn=new Function('navigator',[browser,'return medstockDeviceLabel;'].join('\n'));
 for(const [ua,n] of [['Edg/1','Edge'],['Chrome/1','Chrome'],['Firefox/1','Firefox'],['Safari/1','Safari']])assert.ok(browserFn({userAgent:ua})().endsWith(n));
 console.log('PASS browser detector: all four browser labels.');

 const account=extract('function accountRequiresGoogleMfa(session=authSession){','\n  async function callDeviceApproval(');
 const challengeUi=extract('function showGoogleMfaChallenge(factor){','\n  async function ensureGoogleSecondFactor()');
 const gate=extract('async function ensureGoogleSecondFactor(){','\n  async function submitGoogleMfa(e)');
 let rendered='';
 const client={auth:{mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:'aal1'},error:null}),listFactors:async()=>({data:{totp:[{id:'factor-1',status:'verified'}]},error:null})}}};
 const gateFn=new Function('getSupabaseClient','openGoogleMfaModal','esc','showGoogleMfaSignOutButton',
  ['let authSession={user:{app_metadata:{providers:["google"]}}},googleMfaGatePromise=null,googleMfaPromptActive=false,googleMfaPendingFactorId="",googleMfaPendingSecret="";',account,challengeUi,gate,'return {ensureGoogleSecondFactor,state:()=>googleMfaPendingFactorId};'].join('\n')
 )(async()=>client,x=>{rendered=x},String,()=>'<button data-action="mfa-signout">Sign out</button>');
 assert.equal(await gateFn.ensureGoogleSecondFactor(),false);
 assert.match(rendered,/Enter your authenticator code/);assert.match(rendered,/name="code"/);assert.equal(gateFn.state(),'factor-1');
 console.log('PASS Google MFA gate: actual code displays six-digit authenticator screen.');

 const submitSource=extract('async function submitGoogleMfa(e){','\n  async function signOutFromGoogleMfa()');
 assert.ok(submitSource.includes('/^'+slash+'d{6}$/'));
 let challenges=0,verified=[],aal='aal1',status={textContent:''},button={disabled:false,textContent:'Verify and continue'},next=false;
 const server={auth:{mfa:{
  challenge:async()=>{challenges++;return {data:{id:'challenge-1'},error:null}},
  verify:async x=>{verified.push(x);return x.code==='654321'?{error:null}:{error:{message:'Wrong code'}}},
  getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:aal},error:null})
 },getSession:async()=>({data:{session:{user:{id:'google',app_metadata:{providers:['google']}}}},error:null})}};
 class FD{constructor(f){this.f=f}get(k){return this.f.fields[k]}}
 const submit=new Function('
  x=>x==='#googleMfaStatus'?status:null,FD,async()=>server,()=>{},()=>{},()=>{},async()=>{next=true});
 async function enter(code){await submit({preventDefault(){},target:{dataset:{factorId:'factor-1',mode:'challenge'},fields:{code},querySelector:()=>button}});}
 for(const code of ['12345','1234567','abc123','']){status.textContent='';await enter(code);assert.equal(status.textContent,'Enter the six-digit code shown in your authenticator app.');}
 assert.equal(challenges,0);
 await enter('111111');assert.equal(status.textContent,'Wrong code');assert.equal(next,false);
 aal='aal2';await enter('654321');assert.equal(verified.at(-1).code,'654321');assert.equal(next,true);
 console.log('PASS authenticator codes: 5/7 digits, letters and blank rejected; wrong code rejected; valid code advances.');

 assert.ok(html.includes("if(a==='mfa-retry')retryGoogleMfa()")&&html.includes("if(a==='mfa-signout')signOutFromGoogleMfa()"));
 const retry=extract('async function retryGoogleMfa(){','\n  function stopAccountSessionHeartbeat()');
 const signout=extract('async function signOutFromGoogleMfa(){','\n  async function retryGoogleMfa()');
 let retried=0,signedOut=0,closed=0;
 const actions=new Function('handleCloudAuthChange','authSession','signOut','closeModal',
  ['let googleMfaPromptActive=true,googleMfaGatePromise={},googleMfaPendingFactorId="id",googleMfaPendingSecret="secret";',retry,signout,'return {retryGoogleMfa,signOutFromGoogleMfa};'].join('\n')
 )(async()=>{retried++},{user:{}},async()=>{signedOut++},()=>{closed++});
 await actions.retryGoogleMfa();await actions.signOutFromGoogleMfa();
 assert.equal(retried,1);assert.equal(signedOut,1);assert.equal(closed,1);
 console.log('PASS authenticator actions: retry and sign-out handlers invoke their actions.');

 // Existing suite verifies email registration/sign-in, device approval, PIN gating and mandatory auth rules.
 assert.ok(html.includes('signUp({email,password')&&html.includes('signInWithPassword({email,password})'));
 assert.ok(html.includes("if(!appLockConfig){showFirstAppPinSetup();return}")&&html.includes("if(deviceApprovalStatus!=='approved')"));
 assert.ok(html.includes('if(appLockConfig)lockApplication()')&&html.includes('async function unlockApp(e)'));
 console.log('PASS existing auth/PIN flow guards remain present; physical phone and production server remain separate tests.');
}
main().catch(e=>{console.error(e);process.exitCode=1});
,'FormData','getSupabaseClient','closeModal','updateAuthButtons','toast','handleCloudAuthChange',[ "let authSession=null,googleMfaPromptActive=true,googleMfaPendingFactorId='factor-1',googleMfaPendingSecret='';",submitSource,'return submitGoogleMfa;'].join('\n'))(
  x=>x==='#googleMfaStatus'?status:null,FD,async()=>server,()=>{},()=>{},()=>{},async()=>{next=true});
 async function enter(code){await submit({preventDefault(){},target:{dataset:{factorId:'factor-1',mode:'challenge'},fields:{code},querySelector:()=>button}});}
 for(const code of ['12345','1234567','abc123','']){status.textContent='';await enter(code);assert.equal(status.textContent,'Enter the six-digit code shown in your authenticator app.');}
 assert.equal(challenges,0);
 await enter('111111');assert.equal(status.textContent,'Wrong code');assert.equal(next,false);
 aal='aal2';await enter('654321');assert.equal(verified.at(-1).code,'654321');assert.equal(next,true);
 console.log('PASS authenticator codes: 5/7 digits, letters and blank rejected; wrong code rejected; valid code advances.');

 assert.ok(html.includes("if(a==='mfa-retry')retryGoogleMfa()")&&html.includes("if(a==='mfa-signout')signOutFromGoogleMfa()"));
 const retry=extract('async function retryGoogleMfa(){','\n  function stopAccountSessionHeartbeat()');
 const signout=extract('async function signOutFromGoogleMfa(){','\n  async function retryGoogleMfa()');
 let retried=0,signedOut=0,closed=0;
 const actions=new Function('handleCloudAuthChange','authSession','signOut','closeModal',
  ['let googleMfaPromptActive=true,googleMfaGatePromise={},googleMfaPendingFactorId="id",googleMfaPendingSecret="secret";',retry,signout,'return {retryGoogleMfa,signOutFromGoogleMfa};'].join('\n')
 )(async()=>{retried++},{user:{}},async()=>{signedOut++},()=>{closed++});
 await actions.retryGoogleMfa();await actions.signOutFromGoogleMfa();
 assert.equal(retried,1);assert.equal(signedOut,1);assert.equal(closed,1);
 console.log('PASS authenticator actions: retry and sign-out handlers invoke their actions.');

 // Existing suite verifies email registration/sign-in, device approval, PIN gating and mandatory auth rules.
 assert.ok(html.includes('signUp({email,password')&&html.includes('signInWithPassword({email,password})'));
 assert.ok(html.includes("if(!appLockConfig){showFirstAppPinSetup();return}")&&html.includes("if(deviceApprovalStatus!=='approved')"));
 assert.ok(html.includes('if(appLockConfig)lockApplication()')&&html.includes('async function unlockApp(e)'));
 console.log('PASS existing auth/PIN flow guards remain present; physical phone and production server remain separate tests.');
}
main().catch(e=>{console.error(e);process.exitCode=1});
