'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=(name)=>fs.readFileSync(path.join(root,name),'utf8');
const app=read('index.html');
const backend=read('supabase/functions/medstock-groups/index.ts');
const config=read('supabase/config.toml');

assert.ok(app.includes('const LOCAL_ONLY_WORKSPACE=true'),'Inventory must remain local by default.');
assert.ok(app.includes("'profile','dashboard','inventory','movements','discarded','notifications','groups'"),'Groups must be an available app page.');
assert.ok(app.includes('data-page="groups"'),'Sidebar must expose Groups.');
assert.ok(app.includes("groups:groupsPage"),'The Groups page must be wired into the page renderer.');
assert.ok(app.includes("if(page==='groups')loadGroupsPage()"),'Opening Groups must load account and service state.');
assert.ok(app.includes("client.functions.invoke('medstock-groups'"),'The app must invoke the deployed Groups Edge Function.');
assert.ok(app.includes("medstockGroupsRequest('health_check')")&&app.includes("medstockGroupsRequest('list_groups')"));
assert.ok(app.includes('id="groupsCreateForm"')&&app.includes('id="groupsJoinForm"'));
assert.ok(app.includes('MEDSTOCK_GROUPS_INVITE_PATTERN=/^[0-9]{5}[A-Z]{5}$/'));
for(const action of ['create_group','join_group','list_groups','respond_request','set_sharing','set_my_updates','sync_data','get_group_data','rotate_code','leave_group','delete_group','remove_member','health_check']){
  assert.ok(backend.includes('action === "'+action+'"'),'Backend action missing: '+action);
}
assert.ok(backend.includes('caller.auth.getUser(tokenMatch[1])'),'Groups must validate the bearer token against Supabase Auth.');
assert.ok(backend.includes('authProviders.has("google")'),'The server must enforce Google provider independently of the client UI.');
assert.ok(backend.includes('if (authError || !authData.user)'),'Invalid sessions must be rejected.');
assert.ok(backend.includes('const serviceKey = envKey("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY")'));
assert.ok(backend.includes('async function isCreator(groupId: string)'),'Admin actions must verify original group ownership.');
assert.ok(backend.includes('async function acceptedMember(groupId: string)'),'Member actions must require approved membership.');
assert.ok(backend.includes('members: own.status === "accepted"')&&backend.includes('shared_data: own.status === "accepted"'),'Pending join requests must not disclose members or shared-record metadata.');
assert.ok(backend.includes('if ((count || 0) >= 8)'),'Invitation-code attempts must be rate limited.');
assert.ok(backend.includes('for (const key of ["lowStockDefault", "customCategories"])'),'Server payload allowlist must exclude identity and profile settings.');
assert.ok(!backend.includes('"orgName"'),'Group snapshots must not publish organisation/profile fields.');
const shareStart=app.indexOf('function medstockGroupsSharePayload()');
const shareEnd=app.indexOf('\n  async function createMedStockGroup',shareStart);
assert.ok(shareStart>=0&&shareEnd>shareStart,'Explicit group sharing payload builder must exist.');
const sharePayload=app.slice(shareStart,shareEnd);
for(const sensitive of ['userName','profileName','dateOfBirth','dob','pin','appLockConfig','email','phone']){
  assert.ok(!sharePayload.toLowerCase().includes(sensitive.toLowerCase()),'Group sharing payload must not contain identity/PIN field: '+sensitive);
}
assert.ok(sharePayload.includes('products:clone(state.products)')&&sharePayload.includes('batches:clone(state.batches)'));
assert.ok(sharePayload.includes('certificates:clone(state.certificates)')&&sharePayload.includes('equipment:clone(state.equipment)'));
assert.ok(app.includes("if(action==='groups-sync-data')")&&app.includes('Upload a snapshot of your current business records'));
assert.ok(!app.includes('scheduleGroupSync')&&!app.includes('groupsAutoSync'),'Groups must not background-sync inventory.');
assert.ok(app.includes('Share my records')&&app.includes('Stop sharing updates'));
assert.ok(app.includes('Request declined')&&app.includes('Your previous request was declined'),'Declined invitations must not appear as approved memberships.');
assert.ok(app.includes('Your local inventory on this device will not be deleted'));
assert.ok(config.includes('[functions.medstock-groups]')&&config.includes('verify_jwt = true'),'The Groups Edge Function must require JWT verification.');
for(const migration of [
  '20270101060527_medstock_groups.sql',
  '20270101063234_medstock_group_update_sharing.sql',
  '20270101070449_medstock_groups_readiness_indexes.sql',
  '20270101083606_add_missing_foreign_key_indexes.sql',
  '20270101083624_add_organization_member_user_index.sql',
  '20270101083642_deny_direct_api_access_to_service_managed_tables.sql'
]) assert.ok(fs.existsSync(path.join(root,'supabase/migrations',migration)),'Missing tracked migration '+migration);
const schema=read('supabase/migrations/20270101060527_medstock_groups.sql');
for(const table of ['medstock_groups','medstock_group_members','medstock_group_data','medstock_group_join_attempts']){
  assert.ok(schema.includes('public.'+table),'Groups schema table missing: '+table);
}
assert.ok(schema.includes('enable row level security'));
assert.ok(schema.includes('grant all on table public.medstock_groups to service_role'));
assert.ok(schema.includes('revoke all on table public.medstock_groups from anon, authenticated'));
const deny=read('supabase/migrations/20270101083642_deny_direct_api_access_to_service_managed_tables.sql');
assert.ok(deny.includes('deny_direct_api_access'));
assert.ok(deny.includes('to anon, authenticated using (false) with check (false)'));
for(const mirror of ['public/index.html','www/index.html'])assert.equal(read(mirror),app,mirror+' must mirror the canonical Groups-enabled app.');
const headers=read('public/_headers');
assert.ok(headers.includes("'sha256-Ai4o1+0cXt4j9PLG6lhjVYrguy8Ju3U1Ryd4wxzEW+g='"),'CSP must permit the current inline app script.');
console.log('PASS MedStock Groups: create/join, admin approval, explicit consent, manual sync, membership management, private snapshots and tracked server setup.');
