'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const edge=fs.readFileSync(path.join(root,'supabase/functions/device-approval/index.ts'),'utf8');
const migration=fs.readFileSync(path.join(root,'supabase/migrations/20261224160027_require_totp_for_google_linked_accounts.sql'),'utf8');
const verifiedTotpMigration=fs.readFileSync(path.join(root,'supabase/migrations/20261226101654_require_verified_totp_for_google_database_access.sql'),'utf8');
function extract(start,end){const a=html.indexOf(start),b=html.indexOf(end,a+start.length);assert.ok(a>=0&&b>a,'Missing source '+start);return html.slice(a,b).trim();}
function actual(source,sandbox){return vm.runInNewContext('('+source+')',sandbox);}
async function run(){
  assert.ok(html.includes("function accountRequiresGoogleMfa(session=authSession){return false}"),"Local-first Google-only app access must not force authenticator setup.");
  const localAuthStart=html.indexOf('async function handleCloudAuthChange(session){'),localAuthEnd=html.indexOf('function renderCloudControls()',localAuthStart);const localAuth=html.slice(localAuthStart,localAuthEnd);assert.ok(localAuth.includes("deviceApprovalStatus='not-required'")&&!localAuth.includes('ensureGoogleSecondFactor()')&&!localAuth.includes('ensureDeviceApproved()'),"The APK-aligned local workspace must not require cloud device approval or TOTP for local inventory.");
  assert.ok(edge.includes('const requiresTotp = providers.includes("google")')&&edge.includes('assuranceLevel !== "aal2"')&&edge.includes('status: "mfa_required"'));
  assert.ok(edge.includes('userClient.auth.mfa.listFactors()')&&edge.includes('hasVerifiedTotpForSession(url, jwt)'),'Device activation must verify a currently enrolled TOTP factor, not only trust a possibly stale AAL2 claim.');
  const factorHelperStart=edge.indexOf('function hasVerifiedTotp(factors: unknown): boolean {');
  const factorHelperEnd=edge.indexOf('async function hasVerifiedTotpForSession',factorHelperStart);
  assert.ok(factorHelperStart>=0&&factorHelperEnd>factorHelperStart,'The server must expose a testable verified-TOTP factor guard.');
  const factorHelperSource=edge.slice(factorHelperStart,factorHelperEnd);
  const factorHelperJs=factorHelperSource
    .replace('factors: unknown','factors')
    .replace(': boolean {',' {')
    .replace('(factors as { totp?: unknown[] })','factors')
    .replace('(factor: unknown)','factor')
    .replace('(factor as { status?: unknown })','factor');
  const hasVerifiedTotp=new Function(factorHelperJs+';return hasVerifiedTotp;')();
  assert.equal(hasVerifiedTotp({totp:[{status:'verified'}]}),true);
  assert.equal(hasVerifiedTotp({totp:[{status:'unverified'}]}),false);
  assert.equal(hasVerifiedTotp({totp:[]}),false);
  assert.equal(hasVerifiedTotp({phone:[{status:'verified'}]}),false,'Phone factors must not satisfy the TOTP-only requirement.');
  const totpGateIndex=edge.indexOf('hasVerifiedTotpForSession(url, jwt)');
  const activateIndex=edge.indexOf('await activateSession(admin, user.id, sessionId, deviceLabel)');
  assert.ok(totpGateIndex>=0&&activateIndex>totpGateIndex,'TOTP verification must run before device activation.');
  assert.ok(migration.includes("auth.jwt()->>'aal'")&&migration.includes("'aal2'")&&migration.includes('private.is_device_session_approved()'));
  assert.ok(verifiedTotpMigration.includes('from auth.mfa_factors')&&verifiedTotpMigration.includes("f.factor_type = 'totp'")&&verifiedTotpMigration.includes("f.status = 'verified'"),'Database authorization must require an enrolled, verified TOTP factor as well as AAL2.');
  assert.ok(html.includes("client.functions.invoke('device-approval'"));
  const deleteEdge = fs.readFileSync(path.join(root,'supabase/functions/delete-account/index.ts'),'utf8');
  const sessionGrant = fs.readFileSync(path.join(root,'supabase/migrations/20261226101620_grant_trusted_device_session_read_update_to_service_role.sql'),'utf8');
  const sessionGrantStatements=sessionGrant.split('\n').map(line=>line.trim()).filter(line=>/^grant /i.test(line));
  assert.deepEqual(sessionGrantStatements,['grant select, update on table public.trusted_device_sessions to service_role;'],'Only service_role may inspect and revoke trusted device sessions.');
  assert.ok(deleteEdge.includes('admin.auth.mfa.getAuthenticatorAssuranceLevel(token)')&&deleteEdge.includes("assuranceData?.currentLevel !== 'aal2'"),'Privileged account deletion must require verified MFA for Google-linked accounts.');
  assert.ok(deleteEdge.includes('claims.session_id')&&deleteEdge.includes(".from('trusted_device_sessions')")&&deleteEdge.includes(".from('medstock_active_sessions')"),'Account deletion must verify the calling device is approved and is the current single-device session.');
  assert.ok(deleteEdge.includes('trustedSession.revoked_at')&&deleteEdge.includes('activeSession.session_id !== sessionId'),'Account deletion must reject revoked and replaced device sessions.');
  assert.ok(deleteEdge.includes('userClient.auth.mfa.listFactors()')&&deleteEdge.includes('hasVerifiedTotpForSession(url, token)'),'Account deletion must require a currently verified TOTP factor for Google-linked accounts.');
  assert.ok(deleteEdge.indexOf('hasVerifiedTotpForSession(url, token)')<deleteEdge.indexOf('prepare_medstock_account_deletion'),'TOTP and session verification must complete before account cleanup starts.');
  assert.ok(deleteEdge.includes(String.raw`authorization.match(/^Bearer\\s+` )===false,'Bearer token parsing must not contain a double-escaped whitespace pattern.');
  assert.ok(deleteEdge.includes(String.raw`authorization.match(/^Bearer\s+`),'Account deletion must correctly parse a Bearer token.');
  assert.equal(fs.readFileSync(path.join(root,'public/index.html'),'utf8'),html);
  assert.equal(fs.readFileSync(path.join(root,'www/index.html'),'utf8'),html);

  let aal='aal1',challengeCount=0,challengeExpiresAt=Math.floor(Date.now()/1000)+300,verifyArgs=[],status={textContent:''},button={disabled:false,textContent:'Verify and continue'},continued=0,closed=0;
  const usedChallenges=new Set();
  const client={auth:{
    mfa:{
      getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:aal},error:null}),
      listFactors:async()=>({data:{totp:[{id:'factor-1',status:'verified'}]},error:null}),
      challenge:async()=>{challengeCount++;return {data:{id:'challenge-'+challengeCount,expires_at:challengeExpiresAt},error:null}},
      verify:async args=>{
        verifyArgs.push(args);
        if(usedChallenges.has(args.challengeId))return {error:{message:'MFA challenge has already been verified'}};
        if(args.code==='111111')return {error:{message:'Invalid TOTP code entered'}};
        if(args.code!=='654321')return {error:{message:'Wrong authenticator code'}};
        usedChallenges.add(args.challengeId);aal='aal2';return {error:null};
      }
    },
    getSession:async()=>({data:{session:{user:{id:'google-user',app_metadata:{providers:['google']}}}},error:null})
  }};
  class FakeFormData{constructor(form){this.form=form}get(key){return this.form.fields[key]}}
  const sandbox={accountRequiresGoogleMfa:()=>true,authSession:{user:{id:'google-user',app_metadata:{providers:['google']}}},googleMfaGatePromise:null,googleMfaPromptActive:false,googleMfaPendingFactorId:'',googleMfaPendingSecret:'',getSupabaseClient:async()=>client,openGoogleMfaModal:html=>{sandbox.modal=html},esc:value=>String(value),showGoogleMfaSignOutButton:()=>'<button data-action="mfa-signout">Sign out</button>',$:selector=>selector==='#googleMfaStatus'?status:null,FormData:FakeFormData,closeModal:()=>closed++,updateAuthButtons:()=>{},toast:()=>{},handleCloudAuthChange:async()=>{continued++},console};
  const challengeUi=extract('function showGoogleMfaChallenge(factor){','async function ensureGoogleSecondFactor()');
  const gateSource=extract('async function ensureGoogleSecondFactor(){','async function submitGoogleMfa(e)');
  sandbox.showGoogleMfaChallenge=actual(challengeUi,sandbox);
  const gate=actual(gateSource,sandbox);
  assert.equal(await gate(),false);
  assert.match(sandbox.modal,/Enter your authenticator code/);
  assert.ok(sandbox.modal.includes('pattern="[0-9]{6}"'));
  assert.equal(sandbox.googleMfaPendingFactorId,'factor-1');

  const submitSource=extract('async function submitGoogleMfa(e){','async function signOutFromGoogleMfa()');
  const submit=actual(submitSource,sandbox);
  const form={dataset:{factorId:'factor-1',mode:'challenge'},fields:{},querySelector:()=>button};
  async function enter(code){form.fields.code=code;await submit({preventDefault(){},target:form})}
  for(const code of ['12345','1234567','letters','']){status.textContent='';await enter(code);assert.equal(status.textContent,'Enter the six-digit code shown in your authenticator app.')}
  assert.equal(challengeCount,0,'Malformed codes must never reach Supabase.');
  await enter('111111');assert.equal(status.textContent,'Invalid TOTP code entered');assert.equal(continued,0);
  assert.equal(challengeCount,1,'The first valid-format submission creates exactly one challenge.');
  const firstChallengeId=form.dataset.challengeId;
  await enter('654321');assert.equal(verifyArgs.at(-1).code,'654321');assert.equal(continued,1);assert.equal(closed,1);
  assert.equal(verifyArgs.at(-1).challengeId,firstChallengeId,'A sign-in prompt reuses its single server-issued challenge.');
  assert.equal(challengeCount,1,'Retry after an invalid code must not mint another challenge.');
  await enter('654321');
  assert.match(status.textContent,/already used/i);
  assert.equal(continued,1,'A used challenge must never reopen cloud access.');
  assert.equal(challengeCount,1,'A replay attempt must not silently mint a replacement challenge.');
  console.log('PASS MFA challenge: malformed/invalid/expired/reused challenge submissions fail closed; one successful challenge upgrades to aal2.');

  const expiredSandbox={...sandbox,googleMfaGatePromise:null,googleMfaPromptActive:false,googleMfaPendingFactorId:'',googleMfaPendingSecret:'',getSupabaseClient:async()=>({auth:{mfa:{challenge:async()=>({data:{id:'expired-challenge',expires_at:Math.floor(Date.now()/1000)-1},error:null}),verify:async()=>{throw new Error('Expired challenge must not reach verify')}}}}),openGoogleMfaModal:()=>{}};
  const expiredStatus={textContent:''};
  expiredSandbox.$=selector=>selector==='#googleMfaStatus'?expiredStatus:null;
  const expiredSubmit=actual(submitSource,expiredSandbox);
  await expiredSubmit({preventDefault(){},target:{dataset:{factorId:'factor-1',mode:'challenge'},fields:{code:'654321'},querySelector:()=>button}});
  assert.match(expiredStatus.textContent,/expired/i);
  console.log('PASS MFA challenge expiry: expired server challenge is rejected before verify and cannot grant AAL2.');

  const enrollSandbox={...sandbox,accountRequiresGoogleMfa:()=>true,googleMfaGatePromise:null,googleMfaPromptActive:false,googleMfaPendingFactorId:'',googleMfaPendingSecret:'',modal:'',getSupabaseClient:async()=>({auth:{mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:'aal1'},error:null}),listFactors:async()=>({data:{totp:[]},error:null}),enroll:async()=>({data:{id:'new-factor',totp:{qr_code:'data:image/svg+xml,test',secret:'SETUP-SECRET'}},error:null})}}}),openGoogleMfaModal:html=>{enrollSandbox.modal=html}};
  enrollSandbox.showGoogleMfaEnrollment=actual(extract('function showGoogleMfaEnrollment(data){','function showGoogleMfaChallenge(factor){'),enrollSandbox);
  const enrollGate=actual(gateSource,enrollSandbox);
  assert.equal(await enrollGate(),false);
  assert.match(enrollSandbox.modal,/authenticator setup QR code/);
  assert.match(enrollSandbox.modal,/SETUP-SECRET/);
  assert.ok(enrollSandbox.modal.includes('pattern="[0-9]{6}"'));
  console.log('PASS MFA enrollment: new Google-linked accounts receive a QR code and six-digit setup prompt.');
}
run().catch(error=>{console.error(error);process.exitCode=1});
