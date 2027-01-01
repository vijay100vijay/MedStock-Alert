'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const app=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const resources=fs.readFileSync(path.join(__dirname,'add-android-resources.js'),'utf8');

function section(start,end){
  const a=app.indexOf(start),b=app.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a,'Missing app source section: '+start);
  return app.slice(a,b);
}

assert.ok(app.includes("const DEFAULT_SUPABASE_CONFIG=Object.freeze({url:'https://arginrgfbqfygtvshhfv.supabase.co'"),'The feature-testing branch must continue using its isolated Auth-Test backend.');
assert.ok(app.includes("function authRedirectUrl(){return shouldUseNativeGoogleOAuth()?'com.medstock.alert://login-callback':window.location.origin}"),'Native Android must keep the registered custom-scheme callback.');
assert.ok(app.includes("signInWithOAuth({provider:'google',options:{redirectTo:nativeRedirectTo,skipBrowserRedirect:true}})"),'Android must request a Google PKCE URL and open it in the secure browser.');
assert.ok(app.includes("client.auth.exchangeCodeForSession(code)"),'Native callback must exchange the PKCE authorization code.');
assert.ok(resources.includes('android:launchMode="singleTask"'),'Android MainActivity must support returning to an existing app instance.');
assert.ok(resources.includes('android:host="login-callback"')&&resources.includes('android:scheme="'), 'Android must register the MedStock OAuth callback host and URL scheme.');
assert.ok(app.includes("let nativeAuthCallbackPromise=null,nativeAuthCallbackKey='';"),'Native callback exchange must be deduplicated.');
assert.ok(app.includes('Google sign-in is not enabled in the connected Supabase project.'),'Provider configuration failures must explain the server-side fix.');
assert.ok(app.includes('Google sign-in redirect is not allowed.'),'Redirect configuration failures must show the required URL setting.');
assert.equal(fs.readFileSync(path.join(__dirname,'..','public','index.html'),'utf8'),app,'public/index.html must match the root app source.');
assert.equal(fs.readFileSync(path.join(__dirname,'..','www','index.html'),'utf8'),app,'www/index.html must match the root app source.');

const helperSource=section('function googleOAuthErrorMessage(error){','  function requireAuthNetwork(){');
const mapError=new Function('authNetworkError',helperSource+';return googleOAuthErrorMessage;')(()=>false);
assert.match(mapError({message:'validation_failed: provider is not enabled'}),/Enable Google under Authentication > Providers/);
assert.match(mapError({message:'redirect_to is not allowed'}),/com\.medstock\.alert:\/\/login-callback/);
assert.match(mapError({message:'PKCE code verifier not found'}),/could not verify this login attempt/i);
assert.match(mapError({message:'access_denied'}),/cancelled/i);
assert.equal(mapError({message:'A test error'}),'A test error');

const callbackSource=section('  function handleNativeAuthCallback(url){','  async function setupNativeDeepLinks(){');
async function runCallbackTests(){
  let exchangeCalls=0,setSessionCalls=0,finishCalls=0,closeCalls=0;
  const notices=[];
  const client={auth:{
    exchangeCodeForSession:async code=>{exchangeCalls++;await new Promise(resolve=>setTimeout(resolve,10));return {error:null}},
    setSession:async session=>{setSessionCalls++;return {error:null}},
    getSession:async()=>({data:{session:{user:{id:'google-user'}}},error:null})
  }};
  const makeHandler=(authClient)=>new Function('finishNativeGoogleOAuth','getSupabaseClient','window','toast','URL','URLSearchParams',
    "let nativeAuthCallbackPromise=null,nativeAuthCallbackKey='';"+callbackSource+";return handleNativeAuthCallback;")(
      ()=>{finishCalls++},async()=>authClient,{MedStockBrowser:{close:async()=>{closeCalls++}}},message=>notices.push(message),URL,URLSearchParams
    );
  const handle=makeHandler(client);
  const uri='com.medstock.alert://login-callback?code=pkce-code-123';
  const both=await Promise.all([handle(uri),handle(uri)]);
  assert.deepEqual(both,[true,true]);
  assert.equal(exchangeCalls,1,'appUrlOpen and getLaunchUrl must never exchange the same code twice.');
  assert.equal(await handle(uri),true);
  assert.equal(exchangeCalls,1,'A duplicate callback after completion must reuse the completed result.');
  assert.equal(finishCalls,1);
  assert.equal(closeCalls,1);
  assert.equal(notices.filter(message=>message.includes('Google sign-in completed')).length,1);
  assert.equal(await handle('https://example.com/not-an-auth-callback'),false);

  const fallback=await handle('com.medstock.alert://login-callback#access_token=a&refresh_token=r');
  assert.equal(fallback,true);
  assert.equal(setSessionCalls,1,'Legacy token callbacks must still restore the local Supabase session.');
  await assert.rejects(handle('com.medstock.alert://login-callback?error=access_denied'),/access_denied/);

  const failingHandle=makeHandler({auth:{
    exchangeCodeForSession:async()=>({error:{message:'PKCE code verifier not found'}}),
    getSession:async()=>({data:{session:{user:{id:'google-user'}}},error:null})
  }});
  await assert.rejects(failingHandle('com.medstock.alert://login-callback?code=pkce-code-fail'),/PKCE code verifier not found/);
  console.log('PASS Google OAuth callbacks: duplicate cold-start delivery exchanges PKCE code once; legacy token callbacks, provider errors and PKCE failures are handled.');
}
runCallbackTests().catch(error=>{console.error(error);process.exitCode=1});
console.log('PASS Google OAuth setup: isolated Auth-Test endpoint, native PKCE redirect, Android intent filter and actionable provider errors.');
