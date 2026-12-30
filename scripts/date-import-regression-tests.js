'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const app = read('index.html');
assert.equal(app, read('public/index.html'), 'public HTML must mirror canonical app source.');
assert.equal(app, read('www/index.html'), 'www HTML must mirror canonical app source.');

const workbookCalls = app.split('XLSX.read(').length - 1;
assert.equal(workbookCalls, 3, 'All three app workbook import paths must be checked.');
assert.equal(app.includes('cellDates:true'), false, 'No XLSX.read call may enable cellDates; Excel dates must remain serial numbers.');
const readCallOptions = app.match(/XLSX\.read\([^;]*?\)/g) || [];
assert.equal(readCallOptions.length, workbookCalls, 'Every application XLSX.read call must be located.');
for (const call of readCallOptions) {
  assert.ok(call.includes("type:'array'"), 'Workbook reads must retain array input mode.');
  assert.ok(!call.includes('cellDates'), 'Workbook date cells must stay numeric.');
}

const parserStart = app.indexOf('function parseCsvRows(text){');
const parserEnd = app.indexOf('function parseImportNumber', parserStart);
assert.ok(parserStart >= 0 && parserEnd > parserStart, 'The app CSV parser must be available.');
const parserSource = app.slice(parserStart, parserEnd);
const liveStart = app.indexOf('function importLiveStock(e){');
const liveEnd = app.indexOf('function excelDate(v,role=', liveStart);
assert.ok(liveStart >= 0 && liveEnd > liveStart, 'The live-stock import path must exist.');
const liveImportSource = app.slice(liveStart, liveEnd);
assert.ok(liveImportSource.includes('if(isCsv){rows=parseCsvRows(reader.result)}'), 'CSV imports must use parseCsvRows instead of browser locale date parsing.');

const excelStart = app.indexOf("function excelDate(v,role='expiry'){");
const excelEnd = app.indexOf('function collectExcelBatchReminderRows', excelStart);
assert.ok(excelStart >= 0 && excelEnd > excelStart, 'Excel serial date normaliser must exist.');
const excelSource = app.slice(excelStart, excelEnd);
const normalizeStart = app.indexOf('function normalizeRecordSheetDate(value){');
const normalizeEnd = app.indexOf('function parseRecordRenewals', normalizeStart);
assert.ok(normalizeStart >= 0 && normalizeEnd > normalizeStart, 'Equipment/certificate sheet date normaliser must exist.');
const normalizeSource = app.slice(normalizeStart, normalizeEnd);
const serial = Math.round((Date.UTC(2027, 2, 5) - Date.UTC(1899, 11, 30)) / 86400000);

function runTimezone(timezone) {
  const childCode = [
    "'use strict';",
    "const assert=require('node:assert/strict');",
    "function iso(date){return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');}",
    "const excelDate=new Function('iso','window',"+JSON.stringify(excelSource)+"+';return excelDate;')(iso,{XLSX:null});",
    "const parseCsvRows=new Function("+JSON.stringify(parserSource)+"+';return parseCsvRows;')();",
    "const serial="+String(serial)+";",
    "assert.equal(excelDate(serial),'2027-03-05','Excel serial must remain 5 March 2027 in '+process.env.TZ);",
    "assert.equal(excelDate('05/03/2027'),'2027-03-05','DD/MM/YYYY text must remain 5 March in '+process.env.TZ);",
    "assert.equal(excelDate('03/05/2027'),'2027-05-03','Ambiguous slash dates must remain DD/MM/YYYY in '+process.env.TZ);",
    "const rows=parseCsvRows('Product Name,Batch Number,Expiry Date'+String.fromCharCode(13,10)+'Paracetamol,LOT-1,05/03/2027');",
    "assert.equal(rows[0]['Expiry Date'],'05/03/2027');",
    "assert.equal(excelDate(rows[0]['Expiry Date']),'2027-03-05','CSV parser output must store the exact DD/MM/YYYY calendar date.');",
    "const normalize=new Function('excelDate','isValidEquipmentDate',"+JSON.stringify(normalizeSource)+"+';return normalizeRecordSheetDate;')((value)=>excelDate(value),value=>String(value).length===10&&String(value)[4]==='-'&&String(value)[7]==='-');",
    "assert.equal(normalize(serial),'2027-03-05','Equipment/certificate sheet dates must use Excel serial conversion.');",
    "console.log('PASS timezone '+process.env.TZ+' Excel serial and CSV date checks');"
  ].join("\n");
  const result = spawnSync(process.execPath, ['-e', childCode], {
    cwd: root,
    env: { ...process.env, TZ: timezone },
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true
  });
  assert.equal(result.error, undefined, timezone + ' test process must launch: ' + (result.error?.message || ''));
  assert.equal(result.status, 0, timezone + ' date tests must pass.\n' + result.stdout + '\n' + result.stderr);
  process.stdout.write(result.stdout);
}
runTimezone('Asia/Kolkata');
runTimezone('America/Los_Angeles');
console.log('PASS all XLSX reads preserve numeric serials; CSV and equipment/certificate date conversion is timezone-safe.');
