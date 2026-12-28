create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;
create schema if not exists private;

do $vault_secret$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'medstock_cron_secret') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'medstock_cron_secret',
      'Private authentication secret used only by the MedStock Alert scheduled Edge Function'
    );
  end if;
end;
$vault_secret$;

create or replace function public.verify_medstock_scheduler_secret(p_secret text)
returns boolean language sql security definer set search_path = ''
as $verify$
  select exists (select 1 from vault.decrypted_secrets where name = 'medstock_cron_secret' and decrypted_secret = p_secret);
$verify$;
revoke all on function public.verify_medstock_scheduler_secret(text) from public, anon, authenticated;
grant execute on function public.verify_medstock_scheduler_secret(text) to service_role;

grant usage on schema public to service_role;
grant select, insert, update, delete on table
  public.organizations, public.organization_notification_settings, public.inventory_snapshots,
  public.notification_deliveries, public.organization_notifications to service_role;

create or replace function private.invoke_medstock_scheduler()
returns bigint language plpgsql security definer set search_path = ''
as $invoke$
declare v_secret text; v_request_id bigint;
begin
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'medstock_cron_secret' limit 1;
  if v_secret is null or v_secret = '' then raise exception 'MedStock scheduler secret is not configured.'; end if;
  select net.http_post(
    url := 'https://xvsagsfuejuzfkkysdgv.supabase.co/functions/v1/medstock-scheduler',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := jsonb_build_object('source', 'pg_cron'), timeout_milliseconds := 10000
  ) into v_request_id;
  return v_request_id;
end;
$invoke$;
revoke all on function private.invoke_medstock_scheduler() from public, anon, authenticated;

select cron.schedule('medstock-alert-scheduler', '* * * * *', 'select private.invoke_medstock_scheduler();');
