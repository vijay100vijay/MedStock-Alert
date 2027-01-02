#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const buildInputValidation = require('./build-input-validation');

const root = path.resolve(__dirname, '..');
const errors = [];
const warnings = [];

function read(relative) {
  const file = path.join(root, relative);
  if (!fs.existsSync(file)) {
    errors.push(`Missing required file: ${relative}`);
    return null;
  }
  return fs.readFileSync(file, 'utf8');
}

function checkMirror(source, mirror) {
  const a = read(source);
  const b = read(mirror);
  if (a !== null && b !== null && a !== b) {
    errors.push(`${source} and ${mirror} differ. Copy the approved app files into www before building Android.`);
  }
}

const pkgText = read('package.json');
let pkg = null;
if (pkgText) {
  try { pkg = JSON.parse(pkgText); }
  catch (error) { errors.push(`package.json is invalid JSON: ${error.message}`); }
}

read('scripts/run-regression-suite.js');
read('scripts/build-native-bridge.js');
const bridgeEntry = read('scripts/native-bridge-entry.js');
if (bridgeEntry && !bridgeEntry.includes('window.MedStockBarcodeScanner')) errors.push('The native bridge must expose the ML Kit barcode scanner.');
const androidResources = read('scripts/add-android-resources.js');
if (androidResources && (
  !androidResources.includes('android.permission.CAMERA') ||
  !androidResources.includes('android.permission.POST_NOTIFICATIONS') ||
  !androidResources.includes('android.permission.RECEIVE_BOOT_COMPLETED') ||
  !androidResources.includes('com.google.mlkit.vision.DEPENDENCIES') ||
  !androidResources.includes('android.permission.SCHEDULE_EXACT_ALARM') ||
  androidResources.includes('android.permission.USE_EXACT_ALARM')
)) errors.push('Android resources must declare camera, notification, boot and user-controlled SCHEDULE_EXACT_ALARM permissions, retain ML Kit barcode support and avoid restricted USE_EXACT_ALARM.');
if (androidResources && !androidResources.includes('WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0)')) errors.push('Native WebView debugging must be enabled only in debug variants.');
if (androidResources && (!androidResources.includes('android:allowBackup') || !androidResources.includes('@xml/backup_rules') || !androidResources.includes('@xml/data_extraction_rules') || !androidResources.includes('function configureBackupProtection'))) errors.push('Android backup must be disabled and both legacy and Android 12+ data-extraction rules must be generated.');
read('scripts/android-backup-regression-tests.js');
read('scripts/issues-27-33-regression-tests.js');

read('scripts/check-android-sdk.js');
read('scripts/configure-android-release-signing.js');

const configText = read('capacitor.config.json');
let config = null;
if (configText) {
  try { config = JSON.parse(configText); }
  catch (error) { errors.push(`capacitor.config.json is invalid JSON: ${error.message}`); }
}

for (const [source, mirror] of [
  ['index.html', 'www/index.html'],
  ['index.html', 'public/index.html'],
  ['manifest.webmanifest', 'www/manifest.webmanifest'],
  ['manifest.webmanifest', 'public/manifest.webmanifest'],
  ['service-worker.js', 'www/service-worker.js'],
  ['service-worker.js', 'public/service-worker.js'],
  ['icon.svg', 'www/icon.svg'],
  ['icon.svg', 'public/icon.svg'],
  ['native-bridge.js', 'www/native-bridge.js'],
  ['native-bridge.js', 'public/native-bridge.js'],
  ['cloud-backup.js', 'www/cloud-backup.js'],
  ['cloud-backup.js', 'public/cloud-backup.js'],
  ['privacy.html', 'www/privacy.html'],
  ['privacy.html', 'public/privacy.html'],
  ['delete-account.html', 'www/delete-account.html'],
  ['delete-account.html', 'public/delete-account.html'],
]) checkMirror(source, mirror);

read('public/_headers');

if (config) {
  if (!config.appId || !/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(config.appId)) {
    errors.push('capacitor.config.json must contain a valid reverse-domain appId.');
  }
  if (!config.appName || config.webDir !== 'www') {
    errors.push('Capacitor appName must be set and webDir must be www.');
  }
  if (config.plugins?.BackgroundRunner) errors.push('Manual cloud backup builds must not configure automatic Android background scheduling.');
  if (config.plugins?.LocalNotifications?.smallIcon !== 'ic_stat_medstock') {
    errors.push('Capacitor LocalNotifications must use the generated ic_stat_medstock drawable.');
  }
}

if (pkg) {
  for (const [name, version] of Object.entries({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) })) {
    if (typeof version !== 'string' || /^[~^*]|latest$/i.test(version)) {
      errors.push(`Dependency ${name} must use an exact pinned version (found ${String(version)}).`);
    }
  }
  if (!pkg.scripts || !pkg.scripts.preflight) {
    errors.push('package.json must expose the preflight script.');
  }
  if (!pkg.scripts['test:logic:parallel'] || !pkg.scripts['test:logic:parallel'].includes('run-regression-suite.js')) errors.push('CI must expose the parallel regression suite runner.');
  if (pkg.scripts['install:browser-libraries']?.includes('@capacitor/background-runner')) errors.push('Manual cloud backup builds must not install the automatic Background Runner dependency.');
}

const appHtml = fs.existsSync(path.join(root, 'www/index.html')) ? fs.readFileSync(path.join(root, 'www/index.html'), 'utf8') : '';
function verifyInlineScriptHashes(html, relativePath) {
  if (!html) return;
  const csp = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
  if (!csp) { errors.push(relativePath + ' must declare a Content-Security-Policy meta tag.'); return; }
  const scriptPolicy = csp[1].match(/(?:^|;)\s*script-src\s+([^;]+)/i);
  if (!scriptPolicy) { errors.push(relativePath + ' must declare script-src in Content-Security-Policy.'); return; }
  const allowed = new Set([...scriptPolicy[1].matchAll(/'sha256-([^']+)'/g)].map(match => match[1]));
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  for (let i = 0; i < scripts.length; i += 1) {
    if (/\bsrc\s*=/.test(scripts[i][1])) continue;
    const digest = createHash('sha256').update(scripts[i][2], 'utf8').digest('base64');
    if (!allowed.has(digest)) errors.push(relativePath + ' inline script #' + (i + 1) + ' is not authorized by its CSP SHA-256 hash.');
  }
}
verifyInlineScriptHashes(appHtml, 'www/index.html');
if (appHtml && (!appHtml.includes('queueCloudBackupLatest') || !appHtml.includes('saveLatestSnapshot') || appHtml.includes('save-my-data-to-cloud'))) {
  errors.push('Cloud backup must upload automatically after local saves and must not require a manual backup button.');
}
if (appHtml && !appHtml.includes('CLOUD_SNAPSHOT_MAX_BYTES=50*1024*1024')) {
  errors.push('App cloud snapshot preflight must match the 50 MiB encrypted upload allowance.');
}
for (const relativePath of ['index.html', 'www/index.html', 'public/index.html']) {
  const mirror = fs.existsSync(path.join(root, relativePath)) ? fs.readFileSync(path.join(root, relativePath), 'utf8') : '';
  if (mirror && (mirror.includes('save-my-data-to-cloud') || !mirror.includes('queueCloudBackupLatest'))) {
    errors.push(relativePath + ' must use automatic cloud backup, not a manual backup action.');
  }
}
for (const relativePath of ['cloud-backup.js', 'www/cloud-backup.js', 'public/cloud-backup.js']) {
  const mirror = fs.existsSync(path.join(root, relativePath)) ? fs.readFileSync(path.join(root, relativePath), 'utf8') : '';
  if (mirror && (!mirror.includes('saveLatestSnapshot') || mirror.includes('getBackupCooldown'))) {
    errors.push(relativePath + ' must implement latest-snapshot uploads without a rolling 24-hour cooldown.');
  }
}
if (!fs.existsSync(path.join(root, 'supabase/functions/medstock-cloud-backup-cron/index.ts'))) {
  errors.push('Server-side local-time daily backup scheduler is missing.');
}
if (!fs.existsSync(path.join(root, 'supabase/functions/medstock-r2-storage-url/index.ts'))) {
  errors.push('Secure Cloudflare R2 signing function is missing.');
}
const compactAppHtml = appHtml.replace(/\s+/g,'');
if (appHtml && (!appHtml.includes('data-action="save-my-data-to-cloud"') || !appHtml.includes('window.MedStockCloudBackup.backupNow') || !appHtml.includes("if(a==='save-my-data-to-cloud')await saveMyDataToCloud();") || appHtml.includes('queueCloudBackup(') || appHtml.includes('ensureDailyCloudBackup(') || appHtml.includes('queueCloudBackupLatest(') || appHtml.includes('flushCloudBackupLatest(') || appHtml.includes('saveLatestSnapshot('))) errors.push('Cloud backup must be user-triggered from the Save My Data to Cloud action, not automatic scheduling.');
if (!/native-bridge\.js/.test(appHtml)) errors.push('The app HTML must load native-bridge.js before the main app script.');
if (!appHtml.includes('const MENU_PAGES=new Set(') || !appHtml.includes('function handleApplicationBack()') || !appHtml.includes("window.MedStockApp?.addListener?.('backButton'")) errors.push('Menu navigation and Android Back handling are required.');
if (!appHtml.includes('function keepFocusedControlVisible(target)') || !appHtml.includes("document.addEventListener('focusin',event=>keepFocusedControlVisible(event.target))")) errors.push('Keyboard focus must scroll form fields and their Save controls into view.');
if (!appHtml.includes('appLockLocked') || !appHtml.includes('activeModal?.querySelector') || !appHtml.includes('auth-google') || !appHtml.includes("page='dashboard';pageHistory=[]")) errors.push('Android Back must protect PIN/sign-in and return to Dashboard before exit.');
const appHtmlWithoutMultiSelect=appHtml.replaceAll("$('.nav-btn').forEach",'');
if (appHtmlWithoutMultiSelect.includes("$('.nav-btn').forEach")) errors.push('Menu loops must use querySelectorAll rather than querySelector.');
if (!appHtml.includes('rowFailure(rowError)') || !appHtml.includes("skipImportRow('Batches',batchRowNumber,rowFailure(rowError))")) errors.push('Excel import must report and skip unexpected row-level failures.');
const settingsExcelImportStart = appHtml.indexOf('function importExcel(e){');
const settingsBatchLoopStart = appHtml.indexOf('for(let batchIndex=0;batchIndex<batchesIn.length;batchIndex++)', settingsExcelImportStart);
const settingsSkipInvalidRow = appHtml.indexOf('if(invalidReminderRows.has(raw)){skippedBatchCount++;continue}', settingsBatchLoopStart);
const settingsSkipNoteRow = appHtml.indexOf("if(String(raw.Note||'').toLowerCase()==='no records')continue", settingsBatchLoopStart);
if (!appHtml.includes('function collectExcelBatchReminderRows(') || !appHtml.includes('collectExcelBatchReminderRows(batchesIn') || appHtml.includes('for(let rowIndex=0;rowIndex<batchesIn.length;rowIndex++)') || settingsBatchLoopStart < 0 || settingsSkipInvalidRow < settingsBatchLoopStart || settingsSkipNoteRow < settingsSkipInvalidRow) errors.push('Settings Excel import must isolate malformed batch rows before reading them and report them without out-of-scope rowIndex references.');
if (!appHtml.includes('QUANTITY_INPUT_PATTERN') || !appHtml.includes("function parseImportNumber(value,unit='units')") || !appHtml.includes('isValidBatchQuantity(value,unit,true)') || !appHtml.includes('normalizedQuantityNumber(value)<=MAX_BATCH_QUANTITY')) errors.push('Import quantity parsing must validate grouped numbers, unit-specific decimal precision and the one-million maximum.');
if (!appHtml.includes("function parseImportNumber(value,unit='units')") || !appHtml.includes("isValidBatchQuantity(value,unit,true)?roundQuantity(number):null")) errors.push('Numeric spreadsheet quantity cells must enforce unit-specific precision and the same one-million maximum as text imports.');
if (!appHtml.includes('vendor/supabase.js') || !appHtml.includes('vendor/xlsx.full.min.js')) errors.push('The app must load both browser libraries from bundled local assets.');
if (appHtml.includes('https://cdn.jsdelivr.net/npm/@supabase/supabase-js') || appHtml.includes('https://cdn.jsdelivr.net/npm/xlsx@')) errors.push('Runtime CDN library downloads are not allowed in the app.');
for (const asset of ['vendor/supabase.js','vendor/xlsx.full.min.js']) {
  const file = path.join(root,'www',asset);
  if (!fs.existsSync(file) || fs.statSync(file).size < 10000) errors.push('Missing bundled browser library: www/'+asset+' (run npm run build:vendor-libs).');
}


if (!appHtml.includes("findIndex(record=>!record||typeof record!=='object'||Array.isArray(record))")) {
  errors.push('Startup recovery must detect malformed records inside otherwise valid local-storage JSON.');
}
if (!appHtml.includes('.btn[aria-disabled="true"]{opacity:.55;cursor:not-allowed}')) {
  errors.push('Export controls must be visibly disabled when live stock export is unavailable.');
}
const privacyPage = read('public/privacy.html');
const deletionPage = read('public/delete-account.html');
const deletionFunction = read('supabase/functions/delete-account/index.ts');
const deletionMigration = read('supabase/migrations/20261224080026_harden_account_deletion_cleanup.sql');
if (privacyPage && (!privacyPage.includes('Privacy Policy') || !privacyPage.includes('local browser/device storage') || !privacyPage.includes('Supabase') || !privacyPage.includes('does not provide manual or automated email or WhatsApp messaging') || !privacyPage.includes('does not store'))) errors.push('Public privacy policy must disclose local storage, Google sign-in and disabled outbound messaging.');
if (privacyPage && !privacyPage.includes('delete-account.html')) errors.push('Privacy policy must link to the external account deletion page.');
if (appHtml && !appHtml.includes('vendor/supabase.js')) errors.push('Main app must use the bundled Supabase SDK.');
if (deletionPage && !deletionPage.includes('./vendor/supabase.js')) errors.push('External deletion page must use the bundled Supabase SDK.');
if (pkg && (!String(pkg.scripts?.['install:browser-libraries']||'').includes('@supabase/supabase-js@2.121.0') || !String(pkg.scripts?.['install:browser-libraries']||'').includes('xlsx-0.20.3'))) errors.push('Browser libraries must use exact pinned Supabase 2.121.0 and official SheetJS 0.20.3 distributions.');
if (deletionPage && (!deletionPage.includes('DELETE ACCOUNT') || !deletionPage.includes("functions.invoke('delete-account'") || !deletionPage.includes('signInWithOAuth'))) errors.push('External account deletion page must require Google sign-in, typed confirmation and invoke the deletion service.');
const deletionSecurityRequirements = [
  'admin.auth.getUser(token)',
  'admin.auth.admin.deleteUser(user.id)',
  "providers.some((item: string) => !['google', 'email'].includes(item))",
  "providers.includes('google')",
  "currentLevel !== 'aal2'",
  'hasVerifiedTotpForSession(url, token)',
  ".from('trusted_device_sessions')",
  ".from('medstock_active_sessions')",
];
if (deletionFunction && deletionSecurityRequirements.some(requirement => !deletionFunction.includes(requirement))) {
  errors.push('Account deletion must validate the verified caller, allow only Google/email providers, enforce the current approved device session, and require AAL2 plus verified TOTP for Google-linked accounts.');
}
if (deletionMigration && (!deletionMigration.includes('ownership_transferred') || !deletionMigration.includes('empty_organisations_deleted') || !deletionMigration.includes('to service_role'))) errors.push('Account deletion cleanup must preserve shared organisations and restrict execution to service_role.');

const googleOnlyTokens = ['signInWithOtp','auth-magic-link','auth-email-otp','OR CONTINUE WITH EMAIL'];
for (const token of googleOnlyTokens) {
  if (appHtml.includes(token)) errors.push(`Legacy email authentication reference remains in the client app: ${token}`);
}
if (!appHtml.includes("client.auth.signInWithOAuth({provider:'google'")) {
  errors.push('Google OAuth sign-in must remain available.');
}
if (!appHtml.includes("client.auth.signInWithOAuth({provider:'google'") || appHtml.includes('client.auth.signInWithPassword(') || appHtml.includes('async function submitEmailAuth(e)')) errors.push('The app must offer Google OAuth only and remove email/password sign-in.');
if (!appHtml.includes('function lockApplication') || !appHtml.includes('appLockOverlay')) errors.push('The local app PIN lock is missing.');
if (!appHtml.includes('function showNotificationOnboarding') || !appHtml.includes('notificationPermissionBanner') || !appHtml.includes('data-action="request-notifications"') || appHtml.includes('allow-notifications-onboarding') || appHtml.includes('function openNotificationSetupPrompt')) errors.push('A single persistent notification permission banner and Settings enable action are required; duplicate first-launch permission modals must be absent.');

if (!appHtml.includes("toast('Expiry reminders are on.')") ||
    !appHtml.includes("toast('Reminders are off. You can turn them on in Settings.')") ||
    !appHtml.includes('function buildNativeExpiryNotificationGroups(') ||
    !appHtml.includes('function nativeExpiryNotificationContent(') ||
    !appHtml.includes("addListener('localNotificationActionPerformed'") ||
    !appHtml.includes("route:'notifications'") ||
    !appHtml.includes('id="notificationTimingStatus"')) {
  errors.push('Android notifications must use the updated Allow/Deny messages, due-date grouping, short expiry text, unified Notification Centre routing and Settings-only timing status.');
}
if (appHtml.includes('scheduleNotificationSetupConfirmation') || appHtml.includes('NOTIFICATION_TEST_ID') || appHtml.includes('NOTIFICATION_TEST_KEY') || appHtml.includes('No test alert will be sent')) errors.push('Setup/test notifications and related scheduling identifiers must not remain in the Android notification flow.');
if (!appHtml.includes('async function getManagedNativePendingNotificationIds(') ||
    !appHtml.includes('cancelManagedNativePendingNotifications(plugin,previous,true)') ||
    !appHtml.includes("notification?.extra?.source==='medstock-alert'")) {
  errors.push('Android reminder refresh must inspect, cancel and verify old MedStock notifications in the actual pending queue before rescheduling.');
}
if (!appHtml.includes('updateNotificationPermissionBanner(true)') ||
    !appHtml.includes("permission?.systemDisabled") ||
    !appHtml.includes('await window.MedStockSettings.openNotificationSettings()')) {
  errors.push('Denied or system-disabled notification permission must leave a recovery banner and use the explicit Android Settings bridge.');
}
const permissionRequestBlock = appHtml.slice(appHtml.indexOf('async function requestNotifications(){'), appHtml.indexOf('function reviewAlert(id){'));
if (permissionRequestBlock.includes("if(!enabled)toast('Reminders could not be turned on.") ||
    permissionRequestBlock.includes("if(!enabled&&!state.settings.deviceNotificationsEnabled)toast")) {
  errors.push('Native notification schedule failures must not show duplicate confirmation toasts.');
}
if (appHtml.includes("if(state.settings.deviceNotificationsEnabled)setTimeout(()=>scheduleNativeExpiryNotifications")) errors.push('A duplicate startup timer must not race the app-resume reminder scheduler.');
if (!appHtml.includes("addListener?.('appStateChange'")) errors.push('Android notification refresh must be wired to the native app-resume event.');
if (!appHtml.includes("MEDSTOCK_NOTIFICATION_CHANNEL_ID='medstock-expiry-alerts-heads-up-v3'") || !appHtml.includes("sound:'medstock_notification.wav'") || !appHtml.includes('importance:5') || !appHtml.includes('visibility:0') || !appHtml.includes('channelId:MEDSTOCK_NOTIFICATION_CHANNEL_ID') || !fs.existsSync(path.join(root,'android-resources/raw/medstock_notification.wav'))) errors.push('Android reminders must use the new high-importance private heads-up channel with its bundled custom sound.');
if (appHtml.includes('Daily stock summary: ') || appHtml.includes('daily-review') || appHtml.includes('missedCount')) errors.push('Daily summary and catch-up push notifications must not be scheduled.');
if (/id="(?:whatsappAccessToken|whatsappPhoneNumberId|brevoApiKey|brevoSenderEmail)"|data-action="(?:save-whatsapp-api-config|save-brevo-config|test-whatsapp-api|test-brevo-email)"/i.test(appHtml)) errors.push('Removed email/WhatsApp provider settings must not remain in the app interface.');
if (appHtml.includes('function sendEmailDraft') || appHtml.includes('function sendWhatsAppDraft') || appHtml.includes('function saveNotificationChannels')) errors.push('Retired manual email/WhatsApp actions must remain removed from the simplified local-first app.');
const localEncryptionPlugin = read('android-resources/java/MedStockSettingsPlugin.java.template') || '';
const localEncryptionBridge = read('scripts/native-bridge-entry.js') || '';
if (!appHtml.includes("const LOCAL_INVENTORY_ENCRYPTION_FORMAT='medstock-encrypted-local-data'") ||
    !appHtml.includes('async function encryptLocalInventoryText(') ||
    !appHtml.includes('async function decryptLocalInventoryText(') ||
    !appHtml.includes('localStorage.setItem(KEY,encrypted)') ||
    appHtml.includes('localStorage.setItem(KEY,JSON.stringify(state))')) {
  errors.push('Local inventory must be encrypted before persistent writes and decrypted only after validation.');
}
if (!localEncryptionPlugin.includes('KeyStore.getInstance("AndroidKeyStore")') ||
    !localEncryptionPlugin.includes('AES/GCM/NoPadding') ||
    !localEncryptionPlugin.includes('setKeySize(256)') ||
    !localEncryptionPlugin.includes('GCMParameterSpec(128, iv)') ||
    !localEncryptionBridge.includes("registerPlugin('MedStockSettings')") ||
    !localEncryptionBridge.includes('window.MedStockSettings = MedStockSettings')) {
  errors.push('Android local inventory encryption must use the registered Android Keystore AES-256-GCM plugin.');
}
if (!appHtml.includes('function scanBarcodeForAddStock') || !appHtml.includes('name="barcode"')) errors.push('The product barcode scanner is missing.');
if (!appHtml.includes("addListener?.('appRestoredResult'")) errors.push('The barcode scanner must recover scan results after Android process restoration.');
if (!appHtml.includes('allowWhileIdle:true')) errors.push('Android one-shot reminders must request Doze-aware delivery.');
if (!appHtml.includes('function exactAlarmAllowed(') ||
    !appHtml.includes('checkExactNotificationSetting') ||
    !appHtml.includes('isExactNotification:exactAlarm') ||
    !appHtml.includes('Android may delay reminders beyond your saved reminder time.') ||
    !appHtml.includes('continue using Android inexact reminders')) errors.push('Android expiry reminders must use exact due-date scheduling only when Android grants the user-controlled access, fall back to inexact delivery otherwise, and explain timing only in Settings.');
if (appHtml.includes('isExactNotification:true')) errors.push('Android reminders must never force exact alarms without checking the user-controlled Android permission.');
const desktopSidebar = appHtml.match(/\.sidebar\{[^}]*\}/);
if (!desktopSidebar || !/position:fixed/.test(desktopSidebar[0]) || !/top:60px/.test(desktopSidebar[0]) || !/bottom:0/.test(desktopSidebar[0]) || !/overflow-y:auto/.test(desktopSidebar[0])) errors.push('Desktop sidebar must remain fixed below the header and independently scrollable.');
if (!appHtml.includes('position:fixed;left:0;right:0;top:56px;bottom:auto;width:100%;z-index:35') || !appHtml.includes('overflow-x:auto') || !appHtml.includes('aria-label="Main navigation"')) errors.push('Mobile sidebar must remain fixed and horizontally scrollable below the header.');
if (appHtml.includes('function sendEmailDraft') || appHtml.includes('function sendWhatsAppDraft') || appHtml.includes('function saveNotificationChannels')) errors.push('Retired manual email/WhatsApp actions must remain removed from the simplified local-first app.');
if (fs.existsSync(path.join(root, 'index.before-wrap-fix.html'))) errors.push('Remove the obsolete HTML backup because it contains removed notification-provider code.');
if (fs.existsSync(path.join(root, 'WHATSAPP_API_SETUP.txt')) || fs.existsSync(path.join(root, 'MANUAL_MESSAGE_SHARING.txt'))) errors.push('Obsolete WhatsApp API and manual-message setup guides must be removed.');
if (/async function brevoApi|function saveBrevoConfig|function saveWhatsAppApiConfig|function loadBrevoStatus|function loadWhatsAppStatus|api\.brevo\.com|graph\.facebook\.com|id="(?:whatsappAccessToken|whatsappPhoneNumberId|brevoApiKey|brevoSenderEmail)"/i.test(appHtml)) errors.push('Automated email/WhatsApp provider APIs and credential fields must be removed from the app.');
const desktopServerSource = read('server.js') || '';
if (/api\.brevo\.com|graph\.facebook\.com/i.test(desktopServerSource) || !desktopServerSource.includes('removeLegacyProviderFiles')) errors.push('Desktop server must not send provider messages and must remove legacy credential files.');
const buildRequiredFiles = [
  'package-lock.json',
  'index.html',
  'public/index.html',
  'www/index.html',
  'manifest.webmanifest',
  'public/manifest.webmanifest',
  'www/manifest.webmanifest',
  'service-worker.js',
  'public/service-worker.js',
  'www/service-worker.js',
  'icon.svg',
  'public/icon.svg',
  'www/icon.svg',
  'scripts/native-bridge-entry.js',
  { path: 'android-resources/raw/medstock_notification.wav', minimumBytes: 1000 },
  'scripts/build-native-bridge.js',
  'scripts/build-vendor-libs.js',
  { path: 'native-bridge.js', minimumBytes: 10000 },
  { path: 'public/native-bridge.js', minimumBytes: 10000 },
  { path: 'www/native-bridge.js', minimumBytes: 10000 },
  { path: 'vendor/supabase.js', minimumBytes: 10000 },
  { path: 'vendor/xlsx.full.min.js', minimumBytes: 10000 },
  { path: 'public/vendor/supabase.js', minimumBytes: 10000 },
  { path: 'public/vendor/xlsx.full.min.js', minimumBytes: 10000 },
  { path: 'www/vendor/supabase.js', minimumBytes: 10000 },
  { path: 'www/vendor/xlsx.full.min.js', minimumBytes: 10000 },
];
errors.push(...buildInputValidation.requiredFileErrors(root, buildRequiredFiles));
errors.push(...buildInputValidation.javascriptTreeErrors(root, ['scripts', 'server.js', 'service-worker.js']));

for (const [label, html, baseDirectory] of [
  ['index.html', read('index.html') || '', root],
  ['public/index.html', read('public/index.html') || '', path.join(root, 'public')],
  ['www/index.html', appHtml, path.join(root, 'www')],
]) {
  errors.push(...buildInputValidation.htmlScriptErrors(html, baseDirectory, label));
  errors.push(...buildInputValidation.localMediaAssetErrors(html, baseDirectory, label));
}


if (!appHtml.includes('callback.searchParams') || !appHtml.includes('exchangeCodeForSession(code)')) errors.push('Native Google OAuth must extract and exchange the PKCE code from the deep link.');
const expectedNativeCallback = config?.appId ? config.appId + '://login-callback' : '';
const expectedAuthRedirectFunction = expectedNativeCallback
  ? "function authRedirectUrl(){return shouldUseNativeGoogleOAuth()?'" + expectedNativeCallback + "':window.location.origin}"
  : '';
if (!expectedAuthRedirectFunction || !appHtml.includes(expectedAuthRedirectFunction) ||
    !androidResources?.includes('<string name="custom_url_scheme">' + (config?.appId || '') + '</string>') ||
    !appHtml.includes('const nativeRedirectTo=authRedirectUrl()') ||
    !appHtml.includes("authorizeUrl.searchParams.get('redirect_to')") ||
    !appHtml.includes('requestedRedirect!==nativeRedirectTo')) {
  errors.push('Android Google OAuth must use the Capacitor appId as its native callback scheme in both the app and Android manifest generator.');
}
if (!appHtml.includes('APP_LOCK_ATTEMPTS_STORAGE_KEY') || !appHtml.includes('persistAppLockAttempts()')) {
  errors.push('PIN failed-attempt and lockout state must persist across restarts.');
}
if (!appHtml.includes('max-width:calc(100vw - 32px)') || !appHtml.includes('word-wrap:break-word') || !appHtml.includes('left:50%')) {
  errors.push('Toast notifications must remain within the mobile viewport.');
}
if (!appHtml.includes('function canExportLiveStock()') || !appHtml.includes('function returnableQuantityForBatch(batch)') || !appHtml.includes('function restoreBatch(id)')) {
  errors.push('Live-stock export, returned-quantity and archived-batch restore guards are required.');
}
if (!appHtml.includes('nativeGoogleOAuthCloseTimer') ||
    !appHtml.includes('Google sign-in did not return to MedStock') ||
    !appHtml.includes('Add com.medstock.alert://login-callback') ||
    !appHtml.includes('https://xvsagsfuejuzfkkysdgv.supabase.co/auth/v1/callback') ||
    !appHtml.includes('},1800);') ||
     !appHtml.includes('if(googleOAuthStarting)return') ||
     !appHtml.includes("button.disabled=true;button.setAttribute('aria-busy','true')") ||
    appHtml.includes("toast('Google sign-in was cancelled. You can try again.')")) {
  errors.push('Android OAuth must allow time for the native callback and give the exact Supabase redirect configuration when it does not arrive.');
}
if (pkg) {
  for (const required of ['@capacitor/app','@capacitor/browser','@capacitor/filesystem','@capacitor/share','@capacitor/local-notifications','@capacitor-mlkit/barcode-scanning']) {
    if (!pkg.dependencies?.[required]) errors.push('Missing native Capacitor plugin: ' + required);
  }
}

if (appHtml.includes('<script src="vendor/supabase.js"></script>') ||
    appHtml.includes('<script src="vendor/xlsx.full.min.js"></script>')) {
  errors.push('Supabase and Excel vendor bundles must not block initial HTML parsing.');
}
if (!appHtml.includes("loadVendorScript('vendor/supabase.js','supabase')") ||
    !appHtml.includes("loadVendorScript('vendor/xlsx.full.min.js','XLSX')") ||
    !appHtml.includes('function hasPersistedSupabaseSession()')) {
  errors.push('Supabase and Excel libraries must load on demand with persisted-session detection at startup.');
}

const webFiles = ['www/index.html', 'www/service-worker.js', 'www/manifest.webmanifest', 'public/index.html', 'public/service-worker.js', 'public/manifest.webmanifest'];
for (const relative of webFiles) {
  const content = fs.existsSync(path.join(root, relative)) ? fs.readFileSync(path.join(root, relative), 'utf8') : '';
  if (/\bservice_role\b|sb_secret_[A-Za-z0-9_-]+|SUPABASE_SERVICE_ROLE_KEY/i.test(content)) {
    errors.push(`Possible privileged Supabase secret found in client file: ${relative}`);
  }
}

if (process.versions.node.split('.')[0] < 24) {
  warnings.push('Capacitor 9 Android builds require Node.js 24 or newer.');
}


function scanForPrivateSigningMaterial(directory, relative = '') {
  const ignoredDirectories = new Set(['.git','node_modules']);
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (ignoredDirectories.has(entry.name)) continue;
      scanForPrivateSigningMaterial(path.join(directory,entry.name),path.join(relative,entry.name));
      continue;
    }
    if (entry.isFile() && (/\.(?:jks|keystore|p12|pfx)$/i.test(entry.name) || /^key\.properties$/i.test(entry.name))) {
      errors.push('Private Android signing material must not be committed: ' + path.join(relative,entry.name));
    }
  }
}
scanForPrivateSigningMaterial(root);

if (warnings.length) {
  console.log('Preflight warnings:');
  for (const warning of warnings) console.log(` - ${warning}`);
}
if (errors.length) {
  console.error('Preflight failed:');
  for (const error of errors) console.error(` - ${error}`);
  process.exitCode = 1;
} else {
  console.log('MedStock Alert preflight passed: app mirrors, Capacitor config, pinned dependencies and client-secret scan are OK.');
}
