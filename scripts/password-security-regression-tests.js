'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {webcrypto}=require('node:crypto');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
function extract(start,end){const a=html.indexOf(start),b=html.indexOf(end,a+start.length);assert.ok(a>=0&&b>a,'Missing source '+start);return html.slice(a,b).trim()}
function compile(source,sandbox){return vm.runInNewContext('('+source+')',sandbox)}
async function main(){
  const helper=extract('function validateMedStockPassword(password){','async function submitEmailAuth(e){');
  const requests=[];
  const sandbox={
    globalThis:{crypto:webcrypto},crypto:webcrypto,TextEncoder,fetch:async(url,options)=>{
      requests.push({url,options});
      if(sandbox.offline)throw new Error('offline');
      return {ok:true,text:async()=>sandbox.response};
    },toast:message=>sandbox.notices.push(message),notices:[],response:'',offline:false
  };
  vm.runInNewContext(helper,sandbox);
  const policy=compile('function validateMedStockPassword(password){'+helper.split('function validateMedStockPassword(password){')[1].split('async function checkPasswordBreach')[0]+';return validateMedStockPassword;',sandbox)();
  assert.match(policy('short1A'),/10 characters/);
  assert.match(policy('longpassword123'),/uppercase/);
  assert.match(policy('LONGPASSWORD123'),/lowercase/);
  assert.match(policy('LongPassword'),/number/);
  assert.equal(policy('LongPassword123'),'');
  console.log('PASS password policy: 10 characters, lowercase, uppercase and number are enforced.');

  sandbox.response='E98AD6F6EB8508DD6A14CFA704BAD7F05F6FB1:23';
  assert.equal(await sandbox.checkPasswordBreach('Password123'),true);
  assert.equal(requests[0].url,'https://api.pwnedpasswords.com/range/B2E98');
  assert.equal(requests[0].options.headers['Add-Padding'],'true');
  assert.equal(requests[0].url.includes('Password123'),false);
  assert.equal(requests[0].url.includes('B2E98AD6F6EB8508DD6A14CFA704BAD7F05F6FB1'),false);
  console.log('PASS breached password: Password123 is rejected using only the first five SHA-1 characters and Add-Padding.');

  sandbox.response='E98AD6F6EB8508DD6A14CFA704BAD7F05F6FB1:0';
  assert.equal(await sandbox.checkPasswordBreach('Password123'),false);
  sandbox.response='0000000000000000000000000000000000000000:17';
  assert.equal(await sandbox.checkPasswordBreach('LongRandomPassword927!'),false);
  console.log('PASS clean password: unmatched suffix and count-zero records are not treated as breached.');

  sandbox.offline=true;
  await assert.rejects(()=>sandbox.checkPasswordBreach('LongRandomPassword927!'),/could not run/);
  console.log('PASS offline check: the check fails closed and does not allow password saving.');

  const updateSource=extract('async function submitPasswordUpdate(e){','function changePassword(){');
  let updates=0,verified=false;
  const updateSandbox={authSession:{user:{id:'user-1'}},FormData:class{constructor(){this.get=k=>({password:'LongPassword123',confirmPassword:'LongPassword123'}[k])}},verifyNewPassword:async()=>verified,getSupabaseClient:async()=>({auth:{updateUser:async()=>{updates++;return {error:null}}}}),closeModal:()=>{},toast:()=>{},authNetworkError:()=>false};
  const update=compile(updateSource,updateSandbox);
  await update({preventDefault(){}});
  assert.equal(updates,0,'Reset/change must not update when the breach check fails.');
  verified=true;
  await update({preventDefault(){}});
  assert.equal(updates,1);
  console.log('PASS password reset/change: Supabase update is blocked when the security check fails and proceeds only after it passes.');

  assert.ok(html.includes("authMode==='signup'&&!(await verifyNewPassword(password))"),'Sign-up must run the breach check.');
  assert.ok(html.includes("authMode==='signin'&&!password"),'Normal sign-in only checks that a password was entered and must not run HIBP.');
  assert.ok(html.includes("This password has appeared in a data breach. Choose a different one."));
  assert.ok(html.includes("headers:{'Add-Padding':'true'}"));
  for(const p of ['index.html','www/index.html','public/index.html'])assert.equal(fs.readFileSync(path.join(root,p),'utf8'),html,p+' must match the tested entrypoint.');
  console.log('PASS auth wiring: sign-up checks, sign-in bypasses, reset/change checks, exact warning and synced app entrypoints.');
}
main().catch(error=>{console.error(error);process.exitCode=1});
