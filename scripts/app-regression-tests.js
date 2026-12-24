'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function extractFunction(startMarker, endMarker) {
  const start = html.indexOf(startMarker);
  const end = html.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, 'Could not find function block: ' + startMarker);
  return html.slice(start, end).trim();
}
function indiaTodayISO() {
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const get = name => parts.find(part => part.type === name).value;
  return get('year')+'-'+get('month')+'-'+get('day');
}
function iso(date) { return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0'); }
function dateObj(value) { const parts=String(value).split('-').map(Number);return new Date(parts[0],parts[1]-1,parts[2]); }
function daysBetween(from,to) { return Math.round((to.getTime()-from.getTime())/86400000); }
const dayLabel=n=>Math.abs(Number(n))+' '+(Math.abs(Number(n))===1?'day':'days');

async function testDates() {
  const excelSource=extractFunction("function excelDate(v,role='expiry')","\n  function ");
  const excelDate=new Function('iso','window',excelSource+'; return excelDate;')(iso,{XLSX:null});
  assert.equal(excelDate('05/03/2027'),'2027-03-05');
  assert.equal(excelDate('31/12/2027'),'2027-12-31');
  assert.equal(excelDate('03-2027'),'2027-03-31');
  assert.equal(excelDate('2027-03'),'2027-03-31');
  assert.equal(excelDate('03/2027','start'),'2027-03-01');
  assert.equal(excelDate('31/02/2027'),'');
  const saneSource=extractFunction("function isSaneInventoryDate(expiry,mfg='')","\n  const money=");
  const sane=new Function('todayISO',saneSource+'; return isSaneInventoryDate;')(()=>indiaTodayISO());
  assert.equal(sane('2207-12-31'),false);
  assert.equal(sane('2027-01-01',indiaTodayISO()),true);
  assert.equal(sane('2027-01-01','2027-02-01'),false);
  const futureMfg=iso(new Date(Date.now()+10*86400000));
  assert.equal(sane('2027-12-31',futureMfg),false);
}

async function testCatchUpAlerts() {
  const source=extractFunction("function getAlertStages(batch){","\n  function generateAlerts()");
  const today=indiaTodayISO(),remaining=batch=>daysBetween(dateObj(today),dateObj(batch.expiryDate));
  let prefs={'1d':false,'7d':false,'30d':false,'45d':false,'90d':false};
  const state={alerts:[]};
  const stages=new Function('remainingDays','dateObj','todayISO','reminderSettingsFor','state','iso','dayLabel',source+'; return getAlertStages;')(
    remaining,dateObj,()=>today,()=>prefs,state,iso,dayLabel
  );
  const urgentDate=iso(new Date(dateObj(today).getTime()+5*86400000));
  assert.ok(stages({id:'urgent',expiryDate:urgentDate,currentQty:25,status:'active'}).some(x=>x.key==='urgent7'));
  const expiredDate=iso(new Date(dateObj(today).getTime()-86400000));
  assert.ok(stages({id:'expired',expiryDate:expiredDate,currentQty:5,status:'active'}).some(x=>x.key==='expired'));
  prefs={'1d':true,'7d':true,'30d':true,'45d':true,'90d':true};
  const longDate=iso(new Date(dateObj(today).getTime()+40*86400000));
  assert.ok(stages({id:'missed',expiryDate:longDate,currentQty:5,status:'active'}).some(x=>x.key==='catchup'));
}

async function testNativeReminderGrouping() {
  const source=extractFunction("async function scheduleNativeExpiryNotifications(){","\n  async function disableDeviceNotifications()");
  const storage=new Map(),localStorage={getItem:k=>storage.has(k)?storage.get(k):null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};
  let scheduled=[];
  const plugin={checkPermissions:async()=>({display:'granted'}),cancel:async()=>({}),schedule:async options=>{scheduled=options.notifications;return {}}};
  const expiry=iso(new Date(dateObj(indiaTodayISO()).getTime()+14*86400000));
  const state={settings:{deviceNotificationsEnabled:true},batches:Array.from({length:500},(_,i)=>({id:'b'+i,productId:'p'+i,batchNumber:'LOT-'+i,expiryDate:expiry,currentQty:100,unit:'strips',status:'active'}))};
  const preferences=()=>({'1d':true,'7d':true,'30d':true,'45d':true,'90d':true});
  const productOf=b=>({name:'Medicine '+b.id});
  const nativeNotificationId=(key,used)=>{let hash=2166136261;for(let i=0;i<key.length;i++){hash^=key.charCodeAt(i);hash=Math.imul(hash,16777619)}let id=(hash>>>0)&0x7fffffff;if(!id)id=1;while(used.has(id))id=id>=2147483646?1:id+1;used.add(id);return id};
  const scheduler=new Function('getNativeLocalNotifications','state','todayISO','daysBetween','dateObj','reminderSettingsFor','productOf','dayLabel','iso','localStorage','NATIVE_NOTIFICATION_IDS_KEY','nativeNotificationId',
    source+'; return scheduleNativeExpiryNotifications;')(()=>plugin,state,indiaTodayISO,daysBetween,dateObj,preferences,productOf,dayLabel,iso,localStorage,'test-ids',nativeNotificationId);
  await scheduler();
  const digests=scheduled.filter(item=>item.extra&&item.extra.date);
  assert.ok(digests.length<=5,'500 batches sharing an expiry must create a handful of date digests, not 500 notifications');
  assert.ok(digests.some(item=>item.extra.batchCount===500),'A digest must include all 500 batches');
  assert.ok(scheduled.some(item=>item.extra&&item.extra.stage==='daily-review'));
  assert.equal(new Set(scheduled.map(item=>item.id)).size,scheduled.length,'Notification IDs must be unique');
}

async function testCsvParser() {
  const source=extractFunction("function parseCsvRows(text){","\n  function importLiveStock");
  const parse=new Function(source+'; return parseCsvRows;')();
  const rows=parse('Product Name,Batch Number,Reason\r\nParacetamol,PCM-01,"Damaged ""carton"", seal"');
  assert.equal(rows[0]['Product Name'],'Paracetamol');
  assert.equal(rows[0]['Batch Number'],'PCM-01');
  assert.equal(rows[0].Reason,'Damaged "carton", seal');
}

async function testSafetyGuards() {
  assert.ok(html.includes('EXPIRED STOCK: receiving, returning, dispatching or issuing this batch is blocked.'));
  assert.ok(html.includes('FEFO warning:'));
  assert.ok(html.includes("b.status='inactive'"));
  assert.ok(html.includes('This batch still has '));
  assert.ok(html.includes("const badKeys=new Set(['__proto__','prototype','constructor'])"));
  assert.ok(html.includes('Cloud conflict detected. Automatic upload stopped'));
  assert.ok(html.includes('Demo data is disabled once real inventory exists'));
  assert.ok(!html.includes('signInWithPassword(')&&!html.includes('signInWithOtp('));
  assert.ok(html.includes('src="media/medstock-app-tour.mp4"'));
}

(async()=>{
  const tests=[
    ['Indian date and month/year parsing',testDates],
    ['Urgent, expired and missed reminder alerts',testCatchUpAlerts],
    ['500-batch Android reminder grouping',testNativeReminderGrouping],
    ['Offline CSV parsing',testCsvParser],
    ['Medicine safety and security guards',testSafetyGuards]
  ];
  for(const [name,test] of tests){await test();process.stdout.write('PASS  '+name+'\\n')}
  process.stdout.write('All MedStock regression tests passed.\\n');
})().catch(error=>{process.stderr.write('FAIL  '+(error.stack||error.message||error)+'\\n');process.exitCode=1});
