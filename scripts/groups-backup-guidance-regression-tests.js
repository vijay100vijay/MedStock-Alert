'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const app = read('index.html');
const edge = read('supabase/functions/medstock-groups/index.ts');
const migration = read('supabase/migrations/20270101060527_medstock_groups.sql');
const updateMigration = read('supabase/migrations/20270101063234_medstock_group_update_sharing.sql');
const readinessMigration = read('supabase/migrations/20270101070000_medstock_groups_readiness_indexes.sql');
const privacy = read('privacy.html');
const sw = read('service-worker.js');
const config = read('supabase/config.toml');

const settingsIndex = app.indexOf('data-page="settings"');
const groupsIndex = app.indexOf('data-page="groups"');
const certificatesIndex = app.indexOf('data-page="certificates"');
assert.ok(settingsIndex >= 0 && settingsIndex < groupsIndex && groupsIndex < certificatesIndex,
  'Groups must appear in the sidebar directly below Settings & backup.');
assert.ok(app.includes("'groups'") && app.includes('groups:groupsPage'), 'Groups must be included in navigation and page rendering.');
assert.ok(app.includes('function groupsPage()') && app.includes('function loadGroupsPage('), 'Groups page and loader must exist.');
assert.ok(app.includes("GROUPS_FUNCTION_NAME='medstock-groups'") && app.includes("functions.invoke(GROUPS_FUNCTION_NAME"),
  'Groups actions must use the authenticated Supabase Edge Function.');
assert.ok(app.includes("function activeTourSteps(){if(tourMode==='backup')return backupTourSteps;if(tourMode==='groups')return groupsTourSteps"),
  'Backup/Restore and Groups must use their own guided-tour steps.');
assert.ok(app.includes("data-action=\"start-backup-tour\"") && app.includes("data-action=\"start-groups-tour\""),
  'Both separate guided tours must be reachable from their screens.');
assert.ok(app.includes("function startTour(mode='full'){tourMode=['quick','watch','backup','groups'].includes(mode)?mode:'full'"),
  'Tour runner must accept the two new guided-tour modes.');

const createInvite = edge.slice(edge.indexOf('const randomCode'), edge.indexOf('const isUuid'));
assert.match(createInvite, /0123456789/);
assert.match(createInvite, /ABCDEFGHJKLMNPQRSTUVWXYZ/);
assert.match(createInvite, /for \(let i = 0; i < 5; i\+\+\)/);
assert.match(createInvite, /for \(let i = 5; i < 10; i\+\+\)/);
assert.ok(edge.includes('^[0-9]{5}[A-Z]{5}$'), 'Invitation code must be five digits followed by five letters.');
assert.ok(edge.includes('invite_code_hash') && edge.includes('await sha256(code)'), 'Only a hash of the invite code may be stored.');
assert.ok(edge.includes('>= 8') && edge.includes('15 * 60 * 1000'), 'Invitation attempts must be rate-limited.');
assert.ok(edge.includes('data.created_by !== userId'), 'Admin operations must verify the immutable creator identity.');
assert.ok(edge.includes('Only the original group creator can perform this admin action') && edge.includes('Admin ownership cannot be transferred'),
  'Admin ownership must remain permanently with the original creator.');
for (const action of ['respond_request','set_sharing','remove_member','delete_group','rotate_code']) {
  assert.ok(edge.includes('action === "' + action + '"') || edge.includes("action === '" + action + "'"), 'Missing Groups admin action: ' + action);
}
assert.ok(edge.includes('can_share_data: false'), 'New members must default to no data sharing.');
assert.ok(edge.includes('if (!membership.can_share_data || !membership.share_updates_enabled)'), 'Data uploads must require both admin permission and member opt-in.');
assert.ok(edge.includes('action === "set_my_updates"'), 'Each member must control their own update-sharing opt-in.');
assert.ok(edge.includes('membership.can_share_data || !membership.share_updates_enabled'), 'Uploads must require both admin permission and member opt-in.');
assert.ok(edge.includes('share_updates_enabled'), 'Only members who opted in may be listed and viewed as shared-data sources.');
assert.ok(updateMigration.includes('add column if not exists share_updates_enabled boolean not null default false'), 'Member sharing consent must default to OFF in the database.');
assert.ok(readinessMigration.includes('medstock_group_data_group_updated_idx') && readinessMigration.includes("notify pgrst, 'reload schema'"), 'Groups server readiness migration must add lookup indexes and refresh the Data API schema cache.');

assert.ok(edge.includes("action === \"sync_data\"") || edge.includes("action === 'sync_data'"), 'Members must be able to sync their permitted business records.');
assert.ok(edge.includes('action === "get_group_data"') || edge.includes("action === 'get_group_data'"), 'Approved members must be able to read shared group snapshots.');
assert.ok(edge.includes('onConflict: "group_id,user_id"'), 'Member snapshots must update per member and group.');
for (const field of ['products','batches','movements','discarded','alerts','equipment','certificates','settings']) {
  assert.ok(edge.includes(field), 'Shared record schema is missing ' + field + '.');
}
assert.ok(edge.includes('for (const key of ["lowStockDefault", "customCategories"])'),
  'Only low-stock defaults and custom categories may be shared.');
assert.ok(!edge.slice(edge.indexOf('const settings: Json = {}'), edge.indexOf('return {')).includes('orgName'),
  'Organisation identity must not be included in shared settings.');
assert.ok(!edge.slice(edge.indexOf('const settings: Json = {}'), edge.indexOf('return {')).includes('userName'),
  'Personal user name must not be part of shared settings.');
assert.ok(migration.includes('enable row level security'), 'Groups tables must have RLS enabled.');
assert.ok(migration.includes('revoke all on table public.medstock_group_data from anon, authenticated, public'),
  'Groups data must not be directly accessible to client roles.');
assert.ok(migration.includes('grant all on table public.medstock_group_data to service_role'),
  'Only the server-side role should manage group snapshots.');
assert.ok(config.includes('project_id = "arginrgfbqfygtvshhfv"'), 'This testing branch must target the isolated Auth-Test project.');
assert.ok(config.includes('[functions.medstock-groups]') && config.includes('verify_jwt = true'),
  'Groups Edge Function must require JWT verification.');

assert.ok(app.includes('id="backupIntro"'), 'Backup page must explain local storage.');
for (const phrase of ['private storage on this phone','MedStockExports','Android Share sheet','Downloads folder','at least 10 characters','Older unencrypted MedStock JSON backups are also accepted','Restore from JSON backup']) {
  assert.ok(app.includes(phrase), 'Beginner backup/restore guide is missing: ' + phrase);
}
assert.ok(app.includes("algorithm:'AES-256-GCM'") && app.includes("kdf:'PBKDF2-SHA-256'"),
  'Encrypted backup format must remain AES-256-GCM and PBKDF2-SHA-256.');
assert.ok(app.includes("payload={app:'MedStock Alert',version:2,exportedAt:new Date().toISOString(),data:state}"),
  'The full local app state must remain the basis of the encrypted JSON backup.');
assert.ok(app.includes("if(!confirm('Restore this validated backup? Current local data will be replaced."),
  'Restore must retain validation and an overwrite warning.');
assert.ok(app.includes('function validateBackupPayload(root)'), 'Backup restore validation must remain enabled.');
assert.ok(app.includes('function openSharedPreview(data,meta)') && app.includes('function closeSharedPreview(showMessage=true)'), 'Shared records must open in a closable full-app preview.');
assert.ok(app.includes('Read-only preview') && app.includes('Your own records are safe and unchanged'), 'The shared preview must clearly state that it is read-only and leaves local records unchanged.');
assert.ok(app.includes("function save(){if(dataRecoveryRequired&&!recoveryWriteAllowed){") && app.includes("document.body?.classList?.contains('shared-preview-mode')"), 'Local save must be blocked while shared preview is open.');
assert.ok(app.includes('SHARED_PREVIEW_PAGES') && app.includes("document.body?.classList?.contains('shared-preview-mode')&&!SHARED_PREVIEW_PAGES.has(p)"), 'Settings, Groups and profile pages must be unavailable during shared preview.');
assert.ok(app.includes("data-action='close-shared-preview'") || app.includes('data-action="close-shared-preview"'), 'Shared preview must have a top Close control.');
assert.ok(app.includes('Share my business-record updates with the original group admin'), 'Group settings must provide a member-controlled full-data sharing opt-in.');
assert.ok(!app.includes('everyone in this group') && privacy.includes("Only the original group admin can open a member's shared snapshot") && privacy.includes('made available only to the original group admin'), 'Groups UI and privacy notice must match admin-only shared-snapshot access.');
assert.ok(app.includes('function groupUpdateNoticeMarkup()') && app.includes('data-action="dismiss-group-update"'), 'New incoming group updates must show Open and Close notices.');
assert.ok(app.includes('Your original local data is back.'), 'Closing a shared preview must restore the original local view.');
assert.ok(app.includes('data-action="toggle-my-group-updates"') && app.includes('set_my_updates'), 'Each approved member must be able to opt in or out of updates.');
assert.ok(app.includes('function dismissGroupUpdate(groupId,userId,updatedAt)'), 'Members must be able to close an update notice without deleting their own or the sender’s records.');
assert.ok(app.includes('setInterval(()=>{if(!document.hidden&&!sharedPreviewMode)refreshGroupUpdates(true)},45000)'), 'New group updates must be polled while the app is open.');

assert.ok(app.includes('queueGroupSync();return true'), 'Local saves must schedule a permitted group sync.');
assert.ok(app.includes('Your personal records are still saved locally on this device'),
  'Groups UI must reassure users that the local copy remains on-device.');
assert.ok(privacy.includes('Sharing is off by default') && privacy.includes('cannot retract information'),
  'Privacy policy must explain optional Groups and limits of revoking shared information.');
assert.ok(sw.includes("const CACHE='medstock-alert-v25';"), 'The app cache must be bumped so devices fetch the new app HTML.');
assert.ok(app.includes('class="groups-hero"') && app.includes('data-action="new-group"') && app.includes('data-action="join-group"'), 'Groups must offer distinct Telegram-inspired Create a Group and Join a Group actions.');
assert.ok(app.includes('id="groupsSearch"') && app.includes('function filterGroupsList()'), 'Members must be able to search their groups.');
assert.ok(app.includes('function checkGroupsServer(force=false)') && app.includes("callGroups('health_check')"), 'Groups screen must check the database/API setup before listing groups.');
assert.ok(app.includes('data-action="share-group-code"') && app.includes('window.MedStockShare?.share') && app.includes('navigator.share'), 'Admins must be able to share invitation details with the native Android Share sheet and browser fallback.');
assert.ok(edge.includes('action === "health_check"') && edge.includes('GROUPS_SCHEMA_NOT_READY'), 'Groups Edge Function must expose an authenticated server-readiness check.');
assert.ok(privacy.includes('Optional Groups can store a separate shared snapshot') && privacy.includes('cannot retract information'), 'Privacy policy must accurately explain optional group snapshots and revocation limits.');

process.stdout.write('PASS Groups permissions, invitation code security, local-first sharing, backup/restore guidance and separate tours.\n');
