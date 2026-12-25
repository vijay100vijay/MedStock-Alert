'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function extract(start, end) {
  const a = html.indexOf(start);
  const b = html.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, 'Missing app source: ' + start);
  return html.slice(a, b).trim();
}

function todayISO() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const get = key => parts.find(part => part.type === key).value;
  return get('year') + '-' + get('month') + '-' + get('day');
}
function dateObj(value) {
  const [year, month, day] = String(value).split('-').map(Number);
  return new Date(year, month - 1, day);
}
function iso(date) {
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
}
function daysBetween(a, b) {
  return Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) -
    Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
}
function yesterdayISO() {
  const date = dateObj(todayISO());
  date.setDate(date.getDate() - 1);
  return iso(date);
}
const quantityCore = extract('const MAX_BATCH_QUANTITY=1000000;', 'const CUSTOM_REMINDER_MIN_DAYS');
const reminderHelpers = extract('const CUSTOM_REMINDER_MIN_DAYS', 'function movement(batch,type,qty,reason,extra={})');

function testReturnQuantityLimit() {
  const movementSource = extract('function movement(batch,type,qty,reason,extra={})', 'const nav=');
  const state = { movements: [] };
  const messages = [];
  let nextId = 0;
  const move = new Function(
    'remainingDays', 'toast', 'state', 'uid', 'currentOperator', 'authSession',
    'isExpiryQuarantineWarehouse',
    quantityCore + movementSource + '; return movement;'
  )(
    () => 30,
    message => messages.push(message),
    state,
    () => 'mv-' + (++nextId),
    () => 'QA tester',
    null,
    () => true
  );
  const batch = {
    id: 'batch-1', productId: 'product-1', batchNumber: 'LOT-RETURN',
    currentQty: 5, openingQty: 5, minStock: 1, unit: 'strips',
    expiryDate: '2027-12-31', status: 'active'
  };

  assert.equal(move(batch, 'dispatched', 5, 'QA dispatch'), true);
  assert.equal(batch.currentQty, 0);
  assert.equal(state.movements.length, 1);

  assert.equal(move(batch, 'returned', 999, 'QA oversized return'), false);
  assert.equal(batch.currentQty, 0, 'Rejected return must not change stock.');
  assert.equal(state.movements.length, 1, 'Rejected return must not add history.');

  assert.equal(move(batch, 'returned', 3, 'QA partial return'), true);
  assert.equal(batch.currentQty, 3);
  assert.equal(move(batch, 'returned', 3, 'QA excessive second return'), false);
  assert.equal(batch.currentQty, 3);
  assert.equal(state.movements.length, 2);

  assert.equal(move(batch, 'returned', 2, 'QA final return'), true);
  assert.equal(batch.currentQty, 5);
  assert.equal(move(batch, 'returned', 1, 'QA return after full balance'), false);
  assert.equal(batch.currentQty, 5);
  assert.equal(state.movements.length, 3);
  assert.ok(messages.some(message => message.includes('still available to return')));

  const validatorSource = extract('function validateBackupPayload(root){', 'function restoreBackup(e)');
  const saneSource = extract("function isSaneInventoryDate(expiry,mfg='')", 'const money=');
  const sane = new Function('todayISO', saneSource + '; return isSaneInventoryDate;')(todayISO);
  const validate = new Function(
    'isSaneInventoryDate',
    quantityCore + reminderHelpers + validatorSource + '; return validateBackupPayload;'
  )(sane);
  const restored = validate({
    data: {
      products: [{ id: 'product-1', name: 'QA medicine' }],
      batches: [{ ...batch }],
      movements: state.movements.map(item => ({ ...item })),
      discarded: [], alerts: [], equipment: [], settings: {}
    }
  });
  const restoredState = { movements: restored.movements };
  const afterRestore = { ...restored.batches[0] };
  const restoredMove = new Function(
    'remainingDays', 'toast', 'state', 'uid', 'currentOperator', 'authSession',
    'isExpiryQuarantineWarehouse',
    quantityCore + movementSource + '; return movement;'
  )(() => 30, () => {}, restoredState, () => 'restored-extra', () => 'QA tester', null, () => true);
  assert.equal(restoredMove(afterRestore, 'returned', 1, 'after restore'), false,
    'Return limit must still apply after restoring dispatch/return history.');
  assert.equal(afterRestore.currentQty, 5);
  process.stdout.write('PASS Issue 5: returns cannot exceed dispatched-minus-already-returned; rejects are non-mutating and the limit survives restore.\n');
}

function makeExpiredBatchState() {
  return { settings: { customCategories: [] }, products: [], batches: [], movements: [] };
}

function createAddStockSubmit(confirmFn, state, saveCounter, messages) {
  const source = extract('function submitAddStock(e){', 'function stockActionModal(id)');
  class FormDataMock {
    constructor(form) { this.fields = form.fields; }
    get(key) { return this.fields[key] ?? ''; }
    has(key) { return Object.prototype.hasOwnProperty.call(this.fields, key) && this.fields[key] !== false; }
  }
  const factory = new Function(
    'FormData', 'state', 'excelDate', 'isSaneInventoryDate', 'toast', 'uid', 'save',
    'closeModal', 'nav', 'currentOperator', 'authSession', 'confirm',
    'daysBetween', 'dateObj', 'todayISO',
    quantityCore + reminderHelpers + source + '; return submitAddStock;'
  );
  return factory(
    FormDataMock, state, value => value, () => true,
    message => messages.push(message), () => 'qa-batch-' + saveCounter.value,
    () => { saveCounter.value++; return true; },
    () => {}, () => {}, () => 'QA tester', null, confirmFn,
    daysBetween, dateObj, todayISO
  );
}

function testExpiredBatchSaveWarning() {
  const expired = yesterdayISO();
  const makeEvent = () => ({
    preventDefault() {},
    target: {
      fields: {
        name: 'QA expired medicine', manufacturer: 'QA Labs', form: '500 mg tablet',
        batchNumber: 'EXPIRED-QA', expiryDate: expired, expiryMonthYear: '',
        mfgDate: '', quantity: '10', unit: 'strips', minStock: '0',
        purchasePrice: '1', warehouse: 'QA quarantine', customReminderDays: '',
        reminder_1d: true, reminder_7d: true, reminder_30d: true,
        reminder_45d: true, reminder_90d: true
      },
      querySelector() { return { focus() {} }; }
    }
  });

  const cancelState = makeExpiredBatchState();
  const cancelMessages = [];
  const cancelSaves = { value: 0 };
  let cancelPrompts = 0;
  const cancelSubmit = createAddStockSubmit(() => { cancelPrompts++; return false; }, cancelState, cancelSaves, cancelMessages);
  cancelSubmit(makeEvent());
  assert.equal(cancelPrompts, 1, 'Expired batch form must ask for confirmation.');
  assert.equal(cancelSaves.value, 0, 'Cancelling must not save.');
  assert.equal(cancelState.products.length, 0);
  assert.equal(cancelState.batches.length, 0);

  const acceptState = makeExpiredBatchState();
  const acceptMessages = [];
  const acceptSaves = { value: 0 };
  let acceptPrompts = 0;
  const acceptSubmit = createAddStockSubmit(() => { acceptPrompts++; return true; }, acceptState, acceptSaves, acceptMessages);
  acceptSubmit(makeEvent());
  assert.equal(acceptPrompts, 1);
  assert.equal(acceptSaves.value, 1, 'Saving is allowed only after explicit confirmation.');
  assert.equal(acceptState.batches.length, 1);
  assert.equal(acceptState.batches[0].expiryDate, expired);
  process.stdout.write('PASS Issue 6: adding expired stock prompts first; cancel leaves inventory unchanged and confirmation records it.\n');
}

function testExpiredImportAndRestoreWarnings() {
  const expired = yesterdayISO();

  // CSV live-stock import: initial file confirmation followed by an expired-stock warning.
  const liveSource = extract('function importLiveStock(e){', 'function excelDate');
  const liveMessages = [];
  const liveState = { settings: { userName: 'QA' }, products: [], batches: [], movements: [], discarded: [], alerts: [], equipment: [] };
  const liveRow = {
    'Product Name': 'QA expired medicine', Manufacturer: 'QA Labs',
    'Form / Model': '500 mg tablet', 'Batch Number': 'CSV-EXPIRED',
    'Expiry Date': expired, 'Current Quantity': '10', Unit: 'strips'
  };
  const liveConfirm = [];
  class CsvReader {
    readAsText() { this.result = 'QA CSV'; this.onload(); }
  }
  const liveFactory = new Function(
    'FileReader', 'state', 'window', 'confirm', 'parseCsvRows', 'parseImportNumber',
    'excelDate', 'isSaneInventoryDate', 'uid', 'movement', 'save', 'render', 'toast',
    'console', 'todayISO', 'daysBetween', 'dateObj', 'showImportSkippedRows', 'ensureXlsx',
    'defaultState',
    'let cloudApplying=false;' + quantityCore + reminderHelpers + liveSource +
    '; return {importLiveStock, getCloudApplying:()=>cloudApplying};'
  );
  const liveApi = liveFactory(
    CsvReader, liveState, { XLSX: null },
    () => { liveConfirm.push(true); return liveConfirm.length === 1; },
    () => [liveRow], () => 10, value => value, () => true, () => 'csv-batch',
    () => true, () => { throw new Error('Expired import should have been cancelled before save.'); },
    () => {}, message => liveMessages.push(message), { error() {} },
    todayISO, daysBetween, dateObj, () => {}, () => {}, () => ({ settings: {} })
  );
  liveApi.importLiveStock({ target: { files: [{ name: 'qa-expired.csv' }], value: 'selected' } });
  assert.equal(liveConfirm.length, 2, 'CSV import must show the separate expired-stock confirmation.');
  assert.equal(liveState.products.length, 0);
  assert.equal(liveState.batches.length, 0);
  assert.equal(liveApi.getCloudApplying(), false, 'Cancelling an expired import must restore the cloud-apply flag.');

  // XLSX import: expired-row confirmation occurs before replace/merge mutates state.
  const excelSource = extract('function importExcel(e){', 'let nativeNotificationTimer');
  const excelState = { settings: {}, products: [], batches: [], movements: [], discarded: [], alerts: [], equipment: [] };
  const excelRow = {
    productName: 'QA expired medicine', manufacturer: 'QA Labs',
    form: '500 mg tablet', batchNumber: 'XLSX-EXPIRED', expiryDate: expired,
    openingQty: 10, currentQty: 10, minStock: 0, unit: 'strips'
  };
  const workbook = { SheetNames: ['Batches'], Sheets: { Batches: {} } };
  const XLSX = {
    read: () => workbook,
    utils: { sheet_to_json: () => [excelRow] }
  };
  let excelPrompts = 0;
  let excelSaves = 0;
  class XlsxReader {
    readAsArrayBuffer() { this.result = new Uint8Array([1]).buffer; this.onload(); }
  }
  const excelFactory = new Function(
    'FileReader','state','window','XLSX','confirm','excelDate','isSaneInventoryDate','uid','save','render','toast','console','$','defaultState','daysBetween','dateObj','todayISO',
    quantityCore + reminderHelpers + excelSource + '; return importExcel;'
  );
  const importExcel = excelFactory(
    XlsxReader, excelState, { XLSX }, XLSX, () => { excelPrompts++; return false; },
    value => value, () => true, () => 'xlsx-batch',
    () => { excelSaves++; return true; }, () => {}, () => {}, { error() {} },
    () => ({ value: 'merge' }), () => ({ settings: {}, products: [], batches: [], movements: [], discarded: [], alerts: [], equipment: [] }), daysBetween, dateObj, todayISO
  );
  importExcel({ target: { files: [{ name: 'qa-expired.xlsx', size: 1 }], value: 'selected' } });
  assert.equal(excelPrompts, 1, 'Excel import must ask about expired batches.');
  assert.equal(excelSaves, 0, 'Cancelled Excel import must not save.');
  assert.equal(excelState.products.length, 0);
  assert.equal(excelState.batches.length, 0);

  // JSON restore: warning must happen before the usual restore confirmation or mutation.
  const validatorSource = extract('function validateBackupPayload(root){', 'function restoreBackup(e)');
  const restoreSource = extract('function restoreBackup(e){', 'function csvCell(v)');
  const saneSource = extract("function isSaneInventoryDate(expiry,mfg='')", 'const money=');
  const sane = new Function('todayISO', saneSource + '; return isSaneInventoryDate;')(todayISO);
  const validator = new Function(
    'isSaneInventoryDate',
    quantityCore + reminderHelpers + validatorSource + '; return validateBackupPayload;'
  )(sane);
  const backup = JSON.stringify({
    data: {
      products: [{ id: 'p1', name: 'QA expired medicine' }],
      batches: [{
        id: 'b1', productId: 'p1', batchNumber: 'JSON-EXPIRED',
        expiryDate: expired, mfgDate: '', currentQty: 10, openingQty: 10,
        minStock: 0, purchasePrice: 1, unit: 'strips'
      }],
      movements: [], discarded: [], alerts: [], equipment: [], settings: {}
    }
  });

  function makeRestore(confirmResults) {
    let dataRecoveryRequired = false;
    let recoveryWriteAllowed = false;
    let state = { settings: {}, products: [{ id: 'old', name: 'Keep this' }], batches: [], movements: [], discarded: [], alerts: [], equipment: [] };
    let saves = 0;
    const prompts = [];
    const notices = [];
    const store = new Map([['medstock-alert-v1', 'OLD DATA']]);
    const localStorage = { setItem: (k, v) => store.set(k, String(v)), getItem: k => store.get(k) || null };
    class RestoreReader {
      readAsText() { this.result = backup; this.onload(); }
    }
    let confirmIndex = 0;
    const restore = new Function(
      'FileReader', 'state', 'dataRecoveryRequired', 'recoveryWriteAllowed',
      'localStorage', 'confirm', 'defaultState', 'save', 'render', 'toast',
      'closeModal', 'initAuth', 'console', 'validateBackupPayload',
      'daysBetween', 'dateObj', 'todayISO',
      "const KEY='medstock-alert-v1';" + restoreSource + '; return restoreBackup;'
    );
    const stateBox = { value: state };
    const run = restore(
      RestoreReader,
      stateBox.value,
      dataRecoveryRequired,
      recoveryWriteAllowed,
      localStorage,
      message => {
        prompts.push(message);
        const value = confirmResults[confirmIndex++];
        return value === undefined ? true : value;
      },
      () => ({ settings: {}, products: [], batches: [], movements: [], discarded: [], alerts: [], equipment: [] }),
      () => { saves++; return true; },
      () => {},
      message => notices.push(message),
      () => {},
      () => {},
      { error() {} },
      validator,
      daysBetween,
      dateObj,
      todayISO
    );
    run({ target: { files: [{ size: backup.length }], value: 'selected' } });
    return { prompts, notices, saves, store };
  }

  const cancelled = makeRestore([false]);
  assert.equal(cancelled.prompts.length, 1, 'Expired JSON backup must be identified before normal restore confirmation.');
  assert.equal(cancelled.saves, 0, 'Cancelling expired restore must not save.');
  assert.equal(cancelled.store.get('medstock-alert-v1'), 'OLD DATA');

  process.stdout.write('PASS Issue 6: expired CSV, XLSX and JSON backup imports prompt and cancellation prevents saving.\n');
}

function testBackupGeneratorSource() {
  const generator = fs.readFileSync(path.join(root, 'scripts', 'add-android-resources.js'), 'utf8');
  const verifier = fs.readFileSync(path.join(root, 'scripts', 'verify-android-backup-settings.js'), 'utf8');
  assert.ok(generator.includes("setApplicationAttribute('allowBackup', 'false')"));
  assert.ok(generator.includes("setApplicationAttribute('fullBackupContent', '@xml/medstock_backup_rules')"));
  assert.ok(generator.includes("setApplicationAttribute('dataExtractionRules', '@xml/medstock_data_extraction_rules')"));
  assert.ok(generator.includes('<full-backup-content>'));
  assert.ok(generator.includes('<cloud-backup') && generator.includes('<device-transfer>'));
  assert.ok(verifier.includes("attribute('allowBackup'), 'false'"));
  assert.ok(verifier.includes("attribute('dataExtractionRules'), '@xml/medstock_data_extraction_rules'"));
  process.stdout.write('PASS Issue 8: Android generator forces allowBackup=false and generates cloud/device-transfer exclusions.\n');
}

function run() {
  testReturnQuantityLimit();
  testExpiredBatchSaveWarning();
  testExpiredImportAndRestoreWarnings();
  testBackupGeneratorSource();
  process.stdout.write('All Issues 5, 6 and 8 QA regression tests passed.\n');
}
run();
, 'defaultState', 'daysBetween', 'dateObj', 'todayISO',
    quantityCore + reminderHelpers + excelSource + '; return importExcel;'
  );
  const importExcel = excelFactory(
    XlsxReader, excelState, { XLSX }, XLSX, () => { excelPrompts++; return false; },
    value => value, () => true, () => 'xlsx-batch',
    () => { excelSaves++; return true; }, () => {}, () => {}, { error() {} },
    () => ({ value: 'merge' }), () => ({ settings: {}, products: [], batches: [], movements: [], discarded: [], alerts: [], equipment: [] })
  );
  importExcel({ target: { files: [{ name: 'qa-expired.xlsx', size: 1 }], value: 'selected' } });
  assert.equal(excelPrompts, 1, 'Excel import must ask about expired batches.');
  assert.equal(excelSaves, 0, 'Cancelled Excel import must not save.');
  assert.equal(excelState.products.length, 0);
  assert.equal(excelState.batches.length, 0);

  // JSON restore: warning must happen before the usual restore confirmation or mutation.
  const validatorSource = extract('function validateBackupPayload(root){', 'function restoreBackup(e)');
  const restoreSource = extract('function restoreBackup(e){', 'function csvCell(v)');
  const saneSource = extract("function isSaneInventoryDate(expiry,mfg='')", 'const money=');
  const sane = new Function('todayISO', saneSource + '; return isSaneInventoryDate;')(todayISO);
  const validator = new Function(
    'isSaneInventoryDate',
    quantityCore + reminderHelpers + validatorSource + '; return validateBackupPayload;'
  )(sane);
  const backup = JSON.stringify({
    data: {
      products: [{ id: 'p1', name: 'QA expired medicine' }],
      batches: [{
        id: 'b1', productId: 'p1', batchNumber: 'JSON-EXPIRED',
        expiryDate: expired, mfgDate: '', currentQty: 10, openingQty: 10,
        minStock: 0, purchasePrice: 1, unit: 'strips'
      }],
      movements: [], discarded: [], alerts: [], equipment: [], settings: {}
    }
  });

  function makeRestore(confirmResults) {
    let dataRecoveryRequired = false;
    let recoveryWriteAllowed = false;
    let state = { settings: {}, products: [{ id: 'old', name: 'Keep this' }], batches: [], movements: [], discarded: [], alerts: [], equipment: [] };
    let saves = 0;
    const prompts = [];
    const notices = [];
    const store = new Map([['medstock-alert-v1', 'OLD DATA']]);
    const localStorage = { setItem: (k, v) => store.set(k, String(v)), getItem: k => store.get(k) || null };
    class RestoreReader {
      readAsText() { this.result = backup; this.onload(); }
    }
    let confirmIndex = 0;
    const restore = new Function(
      'FileReader', 'state', 'dataRecoveryRequired', 'recoveryWriteAllowed',
      'localStorage', 'confirm', 'defaultState', 'save', 'render', 'toast',
      'closeModal', 'initAuth', 'console', 'validateBackupPayload',
      'daysBetween', 'dateObj', 'todayISO',
      "const KEY='medstock-alert-v1';" + restoreSource + '; return restoreBackup;'
    );
    const stateBox = { value: state };
    const run = restore(
      RestoreReader,
      stateBox.value,
      dataRecoveryRequired,
      recoveryWriteAllowed,
      localStorage,
      message => {
        prompts.push(message);
        const value = confirmResults[confirmIndex++];
        return value === undefined ? true : value;
      },
      () => ({ settings: {}, products: [], batches: [], movements: [], discarded: [], alerts: [], equipment: [] }),
      () => { saves++; return true; },
      () => {},
      message => notices.push(message),
      () => {},
      () => {},
      { error() {} },
      validator,
      daysBetween,
      dateObj,
      todayISO
    );
    run({ target: { files: [{ size: backup.length }], value: 'selected' } });
    return { prompts, notices, saves, store };
  }

  const cancelled = makeRestore([false]);
  assert.equal(cancelled.prompts.length, 1, 'Expired JSON backup must be identified before normal restore confirmation.');
  assert.equal(cancelled.saves, 0, 'Cancelling expired restore must not save.');
  assert.equal(cancelled.store.get('medstock-alert-v1'), 'OLD DATA');

  process.stdout.write('PASS Issue 6: expired CSV, XLSX and JSON backup imports prompt and cancellation prevents saving.\n');
}

function testBackupGeneratorSource() {
  const generator = fs.readFileSync(path.join(root, 'scripts', 'add-android-resources.js'), 'utf8');
  const verifier = fs.readFileSync(path.join(root, 'scripts', 'verify-android-backup-settings.js'), 'utf8');
  assert.ok(generator.includes("setApplicationAttribute('allowBackup', 'false')"));
  assert.ok(generator.includes("setApplicationAttribute('fullBackupContent', '@xml/medstock_backup_rules')"));
  assert.ok(generator.includes("setApplicationAttribute('dataExtractionRules', '@xml/medstock_data_extraction_rules')"));
  assert.ok(generator.includes('<full-backup-content>'));
  assert.ok(generator.includes('<cloud-backup') && generator.includes('<device-transfer>'));
  assert.ok(verifier.includes("attribute('allowBackup'), 'false'"));
  assert.ok(verifier.includes("attribute('dataExtractionRules'), '@xml/medstock_data_extraction_rules'"));
  process.stdout.write('PASS Issue 8: Android generator forces allowBackup=false and generates cloud/device-transfer exclusions.\n');
}

function run() {
  testReturnQuantityLimit();
  testExpiredBatchSaveWarning();
  testExpiredImportAndRestoreWarnings();
  testBackupGeneratorSource();
  process.stdout.write('All Issues 5, 6 and 8 QA regression tests passed.\n');
}
run();
