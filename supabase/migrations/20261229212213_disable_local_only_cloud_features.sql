-- MedStock 3.16.0 local-only workspace.
-- Stop organisation/team alert scheduling and prevent app users from using legacy cloud workspace APIs.
-- This migration intentionally preserves all existing organisation and inventory rows.
do $disable_medstock_scheduler$
declare r record;
begin
  for r in select jobid from cron.job where jobname = 'medstock-alert-scheduler'
  loop perform cron.unschedule(r.jobid); end loop;
end;
$disable_medstock_scheduler$;

do $revoke_legacy_workspace_rpcs$
declare r record;
begin
  for r in
    select p.oid::regprocedure as signature
    from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace
    where ns.nspname='public'
      and p.proname = any(array[
        'accept_organisation_invite','create_organisation','create_organisation_invite',
        'create_organisation_profile','create_organization_demo_alert',
        'delete_organization_inventory_snapshot','list_organization_staff',
        'manage_organization_staff','record_organization_notification_action',
        'restore_organization_inventory_snapshot','save_inventory_snapshot'
      ])
  loop execute format('revoke all on function %s from PUBLIC, anon, authenticated',r.signature); end loop;
end;
$revoke_legacy_workspace_rpcs$;

do $revoke_legacy_workspace_tables$
declare r record;
begin
  for r in select tablename from pg_tables
    where schemaname='public' and tablename = any(array[
      'organizations','organization_members','organization_invites','inventory_snapshots',
      'organization_notification_settings','organization_notifications',
      'organization_notification_actions','organization_member_audit','notification_deliveries'
    ])
  loop execute format('revoke all privileges on table public.%I from PUBLIC, anon, authenticated',r.tablename); end loop;
end;
$revoke_legacy_workspace_tables$;
