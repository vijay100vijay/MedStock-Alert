'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const sessionMigration=fs.readFileSync(path.join(root,'supabase/migrations/20261224121000_single_active_account_session_and_linked_password.sql'),'utf8');
const activationMigration=fs.readFileSync(path.join(root,'supabase/migrations/20261224121500_backwards_compatible_device_activation.sql'),'utf8');
const takeoverMigration=fs.readFileSync(path.join(root,'supabase/migrations/20261224122500_approved_device_takeover.sql'),'utf8');
const legacyCleanupMigration=fs.readFileSync(path.join(root,'supabase/migrations/20261224122000_revoke_legacy_trusted_sessions.sql'),'utf8');
const releaseMigration=fs.readFileSync(path.join(root,'supabase/migrations/20261224165000_invalidate_pending_device_approval_on_release.sql'),'utf8');
const totpMigration=fs.readFileSync(path.join(root,'supabase/migrations/20261224180000_require_totp_for_google_linked_accounts.sql'),'utf8');
const profileMigration=fs.readFileSync(path.join(root,'supabase/migrations/20261224103000_verified_email_auth_and_organisation_profiles.sql'),'utf8');
const healthcareOrgMigration=fs.readFileSync(path.join(root,'supabase/migrations/20261224185500_expand_healthcare_organisation_types.sql'),'utf8');
const privacy=fs.readFileSync(path.join(root,'privacy.html'),'utf8');
const tourScript=fs.readFileSync(path.join(root,'scripts/build-tour-video.py'),'utf8');
const edge=fs.readFileSync(path.join(root,'supabase/functions/device-approval/index.ts'),'utf8');

// Google is the primary option. The same account can use its linked email/password credential as fallback.
assert.ok(html.includes("signInWithOAuth({provider:'google'"),'Google sign-in must be available.');
assert.ok(html.includes("signInWithPassword({email,password})"),'Email/password fallback sign-in must be available.');
assert.ok(html.includes("signUp({email,password"),'Email/password account creation must be available.');
assert.ok(html.includes('Google sign-in is unavailable')||html.includes('If Google sign-in is unavailable'),'The login screen must explain email/password fallback.');
assert.ok(html.includes("auth.updateUser({password})")&&html.includes('id="googlePasswordForm"'),'Google-first users must be able to set a password for the same account in Settings.');
assert.ok(html.includes("if(!authSession?.user||!isGoogleAuthSession(authSession))")&&html.includes('Sign in to your verified MedStock account first, then set or change its password here.'),'Either verified sign-in method must be able to change the same account password.');
assert.ok(html.includes("resetPasswordForEmail(email,{redirectTo:authEmailRedirectUrl()})")&&html.includes('id="passwordRecoveryForm"'),'Forgot password must retain a secure password-reset flow.');
assert.ok(html.includes("detectSessionInUrl:true,flowType:'pkce'")&&html.includes("?'com.medstock.alert://login-callback':location.origin"),'Android account callbacks must use PKCE and the registered deep link.');

// Google-linked accounts require TOTP whether they sign in through Google or through their linked email/password credential.
assert.ok(html.includes("function accountRequiresGoogleMfa(session=authSession)")&&html.includes("providers.includes('google')"),'The MFA rule must follow the linked Google identity, not only the current login button.');
assert.ok(html.includes('client.auth.mfa.enroll')&&html.includes('client.auth.mfa.listFactors')&&html.includes('client.auth.mfa.challenge')&&html.includes('client.auth.mfa.verify'),'The app must implement TOTP enrollment, sign-in challenge and verification.');
assert.ok(html.includes('data-mode="enroll"')&&html.includes('data-mode="challenge"')&&html.includes('pattern="[0-9]{6}"'),'Authenticator setup and sign-in must accept a six-digit TOTP code.');
assert.ok(html.includes('openGoogleMfaModal')&&html.includes("backdrop.style.zIndex='1100'"),'The authenticator challenge must remain accessible above an existing app PIN lock.');
assert.ok(html.includes('googleMfaPromptActive')&&html.includes('passwordRecoveryPending'), 'Mandatory security screens must not be dismissible before completion.');
assert.ok(edge.includes('status: "mfa_required"')&&edge.includes('claims.aal')&&edge.includes('providers.includes("google")'),'The server must refuse Google-linked sessions until the JWT reaches aal2.');
assert.ok(totpMigration.includes("u.raw_app_meta_data->'providers' @> '[\"google\"]'::jsonb")&&totpMigration.includes("auth.jwt()->>'aal'")&&totpMigration.includes("'aal2'"),'The database must enforce aal2 for every Google-linked account, including linked email/password login.');
assert.ok(totpMigration.includes("update public.device_approval_requests")&&totpMigration.includes("status = 'expired'"),'Pending email-based approval links must be expired when migrating to authenticator MFA.');
assert.ok(!edge.includes('RESEND_API_KEY')&&!edge.includes('DEVICE_APPROVAL_FROM')&&!edge.includes('api.resend.com')&&!edge.includes('email_decision'),'The device security function must not send approval emails or use Resend.');
assert.ok(!html.includes('requestDeviceApproval')&&!html.includes('pollDeviceApproval')&&!html.includes('device-resend-approval')&&!html.includes('device-check-approval'),'The UI must not ask users to approve devices through email.');

// First login creates a local nine-digit PIN; subsequent launches use the saved PIN instead of repeating account login.
assert.ok(html.includes('function showFirstAppPinSetup(upgradeLegacy=false)')&&html.includes('id="firstAppPinForm"')&&html.includes('async function submitFirstAppPin(e)'),'First-time account setup must require the device PIN.');
assert.ok(html.includes("if(!appLockConfig){showFirstAppPinSetup();return}")&&html.includes('await storeAppPin(pin)'),'The first successful verified account session must create the persistent device PIN before inventory opens.');
assert.ok(html.includes("function readAppLockConfig()")&&html.includes("localStorage.getItem(APP_LOCK_STORAGE_KEY)")&&html.includes("if(appLockConfig)lockApplication()"),'The saved PIN must be reused to unlock the existing device session on later app openings.');
assert.ok(html.includes('pattern="[0-9]{9}"')&&html.includes("if(!/^\\d{9}$/.test(pin))"),'New device PINs must be exactly nine digits.');
assert.ok(html.includes("legacyPinVerifiedThisLaunch=true")&&html.includes("if(Number(appLockConfig.length||6)<9&&legacyPinVerifiedThisLaunch){showFirstAppPinSetup(true);return}")&&html.includes('data-action="pin-signout"'),'Existing six-digit PIN owners must verify the old PIN once before upgrading, while sign-out from PIN setup must remain possible.');
assert.ok(html.includes("async function deriveAppPinHash(pin,saltText,iterations=180000)")&&html.includes("name:'PBKDF2',salt:base64ToBytes(saltText),iterations,hash:'SHA-256'"),'The PIN must be stored as a salted PBKDF2 hash rather than plain text.');
assert.ok(html.includes('crypto.getRandomValues(new Uint8Array(16))')&&html.includes('for(let i=0;i<expected.length;i++)diff|=expected[i]^actual[i]'),'PIN hashing must use a random salt and constant-time hash comparison.');
assert.ok(html.includes('appLockFailures>=5')&&html.includes('appLockBlockedUntil=Date.now()+30000'),'PIN verification must slow repeated incorrect guesses.');
assert.ok(!html.includes('data-action="disable-app-lock"')&&!html.includes("if(a==='disable-app-lock')")&&html.includes("Enter your current nine-digit device PIN to change it:")&&html.includes('A nine-digit PIN will be required after your first account sign-in.'),'The app lock must remain mandatory and changing it must require the current PIN.');
assert.ok(html.includes("function canEditOrganisationInventory(){if(!authSession?.user")&&html.includes("if(deviceApprovalStatus!=='approved')")&&html.includes('if(!cloudOrgId)'),'Stock changes must require account sign-in, server-approved device session and organisation setup.');

// First-time organisation registration saves profile and creates one private owner workspace.
assert.ok(html.includes("async function showFirstOrganisationSetup()")&&html.includes('id="firstOrganisationForm"'),'A first-time organisation setup screen must be available.');
assert.ok(html.includes('name="orgName" required')&&html.includes('name="fullName" required')&&html.includes('name="organizationType" required'),'Organisation name, account-holder name and organisation type must be required.');
assert.ok(html.includes("value=\"'+esc(authSession.user.email||'')+'\" readonly"),'The verified login email must be displayed read-only and not changed in the setup screen.');
assert.ok(html.includes("client.rpc('create_organisation_profile'")&&html.includes('p_name:name,p_full_name:fullName,p_phone:phone||null,p_organization_type:type'),'The first-time setup form must save profile and organisation details using the secured RPC.');
assert.ok(profileMigration.includes("create table if not exists public.user_profiles")&&profileMigration.includes("check (length(trim(full_name)) between 2 and 120)"),'The user profile table must enforce an owner-linked valid full name.');
assert.ok(profileMigration.includes("v_type not in ('Retail pharmacy','Hospital pharmacy','Wholesale distributor','Clinic','Medical store','Other')")&&profileMigration.includes("values(v_name,auth.uid(),nullif(trim(coalesce(p_phone,'')),''),v_type)"),'The database must validate organisation types and save the organisation contact details.');
assert.ok(profileMigration.includes("values(v_org_id,auth.uid(),'owner')"),'The first registered user must become the owner of the new organisation.');
const healthcareOrgTypes=['Private medical practice','Nursing home','Diagnostic / pathology laboratory','Dental clinic','Eye-care clinic','Blood bank','Physiotherapy / rehabilitation centre','Other healthcare facility'];
for(const type of healthcareOrgTypes){
  assert.ok(html.includes('<option>'+type+'</option>'),'First-time setup must offer the healthcare organisation type: '+type);
  assert.ok(healthcareOrgMigration.includes("'"+type+"'"),'The database must accept the healthcare organisation type: '+type);
}
assert.ok(healthcareOrgMigration.includes('create or replace function private.create_organisation_profile_impl'),'The new organisation-type allow-list must update the private authenticated registration function.');

// Settings no longer repeats the organisation-registration data or duplicates cloud workspace setup.
const settingsStart=html.indexOf('function settingsPage()');
const settingsEnd=html.indexOf('  const AUTH_CONFIG_KEY',settingsStart);
const settingsMarkup=html.slice(settingsStart,settingsEnd);
assert.ok(settingsMarkup.includes('App preferences')&&!settingsMarkup.includes('Organisation / company name')&&!settingsMarkup.includes('Operator name'),'Settings must not repeat organisation and operator details collected during first-time registration.');
assert.ok(!settingsMarkup.includes('Cloud inventory & organisation workspace')&&!settingsMarkup.includes('cloudOrgName')&&!settingsMarkup.includes('cloud-create-org'),'The redundant cloud/organisation information card and duplicate create-organisation controls must be removed.');
assert.ok(settingsMarkup.includes('id="cloudOrgSelect"')&&settingsMarkup.includes('data-action="cloud-sync-now"')&&settingsMarkup.includes('data-action="cloud-join-org"')&&settingsMarkup.includes('data-action="cloud-invite-member"'),'The compact Team access section must retain organisation switching, sync, joining and authorised team invitations.');
assert.ok(html.includes("if(savedOrgName!==null)")&&html.includes("if(savedUserName!==null)"),'Saving app preferences must preserve first-time organisation and operator names when those fields are no longer repeated in Settings.');
assert.ok(settingsMarkup.includes('id="appFontSize"')&&settingsMarkup.includes('value="small"')&&settingsMarkup.includes('value="medium"')&&settingsMarkup.includes('value="large"')&&settingsMarkup.includes('value="extra-large"'),'Settings must retain four font-size choices.');
assert.ok(settingsMarkup.includes('id="appTheme"')&&settingsMarkup.includes('value="light"')&&settingsMarkup.includes('value="dark"')&&html.includes('function applyTheme()'),'Settings must retain working light and dark themes.');
// Tutorials and narration remain available.
assert.ok(html.includes('data-action="start-tour"')&&html.includes('data-action="start-full-tour"')&&html.includes('tourSequence=full?tourSteps.map((_,i)=>i):[0,1,5,9]'),'Quick Tour and Full Tour must both remain available with distinct scopes.');
assert.ok(html.includes('src="media/medstock-app-tour.mp4"')&&html.includes('poster="media/medstock-app-tour-poster.png"')&&tourScript.includes('edge-tts')&&tourScript.includes('--rate=-15%')&&tourScript.includes('medstock-app-tour.mp4'),'The slow-English narrated video must be generated and bundled for root, web and Android app copies.');
// The privacy policy must describe the deployed TOTP security design, not the retired approval-email service.
assert.ok(privacy.includes('time-based one-time password')&&privacy.includes('authenticator check')&&privacy.includes('linked email-and-password')&&privacy.includes('does not send new-device approval links or new-device approval codes by email or SMS')&&!privacy.includes('recipient approves that session'),'The privacy policy must accurately explain authenticator MFA and no email/SMS-based device approval.');
// The account has one active device; a completed TOTP login can replace the old session.
assert.ok(sessionMigration.includes('user_id uuid primary key references auth.users(id)')&&sessionMigration.includes('lease_expires_at'),'Each auth user must have one active session lease.');
assert.ok(sessionMigration.includes('on conflict(user_id) do update')&&sessionMigration.includes('lease_expires_at<=v_now'),'The session claim must be atomic and reclaim only an expired lease.');
assert.ok(activationMigration.includes('create or replace function private.is_device_session_approved()')&&activationMigration.includes('d.revoked_at is null'),'Only a non-revoked trusted session may pass the device check.');
assert.ok(activationMigration.includes('activate_medstock_device_session')&&activationMigration.includes('session_id <> p_session_id')&&activationMigration.includes('revoked_at = v_now'),'Activating a new TOTP-verified device must revoke the prior device.');
assert.ok(takeoverMigration.includes('on conflict (user_id) do update')&&takeoverMigration.includes('session_id = excluded.session_id'),'New-device activation must atomically replace the active session.');
assert.ok(edge.includes('activate_medstock_device_session')&&edge.includes('release_medstock_active_session')&&edge.includes('status: "session_replaced"'),'The device endpoint must activate, release and detect replaced sessions.');
assert.ok(edge.includes('status: "mfa_required"')&&edge.includes('return json({\n      status: "approved"'),'The endpoint must enforce MFA before it activates a device.');
assert.ok(html.includes('accountSessionHeartbeatTimer=setInterval')&&html.includes("callDeviceApproval('release')"),'Active sessions must be refreshed and explicitly released on logout.');
assert.ok(legacyCleanupMigration.includes('update public.trusted_device_sessions')&&legacyCleanupMigration.includes('active_session.session_id <> old_session.session_id'),'The rollout must clean up extra legacy trusted sessions.');
assert.ok(releaseMigration.includes("set status = 'expired'")&&releaseMigration.includes("and status = 'pending'")&&releaseMigration.includes('delete from public.medstock_active_sessions'),'Logout must invalidate pending approval records and release the active session.');
assert.ok(html.includes("document.addEventListener('visibilitychange'")&&html.includes("document.visibilityState==='hidden'")&&html.includes("document.visibilityState==='visible'&&medstockWasBackgrounded")&&html.includes('if(appLockConfig&&!appLockLocked)lockApplication()'),'A saved PIN must be required again when the app returns from the background.');
assert.ok(privacy.includes('whenever the app is opened')&&privacy.includes('returns from the background')&&privacy.includes('does not encrypt the local inventory database'),'The privacy policy must explain the banking-style PIN lock and its security limitation.');
assert.ok(privacy.includes('Privacy Policy &amp; Data Protection Notice')&&privacy.includes('EU West (Ireland)')&&privacy.includes('account deletion webpage')&&privacy.includes('privacy and grievance contact'),'The formal privacy notice must identify the service, hosting region, deletion route and privacy contact mechanism.');
assert.equal(fs.readFileSync(path.join(root,'public/privacy.html'),'utf8'),privacy,'The public hosting privacy policy must match the source policy.');
assert.equal(fs.readFileSync(path.join(root,'www/privacy.html'),'utf8'),privacy,'The Android web asset privacy policy must match the source policy.');
assert.equal(fs.readFileSync(path.join(root,'public/index.html'),'utf8'),html,'The public app entry point must match the source entry point.');
assert.equal(fs.readFileSync(path.join(root,'www/index.html'),'utf8'),html,'The Android app entry point must match the source entry point.');
assert.ok(html.includes('privacyFirstLaunchGate')&&html.includes('firstLaunchPrivacyFrame')&&html.includes('privacyConsentCheck'),'First launch must display the privacy policy before app access.');
assert.ok(html.includes('medstock-privacy-accepted-version')&&html.includes('MEDSTOCK_PRIVACY_POLICY_VERSION')&&html.includes('Accept and continue'),'Privacy acceptance must be versioned and persisted before continuing.');
assert.ok(html.includes('target.scrollTop+frame.clientHeight>=target.scrollHeight-12')&&html.includes('button.disabled||!check.checked'),'Acceptance must require reaching the end of the policy and explicitly checking consent.');

function extractFunction(startMarker,endMarker){
 const start=html.indexOf(startMarker),end=html.indexOf(endMarker,start+startMarker.length);
 assert.ok(start>=0&&end>start,'Could not extract '+startMarker);
 return html.slice(start,end).trim();
}
async function testRealAuthenticatorSubmission(){
 const source=extractFunction("async function submitGoogleMfa(e){","\\n  async function signOutFromGoogleMfa()");
 const slash=String.fromCharCode(92);
 assert.ok(source.includes('/^'+slash+'d{6}$/')&&!source.includes('/^'+slash+slash+'d{6}$/'),'Authenticator must use a true six-digit regex.');
 let challengeCalls=0,verifyCalls=[],aal='aal1',status={textContent:''},button={disabled:false,textContent:'Verify and continue'};
 const client={auth:{
  mfa:{
   challenge:async()=>{challengeCalls++;return {data:{id:'challenge-1'},error:null}},
   verify:async args=>{verifyCalls.push(args);return args.code==='654321'?{error:null}:{error:{message:'Invalid authenticator code'}}},
   getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:aal},error:null})
  },
  getSession:async()=>({data:{session:{user:{id:'google-test',app_metadata:{providers:['google']}}}},error:null})
 }};
 class FD{constructor(form){this.form=form}get(k){return this.form.fields[k]}}
 let approved=false,modalClosed=0;
 const run=new Function('$','FormData','getSupabaseClient','closeModal','updateAuthButtons','toast','handleCloudAuthChange',source+';return submitGoogleMfa;')(
  s=>s==='#googleMfaStatus'?status:null,FD,async()=>client,()=>modalClosed++,()=>{},()=>{},async()=>{approved=true}
 );
 async function submit(code){
  const form={dataset:{factorId:'factor-1',mode:'challenge'},fields:{code},querySelector:()=>button};
  await run({preventDefault(){},target:form});
 }
 const before=challengeCalls;
 for(const code of ['12345','1234567','abcdef','']){status.textContent='';await submit(code);assert.equal(status.textContent,'Enter the six-digit code shown in your authenticator app.')}
 assert.equal(challengeCalls,before,'Malformed codes must not reach the server.');
 await submit('111111');assert.equal(status.textContent,'Invalid authenticator code');assert.equal(approved,false);
 aal='aal2';await submit('654321');assert.equal(verifyCalls.at(-1).code,'654321');assert.equal(approved,true);assert.equal(modalClosed,1);
 assert.ok(html.includes("if(a==='mfa-retry')retryGoogleMfa()")&&html.includes("if(a==='mfa-signout')signOutFromGoogleMfa()"));
 process.stdout.write('PASS C/D: actual submitGoogleMfa() from index.html rejects malformed and wrong codes, and accepts valid six-digit fake-server code.\\n');
}
async function testBrowserLabelRegexes(){
 const source=extractFunction("function medstockDeviceLabel(){","\\n  function accountRequiresGoogleMfa(");
 const slash=String.fromCharCode(92);
 for(const name of ['Edg','Chrome','Firefox','Safari'])assert.ok(source.includes('/'+name+slash+'/i'),'Broken browser detector: '+name);
 const fn=new Function('navigator',source+';return medstockDeviceLabel;');
 for(const item of [['Edg/125','Edge'],['Chrome/125','Chrome'],['Firefox/125','Firefox'],['Safari/605','Safari']]){
  assert.ok(fn({userAgent:item[0]})().endsWith(item[1]),'Browser label failed: '+item[1]);
 }
 process.stdout.write('PASS browser label regexes: Edge, Chrome, Firefox and Safari.\\n');
}
testBrowserLabelRegexes();

async function testEmailSignupSigninWithFakeDeviceApproval(){
 const emailSource=extractFunction("async function submitAuthEmail(e){","\\n  async function resetEmailPassword()");
 const authChangeSource=extractFunction("async function handleCloudAuthChange(session){","\\n  async function showFirstOrganisationSetup()");
 const deviceSource=extractFunction("async function ensureDeviceApproved(){","\\n  function startAccountSessionHeartbeat()");
 const pinScreenSource=extractFunction("function showFirstAppPinSetup(upgradeLegacy=false){","\\n  async function storeAppPin(");
 class FD{constructor(form){this.form=form}get(k){return this.form.fields[k]}}
 const calls={signup:[],signin:[],device:[]};let statusText='',modal='';
 const emailSession={user:{id:'email-user',email:'vijay@example.test',app_metadata:{providers:['email']}}};
 const client={auth:{
  signUp:async args=>{calls.signup.push(args);return {data:{session:emailSession},error:null}},
  signInWithPassword:async args=>{calls.signin.push(args);return {data:{session:emailSession},error:null}}
 }};
 const localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
 const factory=new Function('FormData','getSupabaseClient','authEmailRedirectUrl','
testRealAuthenticatorSubmission().catch(error=>{console.error(error);process.exitCode=1});

process.stdout.write('PASS Google/email fallback, TOTP MFA, first-run 9-digit PIN, returning-device unlock, RLS enforcement and single-active-session regression checks.\\n');
,'FormData','getSupabaseClient','closeModal','updateAuthButtons','toast','handleCloudAuthChange',source+';return submitGoogleMfa;')(
  s=>s==='#googleMfaStatus'?status:null,FD,async()=>client,()=>modalClosed++,()=>{},()=>{},async()=>{approved=true}
 );
 async function submit(code){
  const form={dataset:{factorId:'factor-1',mode:'challenge'},fields:{code},querySelector:()=>button};
  await run({preventDefault(){},target:form});
 }
 const before=challengeCalls;
 for(const code of ['12345','1234567','abcdef','']){status.textContent='';await submit(code);assert.equal(status.textContent,'Enter the six-digit code shown in your authenticator app.')}
 assert.equal(challengeCalls,before,'Malformed codes must not reach the server.');
 await submit('111111');assert.equal(status.textContent,'Invalid authenticator code');assert.equal(approved,false);
 aal='aal2';await submit('654321');assert.equal(verifyCalls.at(-1).code,'654321');assert.equal(approved,true);assert.equal(modalClosed,1);
 assert.ok(html.includes("if(a==='mfa-retry')retryGoogleMfa()")&&html.includes("if(a==='mfa-signout')signOutFromGoogleMfa()"));
 process.stdout.write('PASS C/D: actual submitGoogleMfa() from index.html rejects malformed and wrong codes, and accepts valid six-digit fake-server code.\\n');
}
async function testBrowserLabelRegexes(){
 const source=extractFunction("function medstockDeviceLabel(){","\\n  function accountRequiresGoogleMfa(");
 const slash=String.fromCharCode(92);
 for(const name of ['Edg','Chrome','Firefox','Safari'])assert.ok(source.includes('/'+name+slash+'/i'),'Broken browser detector: '+name);
 const fn=new Function('navigator',source+';return medstockDeviceLabel;');
 for(const item of [['Edg/125','Edge'],['Chrome/125','Chrome'],['Firefox/125','Firefox'],['Safari/605','Safari']]){
  assert.ok(fn({userAgent:item[0]})().endsWith(item[1]),'Browser label failed: '+item[1]);
 }
 process.stdout.write('PASS browser label regexes: Edge, Chrome, Firefox and Safari.\\n');
}
testBrowserLabelRegexes();
testRealAuthenticatorSubmission().catch(error=>{console.error(error);process.exitCode=1});

process.stdout.write('PASS Google/email fallback, TOTP MFA, first-run 9-digit PIN, returning-device unlock, RLS enforcement and single-active-session regression checks.\\n');
,'closeModal','updateAuthButtons','toast','openModal','isGoogleAuthSession','stopAccountSessionHeartbeat','clearRevokedCloudCache','setCloudStatus','accountRequiresGoogleMfa','ensureGoogleSecondFactor','showGoogleMfaError','callDeviceApproval','rejectSingleSession','localStorage','startAccountSessionHeartbeat','bootstrapCloudWorkspace',
  "let authSession=null,deviceApprovalStatus='unknown',deviceApprovalCheckPromise=null,appLockConfig=null,pinSetupModalActive=false,cloudOrgId='',cloudOrgName='',cloudOrgRole='',cloudMemberships=[];"+
  pinScreenSource+"\n"+deviceSource+"\n"+authChangeSource+"\n"+emailSource+
  ";return {submitAuthEmail,state:()=>({deviceApprovalStatus,pinSetupModalActive,authSession})};"
 )(
  FD,async()=>client,()=>'https://example.test/callback',()=>({style:{}}),()=>{},()=>{},()=>{},value=>{modal=value},
  ()=>true,()=>{},async()=>{},()=>{},()=>false,async()=>true,()=>{},
  async action=>{calls.device.push(action);return {status:'approved'}},async()=>false,localStorage,()=>{},async()=>{}
 );
 const signup={dataset:{mode:'signup'},fields:{email:' Vijay@Example.test ',password:'long-password-123',fullName:'Vijay Test'},querySelector:()=>null};
 await factory.submitAuthEmail({preventDefault(){},target:signup});
 assert.equal(calls.signup.length,1);assert.equal(calls.signup[0].email,'vijay@example.test');
 assert.equal(factory.state().deviceApprovalStatus,'approved');assert.equal(factory.state().pinSetupModalActive,true);
 assert.match(modal,/Create your MedStock PIN/);
 const signin={dataset:{mode:'signin'},fields:{email:'vijay@example.test',password:'long-password-123'},querySelector:()=>null};
 modal='';await factory.submitAuthEmail({preventDefault(){},target:signin});
 assert.equal(calls.signin.length,1);assert.equal(factory.state().deviceApprovalStatus,'approved');
 assert.match(modal,/Create your MedStock PIN/);
 assert.equal(calls.device.length,2,'Both email signup and sign-in must pass through fake server device approval.');
 process.stdout.write('PASS A: real email signup/sign-in, device approval handler and first nine-digit PIN screen using fake Supabase/device-approval responses.\\n');
}
testEmailSignupSigninWithFakeDeviceApproval().catch(error=>{console.error(error);process.exitCode=1});

async function testPersistentPinUnlockAfterReload(){
 const readSource=extractFunction("function readAppLockConfig(){","\\n  function bytesToBase64(");
 const bytesSource=extractFunction("function bytesToBase64(bytes){","\\n  async function deriveAppPinHash(");
 const deriveSource=extractFunction("async function deriveAppPinHash(pin,saltText,iterations=180000){","\\n  async function verifyAppPin(");
 const verifySource=extractFunction("async function verifyAppPin(pin){","\\n  function lockApplication(");
 const lockSource=extractFunction("function lockApplication(focus=true){","\\n  async function unlockApp(");
 const unlockSource=extractFunction("async function unlockApp(e){","\\n  async function saveAppLock(");
 const storeSource=extractFunction("async function storeAppPin(pin){","\\n  async function submitFirstAppPin(");
 const crypto=require('node:crypto').webcrypto,values=new Map();
 const localStorage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)};
 const input={value:'123456789',select(){}},message={textContent:''},overlay={classList:{add(){overlay.visible=true},remove(){overlay.visible=false}}};
 const els={'#appUnlockPin':input,'#appLockMessage':message,'#appLockOverlay':overlay};
 const factory=new Function('crypto','window','TextEncoder','btoa','atob','localStorage','

testRealAuthenticatorSubmission().catch(error=>{console.error(error);process.exitCode=1});

process.stdout.write('PASS Google/email fallback, TOTP MFA, first-run 9-digit PIN, returning-device unlock, RLS enforcement and single-active-session regression checks.\\n');
,'FormData','getSupabaseClient','closeModal','updateAuthButtons','toast','handleCloudAuthChange',source+';return submitGoogleMfa;')(
  s=>s==='#googleMfaStatus'?status:null,FD,async()=>client,()=>modalClosed++,()=>{},()=>{},async()=>{approved=true}
 );
 async function submit(code){
  const form={dataset:{factorId:'factor-1',mode:'challenge'},fields:{code},querySelector:()=>button};
  await run({preventDefault(){},target:form});
 }
 const before=challengeCalls;
 for(const code of ['12345','1234567','abcdef','']){status.textContent='';await submit(code);assert.equal(status.textContent,'Enter the six-digit code shown in your authenticator app.')}
 assert.equal(challengeCalls,before,'Malformed codes must not reach the server.');
 await submit('111111');assert.equal(status.textContent,'Invalid authenticator code');assert.equal(approved,false);
 aal='aal2';await submit('654321');assert.equal(verifyCalls.at(-1).code,'654321');assert.equal(approved,true);assert.equal(modalClosed,1);
 assert.ok(html.includes("if(a==='mfa-retry')retryGoogleMfa()")&&html.includes("if(a==='mfa-signout')signOutFromGoogleMfa()"));
 process.stdout.write('PASS C/D: actual submitGoogleMfa() from index.html rejects malformed and wrong codes, and accepts valid six-digit fake-server code.\\n');
}
async function testBrowserLabelRegexes(){
 const source=extractFunction("function medstockDeviceLabel(){","\\n  function accountRequiresGoogleMfa(");
 const slash=String.fromCharCode(92);
 for(const name of ['Edg','Chrome','Firefox','Safari'])assert.ok(source.includes('/'+name+slash+'/i'),'Broken browser detector: '+name);
 const fn=new Function('navigator',source+';return medstockDeviceLabel;');
 for(const item of [['Edg/125','Edge'],['Chrome/125','Chrome'],['Firefox/125','Firefox'],['Safari/605','Safari']]){
  assert.ok(fn({userAgent:item[0]})().endsWith(item[1]),'Browser label failed: '+item[1]);
 }
 process.stdout.write('PASS browser label regexes: Edge, Chrome, Firefox and Safari.\\n');
}
testBrowserLabelRegexes();
testRealAuthenticatorSubmission().catch(error=>{console.error(error);process.exitCode=1});

process.stdout.write('PASS Google/email fallback, TOTP MFA, first-run 9-digit PIN, returning-device unlock, RLS enforcement and single-active-session regression checks.\\n');
,'toast','showNotificationOnboarding','console','setTimeout','addStockModal','setScannedBarcode',
  "const APP_LOCK_STORAGE_KEY='medstock-alert-device-lock-v1';let appLockConfig=null,appLockLocked=false,appLockNeedsReauth=false,appLockFailures=0,appLockBlockedUntil=0,legacyPinVerifiedThisLaunch=false,authSession=null,deviceApprovalStatus='unknown',pendingRestoredBarcode='',page='dashboard';"+
  readSource+"\n"+bytesSource+"\n"+deriveSource+"\n"+verifySource+"\n"+storeSource+"\n"+lockSource+"\n"+unlockSource+
  ";return {storeAppPin,readAppLockConfig,lockApplication,unlockApp,state:()=>({appLockConfig,appLockLocked,appLockNeedsReauth}),setConfig:v=>appLockConfig=v};"
 )(crypto,{crypto},TextEncoder,btoa,atob,localStorage,s=>els[s]||null,()=>{},async()=>{},console,()=>0,()=>{},()=>{});
 await factory.storeAppPin('123456789');
 const persisted=JSON.parse(localStorage.getItem('medstock-alert-device-lock-v1'));
 assert.equal(persisted.length,9);assert.ok(persisted.hash&&persisted.salt&&!String(localStorage.getItem('medstock-alert-device-lock-v1')).includes('123456789'));
 factory.setConfig(factory.readAppLockConfig());factory.lockApplication();assert.equal(overlay.visible,true);
 input.value='123456789';await factory.unlockApp({preventDefault(){}});
 assert.equal(factory.state().appLockLocked,false);assert.equal(overlay.visible,false);
 process.stdout.write('PASS F: actual PBKDF2 PIN storage, reload from localStorage, lock and unlock using the saved nine-digit PIN.\\n');
}
testPersistentPinUnlockAfterReload().catch(error=>{console.error(error);process.exitCode=1});


testRealAuthenticatorSubmission().catch(error=>{console.error(error);process.exitCode=1});

process.stdout.write('PASS Google/email fallback, TOTP MFA, first-run 9-digit PIN, returning-device unlock, RLS enforcement and single-active-session regression checks.\\n');
,'FormData','getSupabaseClient','closeModal','updateAuthButtons','toast','handleCloudAuthChange',source+';return submitGoogleMfa;')(
  s=>s==='#googleMfaStatus'?status:null,FD,async()=>client,()=>modalClosed++,()=>{},()=>{},async()=>{approved=true}
 );
 async function submit(code){
  const form={dataset:{factorId:'factor-1',mode:'challenge'},fields:{code},querySelector:()=>button};
  await run({preventDefault(){},target:form});
 }
 const before=challengeCalls;
 for(const code of ['12345','1234567','abcdef','']){status.textContent='';await submit(code);assert.equal(status.textContent,'Enter the six-digit code shown in your authenticator app.')}
 assert.equal(challengeCalls,before,'Malformed codes must not reach the server.');
 await submit('111111');assert.equal(status.textContent,'Invalid authenticator code');assert.equal(approved,false);
 aal='aal2';await submit('654321');assert.equal(verifyCalls.at(-1).code,'654321');assert.equal(approved,true);assert.equal(modalClosed,1);
 assert.ok(html.includes("if(a==='mfa-retry')retryGoogleMfa()")&&html.includes("if(a==='mfa-signout')signOutFromGoogleMfa()"));
 process.stdout.write('PASS C/D: actual submitGoogleMfa() from index.html rejects malformed and wrong codes, and accepts valid six-digit fake-server code.\\n');
}
async function testBrowserLabelRegexes(){
 const source=extractFunction("function medstockDeviceLabel(){","\\n  function accountRequiresGoogleMfa(");
 const slash=String.fromCharCode(92);
 for(const name of ['Edg','Chrome','Firefox','Safari'])assert.ok(source.includes('/'+name+slash+'/i'),'Broken browser detector: '+name);
 const fn=new Function('navigator',source+';return medstockDeviceLabel;');
 for(const item of [['Edg/125','Edge'],['Chrome/125','Chrome'],['Firefox/125','Firefox'],['Safari/605','Safari']]){
  assert.ok(fn({userAgent:item[0]})().endsWith(item[1]),'Browser label failed: '+item[1]);
 }
 process.stdout.write('PASS browser label regexes: Edge, Chrome, Firefox and Safari.\\n');
}
testBrowserLabelRegexes();
testRealAuthenticatorSubmission().catch(error=>{console.error(error);process.exitCode=1});

process.stdout.write('PASS Google/email fallback, TOTP MFA, first-run 9-digit PIN, returning-device unlock, RLS enforcement and single-active-session regression checks.\\n');
