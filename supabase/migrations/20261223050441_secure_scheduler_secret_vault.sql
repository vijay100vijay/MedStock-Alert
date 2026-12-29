
select vault.create_secret(
  encode(extensions.gen_random_bytes(32), 'hex'),
  'medstock_cron_secret',
  'Private authentication secret used only by the MedStock Alert scheduled Edge Function'
);

create or replace function public.verify_medstock_scheduler_secret(p_secret text)
returns boolean
language sql
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from vault.decrypted_secrets
    where name = 'medstock_cron_secret'
      and decrypted_secret = p_secret
  );
$function$;

revoke all on function public.verify_medstock_scheduler_secret(text) from public;
revoke all on function public.verify_medstock_scheduler_secret(text) from anon;
revoke all on function public.verify_medstock_scheduler_secret(text) from authenticated;
grant execute on function public.verify_medstock_scheduler_secret(text) to service_role;
