
create schema if not exists private;

create or replace function private.invoke_medstock_scheduler()
returns bigint
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_secret text;
  v_request_id bigint;
begin
  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name = 'medstock_cron_secret'
  limit 1;

  if v_secret is null or v_secret = '' then
    raise exception 'MedStock scheduler secret is not configured.';
  end if;

  select net.http_post(
    url := 'https://xvsagsfuejuzfkkysdgv.supabase.co/functions/v1/medstock-scheduler',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', v_secret
    ),
    body := jsonb_build_object('source', 'pg_cron'),
    timeout_milliseconds := 10000
  ) into v_request_id;

  return v_request_id;
end;
$function$;

revoke all on function private.invoke_medstock_scheduler() from public;
revoke all on function private.invoke_medstock_scheduler() from anon;
revoke all on function private.invoke_medstock_scheduler() from authenticated;

select cron.schedule(
  'medstock-alert-scheduler',
  '* * * * *',
  'select private.invoke_medstock_scheduler();'
);
