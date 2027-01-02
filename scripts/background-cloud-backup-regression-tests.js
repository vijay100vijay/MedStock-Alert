'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.resolve(__dirname,'..');
const runnerSource=fs.readFileSync(path.join(root,'runners/medstock-cloud-backup.js'),'utf8');
const config=JSON.parse(fs.readFileSync(path.join(root,'capacitor.config.json'),'utf8'));
const app=fs.readFileSync(path.join(root,'www/index.html'),'utf8');
const entry=fs.readFileSync(path.join(root,'scripts/native-bridge-entry.js'),'utf8');
const packageJson=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));

function response(status,body){
  return {ok:status>=200&&status<300,status,async text(){return JSON.stringify(body)}};
}

(async()=>{
  assert.equal(config.plugins.BackgroundRunner.autoStart,true);
  assert.equal(config.plugins.BackgroundRunner.repeat,true);
  assert.equal(config.plugins.BackgroundRunner.interval,1440);
  assert.equal(config.plugins.BackgroundRunner.event,'medstockCloudBackupTick');
  assert.ok(entry.includes("import { BackgroundRunner } from '@capacitor/background-runner'"));
  assert.ok(entry.includes('window.MedStockBackgroundRunner = BackgroundRunner'));
  assert.ok(packageJson.scripts['install:browser-libraries'].includes('@capacitor/background-runner@4.1.0'));
  assert.ok(app.includes('cacheCloudBackupRunnerSession'));
  assert.ok(app.includes('clearCloudBackupRunnerSession'));
  assert.ok(app.includes('CLOUD_SNAPSHOT_MAX_BYTES=50*1024*1024'));
  assert.ok(app.includes('CLOUD_BACKUP_OWNER_KEY'));
  assert.ok(app.includes('Existing local inventory was preserved. A cloud backup also exists'));
  assert.ok(runnerSource.includes('const MAX_RESPONSE_CHARS = 20000'));

  const events={};
  const values=new Map();
  const calls=[];
  const fakeFetch=async(url,options={})=>{
    calls.push({url,options});
    if(url.includes('/auth/v1/token?grant_type=refresh_token')){
      const sent=JSON.parse(options.body);
      assert.equal(sent.refresh_token,'refresh-token-old');
      return response(200,{access_token:'access-token-test',refresh_token:'refresh-token-rotated',user:{id:'google-user-1',app_metadata:{provider:'google'}}});
    }
    if(url.includes('/functions/v1/medstock-daily-cloud-backup')){
      assert.equal(options.headers.Authorization,'Bearer access-token-test');
      assert.deepEqual(JSON.parse(options.body),{period_key:'daily-2027-01-02'});
      return response(200,{created:true,period_key:'daily-2027-01-02'});
    }
    throw new Error('Unexpected network request: '+url);
  };
  const kv={
    get(key){return {value:values.get(key)||''}},
    set(key,value){values.set(key,value)},
    remove(key){values.delete(key)}
  };
  const log={info(){},warn(){},error(){},debug(){}};
  class FixedDate extends Date { constructor(...args){super(...(args.length?args:['2027-01-02T12:00:00.000Z']))} }
  new Function('addEventListener','CapacitorKV','fetch','console','Date','JSON','String','Error','Promise','RegExp','Math',
    runnerSource
  )((name,handler)=>{events[name]=handler},kv,fakeFetch,log,FixedDate,JSON,String,Error,Promise,RegExp,Math);

  let cached;
  await events.medstockCloudBackupCache(value=>{cached=value},error=>{throw new Error(error)},{
    userId:'google-user-1',
    refreshToken:'refresh-token-old',
    supabaseUrl:'https://arginrgfbqfygtvshhfv.supabase.co',
    anonKey:'sb_publishable_test'
  });
  assert.equal(cached.stored,true);
  assert.equal(values.size,1,'Background cache stores only one small session record, not inventory bytes.');
  const stored=JSON.parse([...values.values()][0]);
  assert.equal(stored.userId,'google-user-1');
  assert.equal(stored.refreshToken,'refresh-token-old');

  let result;
  await events.medstockCloudBackupTick(value=>{result=value},error=>{throw new Error(error)});
  assert.equal(result.created,true);
  assert.equal(calls.length,2);
  const rotated=JSON.parse([...values.values()][0]);
  assert.equal(rotated.refreshToken,'refresh-token-rotated','Rotated Supabase refresh token must be saved for the next scheduled run.');

  let cleared;
  events.medstockCloudBackupClear(value=>{cleared=value});
  assert.equal(cleared.cleared,true);
  assert.equal(values.size,0,'Signing out must clear the cached refresh token.');

  console.log('PASS  Background Runner is configured for automatic daily execution');
  console.log('PASS  Headless runner refreshes only the cached Google account and calls the daily backup endpoint');
  console.log('PASS  Rotated refresh token is retained; sign-out clears the cached session');
  console.log('PASS  Inventory bytes are not copied into SharedPreferences');
})().catch(error=>{console.error(error);process.exitCode=1});
