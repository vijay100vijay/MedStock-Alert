'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
assert.equal(fs.readFileSync(path.join(root,'public/index.html'),'utf8'),html);assert.equal(fs.readFileSync(path.join(root,'www/index.html'),'utf8'),html);
const sql=fs.readFileSync(path.join(root,'supabase/migrations/20261225163204_stage1_staff_records_access_control.sql'),'utf8');
function extract(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+a.length);assert.ok(i>=0&&j>i,'Missing helper '+a);return html.slice(i,j).trim()}
const block=extract('function normaliseOrganisationRole(role){','  function isOrganisationAdmin(){'),context={};
vm.runInNewContext(block+';this.normaliseOrganisationRole=normaliseOrganisationRole;this.organisationRoleLabel=organisationRoleLabel;this.isOrganisationAdminRole=isOrganisationAdminRole;this.roleCanViewPage=roleCanViewPage;',context);
assert.equal(context.normaliseOrganisationRole('owner'),'admin');assert.equal(context.normaliseOrganisationRole('admin'),'admin');assert.equal(context.normaliseOrganisationRole('pharmacist'),'pharmacist');assert.equal(context.normaliseOrganisationRole('inventory_manager'),'pharmacist');assert.equal(context.normaliseOrganisationRole('staff'),'staff');
assert.equal(context.organisationRoleLabel('owner'),'Admin');assert.equal(context.organisationRoleLabel('inventory_manager'),'Pharmacist');assert.equal(context.isOrganisationAdminRole('admin'),true);assert.equal(context.isOrganisationAdminRole('pharmacist'),false);
for(const page of ['dashboard','inventory','alerts','notifications','settings'])assert.equal(context.roleCanViewPage('staff',page),true);for(const page of ['movements','discarded','equipment','reports'])assert.equal(context.roleCanViewPage('staff',page),false);
for(const role of ['owner','admin','pharmacist','inventory_manager'])assert.equal(context.roleCanViewPage(role,'reports'),true);
for(const token of ["client.rpc('list_organization_staff'","client.rpc('manage_organization_staff'",'id="staffEditForm"','id="staffManagementCard"','data-staff-action="refresh"','data-staff-action="edit"',".eq('is_active',true)"])assert.ok(html.includes(token),'Missing UI wiring: '+token);
for(const token of ['staff_id text','staff_name text','staff_phone text','shift text','is_active boolean not null default true','on_leave boolean not null default false','deactivated_at timestamptz','organization_member_audit','private.can_manage_org','private.can_write_inventory','Only an organisation Admin can delete or restore inventory/history records.','Only an active organisation Admin can restore organisation inventory.','Only an active organisation Admin can delete organisation inventory.','grant execute on function public.manage_organization_staff'])assert.ok(sql.includes(token),'Missing backend safeguard: '+token);
assert.ok(sql.includes('revoke all on public.organization_member_audit from public,anon,authenticated'));
console.log('PASS Stage 1 role mapping, Staff navigation, directory RPC wiring, active membership filtering and backend migration safeguards.');
