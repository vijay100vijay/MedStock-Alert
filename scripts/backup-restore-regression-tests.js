'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const cloudMigration = fs.readFileSync(path.join(root, 'supabase/migrations/20261223161343_move_privileged_organisation_rpc_logic_to_private_schema.sql'), 'utf8');

function extract(startMarker, endMarker) {
  const start = html.indexOf(startMarker);
  const end = html.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, 'Could not locate source block: ' + startMarker);
  return html.slice(start, end).trim();
}

const quantitySource = extract('const MAX_BATCH_QUANTITY=1000000;', '\n  function movement');
const saneDateSource = extract("function isSaneInventoryDate(expiry,mfg='')", '\n  const money=');
const validatorSource = extract('function validateBackupPayload(root){', '\n  function restoreBackup(e)');
const restoreSource = extract('function restoreBackup(e){', 'function csvCell(v)');
const cloudSizeSource = extract('const CLOUD_SNAPSHOT_MAX_BYTES=', '\n  async function handleCloudAuthChange(session)');

const saneInventoryDate = new Function(
  'todayISO',
  saneDateSource + '; return isSaneInventoryDate;'
)(() => '2026-12-27');

const validateBackupPayload = new Function(
  'isSaneInventoryDate',
  quantitySource + validatorSource + '; return validateBackupPayload;'
)(saneInventoryDate);

const cloudSizeTools = new Function(
  'TextEncoder',
  cloudSizeSource + '; return { estimateCloudSnapshotBytes, CLOUD_SNAPSHOT_MAX_BYTES };'
)(TextEncoder);

function makeDefaultState() {
  return {
    settings: { orgName: 'New test phone', lowStockDefault: 10, reminderDays: { '1d': true, '7d': true, '30d': true, '45d': true, '90d': true } },
    products: [], batches: [], movements: [], discarded: [], alerts: [], equipment: []
  };
}

function create5000BatchFixture() {
  const products = Array.from({ length: 100 }, (_, i) => ({
    id: 'p' + i,
    name: 'Sample pharmacy medicine ' + i,
    category: 'Test inventory',
    manufacturer: 'Test manufacturer'
  }));
  const batches = Array.from({ length: 5000 }, (_, i) => ({
    id: 'b' + i,
    productId: 'p' + Math.floor(i / 50),
    batchNumber: 'LOT-' + String(i).padStart(5, '0'),
    mfgDate: '',
    expiryDate: '2027-12-31',
    openingQty: 100,
    currentQty: 75,
    minStock: 5,
    unit: 'strips',
    purchasePrice: 12.5,
    warehouse: 'Test warehouse',
    supplier: 'Test supplier',
    status: 'active',
    notes: 'Generated test batch only'
  }));
  const movements = Array.from({ length: 5000 }, (_, i) => ({
    id: 'm' + i,
    productId: 'p' + Math.floor(i / 50),
    batchId: 'b' + i,
    type: 'dispatched',
    quantity: 1,
    before: 76,
    after: 75,
    unit: 'strips',
    reason: 'Generated regression test',
    date: '2026-12-20T10:00:00.000Z'
  }));
  const discarded = Array.from({ length: 250 }, (_, i) => ({
    id: 'd' + i,
    productId: 'p' + Math.floor(i / 50),
    batchId: 'b' + (i * 20),
    quantity: 1,
    before: 76,
    after: 75,
    unit: 'strips',
    reason: 'Test discard history',
    date: '2026-12-21T10:00:00.000Z'
  }));
  const alerts = Array.from({ length: 20 }, (_, i) => ({
    id: 'a' + i,
    productId: 'p0',
    batchId: 'b' + i,
    status: 'read',
    title: 'Test expiry alert'
  }));
  return {
    settings: { orgName: 'Test Pharmacy', lowStockDefault: 10, reminderDays: { '1d': true, '7d': true, '30d': true, '45d': true, '90d': true } },
    products, batches, movements, discarded, alerts,
    equipment: [{ id: 'e1', name: 'Test refrigerator', status: 'active' }]
  };
}

function makeRestoreHarness(initialState, options = {}) {
  let readerInstance = null;
  class FakeFileReader {
    constructor() { readerInstance = this; }
    readAsText(file) {
      this.result = file.contents;
      if (typeof this.onload === 'function') this.pending = Promise.resolve(this.onload());
    }
  }
  const events = { renders: 0, closes: 0, toasts: [], errors: 0, initAuth: 0 };
  const factory = new Function(
    'initialState', 'FileReader', 'defaultState', 'validateBackupPayload', 'confirm', 'closeModal', 'render', 'toast', 'initAuth', 'console',
    `let state=JSON.parse(JSON.stringify(initialState));
     let dataRecoveryRequired=false;
     let recoveryWriteAllowed=false;
     let saveAllowed=${options.saveAllowed === false ? 'false' : 'true'};
     let persisted=JSON.stringify(state);
     function save(){
       if(!saveAllowed)return false;
       persisted=JSON.stringify(state);
       return true;
     }
     ${restoreSource}
     return {
       restoreBackup,
       getState:()=>state,
       getPersisted:()=>persisted,
       setSaveAllowed:value=>{saveAllowed=Boolean(value)}
     };`
  );
  const app = factory(
    initialState,
    FakeFileReader,
    makeDefaultState,
    validateBackupPayload,
    () => options.confirmValue !== false,
    () => { events.closes++; },
    () => { events.renders++; },
    message => events.toasts.push(String(message)),
    () => { events.initAuth++; },
    { error: () => { events.errors++; } }
  );
  return { ...app, events, waitForRestore:()=>readerInstance?.pending||Promise.resolve() };
}

function backupFile(data) {
  const contents = JSON.stringify({
    app: 'MedStock Alert',
    version: 2,
    exportedAt: '2026-12-27T00:00:00.000Z',
    data
  }, null, 2);
  return { contents, size: Buffer.byteLength(contents, 'utf8') };
}

function totals(data) {
  return {
    products: data.products.length,
    batches: data.batches.length,
    openingQty: data.batches.reduce((sum, batch) => sum + Number(batch.openingQty || 0), 0),
    currentQty: data.batches.reduce((sum, batch) => sum + Number(batch.currentQty || 0), 0),
    movements: data.movements.length,
    movementQty: data.movements.reduce((sum, row) => sum + Number(row.quantity || 0), 0),
    discarded: data.discarded.length,
    alerts: data.alerts.length,
    equipment: data.equipment.length
  };
}

async function test5000BatchBackupAndNewPhoneRestore() {
  const fixture = create5000BatchFixture();
  const file = backupFile(fixture);
  assert.ok(file.size < 25 * 1024 * 1024, 'The generated 5,000-batch JSON backup must fit the app 25 MB import limit.');
  const validated = validateBackupPayload(JSON.parse(file.contents));
  assert.equal(validated.batches.length, 5000);
  assert.equal(validated.movements.length, 5000);
  assert.equal(validated.discarded.length, 250);
  assert.equal(validated.batches[0].customReminderDays.length, 0, 'Missing reminder configuration must be normalised safely.');

  const oldState = {
    ...makeDefaultState(),
    settings: { orgName: 'Existing local data', lowStockDefault: 3 },
    products: [{ id: 'oldp', name: 'Existing sample item' }],
    batches: [{ id: 'oldb', productId: 'oldp', batchNumber: 'OLD-LOT', expiryDate: '2027-12-31', currentQty: 3, openingQty: 3, unit: 'strips' }]
  };
  const firstPhone = makeRestoreHarness(oldState);
  firstPhone.restoreBackup({ target: { files: [file], value: 'selected.json' } });
  await firstPhone.waitForRestore();
  assert.equal(firstPhone.getState().batches.length, 5000);
  assert.equal(firstPhone.events.closes, 1);
  assert.equal(firstPhone.getPersisted(), JSON.stringify(firstPhone.getState()));

  const secondPhone = makeRestoreHarness(makeDefaultState());
  secondPhone.restoreBackup({ target: { files: [file], value: 'selected.json' } });
  await secondPhone.waitForRestore();
  const restored = JSON.parse(secondPhone.getPersisted());
  assert.deepEqual(totals(restored), totals(fixture), 'A simulated new phone must restore the same inventory and history totals.');
  assert.equal(restored.batches[4999].id, fixture.batches[4999].id);
  assert.equal(restored.movements[4999].id, fixture.movements[4999].id);
  assert.equal(restored.discarded[249].id, fixture.discarded[249].id);
  assert.equal(restored.alerts.length, 20);
  assert.equal(restored.equipment[0].id, 'e1');
  console.log('PASS  5,000-batch JSON validation, export-size and restore round-trip');
  console.log('PASS  Simulated second-phone restore preserves inventory totals and history');
}

async function testFailedRestoreNeverChangesExistingData() {
  const fixture = {
    ...makeDefaultState(),
    settings: { orgName: 'Small restore test', lowStockDefault: 10 },
    products: [{ id: 'p-small', name: 'Small restore test medicine', category: 'Test', manufacturer: 'Test' }],
    batches: [{
      id: 'b-small', productId: 'p-small', batchNumber: 'LOT-SMALL',
      mfgDate: '', expiryDate: '2027-12-31',
      openingQty: 100, currentQty: 75, minStock: 5,
      unit: 'strips', purchasePrice: 12.5,
      warehouse: 'Test warehouse', supplier: 'Test supplier',
      status: 'active', notes: 'Small negative-path test fixture'
    }],
    movements: [],
    discarded: [],
    alerts: [],
    equipment: []
  };
  const validFile = backupFile(fixture);
  const existing = {
    ...makeDefaultState(),
    products: [{ id: 'keep-p', name: 'Keep existing product' }],
    batches: [{ id: 'keep-b', productId: 'keep-p', batchNumber: 'KEEP-1', expiryDate: '2027-12-31', currentQty: 9, openingQty: 9, unit: 'strips' }]
  };

  const invalidData = JSON.parse(JSON.stringify(fixture));
  assert.equal(invalidData.batches.length, 1, 'Negative-path fixture should stay compact.');
  invalidData.batches[0].currentQty = -1;
  const invalidHarness = makeRestoreHarness(existing);
  const beforeInvalid = invalidHarness.getPersisted();
  invalidHarness.restoreBackup({ target: { files: [backupFile(invalidData)], value: 'bad.json' } });
  await invalidHarness.waitForRestore();
  assert.deepEqual(invalidHarness.getState(), existing);
  assert.equal(invalidHarness.getPersisted(), beforeInvalid);
  assert.ok(invalidHarness.events.toasts.some(message => message.includes('Backup rejected for safety')));

  const quotaHarness = makeRestoreHarness(existing, { saveAllowed: false });
  const beforeQuota = quotaHarness.getPersisted();
  quotaHarness.restoreBackup({ target: { files: [validFile], value: 'full.json' } });
  await quotaHarness.waitForRestore();
  assert.deepEqual(quotaHarness.getState(), existing, 'A failed local storage write must roll application state back.');
  assert.equal(quotaHarness.getPersisted(), beforeQuota, 'A failed restore must keep the previous persisted data.');

  const cancelHarness = makeRestoreHarness(existing, { confirmValue: false });
  const beforeCancel = cancelHarness.getPersisted();
  cancelHarness.restoreBackup({ target: { files: [validFile], value: 'cancel.json' } });
  await cancelHarness.waitForRestore();
  assert.deepEqual(cancelHarness.getState(), existing);
  assert.equal(cancelHarness.getPersisted(), beforeCancel);

  const oversizedHarness = makeRestoreHarness(existing);
  const beforeOversized = oversizedHarness.getPersisted();
  oversizedHarness.restoreBackup({ target: { files: [{ size: 35 * 1024 * 1024 + 1, contents: validFile.contents }], value: 'large.json' } });
  await oversizedHarness.waitForRestore();
  assert.deepEqual(oversizedHarness.getState(), existing);
  assert.equal(oversizedHarness.getPersisted(), beforeOversized);
  assert.ok(oversizedHarness.events.toasts.some(message => message.includes('35 MB safety limit')));
  console.log('PASS  Invalid, cancelled, quota-failed and over-25 MB restores preserve existing local data');
}

function testFiftyMebibyteCloudLimit() {
  const fixture = create5000BatchFixture();
  const cloudPayload = {
    schemaVersion: 1,
    products: fixture.products,
    batches: fixture.batches,
    movements: fixture.movements,
    discarded: fixture.discarded,
    alerts: fixture.alerts,
    equipment: fixture.equipment,
    settings: { orgName: fixture.settings.orgName, lowStockDefault: 10, reminderDays: fixture.settings.reminderDays }
  };
  const estimate = cloudSizeTools.estimateCloudSnapshotBytes(cloudPayload);
  assert.ok(estimate < cloudSizeTools.CLOUD_SNAPSHOT_MAX_BYTES, '5,000 batches and history in test fixture should fit the cloud snapshot guard.');
  const oversized = cloudSizeTools.estimateCloudSnapshotBytes({ description: 'x'.repeat(51 * 1024 * 1024) });
  assert.ok(oversized > cloudSizeTools.CLOUD_SNAPSHOT_MAX_BYTES, 'A snapshot above the 50 MiB object limit must be rejected by the client guard.');

  assert.ok(html.includes('const LOCAL_ONLY_WORKSPACE=true'));
  assert.ok(!html.includes('async function pushCloudSnapshot(')&&!html.includes('function scheduleCloudSync('),'Cloud snapshot uploads must be absent from the app.');
  const persistence=extract('async function persistLocalInventorySnapshot(snapshot){','async function save(){');
  assert.ok(html.includes('async function save(){')&&persistence.includes('encryptLocalInventoryText(serialized)')&&persistence.includes('localStorage.setItem(KEY,encrypted)'),
    'Local inventory and settings must be written as encrypted snapshots, not plaintext JSON.');
  assert.ok(cloudMigration.includes('octet_length(p_payload::text)>8000000'), 'Legacy database snapshot RPC must retain its server-side size guard even though app access is revoked.');
  console.log('PASS  Client preflight uses the 50 MiB encrypted-object ceiling; legacy inactive RPC guard remains unchanged');
}

(async()=>{
  await test5000BatchBackupAndNewPhoneRestore();
  await testFailedRestoreNeverChangesExistingData();
  testFiftyMebibyteCloudLimit();
})().catch(error=>{console.error(error);process.exitCode=1});
