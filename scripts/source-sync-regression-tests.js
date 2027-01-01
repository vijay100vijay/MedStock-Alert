'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const expectedMigrations = [
  "20261223045018_medstock_cloud_initial.sql",
  "20261223045649_medstock_cloud_fk_indexes.sql",
  "20261223050350_enable_pg_cron_and_pg_net.sql",
  "20261223050441_secure_scheduler_secret_vault.sql",
  "20261223050520_schedule_medstock_expiry_worker.sql",
  "20261223050554_grant_scheduler_service_role_table_access.sql",
  "20261223050844_medstock_scheduler_setup_v393.sql",
  "20261223160234_google_only_auth_and_rls_hardening.sql",
  "20261223160444_google_auth_rpc_privileges_hardening.sql",
  "20261223161021_enforce_google_provider_only_and_grant_rls_helpers.sql",
  "20261223161343_move_privileged_organisation_rpc_logic_to_private_schema.sql",
  "20261224075813_prepare_account_deletion.sql",
  "20261224080026_harden_account_deletion_cleanup.sql",
  "20261224142356_verified_email_auth_and_organisation_profiles.sql",
  "20261224142423_secure_organisation_profile_rpc_wrappers.sql",
  "20261224142828_trusted_device_email_approval.sql",
  "20261224150537_single_active_account_session_and_linked_password.sql",
  "20261224151211_backwards_compatible_device_activation.sql",
  "20261224151502_revoke_legacy_trusted_sessions.sql",
  "20261224152044_approved_device_takeover.sql",
  "20261224154316_invalidate_pending_device_approval_on_release.sql",
  "20261224160027_require_totp_for_google_linked_accounts.sql",
  "20261224175812_automatic_team_alert_inbox_and_acknowledgements.sql",
  "20261224180122_backup_contact_escalation_and_notification_audit_names.sql",
  "20261224180843_index_team_notification_backup_contact.sql",
  "20261224185216_expand_healthcare_organisation_types.sql",
  "20261225163204_stage1_staff_records_access_control.sql",
  "20261226101620_grant_trusted_device_session_read_update_to_service_role.sql",
  "20261226101654_require_verified_totp_for_google_database_access.sql",
  "20261227180533_add_privacy_safe_crash_reports.sql",
  "20261227180537_fix_crash_report_version_constraint.sql",
  "20261227180541_schedule_crash_report_retention.sql",
  "20261228100936_phase1_backup_action_categories_staff_audit.sql",
  "20261228101220_phase1_harden_legacy_notification_action_permissions.sql",
  "20261228102220_phase2_team_inbox_demo_escalation.sql",
  "20261229212213_disable_local_only_cloud_features.sql",
  "20270101060527_medstock_groups.sql",
  "20270101063234_medstock_group_update_sharing.sql",
  "20270101070449_medstock_groups_readiness_indexes.sql",
  "20270101083606_add_missing_foreign_key_indexes.sql",
  "20270101083624_add_organization_member_user_index.sql",
  "20270101083642_deny_direct_api_access_to_service_managed_tables.sql"
];
const actualMigrations = fs.readdirSync(path.join(root,'supabase','migrations'))
  .filter(name => name.endsWith('.sql')).sort();

assert.deepEqual(actualMigrations, expectedMigrations, 'Tracked migrations must mirror the active MedStock database history.');
assert.equal(read('index.html'), read('public/index.html'), 'public app HTML must match canonical HTML.');
assert.equal(read('index.html'), read('www/index.html'), 'www app HTML must match canonical HTML.');
assert.match(read('index.html'), /const MEDSTOCK_APP_VERSION='3\.16\.0';/);
assert.equal(read('service-worker.js'), read('public/service-worker.js'));
assert.equal(read('service-worker.js'), read('www/service-worker.js'));
assert.ok(read('service-worker.js').includes("const CACHE='medstock-alert-v22';"));
assert.equal(JSON.parse(read('package.json')).dependencies['@capacitor/browser'], '9.0.3', 'Capacitor Browser must be a direct pinned dependency.');
assert.equal(JSON.parse(read('package-lock.json')).packages[''].dependencies['@capacitor/browser'], '9.0.3', 'Capacitor Browser must remain locked to the same version.');
const capacitor = JSON.parse(read('capacitor.config.json'));
assert.equal(capacitor.android.zoomEnabled, true, 'Android WebView zoom must remain enabled as in the 3.16.0 APK.');
for (const resource of [
  'android-resources/mipmap-xxxhdpi/ic_launcher.webp',
  'android-resources/mipmap-xxxhdpi/ic_launcher_round.webp',
  'android-resources/drawable/medstock_brand_mark.xml',
  'android-resources/drawable/medstock_splash_mark.xml',
  'android-resources/drawable/splash.xml',
  'android-resources/mipmap-anydpi-v26/ic_launcher.xml',
  'android-resources/mipmap-anydpi-v26/ic_launcher_round.xml',
  'android-resources/values/medstock_icon_colors.xml',
  'android-resources/drawable/ic_stat_medstock.xml',
  'android-resources/xml/backup_rules.xml',
  'android-resources/xml/data_extraction_rules.xml',
  'android-resources/java/MedStockSettingsPlugin.java.template'
]) assert.ok(fs.existsSync(path.join(root, resource)), 'Missing tracked Android branding resource: ' + resource);
assert.ok(read('scripts/add-android-resources.js').includes('installBrandingResources(appMain)'), 'Android resource generation must install the tracked launcher and splash assets.');
assert.ok(read('scripts/add-android-resources.js').includes("path.join(androidResourcesRoot, 'java', 'MedStockSettingsPlugin.java.template')"), 'The custom Java notification-settings plugin must be installed from a tracked source template.');
assert.ok(read('android-resources/java/MedStockSettingsPlugin.java.template').includes('shouldShowNotificationPermissionRationale'), 'The editable Java plugin source must contain the notification rationale method.');
assert.ok(read('android-resources/xml/backup_rules.xml').includes('<full-backup-content>'), 'Android backup exclusion rules must be tracked as source XML.');
assert.ok(read('android-resources/xml/data_extraction_rules.xml').includes('<device-transfer>'), 'Android data extraction rules must be tracked as source XML.');
assert.ok(read('android-resources/drawable/ic_stat_medstock.xml').includes('android:pathData='), 'Android notification icon vector must be tracked as source XML.');
assert.ok(!read('scripts/add-android-resources.js').includes('const settingsPluginSource = `package ${packageName};'), 'Custom Java plugin code must not exist only as an inline generator string.');
assert.ok(read('APK_3.16.0_SOURCE_ALIGNMENT_AUDIT.md').includes('14 DEX files'), 'APK audit must include the inspected DEX class inventory.');
assert.ok(read('docs/APK_3.16.0_RECOVERY_INVENTORY.md').includes('No separate app-authored Java/Kotlin business-logic class'), 'APK inventory must distinguish DEX runtime dependencies from first-party source.');
assert.ok(read('android-resources/drawable/medstock_brand_mark.xml').includes('android:scaleX="0.70"'), 'Adaptive launcher mark must fit inside the Android mask safe zone.');
assert.ok(read('android-resources/drawable/splash.xml').includes('android:width="140dp"'), 'Splash mark must use the source-scaled layout.');
const apkAudit = read('APK_3.16.0_SOURCE_ALIGNMENT_AUDIT.md');
assert.ok(apkAudit.includes('56d6ce8834aa4415d119ef7a91b7307ee4cf8ba4e6acfa5dbee4fcac0c34a579'), 'APK audit must identify the exact inspected 3.16.0 APK.');
assert.ok(apkAudit.includes("MEDSTOCK_APP_VERSION='3.10.7'"), 'APK audit must preserve the bundled HTML version mismatch.');
const apkInventory = read('docs/APK_3.16.0_RECOVERY_INVENTORY.md');
assert.ok(apkInventory.includes('assets/public/index.html'), 'APK recovery inventory must cover the embedded web application.');
assert.ok(apkInventory.includes('scripts/native-bridge-entry.js'), 'APK recovery inventory must map generated bridge code to editable source.');
assert.ok(apkInventory.includes('DEX bytecode'), 'APK recovery inventory must distinguish compiled bytecode from editable source.');
const debugWorkflow = read('.github/workflows/android-debug-apk.yml');
assert.ok(debugWorkflow.includes('Build MedStock Alert 3.16.0 Debug APK from selected branch'), 'The debug workflow must build the selected 3.16.0 Android source branch.');
assert.ok(debugWorkflow.includes('workflow_run:') && debugWorkflow.includes('workflows: ["MedStock Alert parallel feature and security regression"]') && debugWorkflow.includes('types: [completed]') && debugWorkflow.includes('branches: [main, digest-format-popup-2026-12, fix/notification-newline-rendering, fix/google-oauth-callback-2027-01-01]'), 'Automatic debug builds must wait for a successful regression matrix on the selected release/test branches.');
assert.ok(debugWorkflow.includes('push:') && debugWorkflow.includes('branches: [main, digest-format-popup-2026-12, fix/notification-newline-rendering, fix/google-oauth-callback-2027-01-01]'), 'The selected test branch must also support an isolated debug-build trigger.');
assert.ok(debugWorkflow.includes("if: github.event_name == 'workflow_dispatch' || github.event_name == 'push' || github.event.workflow_run.conclusion == 'success'"), 'APK builds must be gated on regression success for workflow_run, while an isolated branch trigger and manual dispatch remain supported.');
assert.ok(debugWorkflow.includes("ref: ${{ github.event_name == 'workflow_run' && github.event.workflow_run.head_sha || github.ref }}"), 'Manual APK dispatch must use the selected ref; automatic APK builds must use the exact commit that passed the matrix.');
assert.ok(debugWorkflow.includes('assembleDebug'), 'The 3.16.0 debug workflow must assemble a debug APK.');
assert.ok(debugWorkflow.includes('timeout-minutes: 30') && debugWorkflow.includes('--console=plain --max-workers=2 assembleDebug'), 'Gradle APK assembly must have a finite step timeout, readable console output and limited worker concurrency.');
assert.ok(debugWorkflow.includes('MedStock-Alert-v3.16.0-debug-APK'), 'The debug workflow must publish the verified 3.16.0 APK artifact.');
assert.ok(!debugWorkflow.includes('          name: MedStock-Alert-v3.16.0-source\n          path:'), 'The debug workflow may download the verified source ZIP for tour assets but must not upload a duplicate source ZIP.');
const sourceWorkflow = read('.github/workflows/medstock-source-archive.yml');
const retiredTourWorkflowPaths = [
  '.github/workflows/feature-parity-validation.yml',
  '.github/workflows/medstock-source-archive.yml',
  '.github/workflows/android-debug-apk.yml'
];
for (const workflowPath of retiredTourWorkflowPaths) {
  const workflowSource = read(workflowPath);
  assert.ok(!workflowSource.includes('cmp scripts/prepare-tour-video.js') &&
    !workflowSource.includes('MEDSTOCK_PREVERIFIED_TOUR_MEDIA=1 node scripts/tour-video-regression-tests.js'),
    'Retired Watch Tour video assets must not be restored or validated by ' + workflowPath + '.');
  assert.ok(!workflowSource.includes('actions/download-artifact@v4') ||
    !workflowSource.includes('name: MedStock-Alert-v3.16.0-source'),
    'No release workflow may download the source archive only to restore retired Watch Tour video assets: ' + workflowPath + '.');
}
assert.ok(sourceWorkflow.includes('source archive (no APK)'), 'The separate source archive workflow must remain source-only.');
assert.ok(sourceWorkflow.includes('workflow_run:') && sourceWorkflow.includes('workflows: ["MedStock Alert parallel feature and security regression"]') && sourceWorkflow.includes('types: [completed]') && sourceWorkflow.includes('branches: [main]'), 'Source packaging must wait for the main-branch regression matrix workflow.');
assert.ok(sourceWorkflow.includes("if: github.event_name == 'workflow_dispatch' || github.event.workflow_run.conclusion == 'success'"), 'Source packaging must only start automatically after the regression matrix succeeds.');
assert.ok(sourceWorkflow.includes("ref: ${{ github.event_name == 'workflow_run' && github.event.workflow_run.head_sha || github.ref }}"), 'The source archive must package the exact matrix-tested commit; manual dispatch must use its selected ref.');
assert.ok(sourceWorkflow.includes('npm run preflight') && !sourceWorkflow.includes('npm run test:logic'), 'Source packaging must run preflight after the separate matrix has already run all regression tests.');
assert.ok(sourceWorkflow.includes('MedStock-Alert-v3.16.0-source'), 'The source archive workflow must publish the full source ZIP artifact.');
assert.ok(!sourceWorkflow.includes('repair/v3.10.7-sequential'), 'The source archive workflow must not select the older repair branch.');
assert.ok(!sourceWorkflow.includes('assembleDebug') && !sourceWorkflow.includes('assembleRelease'), 'The source archive workflow must not build an APK.');

const localOnlyTests = ['scripts/phase1-cloud-team-regression-tests.js','scripts/phase2-team-alert-regression-tests.js','scripts/phase3-realtime-regression-tests.js'];
for(const file of localOnlyTests)assert.ok(fs.existsSync(path.join(root,file)),'Missing local-only regression test: '+file);
const appSource=read('index.html');
assert.ok(appSource.includes('const LOCAL_ONLY_WORKSPACE=true'));
for(const retired of ['function showFirstRunOrganisationSetup()','function createCloudOrganisation(','function joinCloudOrganisation(','function inviteCloudMember(','function switchCloudOrganisation(','function loadCloudTeamAlerts(','function createCloudDemoAlert(','function loadCloudStaffRecords(','function saveCloudBackupPerson(','function pushCloudSnapshot(','function scheduleCloudSync(','cloudOrgSelect','organisationOnboardingForm'])assert.ok(!appSource.includes(retired),'Retired cloud/team feature remains: '+retired);
const notificationsSource=appSource.slice(appSource.indexOf('function notificationsPage(){'),appSource.indexOf('function viewNotification(id)'));
assert.ok(notificationsSource.includes('lowStockAlertPanel()')&&notificationsSource.includes('equipmentDuePanel()')&&notificationsSource.includes('certificateDuePanel()')&&notificationsSource.includes('alertsPage(false)'));
const settingsSource=appSource.slice(appSource.indexOf('function settingsPage(){'),appSource.indexOf('const CLOUD_ACTIVE_ORG_KEY'));
assert.ok(!settingsSource.includes('cloudStaffRecordsCard')&&!settingsSource.includes('backupPersonControls')&&!settingsSource.includes('cloudCreateOrgForm')&&!settingsSource.includes('cloudWorkspaceCard'));
for(const file of localOnlyTests)assert.ok(JSON.parse(read('package.json')).scripts['test:logic'].includes(file));
const apkAlignmentTest = 'scripts/apk-source-alignment-regression-tests.js';
assert.ok(fs.existsSync(path.join(root, apkAlignmentTest)), 'APK/source alignment regression test is missing.');
assert.ok(JSON.parse(read('package.json')).scripts['test:logic'].includes(apkAlignmentTest), 'APK/source alignment test must run from test:logic.');
const scheduler = read('supabase/functions/medstock-scheduler/index.ts');
assert.ok(scheduler.includes('status: 410')&&scheduler.includes('local-only app'));
assert.ok(!scheduler.includes('createClient')&&!scheduler.includes('organization_notifications')&&!scheduler.includes('backup_user_id'));
const localOnlyMigration=read('supabase/migrations/20261229212213_disable_local_only_cloud_features.sql');
assert.ok(localOnlyMigration.includes('cron.unschedule(r.jobid)')&&localOnlyMigration.includes('inventory_snapshots')&&localOnlyMigration.includes('organization_members'));
const config = read('supabase/config.toml');
for (const [slug, expected] of [['device-approval','false'],['delete-account','false'],['medstock-crash-report','true'],['medstock-scheduler','true']]) {
  assert.ok(config.includes('[functions.'+slug+']') && config.includes('verify_jwt = '+expected), 'JWT configuration missing for '+slug+'.');
}
process.stdout.write('PASS Supabase migrations, scheduled function, app mirrors and service-worker cache.\\n');
