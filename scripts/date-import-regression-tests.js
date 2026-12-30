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
const excelImportStart = app.indexOf('function importExcel(e){');
const excelImportEnd = app.indexOf('\\n  let nativeNotificationTimer', excelImportStart);
assert.ok(excelImportStart >= 0 && excelImportEnd > excelImportStart, 'The all-data Excel import path must exist.');
const excelImportSource = app.slice(excelImportStart, excelImportEnd);
assert.ok(excelImportSource.includes("const isCsv=/\\.csv$/i.test(file.name)"), 'importExcel must identify CSV files by extension.');
assert.ok(excelImportSource.includes('const csvRows=isCsv?parseCsvRows(reader.result):null'), 'importExcel must route CSV content through parseCsvRows.');
assert.ok(excelImportSource.includes("if(isCsv)reader.readAsText(file,'utf-8');else reader.readAsArrayBuffer(file)"), 'CSV files must be read as UTF-8 text while XLSX files stay binary.');
assert.ok(excelImportSource.includes('(isCsv?csvRows:rows(wb.SheetNames[0]))'), 'A single-sheet CSV must be imported as batch rows.');

const excelStart = app.indexOf("function excelDate(v,role='expiry'){");
const excelEnd = app.indexOf('function collectExcelBatchReminderRows', excelStart);
assert.ok(excelStart >= 0 && excelEnd > excelStart, 'Excel serial date normaliser must exist.');
const excelSource = app.slice(excelStart, excelEnd);
const normalizeStart = app.indexOf('function normalizeRecordSheetDate(value){');
const normalizeEnd = app.indexOf('function parseRecordRenewals', normalizeStart);
assert.ok(normalizeStart >= 0 && normalizeEnd > normalizeStart, 'Equipment/certificate sheet date normaliser must exist.');
const normalizeSource = app.slice(normalizeStart, normalizeEnd);
const serial = Math.round((Date.UTC(2027, 2, 5) - Date.UTC(1899, 11, 30)) / 86400000);

const parseCsvRows = new Function(parserSource + ';return parseCsvRows;')();
const parsedCsv = parseCsvRows('Product Name,Batch Number,Expiry Date' + String.fromCharCode(13, 10) + 'Paracetamol,LOT-1,05/03/2027');
assert.equal(parsedCsv[0]['Expiry Date'], '05/03/2027', 'CSV parser must preserve day-first date text.');
assert.equal(parsedCsv[0]['Product Name'], 'Paracetamol', 'CSV batch fixture must retain its product name.');

function runTimezone(timezone) {
  const childCode = [
    "'use strict';",
    "const assert=require('node:assert/strict');",
    "function iso(date){return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');}",
    "const excelDate=new Function('iso','window',"+JSON.stringify(excelSource)+"+';return excelDate;')(iso,{XLSX:null});",
    "const serial="+String(serial)+";",
    "const parseCsvRows=new Function("+JSON.stringify(parserSource)+"+';return parseCsvRows;')();",
    "const csvRows=parseCsvRows('Product Name,Batch Number,Expiry Date\\\\r\\\\nParacetamol,LOT-1,05/03/2027');",
    "assert.equal(excelDate(csvRows[0]['Expiry Date']),'2027-03-05','importExcel CSV date must be stored as 2027-03-05 in '+process.env.TZ);",
    "assert.equal(excelDate(serial),'2027-03-05','Excel serial must remain 5 March 2027 in '+process.env.TZ);",
    "assert.equal(excelDate('05/03/2027'),'2027-03-05','DD/MM/YYYY text must remain 5 March in '+process.env.TZ);",
    "assert.equal(excelDate('03/05/2027'),'2027-05-03','Ambiguous slash dates must remain DD/MM/YYYY in '+process.env.TZ);",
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
