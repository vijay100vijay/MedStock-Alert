const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const root = __dirname;
const port = Number(process.env.PORT || 4173);
const mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.mp4':'video/mp4','.webm':'video/webm','.ico':'image/x-icon'};
const appDataDir = process.env.APPDATA ? path.join(process.env.APPDATA, 'MedStockAlert') : path.join(os.homedir(), '.medstock-alert');
const brevoConfigFile = path.join(appDataDir, 'brevo-config.json');
const whatsappConfigFile = path.join(appDataDir, 'whatsapp-config.json');
const whatsappSnapshotFile = path.join(appDataDir, 'inventory-snapshot.json');
const whatsappSchedulerFile = path.join(appDataDir, 'whatsapp-scheduler-state.json');
const recentSends = [];
let schedulerBusy = false;

const SECURITY_HEADERS = {'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'strict-origin-when-cross-origin','Permissions-Policy':'camera=(), microphone=(), geolocation=()','Cross-Origin-Opener-Policy':'same-origin-allow-popups'};

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...SECURITY_HEADERS});
  res.end(body);
}
function localRequestAllowed(req) {
  const host = String(req.headers.host || '').toLowerCase();
  if (!['localhost:4173','127.0.0.1:4173'].includes(host)) return false;
  const origin = req.headers.origin;
  return !origin || ['http://localhost:4173','http://127.0.0.1:4173'].includes(origin);
}
function readJsonFile(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }
function writeJsonFile(file, data) {
  fs.mkdirSync(appDataDir, {recursive:true});
  fs.writeFileSync(file, JSON.stringify(data, null, 2), {mode:0o600});
  try { fs.chmodSync(file, 0o600); } catch {}
}
function removeFile(file) { try { fs.unlinkSync(file); } catch {} }
function readConfig() { return readJsonFile(brevoConfigFile); }
function writeConfig(config) { writeJsonFile(brevoConfigFile, config); }
function removeConfig() { removeFile(brevoConfigFile); }
function readWhatsAppConfig() { return readJsonFile(whatsappConfigFile); }
function readSnapshot() { return readJsonFile(whatsappSnapshotFile); }
function readSchedulerState() { return readJsonFile(whatsappSchedulerFile) || {alerts:{},daily:{}}; }
function writeSchedulerState(value) { writeJsonFile(whatsappSchedulerFile, value); }
function readBody(req, maxBytes=1024*1024) {
  return new Promise((resolve, reject) => {
    let raw = '', size = 0, failed = false;
    req.on('data', chunk => {
      if (failed) return;
      size += chunk.length;
      if (size > maxBytes) { failed = true; reject(new Error('Request is too large.')); return; }
      raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      if (failed) return;
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch { reject(new Error('Invalid JSON request.')); }
    });
    req.on('error', reject);
  });
}
function validEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '')); }
function emailList(input) {
  const list = Array.isArray(input) ? input : String(input || '').split(/[;,]/);
  return [...new Set(list.map(x => String(x).trim()).filter(Boolean))];
}
function phoneList(input) {
  const list = Array.isArray(input) ? input : String(input || '').split(/[;,\n]/);
  return [...new Set(list.map(x => String(x).replace(/[^\d]/g, '')).filter(x => x.length >= 8 && x.length <= 15))];
}
function validTemplateName(v) { return /^[a-z0-9_]{1,512}$/.test(String(v || '')); }

async function brevoRequest(config, payload) {
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method:'POST', headers:{'accept':'application/json','api-key':config.apiKey,'content-type':'application/json'},
    body:JSON.stringify({sender:{name:'MedStock Alert',email:config.senderEmail},to:payload.to.map(email=>({email})),subject:payload.subject,textContent:payload.textContent,tags:['medstock-alert']})
  });
  let data={}; try { data=await response.json(); } catch {}
  if (!response.ok) throw new Error(String(data.message || data.code || `Brevo returned HTTP ${response.status}`).slice(0,350));
  return data;
}

async function whatsappRequest(config, to, templateName, language, params, document=null) {
  const version = config.graphVersion || 'v26.0';
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(config.phoneNumberId)}/messages`;
  const components=[];
  if (document?.id) {
    components.push({type:'header',parameters:[{type:'document',document:{id:document.id,filename:document.filename||'MedStock_Alert_Daily_Report.txt'}}]});
  }
  components.push({type:'body',parameters:params.map(value=>({type:'text',text:String(value).slice(0,1024)}))});
  const payload = {
    messaging_product:'whatsapp', recipient_type:'individual', to, type:'template',
    template:{name:templateName,language:{code:language||'en_US'},components}
  };
  const response = await fetch(url, {method:'POST',headers:{'Authorization':`Bearer ${config.accessToken}`,'Content-Type':'application/json'},body:JSON.stringify(payload)});
  let data={}; try { data=await response.json(); } catch {}
  if (!response.ok) {
    const detail = data?.error?.message || data?.error?.error_user_msg || `Meta WhatsApp API returned HTTP ${response.status}`;
    throw new Error(String(detail).slice(0,400));
  }
  return {messageId:data?.messages?.[0]?.id || '',data};
}
async function uploadWhatsAppDocument(config, text, filename) {
  if (typeof FormData==='undefined' || typeof Blob==='undefined') throw new Error('WhatsApp report attachments need Node.js 18 or later. Install the current Node.js LTS version, then restart MedStock.');
  const bytes=Buffer.byteLength(String(text),'utf8');
  if(bytes>5*1024*1024) throw new Error('The full daily report is larger than 5 MB. Reduce the inventory size or use Summary-only WhatsApp report mode.');
  const form=new FormData();
  form.append('messaging_product','whatsapp');
  form.append('type','text/plain');
  form.append('file',new Blob([String(text)],{type:'text/plain'}),filename);
  const version=config.graphVersion||'v26.0';
  const url=`https://graph.facebook.com/${version}/${encodeURIComponent(config.phoneNumberId)}/media`;
  const response=await fetch(url,{method:'POST',headers:{'Authorization':`Bearer ${config.accessToken}`},body:form});
  let data={};try{data=await response.json()}catch{}
  if(!response.ok||!data?.id){const detail=data?.error?.message||data?.error?.error_user_msg||`Meta media upload returned HTTP ${response.status}`;throw new Error(String(detail).slice(0,400));}
  return {id:data.id,filename};
}
function localParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(date);
  const p = Object.fromEntries(parts.map(x=>[x.type,x.value]));
  return {date:`${p.year}-${p.month}-${p.day}`,time:`${p.hour}:${p.minute}`,hour:Number(p.hour),minute:Number(p.minute)};
}
function dayDiff(fromDate, toDate) {
  if (!fromDate || !toDate) return null;
  const a=Date.parse(`${fromDate}T00:00:00Z`), b=Date.parse(`${toDate}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b-a)/86400000);
}
function dateKey(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0,10);
  return localParts(d).date;
}
function formatQty(value) { return Number(value || 0).toLocaleString('en-IN',{maximumFractionDigits:2}); }
function getReminderDays(batch) {
  const defaults={'1d':true,'7d':true,'30d':true,'45d':true,'90d':true};
  const settings={...defaults,...(batch.reminderSettings||{})};
  const days=[];
  for (const [key,day] of [['1d',1],['7d',7],['30d',30],['45d',45],['90d',90]]) if (settings[key]) days.push(day);
  const custom=Array.isArray(batch.customReminderDays)?batch.customReminderDays:String(batch.customReminderDays||'').split(',');
  for (const v of custom) { const n=Number(v); if (Number.isInteger(n)&&n>=1&&n<=365) days.push(n); }
  return [...new Set(days)];
}
function productFor(state,batch) { return (state.products||[]).find(p=>p.id===batch.productId) || {name:'Unnamed item',manufacturer:'Not entered'}; }
function compactDailyReport(state, reportDate) {
  state = state || {};
  const products=state.products||[], batches=state.batches||[], movements=state.movements||[], discarded=state.discarded||[], alerts=state.alerts||[];
  const active=batches.filter(b=>b.status!=='inactive');
  const current=active.filter(b=>Number(b.currentQty||0)>0);
  const pending=alerts.filter(a=>a.status==='new');
  const reviewedToday=alerts.filter(a=>a.status!=='new'&&dateKey(a.reviewedAt)===reportDate);
  const low=current.filter(b=>Number(b.currentQty||0)<=Number(b.minStock||state.settings?.lowStockDefault||10));
  const expired=current.filter(b=>b.expiryDate&&dayDiff(reportDate,b.expiryDate)<0);
  const expiring45=current.filter(b=>{const d=dayDiff(reportDate,b.expiryDate);return d!==null&&d>=0&&d<=45;}).sort((a,b)=>String(a.expiryDate).localeCompare(String(b.expiryDate)));
  const thresholdsDueToday=current.filter(b=>getReminderDays(b).includes(dayDiff(reportDate,b.expiryDate)));

  // Quantities are always grouped by unit; strips, boxes and pieces are never added together.
  const byUnit={};
  for (const b of current) { const unit=b.unit||'units'; byUnit[unit]=(byUnit[unit]||0)+Number(b.currentQty||0); }
  const unitSummary=Object.entries(byUnit).sort((a,b)=>a[0].localeCompare(b[0])).map(([u,q])=>`${formatQty(q)} ${u}`).join(', ') || '0 units';

  const todaysMoves=movements.filter(m=>dateKey(m.date)===reportDate);
  const movementLabels={received:'received',dispatched:'dispatched',returned:'returned',discarded:'discarded',damaged:'damaged',transfer:'transferred','adjustment-in':'adjusted in','adjustment_in':'adjusted in','adjustment-out':'adjusted out'};
  const moveGroups={};
  for (const m of todaysMoves) {
    const batch=batches.find(x=>x.id===m.batchId);
    const unit=m.unit||batch?.unit||'units';
    const key=`${m.type||'other'}|${unit}`;
    moveGroups[key]=(moveGroups[key]||0)+Number(m.quantity||0);
  }
  const movementSummary=Object.entries(moveGroups).map(([key,q])=>{
    const [type,unit]=key.split('|'); return `${movementLabels[type]||type} ${formatQty(q)} ${unit}`;
  }).join(', ') || 'no stock movements';

  const todayDiscards=discarded.filter(d=>dateKey(d.date)===reportDate);
  const discardByUnit={};
  for(const d of todayDiscards){const unit=d.unit||batches.find(b=>b.id===d.batchId)?.unit||'units';discardByUnit[unit]=(discardByUnit[unit]||0)+Number(d.quantity||0);}
  const discardSummary=Object.entries(discardByUnit).map(([u,q])=>`${formatQty(q)} ${u}`).join(', ')||'0 units';

  const describeAlert=a=>{
    const b=batches.find(x=>x.id===a.batchId);
    if(!b)return String(a.title||'Inventory alert').slice(0,48);
    const p=productFor(state,b); const d=dayDiff(reportDate,b.expiryDate);
    const remaining=d===null?'':d<0?`${Math.abs(d)}d overdue`:d===0?'expires today':`${d}d left`;
    return `${String(p.name||'Unnamed').slice(0,28)}[${String(b.batchNumber||'no batch').slice(0,12)}] ${remaining} ${formatQty(b.currentQty)}${b.unit||'u'}`;
  };
  const pendingRows=pending.slice().sort((a,b)=>String(a.createdAt||'').localeCompare(String(b.createdAt||''))).map(describeAlert);
  const doneRows=reviewedToday.slice().sort((a,b)=>String(b.reviewedAt||'').localeCompare(String(a.reviewedAt||''))).map(describeAlert);
  const expiryRows=expiring45.slice(0,5).map(b=>{
    const p=productFor(state,b); const d=dayDiff(reportDate,b.expiryDate);
    return `${String(p.name||'Unnamed').slice(0,22)}[${String(b.batchNumber||'—').slice(0,10)}] ${d}d ${formatQty(b.currentQty)}${b.unit||'u'}`;
  });
  const discardRows=todayDiscards.slice(0,3).map(d=>{
    const b=batches.find(x=>x.id===d.batchId); const p=b?productFor(state,b):(products.find(x=>x.id===d.productId)||{name:'Item'});
    return `${String(p.name||'Item').slice(0,20)} ${formatQty(d.quantity)}${d.unit||b?.unit||'u'}:${String(d.reason||'not specified').slice(0,20)}`;
  });

  // One WhatsApp template body is limited in size. Include all major totals first,
  // then fit as many individual pending/done/expiry/disposal details as safely fit.
  const header=`MedStock Alert | Daily report ${reportDate} | ${String(state.settings?.orgName||'Organisation').slice(0,50)}`;
  const stockLine=`Stock: ${products.length} products; ${active.length} active batches; on hand ${unitSummary}; ${active.length-current.length} zero-stock batches.`;
  const statusLine=`Status: ${pending.length} pending alerts; ${reviewedToday.length} reviewed today; ${thresholdsDueToday.length} reminders due today; ${low.length} low-stock; ${expired.length} expired; ${expiring45.length} expiring within 45d.`;
  const activityLine=`Today: ${movementSummary}. Disposals ${todayDiscards.length} record(s), ${discardSummary}.`;
  const lines=[header,stockLine,statusLine,activityLine];
  const sections=[
    ['Pending',pendingRows,3],
    ['Done',doneRows,2],
    ['Expiry watch',expiryRows,3],
    ['Discards',discardRows,2]
  ];
  for (const [label,rows,maxRows] of sections) {
    if(!rows.length) { lines.push(`${label}: none.`); continue; }
    let take=Math.min(rows.length,maxRows);
    let section='';
    while(take>=0) {
      const omitted=rows.length-take;
      section=`${label}: ${rows.slice(0,take).join('; ')}`;
      if(omitted>0)section+=(take?'; ':'')+`+${omitted} more`;
      if((lines.join(' ')+' '+section+'.').length<=880)break;
      take--;
    }
    if(take<0) section=`${label}: ${rows.length} record(s); details in app`;
    if((lines.join(' ')+' '+section+'.').length<=880)lines.push(section+'.');
  }
  lines.push('Full batch and transaction detail: MedStock Alert app.');
  let text=lines.join(' ');
  if (text.length>900) text=text.slice(0,897).replace(/\s+\S*$/,'')+'...';
  return text;
}
function reportParameters(state, reportDate) {
  return [compactDailyReport(state,reportDate)];
}
function safeReportValue(value) {
  const text=String(value===undefined||value===null||value===''?'—':value);
  return text.replace(/[\r\n\t]+/g,' ').replace(/\s{2,}/g,' ').trim();
}
function fullDailyReportText(state, reportDate) {
  state=state||{};
  const products=state.products||[], batches=state.batches||[], movements=state.movements||[], discarded=state.discarded||[], alerts=state.alerts||[], equipment=state.equipment||[];
  const active=batches.filter(b=>b.status!=='inactive');
  const stocked=active.filter(b=>Number(b.currentQty||0)>0);
  const pending=alerts.filter(a=>a.status==='new');
  const done=alerts.filter(a=>a.status!=='new'&&dateKey(a.reviewedAt||a.updatedAt||a.createdAt)===reportDate);
  const low=stocked.filter(b=>Number(b.currentQty||0)<=Number(b.minStock||state.settings?.lowStockDefault||10));
  const expired=stocked.filter(b=>b.expiryDate&&dayDiff(reportDate,b.expiryDate)<0);
  const expiring=stocked.filter(b=>{const d=dayDiff(reportDate,b.expiryDate);return d!==null&&d>=0&&d<=45;}).sort((a,b)=>String(a.expiryDate).localeCompare(String(b.expiryDate)));
  const todaysMoves=movements.filter(m=>dateKey(m.date)===reportDate);
  const todaysDiscards=discarded.filter(d=>dateKey(d.date)===reportDate);
  const byUnit={}; for(const b of stocked){const unit=safeReportValue(b.unit||'units');byUnit[unit]=(byUnit[unit]||0)+Number(b.currentQty||0);}
  const quantityLines=Object.entries(byUnit).sort((a,b)=>a[0].localeCompare(b[0])).map(([u,q])=>`  ${u}: ${formatQty(q)}`);
  const lines=[];
  const org=safeReportValue(state.settings?.orgName||'Organisation');
  lines.push('MEDSTOCK ALERT – DAILY INVENTORY REPORT');
  lines.push(`Organisation: ${org}`);
  lines.push(`Report date: ${reportDate} (Asia/Kolkata)`);
  lines.push(`Generated: ${localParts().date} ${localParts().time} IST`);
  lines.push('');
  lines.push('1. EXECUTIVE SUMMARY');
  lines.push(`Products in catalogue: ${products.length}`);
  lines.push(`Active batches: ${active.length}; batches with stock: ${stocked.length}; zero-stock batches: ${active.length-stocked.length}`);
  lines.push('On-hand quantities by unit:'); lines.push(...(quantityLines.length?quantityLines:['  0 units']));
  lines.push(`Pending alerts: ${pending.length}; reviewed/completed alerts today: ${done.length}`);
  lines.push(`Low-stock batches: ${low.length}; expired batches with stock: ${expired.length}; expiring in 45 days: ${expiring.length}`);
  lines.push(`Stock transactions today: ${todaysMoves.length}; discarded records today: ${todaysDiscards.length}`);
  lines.push('');
  lines.push('2. COMPLETE LIVE STOCK – ONE ROW PER BATCH');
  if(!batches.length) lines.push('No batch records.');
  for(const b of batches.slice().sort((a,b)=>String(a.expiryDate||'').localeCompare(String(b.expiryDate||'')))){
    const p=productFor(state,b),days=b.expiryDate?dayDiff(reportDate,b.expiryDate):null;
    const status=b.status==='inactive'?'Inactive':Number(b.currentQty||0)<=0?'Zero stock':days===null?'No expiry date':days<0?'Expired':days<=7?'Critical':days<=45?'Expiring soon':'Active';
    lines.push(`- Product: ${safeReportValue(p.name)} | Category: ${safeReportValue(p.category)} | Manufacturer: ${safeReportValue(p.manufacturer)} | Brand: ${safeReportValue(p.brand)}`);
    lines.push(`  Batch: ${safeReportValue(b.batchNumber)} | MFG: ${safeReportValue(b.mfgDate)} | EXP: ${safeReportValue(b.expiryDate)} | Remaining days: ${days===null?'—':days}`);
    lines.push(`  Quantity: ${formatQty(b.currentQty)} ${safeReportValue(b.unit||'units')} (opening ${formatQty(b.openingQty)} ${safeReportValue(b.unit||'units')}) | Min stock: ${formatQty(b.minStock)} | Status: ${status}`);
    lines.push(`  Supplier: ${safeReportValue(b.supplier)} | Warehouse: ${safeReportValue(b.warehouse)} | Purchase price/unit: ${safeReportValue(b.purchasePrice)}`);
  }
  lines.push('');
  lines.push('3. PENDING ALERTS');
  if(!pending.length) lines.push('No pending alerts.');
  for(const a of pending){const b=batches.find(x=>x.id===a.batchId),p=b?productFor(state,b):{name:a.title||'Alert'};const days=b?.expiryDate?dayDiff(reportDate,b.expiryDate):null;lines.push(`- ${safeReportValue(p.name)} | Batch: ${safeReportValue(b?.batchNumber)} | EXP: ${safeReportValue(b?.expiryDate)} | ${days===null?'—':days+' days remaining'} | Qty: ${formatQty(b?.currentQty)} ${safeReportValue(b?.unit||'units')} | Alert: ${safeReportValue(a.title||a.stage)} | Created: ${safeReportValue(a.createdAt)}`);}
  lines.push('');
  lines.push('4. REVIEWED / COMPLETED ALERTS TODAY');
  if(!done.length) lines.push('No alerts marked reviewed today.');
  for(const a of done){const b=batches.find(x=>x.id===a.batchId),p=b?productFor(state,b):{name:a.title||'Alert'};lines.push(`- ${safeReportValue(p.name)} | Batch: ${safeReportValue(b?.batchNumber)} | Alert: ${safeReportValue(a.title||a.stage)} | Reviewed: ${safeReportValue(a.reviewedAt||a.updatedAt||a.createdAt)} | Status: ${safeReportValue(a.status)}`);}
  lines.push('');
  lines.push('5. LOW-STOCK BATCHES');
  if(!low.length) lines.push('No low-stock batches.');
  for(const b of low){const p=productFor(state,b);lines.push(`- ${safeReportValue(p.name)} | Batch: ${safeReportValue(b.batchNumber)} | Current: ${formatQty(b.currentQty)} ${safeReportValue(b.unit||'units')} | Minimum: ${formatQty(b.minStock||state.settings?.lowStockDefault||10)} | Warehouse: ${safeReportValue(b.warehouse)}`);}
  lines.push('');
  lines.push('6. EXPIRED AND NEAR-EXPIRY STOCK (45 DAYS)');
  if(!expired.length&&!expiring.length) lines.push('No expired or near-expiry batches with stock.');
  for(const b of [...expired,...expiring]){const p=productFor(state,b),d=dayDiff(reportDate,b.expiryDate);lines.push(`- ${safeReportValue(p.name)} | Batch: ${safeReportValue(b.batchNumber)} | EXP: ${safeReportValue(b.expiryDate)} | ${d<0?Math.abs(d)+' days overdue':d+' days left'} | Qty: ${formatQty(b.currentQty)} ${safeReportValue(b.unit||'units')} | Warehouse: ${safeReportValue(b.warehouse)}`);}
  lines.push('');
  lines.push('7. ALL STOCK MOVEMENTS TODAY');
  if(!todaysMoves.length) lines.push('No stock movements today.');
  for(const m of todaysMoves){const b=batches.find(x=>x.id===m.batchId),p=b?productFor(state,b):(products.find(x=>x.id===m.productId)||{name:'Item'});lines.push(`- ${safeReportValue(m.date)} | ${safeReportValue(m.type)} | ${safeReportValue(p.name)} | Batch: ${safeReportValue(b?.batchNumber)} | Qty: ${formatQty(m.quantity)} ${safeReportValue(m.unit||b?.unit||'units')} | Before: ${formatQty(m.before)} | After: ${formatQty(m.after)} | Reason: ${safeReportValue(m.reason)} | By: ${safeReportValue(m.performedBy)} | Warehouse: ${safeReportValue(m.warehouse||b?.warehouse)}`);}
  lines.push('');
  lines.push('8. ALL DISCARDED / DAMAGED RECORDS TODAY');
  if(!todaysDiscards.length) lines.push('No discarded or damaged stock records today.');
  for(const d of todaysDiscards){const b=batches.find(x=>x.id===d.batchId),p=b?productFor(state,b):(products.find(x=>x.id===d.productId)||{name:'Item'});lines.push(`- Discard date/time: ${safeReportValue(d.date)} | Product: ${safeReportValue(p.name)} | Batch: ${safeReportValue(d.batchNumber||b?.batchNumber)} | Type: ${safeReportValue(d.type||'discarded')} | Qty: ${formatQty(d.quantity)} ${safeReportValue(d.unit||b?.unit||'units')} | Reason: ${safeReportValue(d.reason)} | Before: ${formatQty(d.before)} | After: ${formatQty(d.after)} | By: ${safeReportValue(d.performedBy)} | Warehouse: ${safeReportValue(d.warehouse||b?.warehouse)}`);}
  lines.push('');
  lines.push('9. EQUIPMENT MAINTENANCE / CALIBRATION DUE');
  const dueEquipment=equipment.filter(e=>{const ds=[e.maintenanceDue,e.calibrationDue,e.warrantyExpiry].filter(Boolean);return ds.some(d=>{const n=dayDiff(reportDate,d);return n!==null&&n<=30;});});
  if(!dueEquipment.length) lines.push('No equipment maintenance, calibration or warranty dates due within 30 days.');
  for(const e of dueEquipment){lines.push(`- ${safeReportValue(e.name||e.productName)} | Serial: ${safeReportValue(e.serialNumber)} | Maintenance: ${safeReportValue(e.maintenanceDue)} | Calibration: ${safeReportValue(e.calibrationDue)} | Warranty: ${safeReportValue(e.warrantyExpiry)} | Location: ${safeReportValue(e.location||e.warehouse)}`);}
  lines.push('');
  lines.push('END OF REPORT – MedStock Alert');
  lines.push('This report is generated from the last inventory snapshot synced to the MedStock local server.');
  const report=lines.join('\n');
  if(Buffer.byteLength(report,'utf8')>5*1024*1024) throw new Error('The full daily report exceeds 5 MB. Use Summary-only report mode or reduce the report data size.');
  return report;
}
function whatsappStateLabel(status) { return status==='sent'?'sent':status==='failed'?'failed':status==='partial'?'partially sent':status||'not sent'; }
async function sendToRecipients(config, recipients, templateName, language, params, document=null) {
  const results=[];
  for (const to of recipients) {
    try { const result=await whatsappRequest(config,to,templateName,language,params,document); results.push({to,status:'sent',messageId:result.messageId,attachment:!!document}); }
    catch(e) { results.push({to,status:'failed',error:e.message}); }
  }
  return results;
}
async function sendDailyReport(config, state, date, recipients=config.recipients) {
  const mode=config.dailyReportMode||(config.dailyTemplate==='medstock_daily_report'?'summary':'document');
  if(mode==='summary') {
    return sendToRecipients(config,recipients,config.dailyTemplate||'medstock_daily_report',config.dailyLanguage||'en_US',reportParameters(state,date));
  }
  const filename=`MedStock_Alert_Daily_Report_${date}.txt`;
  try {
    const report=fullDailyReportText(state,date);
    const document=await uploadWhatsAppDocument(config,report,filename);
    const params=[`${date} | ${String(state.settings?.orgName||'Organisation').slice(0,80)}`];
    return await sendToRecipients(config,recipients,config.dailyTemplate||'medstock_daily_report_document',config.dailyLanguage||'en_US',params,document);
  } catch(e) {
    return recipients.map(to=>({to,status:'failed',error:e.message||'Could not prepare or upload the full daily report.',attachment:false}));
  }
}
async function runWhatsAppScheduler() {
  if (schedulerBusy) return;
  schedulerBusy=true;
  try {
    const config=readWhatsAppConfig();
    const snapshot=readSnapshot();
    if (!config?.accessToken || !config?.phoneNumberId || !snapshot?.state) return;
    const now=localParts();
    const recipients=phoneList(config.recipients);
    if (!recipients.length) return;
    const ledger=readSchedulerState();
    ledger.alerts=ledger.alerts||{}; ledger.daily=ledger.daily||{};
    const state=snapshot.state;

    // Threshold notifications are sent once per batch and configured threshold, only on that threshold date.
    if (config.expiryAlertsEnabled && validTemplateName(config.expiryTemplate)) {
      for (const batch of (state.batches||[])) {
        if (batch.status==='inactive' || Number(batch.currentQty||0)<=0 || !batch.expiryDate) continue;
        const days=dayDiff(now.date,batch.expiryDate);
        if (days===null) continue;
        const selectedDays=getReminderDays(batch);
        if (!selectedDays.includes(days)) continue;
        const stageKey=`${batch.id}|${days}d|${now.date}`;
        const stage=ledger.alerts[stageKey]||{recipients:{}};
        stage.recipients=stage.recipients||{};
        const product=productFor(state,batch);
        const params=[state.settings?.orgName||'My Organisation',product.name||'Unnamed item',batch.batchNumber||'Not entered',batch.expiryDate,`${formatQty(batch.currentQty)} ${batch.unit||'units'}`,String(days)];
        for (const to of recipients) {
          const current=stage.recipients[to]||{};
          if (current.status==='sent') continue;
          if (current.lastAttemptAt && Date.now()-Date.parse(current.lastAttemptAt)<30*60*1000) continue;
          if (Number(current.attempts||0)>=3) continue;
          current.attempts=Number(current.attempts||0)+1; current.lastAttemptAt=new Date().toISOString();
          try {
            const r=await whatsappRequest(config,to,config.expiryTemplate||'medstock_expiry_alert',config.expiryLanguage||'en_US',params);
            Object.assign(current,{status:'sent',messageId:r.messageId,sentAt:new Date().toISOString(),error:''});
          } catch(e) { Object.assign(current,{status:'failed',error:e.message}); }
          stage.recipients[to]=current;
        }
        ledger.alerts[stageKey]=stage;
        writeSchedulerState(ledger);
      }
    }

    // One consolidated report per day and recipient, at or after the configured India time.
    if (config.dailyReportEnabled && validTemplateName(config.dailyTemplate) && now.time>=String(config.dailyTime||'18:00')) {
      const dayEntry=ledger.daily[now.date]||{recipients:{}};
      dayEntry.recipients=dayEntry.recipients||{};
      const dueRecipients=[];
      for (const to of recipients) {
        const current=dayEntry.recipients[to]||{};
        if (current.status==='sent') continue;
        if (current.lastAttemptAt && Date.now()-Date.parse(current.lastAttemptAt)<30*60*1000) continue;
        if (Number(current.attempts||0)>=3) continue;
        current.attempts=Number(current.attempts||0)+1; current.lastAttemptAt=new Date().toISOString();
        dayEntry.recipients[to]=current; dueRecipients.push(to);
      }
      ledger.daily[now.date]=dayEntry;
      writeSchedulerState(ledger);
      if(dueRecipients.length){
        const results=await sendDailyReport(config,state,now.date,dueRecipients);
        for(const result of results){
          const current=dayEntry.recipients[result.to]||{};
          Object.assign(current,{status:result.status,messageId:result.messageId||'',sentAt:result.status==='sent'?new Date().toISOString():'',error:result.error||'',attachment:!!result.attachment});
          dayEntry.recipients[result.to]=current;
        }
      }
      dayEntry.updatedAt=new Date().toISOString();
      ledger.daily[now.date]=dayEntry;
      writeSchedulerState(ledger);
    }
  } catch (e) {
    console.error('WhatsApp scheduler error:',e.message);
  } finally { schedulerBusy=false; }
}

async function handleApi(req, res, pathname) {
  if (!localRequestAllowed(req)) return json(res,403,{error:'Local requests only. Open MedStock at http://localhost:4173.'});
  if (req.method==='GET' && pathname==='/api/brevo/status') {
    const c=readConfig(); return json(res,200,{configured:!!(c&&c.apiKey&&c.senderEmail),senderEmail:c?.senderEmail||'',senderName:'MedStock Alert'});
  }
  if (req.method==='GET' && pathname==='/api/whatsapp/status') {
    const c=readWhatsAppConfig(), ledger=readSchedulerState(), now=localParts();
    const daily=ledger.daily?.[now.date];
    const recipientStatuses=Object.values(daily?.recipients||{});
    const sent=recipientStatuses.filter(x=>x.status==='sent').length;
    const failed=recipientStatuses.filter(x=>x.status==='failed').length;
    const lastDay=Object.keys(ledger.daily||{}).sort().pop();
    const lastEntry=lastDay?ledger.daily[lastDay]:null;
    const lastStatuses=Object.values(lastEntry?.recipients||{});
    const reportMode=c?.dailyReportMode||(c?.dailyTemplate==='medstock_daily_report'?'summary':'document');
    const dailyTemplate=c?.dailyTemplate||(reportMode==='summary'?'medstock_daily_report':'medstock_daily_report_document');
    return json(res,200,{configured:!!(c?.accessToken&&c?.phoneNumberId),phoneNumberId:c?.phoneNumberId||'',phoneNumberIdSuffix:c?.phoneNumberId?String(c.phoneNumberId).slice(-4):'',graphVersion:c?.graphVersion||'v26.0',recipients:c?.recipients||[],recipientCount:(c?.recipients||[]).length,expiryTemplate:c?.expiryTemplate||'medstock_expiry_alert',expiryLanguage:c?.expiryLanguage||'en_US',dailyTemplate,dailyReportMode:reportMode,dailyLanguage:c?.dailyLanguage||'en_US',dailyTime:c?.dailyTime||'18:00',expiryAlertsEnabled:!!c?.expiryAlertsEnabled,dailyReportEnabled:!!c?.dailyReportEnabled,optInConfirmed:!!c?.optInConfirmed,lastReportDate:lastDay||'',lastReportStatus:lastStatuses.length?(lastStatuses.every(x=>x.status==='sent')?'sent':lastStatuses.some(x=>x.status==='sent')?'partial':'failed'):'',lastReportError:lastStatuses.find(x=>x.error)?.error||'',todaySent:sent,todayFailed:failed,displayNameNote:'WhatsApp business display name is controlled by Meta and must be approved as MedStock Alert.'});
  }
  if (req.method!=='POST') return json(res,405,{error:'Method not allowed.'});
  let body;
  try { body=await readBody(req, pathname==='/api/whatsapp/snapshot'?5*1024*1024:1024*1024); }
  catch(e) { return json(res,400,{error:e.message}); }

  if (pathname==='/api/whatsapp/snapshot/delete') {
    const origin=String(req.headers.origin||'');
    if(!['http://localhost:4173','http://127.0.0.1:4173'].includes(origin))return json(res,403,{error:'A same-origin local request is required.'});
    removeFile(whatsappSnapshotFile);
    removeFile(whatsappSchedulerFile);
    return json(res,200,{ok:true,message:'Local inventory snapshot and notification scheduler history removed.'});
  }
  if (pathname==='/api/brevo/config') {
    const existing=readConfig(); const apiKey=String(body.apiKey||'').trim()||existing?.apiKey||''; const senderEmail=String(body.senderEmail||'').trim();
    if(!apiKey)return json(res,400,{error:'Enter your Brevo API key.'}); if(!validEmail(senderEmail))return json(res,400,{error:'Enter a valid verified sender email address.'});
    writeConfig({apiKey,senderEmail,senderName:'MedStock Alert',updatedAt:new Date().toISOString()}); return json(res,200,{ok:true,message:'Brevo settings saved outside the public app folder.'});
  }
  if (pathname==='/api/brevo/config/delete') { removeConfig(); return json(res,200,{ok:true,message:'Brevo configuration removed.'}); }
  if (pathname==='/api/brevo/test' || pathname==='/api/brevo/send') {
    const config=readConfig(); if(!config?.apiKey||!config?.senderEmail)return json(res,400,{error:'Brevo is not configured. Save the API key and verified sender first.'});
    const to=emailList(body.to); if(!to.length||to.length>20||to.some(x=>!validEmail(x)))return json(res,400,{error:'Provide between 1 and 20 valid recipient email addresses.'});
    const isTest=pathname==='/api/brevo/test'; const subject=isTest?'MedStock Alert – Brevo test email':String(body.subject||'').trim(); const textContent=isTest?'This is a test email from MedStock Alert. If you received it, your Brevo connection is working.':String(body.textContent||'').trim();
    if(!subject||!textContent||subject.length>180||textContent.length>12000)return json(res,400,{error:'Email subject or message is missing or too long.'});
    const now=Date.now(); while(recentSends.length&&now-recentSends[0]>60000)recentSends.shift(); if(recentSends.length>=15)return json(res,429,{error:'Local safety limit reached: wait one minute before sending more test/alert emails.'}); recentSends.push(now);
    try { const result=await brevoRequest(config,{to,subject,textContent}); return json(res,200,{ok:true,messageId:result.messageId||'',message:isTest?'Brevo accepted the test email.':'Brevo accepted the alert email.'}); }
    catch(e){return json(res,502,{error:e.message||'Brevo request failed.'});}
  }

  if (pathname==='/api/whatsapp/snapshot') {
    if(!body.state||!Array.isArray(body.state.batches)||!Array.isArray(body.state.products))return json(res,400,{error:'A valid MedStock inventory snapshot is required.'});
    writeJsonFile(whatsappSnapshotFile,{state:body.state,syncedAt:new Date().toISOString()});
    return json(res,200,{ok:true,syncedAt:new Date().toISOString()});
  }
  if (pathname==='/api/whatsapp/config') {
    const existing=readWhatsAppConfig();
    const accessToken=String(body.accessToken||'').trim()||existing?.accessToken||'';
    const phoneNumberId=String(body.phoneNumberId||'').trim();
    const graphVersion=String(body.graphVersion||'v26.0').trim();
    const recipients=phoneList(body.recipients);
    const expiryTemplate=String(body.expiryTemplate||'medstock_expiry_alert').trim();
    const dailyReportMode=body.dailyReportMode==='summary'?'summary':'document';
    const defaultDailyTemplate=dailyReportMode==='summary'?'medstock_daily_report':'medstock_daily_report_document';
    const dailyTemplate=String(body.dailyTemplate||defaultDailyTemplate).trim();
    const expiryLanguage=String(body.expiryLanguage||'en_US').trim();
    const dailyLanguage=String(body.dailyLanguage||'en_US').trim();
    const dailyTime=String(body.dailyTime||'18:00').trim();
    const expiryAlertsEnabled=!!body.expiryAlertsEnabled, dailyReportEnabled=!!body.dailyReportEnabled;
    if(!accessToken)return json(res,400,{error:'Enter a Meta WhatsApp access token.'});
    if(!/^\d{5,30}$/.test(phoneNumberId))return json(res,400,{error:'Enter the numeric WhatsApp Phone Number ID from Meta.'});
    if(!/^v\d+\.\d+$/.test(graphVersion))return json(res,400,{error:'Graph API version must look like v26.0.'});
    if(!recipients.length)return json(res,400,{error:'Enter at least one valid recipient number with country code.'});
    if(recipients.length>20)return json(res,400,{error:'For safety, configure no more than 20 WhatsApp recipients in this local prototype.'});
    if((expiryAlertsEnabled||dailyReportEnabled)&&!body.optInConfirmed)return json(res,400,{error:'Confirm that all recipients opted in to receive these WhatsApp messages.'});
    if(!validTemplateName(expiryTemplate)||!validTemplateName(dailyTemplate))return json(res,400,{error:'Template names must use lowercase letters, numbers and underscores only.'});
    if(!/^\d{2}:\d{2}$/.test(dailyTime)||Number(dailyTime.slice(0,2))>23||Number(dailyTime.slice(3,5))>59)return json(res,400,{error:'Daily report time must be a valid 24-hour time.'});
    const config={accessToken,phoneNumberId,graphVersion,recipients,expiryAlertsEnabled,dailyReportEnabled,dailyTime,expiryTemplate,expiryLanguage,dailyTemplate,dailyReportMode,dailyLanguage,optInConfirmed:!!body.optInConfirmed,updatedAt:new Date().toISOString()};
    writeJsonFile(whatsappConfigFile,config);
    return json(res,200,{ok:true,message:'WhatsApp Cloud API settings saved outside the public app folder. The sender name is managed by Meta.'});
  }
  if (pathname==='/api/whatsapp/config/delete') { removeFile(whatsappConfigFile); removeFile(whatsappSchedulerFile); return json(res,200,{ok:true,message:'WhatsApp API configuration removed.'}); }
  if (pathname==='/api/whatsapp/test') {
    const config=readWhatsAppConfig(); if(!config?.accessToken||!config?.phoneNumberId)return json(res,400,{error:'Save WhatsApp API settings first.'});
    if(!config.optInConfirmed)return json(res,400,{error:'Confirm recipient opt-in before sending WhatsApp messages.'});
    const recipients=phoneList(config.recipients); if(!recipients.length)return json(res,400,{error:'No recipient numbers are configured.'});
    try {
      const now=localParts();
      const testState={settings:{orgName:'MedStock Alert Test'},products:[],batches:[],movements:[],discarded:[],alerts:[],equipment:[]};
      const results=await sendDailyReport(config,testState,now.date,[recipients[0]]);
      const result=results[0];
      if(result?.status!=='sent')throw new Error(result?.error||'Meta did not accept the test report.');
      return json(res,200,{ok:true,messageId:result.messageId||'',sent:1,attachment:!!result.attachment,message:result.attachment?'Meta accepted the test report with a TXT document attachment.':'Meta accepted the approved summary template test.'});
    } catch(e) { return json(res,502,{error:e.message||'WhatsApp test failed.'}); }
  }
  if (pathname==='/api/whatsapp/daily-report/preview') {
    const snapshot=readSnapshot();
    if(!snapshot?.state)return json(res,400,{error:'No inventory snapshot is available. Open MedStock and save your records first.'});
    const now=localParts();
    try {
      const report=fullDailyReportText(snapshot.state,now.date);
      return json(res,200,{ok:true,date:now.date,filename:`MedStock_Alert_Daily_Report_${now.date}.txt`,reportText:report,bytes:Buffer.byteLength(report,'utf8')});
    } catch(e) { return json(res,400,{error:e.message||'Could not prepare the full report.'}); }
  }
  if (pathname==='/api/whatsapp/daily-report/send-now') {
    const config=readWhatsAppConfig(), snapshot=readSnapshot();
    if(!config?.accessToken||!config?.phoneNumberId)return json(res,400,{error:'Save WhatsApp API settings first.'});
    if(!config.optInConfirmed)return json(res,400,{error:'Confirm recipient opt-in before sending WhatsApp messages.'});
    if(!snapshot?.state)return json(res,400,{error:'No inventory snapshot is available. Open the dashboard and save your records first.'});
    const now=localParts();
    try {
      const ledger=readSchedulerState(); ledger.daily=ledger.daily||{}; const item=ledger.daily[now.date]||{recipients:{}}; item.recipients=item.recipients||{};
      const configured=phoneList(config.recipients);
      const alreadySent=configured.filter(to=>item.recipients[to]?.status==='sent');
      const pendingRecipients=configured.filter(to=>item.recipients[to]?.status!=='sent');
      if(!pendingRecipients.length)return json(res,200,{ok:true,sent:0,alreadySent:alreadySent.length,failed:0,results:[],message:'Today’s report was already accepted for every configured recipient. Duplicate send prevented.'});
      const results=await sendDailyReport(config,snapshot.state,now.date,pendingRecipients);
      results.forEach(r=>{item.recipients[r.to]={status:r.status,messageId:r.messageId||'',error:r.error||'',attachment:!!r.attachment,sentAt:r.status==='sent'?new Date().toISOString():'',attempts:Number(item.recipients[r.to]?.attempts||0)+1,lastAttemptAt:new Date().toISOString()}}); item.updatedAt=new Date().toISOString(); ledger.daily[now.date]=item; writeSchedulerState(ledger);
      const sent=results.filter(x=>x.status==='sent').length; const failed=results.length-sent;
      return json(res, sent?200:502,{ok:failed===0,sent,alreadySent:alreadySent.length,failed,results,message:sent?'Report accepted by Meta for sending.':'WhatsApp report was not accepted.'});
    } catch(e) { return json(res,502,{error:e.message||'Could not send daily report.'}); }
  }
  return json(res,404,{error:'API endpoint not found.'});
}

http.createServer(async(req,res)=>{
  let pathname;
  try { pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname); }
  catch { res.writeHead(400); return res.end('Bad request'); }
  if(pathname.startsWith('/api/'))return handleApi(req,res,pathname);
  if(pathname==='/')pathname='/index.html';
  const file=path.resolve(root,'.'+pathname);
  if(!file.startsWith(root+path.sep)&&file!==path.join(root,'index.html')){res.writeHead(403);return res.end('Forbidden');}
  if(path.basename(file).startsWith('.')||file===whatsappConfigFile||file===brevoConfigFile||file===whatsappSnapshotFile||file===whatsappSchedulerFile){res.writeHead(403);return res.end('Forbidden');}
  fs.readFile(file,(err,data)=>{if(err){res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});return res.end('File not found');}res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-cache',...SECURITY_HEADERS});res.end(data);});
}).listen(port,'127.0.0.1',()=>{
  console.log(`MedStock Alert is running at http://localhost:${port}`);
  console.log('Brevo and WhatsApp credentials are stored in your Windows user app-data folder outside this project.');
  console.log('The local WhatsApp scheduler needs this server, the computer and internet to remain available at the scheduled time. Full daily reports use one approved document-template message with a TXT attachment.');
  setInterval(runWhatsAppScheduler,30000);
  runWhatsAppScheduler();
});
