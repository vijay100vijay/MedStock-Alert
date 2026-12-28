'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {webcrypto}=require('node:crypto');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
function extract(start,end){const a=html.indexOf(start),b=html.indexOf(end,a+start.length);assert.ok(a>=0&&b>a,'Missing source '+start);return html.slice(a,b).trim()}
function makeMeterForm(password,confirmPassword,email){
  const field=(value)=>({value});
  const fields={password:field(password),confirmPassword:field(confirmPassword),email:field(email)};
  const ruleNames=['length','lowercase','uppercase','number','unique','notBreached'];
  const rules=Object.fromEntries(ruleNames.map(key=>[key,{textContent:'',classList:{toggle(){}}}]));
  const label={textContent:''},fill={style:{width:''}},track={setAttribute(){}},status={textContent:''},match={textContent:''};
  const button={disabled:true};
  const meter={dataset:{},querySelector(selector){
    if(selector==='[data-password-strength-label]')return label;
    if(selector==='[data-password-strength-fill]')return fill;
    if(selector==='[role="progressbar"]')return track;
    if(selector==='[data-password-strength-message]')return status;
    if(selector==='[data-password-match-message]')return match;
    const m=selector.match(/^\[data-password-rule="([^"]+)"\]$/);return m?rules[m[1]]:null;
  }};
  return {dataset:{},isConnected:true,_passwordStrengthTimer:null,meter,label,fill,track,status,match,button,fields,rules,
    matches:selector=>selector==='form[data-password-meter]',
    querySelector(selector){if(selector==='[data-password-strength-meter]')return meter;if(selector==='[name="password"]')return fields.password;if(selector==='[name="confirmPassword"]')return fields.confirmPassword;if(selector==='[name="email"]')return fields.email;if(selector==='[data-password-submit]')return button;return null;}
  };
}
async function main(){
  const helper=extract('function passwordHasCommonPattern(password){','async function submitEmailAuth(e){');
  const timerTasks=new Map();let timerId=0;const requests=[];
  const sandbox={
    globalThis:{crypto:webcrypto},crypto:webcrypto,TextEncoder,authSession:null,
    setTimeout(fn,ms){const id=++timerId;timerTasks.set(id,{fn,ms});return id;},
    clearTimeout(id){timerTasks.delete(id);},
    fetch:async(url,options)=>{requests.push({url,options});if(sandbox.offline)throw new Error('offline');return {ok:true,text:async()=>sandbox.response};},
    response:'0000000000000000000000000000000000000000:1',offline:false
  };
  vm.runInNewContext(helper,sandbox);
  const assessment=sandbox.passwordStrengthAssessment;
  assert.equal(assessment('123456','user@example.com',false).level,'red');
  assert.equal(assessment('Password123','user@example.com',false).level,'red');
  assert.equal(assessment('blue','user@example.com',false).level,'red');
  assert.equal(assessment('Short7Abc','user@example.com',false).level,'red','Nine-character passwords must fail the ten-character minimum.');
  assert.equal(assessment('securestockrandom7z','user@example.com',false).checks.uppercase,false,'Uppercase is required.');
  assert.equal(assessment('SecureStockRandomZ','user@example.com',false).checks.number,false,'A number is required.');
  assert.equal(assessment('SECURESTOCKRANDOM7Z','user@example.com',false).checks.lowercase,false,'Lowercase is required.');
  assert.equal(assessment('SecureStockRandomZ','user@example.com',false).level,'yellow','A long password missing a required character class cannot be green.');
  assert.equal(assessment('a long lowercase phrase for medstock','user@example.com',false).level,'yellow');
  assert.equal(assessment('a long lowercase phrase for medstock','user@example.com',null).level,'yellow');
  assert.equal(assessment('SecureStockRandom7Z','user@example.com',false).level,'green');
  assert.equal(assessment('SecureStockRandom7Z','securestock@example.com',false).level,'yellow');
  console.log('PASS level rules: 123456, Password123 and blue are red; long lowercase-only phrase is yellow; compliant clean password is green; email-name match blocks green.');

  const knownSuffix='AD6F6EB8508DD6A14CFA704BAD7F05F6FB1';
  sandbox.response=knownSuffix+':23';
  assert.equal(await sandbox.checkPasswordBreach('Password123'),true);
  assert.equal(requests.at(-1).url,'https://api.pwnedpasswords.com/range/B2E98');
  assert.equal(requests.at(-1).options.headers['Add-Padding'],'true');
  assert.equal(requests.at(-1).url.includes('Password123'),false);
  assert.equal(requests.at(-1).url.includes('B2E98'+knownSuffix),false);
  sandbox.response=knownSuffix+':0';
  assert.equal(await sandbox.checkPasswordBreach('Password123'),false,'Count zero must be ignored.');
  console.log('PASS HIBP range: sends only SHA-1 prefix B2E98, includes Add-Padding and ignores count-zero records.');

  sandbox.response='0000000000000000000000000000000000000000:1';
  const form=makeMeterForm('FirstTypingPass9X','FirstTypingPass9X','user@example.com');
  await sandbox.refreshPasswordStrength(form);
  form.fields.password.value='SecureStockRandom7Z';
  form.fields.confirmPassword.value='SecureStockRandom7Z';
  await sandbox.refreshPasswordStrength(form);
  assert.equal(timerTasks.size,1,'Debounce must cancel the previous pending check.');
  assert.equal(timerTasks.values().next().value.ms,450);
  const scheduled=[...timerTasks.values()];timerTasks.clear();
  await scheduled[0].fn();
  assert.equal(form.meter.dataset.level,'green');
  assert.equal(form.button.disabled,false);
  assert.equal(form.dataset.passwordStrengthReady,'true');
  console.log('PASS fast typing: previous delayed check is cancelled, latest value alone is checked, then the matching green form enables its button.');

  form.fields.confirmPassword.value='NotTheSamePassword9X';
  sandbox.syncPasswordStrengthConfirmation(form);
  assert.equal(form.button.disabled,true,'Mismatched confirmation must disable submit without starting another breach request.');
  assert.equal(form.match.textContent,'Passwords do not match.');
  console.log('PASS confirmation: mismatched passwords disable the submit button.');

  const offlineForm=makeMeterForm('SecureStockRandom7Z','SecureStockRandom7Z','user@example.com');
  sandbox.offline=true;
  await sandbox.refreshPasswordStrength(offlineForm);
  const offlineTask=[...timerTasks.values()][0];timerTasks.clear();
  await offlineTask.fn();
  assert.equal(offlineForm.meter.dataset.level,'yellow');
  assert.equal(offlineForm.status.textContent,'Check your internet and try again');
  assert.equal(offlineForm.button.disabled,true);
  console.log('PASS offline: status becomes yellow with the requested retry message and submit stays disabled.');

  const commonForm=makeMeterForm('Password123','Password123','user@example.com');
  const beforeCommon=requests.length;
  await sandbox.refreshPasswordStrength(commonForm);
  assert.equal(commonForm.meter.dataset.level,'red');
  assert.equal(commonForm.status.textContent,'This password is too common. Choose a different one.');
  assert.equal(requests.length,beforeCommon,'Common-pattern password is rejected locally without HIBP request.');
  console.log('PASS common pattern: Password123 is red and uses the non-breach wording.');

  const updateSource=extract('async function submitPasswordUpdate(e){','function changePassword(){');
  let updates=0;
  const lockedForm={dataset:{passwordStrengthLevel:'yellow',passwordStrengthReady:'false'},querySelector:()=>({value:'SecureStockRandom7Z'})};
  const updateSandbox={authSession:{user:{id:'user-1'}},isPasswordStrengthReady:()=>false,refreshPasswordStrength:()=>{},toast:()=>{},FormData:class{constructor(){this.get=()=> 'SecureStockRandom7Z'}},getSupabaseClient:async()=>({auth:{updateUser:async()=>{updates++;return {error:null}}}}),closeModal:()=>{},authNetworkError:()=>false};
  const update=vm.runInNewContext('('+updateSource+')',updateSandbox);
  await update({preventDefault(){},target:lockedForm});
  assert.equal(updates,0,'Password change/reset may not call Supabase while meter is not green.');
  console.log('PASS reset/change save gate: non-green state cannot update the Supabase password.');

  assert.ok(html.includes('data-password-meter="true"'),'Sign-up and password update forms must expose the shared meter.');
  assert.ok(html.includes('passwordStrengthMeterMarkup()'));
  assert.ok(html.includes("setTimeout(async()=>")&&html.includes('},450)'),'Breach requests must be debounced after typing stops.');
  assert.ok(html.includes('clearTimeout(form._passwordStrengthTimer)'),'Fast typing must cancel the older pending timer.');
  assert.ok(html.includes('if(form.isConnected===false||Number(form.dataset.passwordStrengthRequestId)!==requestId)return;'),'Closed or superseded forms must not receive stale password-check results.');
  assert.ok(html.includes("if(event==='PASSWORD_RECOVERY'){authSession=session;setTimeout(()=>showPasswordUpdateModal(true),0)}"),'Password recovery completion must open the strength-meter form.');
  assert.ok(html.includes("field.name==='confirmPassword'")&&html.includes('syncPasswordStrengthConfirmation(form)'));
  assert.ok(html.includes('html[data-theme="dark"] .password-strength'),'Dark mode styling must be present.');
  assert.ok(!html.includes('This password has appeared in a data breach'),'No breach wording may be shown to users.');
  assert.ok(html.includes('This password is too common. Choose a different one.'));
  assert.ok(html.includes("authMode==='signin'&&!password")&&!html.includes("authMode==='signin'&&!(await verifyNewPassword"),'Normal sign-in must not apply the strength meter or HIBP check.');
  assert.ok(html.includes("authMode==='signup'&&!isPasswordStrengthReady(form)"),'Sign-up must require green strength and matching entries.');
  assert.ok(html.includes("submitButton.disabled=authMode==='signup'?!isPasswordStrengthReady(form):false"),'Sign-up submit must remain disabled after a failed attempt unless the password meter is green; normal sign-in remains enabled.');
  for(const p of ['index.html','www/index.html','public/index.html'])assert.equal(fs.readFileSync(path.join(root,p),'utf8'),html,p+' must match the tested entrypoint.');
  console.log('PASS flow and theme wiring: sign-up, change/reset, dark mode, no normal sign-in meter, and synchronized app entrypoints.');
}
main().catch(error=>{console.error(error);process.exitCode=1});
