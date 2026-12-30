'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { installBrandingResources } = require('./add-android-resources');
const { webcrypto } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function section(start, end) {
  const a = html.indexOf(start), b = html.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, 'Missing source section: ' + start);
  return html.slice(a, b);
}

async function testEncryptedBackupRoundTrip() {
  const source = section('function backupBytesToBase64(bytes)', '  async function backup(){');
  const helpers = new Function('crypto', source + '; return { encryptBackupPayload, decryptBackupPayload };')(webcrypto);
  const payload = { app: 'MedStock Alert', version: 2, data: { products: [{ id: 'p1', name: 'Private medicine' }], batches: [], certificates: [], equipment: [{ id: 'e1', name: 'Cold-chain refrigerator', size: '250 L' }] } };
  const envelope = await helpers.encryptBackupPayload(payload, 'Correct-Horse-Battery-42');
  assert.equal(envelope.format, 'medstock-encrypted-backup');
  assert.equal(envelope.algorithm, 'AES-256-GCM');
  assert.ok(envelope.iterations >= 300000);
  assert.ok(!JSON.stringify(envelope).includes('Private medicine'));
  assert.deepEqual(await helpers.decryptBackupPayload(envelope, 'Correct-Horse-Battery-42'), payload);
  await assert.rejects(() => helpers.decryptBackupPayload(envelope, 'wrong-password'), /Incorrect backup password/);
  const tampered = { ...envelope, ciphertext: envelope.ciphertext.slice(0, -4) + 'AAAA' };
  await assert.rejects(() => helpers.decryptBackupPayload(tampered, 'Correct-Horse-Battery-42'));
  console.log('PASS  AES-256-GCM password-protected backup round-trip, wrong-password and tamper rejection');
}

function testMedStockOrientationSplashBranding() {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'medstock-splash-branding-'));
  const appMain = path.join(temporary, 'app', 'src', 'main');
  const densities = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];
  try {
    for (const orientation of ['port', 'land']) {
      for (const density of densities) {
        const folder = path.join(appMain, 'res', 'drawable-' + orientation + '-' + density);
        fs.mkdirSync(folder, { recursive: true });
        fs.writeFileSync(path.join(folder, 'splash.png'), 'capacitor-default');
      }
    }
    installBrandingResources(appMain);
    for (const orientation of ['port', 'land']) {
      for (const density of densities) {
        const generated = path.join(appMain, 'res', 'drawable-' + orientation + '-' + density, 'splash.png');
        assert.ok(!fs.existsSync(generated), 'Generated Capacitor splash must be removed: ' + generated);
      }
    }
    const splash = fs.readFileSync(path.join(appMain, 'res', 'drawable', 'splash.xml'), 'utf8');
    assert.ok(splash.includes('@drawable/medstock_splash_mark'));
    assert.ok(fs.existsSync(path.join(appMain, 'res', 'drawable', 'medstock_splash_mark.xml')));
    console.log('PASS  All 10 orientation/density Capacitor splash images are replaced by the MedStock blue-shield splash.');
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

function testLocalCertificatesAndEquipment() {
  assert.ok(html.includes('function saveLocalWorkspace(rollbackState=null)'));
  assert.ok(html.includes('function canManageCertificates(){return true;}'));
  const equipmentForm = section('function equipmentModal(item=null){', 'function addEquipmentModal(){');
  assert.ok(equipmentForm.includes('name="size"'));
  assert.ok(!equipmentForm.includes('authModal()'));
  assert.ok(!equipmentForm.includes('showFirstRunOrganisationSetup'));
  const equipmentSubmit = section('function submitEquipment(e){', 'function equipmentPage(){');
  assert.ok(equipmentSubmit.includes("size:value('size')"));
  assert.ok(equipmentSubmit.includes('saveLocalWorkspace(previousState)'));
  const equipmentPage = section('function equipmentPage(){', 'function unitBreakdown');
  assert.ok(equipmentPage.includes('item.size'));
  assert.ok(!equipmentPage.includes('data-action="renew-equipment"'));
  assert.ok(!html.includes('function renewEquipment(id)'));
  assert.ok(!equipmentForm.includes('warrantyExpiry')&&!equipmentForm.includes('calibrationDue')&&!equipmentForm.includes('maintenanceDue'));
  assert.ok(!equipmentSubmit.includes("value('warrantyExpiry')")&&!equipmentSubmit.includes("value('calibrationDue')")&&!equipmentSubmit.includes("value('maintenanceDue')"));
  assert.ok(equipmentSubmit.includes('delete existing.warrantyExpiry')&&equipmentSubmit.includes('delete existing.calibrationDue')&&equipmentSubmit.includes('delete existing.maintenanceDue'));
  assert.ok(equipmentForm.includes('name="mfgDate"')&&equipmentForm.includes('name="expiryDate"'));
  assert.ok(html.includes('function editEquipment(id)')&&html.includes('function deleteEquipment(id)'));
  assert.ok(equipmentPage.includes('data-action="edit-equipment"')&&equipmentPage.includes('data-action="delete-equipment"'));
  assert.ok(equipmentPage.includes('dateText(item.mfgDate)')&&equipmentPage.includes('dateText(item.expiryDate)'));
  assert.ok(html.includes('function getRecordAlertStages('));
  assert.ok(html.includes("addRecord('Equipment',item,'Expiry',item.expiryDate)"));
  assert.ok(!html.includes("addRecord('Equipment',item,'Calibration',item.calibrationDue)"));
  assert.ok(html.includes("addRecord('Certificate',item,'Expiry',item.expiryDate)"));
  assert.ok(html.includes('function exactAlarmAllowed(')&&html.includes('plugin.checkExactNotificationSetting()'));
  assert.ok(html.includes('plugin.changeExactNotificationSetting()'));
  assert.ok(html.includes('android.permission.SCHEDULE_EXACT_ALARM')===false, 'The HTML layer must not hardcode Android manifest permissions.');
  assert.ok(html.includes('data-action="close-welcome-login"')&&html.includes('function closeWelcomeLogin()'));
  assert.ok(html.includes('function addStockModal(){openModal('));
  const stockForm = section('function addStockModal(){', 'function submitAddStock(e){');
  const stockSubmit = section('function submitAddStock(e){', 'function returnableQuantityForBatch');
  const localSave = section('function save(){', 'function updateHeader()');
  assert.ok(!stockForm.includes('authModal()')&&!stockForm.includes('showFirstRunOrganisationSetup')&&!stockForm.includes('cloudOrgRole'));
  assert.ok(stockSubmit.includes('saveLocalWorkspace(previousState)'));
  assert.ok(localSave.includes('persistLocalInventorySnapshot(snapshot)')&&localSave.includes('queueNativeNotificationRefresh()'));
  assert.ok(!localSave.includes('scheduleCloudSync'));


  assert.ok(html.includes('root=await decryptBackupPayload(root,password)'));
  assert.ok(html.includes('reader.onload=async()=>'));
  assert.ok(html.includes('function backupPasswordDialog(mode)'));
  assert.ok(html.includes('type=\"password\" name=\"backupPassphrase\"'));
  assert.ok(!html.includes("prompt('Enter the password used to protect this MedStock backup.')"));
  assert.ok(html.includes("if(!await saveLocalWorkspace(previousState))return;closeModal();render();toast('Certificate saved on this device.')"));
  console.log('PASS  Equipment size, local-only save and care-date renewal; certificates save locally');
}



function testNextFiveReferenceFeatures() {
  const certificatePage = section('function certificatesPage(){', 'function addCertificateModal(){');
  const equipmentPage = section('function equipmentPage(){', 'function unitBreakdown');
  const stockForm = section('function addStockModal(){', 'function submitAddStock(e){');
  const stockSubmit = section('function submitAddStock(e){', 'function returnableQuantityForBatch');
  assert.ok(certificatePage.includes('id="certificateSort"') && html.includes("if(id==='certificateSort')"), 'Certificates must retain working sort controls.');
  assert.ok(equipmentPage.includes('id="equipmentSort"') && equipmentPage.includes("equipmentSort==='expiry-near'") && html.includes("if(id==='equipmentSort')"), 'Equipment must retain name, size and expiry sorting.');
  assert.ok(!equipmentPage.includes('calibrationDue')&&!equipmentPage.includes('maintenanceDue')&&!equipmentPage.includes('warrantyExpiry'), 'Equipment must not expose removed care-date fields.');
  assert.ok(certificatePage.includes('data-action="export-certificates-excel"') && certificatePage.includes('certificateExcelImportFile'));
  assert.ok(equipmentPage.includes('data-action="export-equipment-excel"') && equipmentPage.includes('equipmentExcelImportFile'));
  assert.ok(html.includes('async function exportRecordSheet(kind)') && html.includes('function importRecordSheet(event,kind)'));
  assert.ok(html.includes('XLSX.utils.json_to_sheet') && html.includes('XLSX.utils.sheet_to_json'));
  assert.ok(html.includes('Matching records will be updated, new records added') && html.includes('saveLocalWorkspace(previousState)'));
  assert.ok(stockForm.includes('name="mrp"') && stockForm.includes('MRP per unit'));
  assert.ok(stockForm.includes('name="minStock"') && stockForm.includes('Minimum stock level for this medicine'));
  assert.ok(stockSubmit.includes("mrpRaw=val('mrp')") && stockSubmit.includes('mrp,minStock,reminderSettings:') && stockSubmit.includes('storedProduct.minStock=minStock'),'Add Stock must save the medicine-level minimum stock threshold.');
  assert.ok(html.includes("'MRP per Unit'") && html.includes('batch.mrp??') && html.includes('MRP per unit is invalid'));
  assert.ok(html.includes("batch.mrp!==undefined") && html.includes('invalid or negative MRP per unit'));
  const reminders = section('function reminderRecords(){', 'function buildNativeExpiryNotificationGroups(');
  const missed = section('function planMissedReminders(', 'async function scheduleNativeExpiryNotificationsRun(){');
  assert.ok(reminders.includes("add(item,'Equipment','Expiry',item.expiryDate,'expiry')") && reminders.includes("add(item,'Certificate'"));
  assert.ok(reminders.includes('reminderSettings:{...(record.reminderSettings||{})}') && reminders.includes('record.deletedAt') && reminders.includes('record.archivedAt'));
  assert.ok(missed.includes('nativeExpiryReminderEvents(records') && missed.includes("kind:'catchup'") && html.includes('planMissedReminders(now,records'));
  assert.ok(html.includes('id="deviceRemindersToggle"') && html.includes("reminderToggle.addEventListener('change'"));
  console.log('PASS  Reminder toggle/catch-up, certificate and equipment Excel import/export and sorting, and optional per-unit MRP');
}

function testPersistentEquipmentAndCertificateAlertStages() {
  const source = section('function getRecordAlertStages(', '  async function generateAlerts(');
  const today = '2026-12-30';
  const dateObj = value => new Date(value + 'T00:00:00');
  const daysBetween = (from, to) => Math.round((to.getTime() - from.getTime()) / 86400000);
  const state = { alerts: [], settings: { reminderDays: { '90d': false, '45d': false, '30d': false, '7d': true, '3d': false, '1d': false } } };
  const helper = new Function('state', 'reminderSettingsFor', 'daysBetween', 'dateObj', 'todayISO', source + '; return getRecordAlertStages;')(
    state, () => state.settings.reminderDays, daysBetween, dateObj, () => today
  );
  const equipment = helper('Equipment', { id: 'equipment-1' }, 'Expiry', '2027-01-06');
  assert.ok(equipment.some(stage => stage.key === '7d'), 'Equipment expiry should create its due-stage history item.');
  state.alerts.push({ recordType: 'Equipment', recordId: 'equipment-1', recordEvent: 'Expiry', stage: '7d', expiryDate: '2027-01-06' });
  assert.ok(!helper('Equipment', { id: 'equipment-1' }, 'Expiry', '2027-01-06').some(stage => stage.key === '7d'), 'The same equipment expiry reminder must not be duplicated.');
  const certificate = helper('Certificate', { id: 'certificate-1' }, 'Expiry', '2026-12-28');
  assert.ok(certificate.some(stage => stage.key === 'expired'), 'Expired certificates must create a persistent overdue alert.');
  console.log('PASS  Equipment and certificate due/overdue alert stages and duplicate suppression');
}

async function testExactAlarmGrantDetection() {
  const source = section('async function exactAlarmAllowed(', 'function nativeNotificationId(');
  const fakeWindow = { Capacitor: { getPlatform: () => 'android' } };
  const helper = new Function('window', 'console', source + '; return exactAlarmAllowed;')(fakeWindow, { warn() {} });
  assert.equal(await helper({ async checkExactNotificationSetting() { return { exact_alarm: 'granted' }; } }), true);
  assert.equal(await helper({ async checkExactNotificationSetting() { return { exact_alarm: 'denied' }; } }), false);
  assert.equal(await helper({}), false, 'Missing exact-alarm APIs must fall back safely to inexact reminders.');
  console.log('PASS  Android exact-alarm permission detection and safe fallback');
}

function testUnifiedAlertsAndSidebarShortcuts() {
  const notifications = section('function notificationsPage(){', 'function viewNotification(id)');
  for (const feature of ['lowStockAlertPanel()', 'equipmentDuePanel()', 'certificateDuePanel()', 'alertsPage(false)']) assert.ok(notifications.includes(feature), 'Notification centre missing ' + feature);
  assert.ok(html.includes('data-page="notifications" data-action="open-notifications"'));
  assert.ok(html.includes('id="navNotificationCount"'));
  assert.ok(html.includes("const unread=(state.alerts||[]).filter(a=>a.status==='new').length"));
  assert.ok(!html.includes("if(a==='renew-equipment')renewEquipment(btn.dataset.id)"));
  console.log('PASS  Unified stock/equipment/certificate alerts and notification-centre sidebar badge');
}

(async () => {
  testMedStockOrientationSplashBranding();
  testLocalCertificatesAndEquipment();
  testUnifiedAlertsAndSidebarShortcuts();
  testNextFiveReferenceFeatures();
  testPersistentEquipmentAndCertificateAlertStages();
  await testExactAlarmGrantDetection();
  await testEncryptedBackupRoundTrip();
  for (const mirror of ['public/index.html', 'www/index.html']) assert.equal(fs.readFileSync(path.join(root, mirror), 'utf8'), html, mirror + ' must mirror index.html');
  console.log('All feature-parity regression checks passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
