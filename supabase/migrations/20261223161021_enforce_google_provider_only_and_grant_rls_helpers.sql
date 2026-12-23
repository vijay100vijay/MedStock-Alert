-- Reassert Google-only account metadata and authenticated access to private RLS helpers.
-- This migration is idempotent and records the final auth trigger/grants.

grant usage on schema private to authenticated;
grant execute on function private.is_google_authenticated() to authenticated;
grant execute on function private.is_org_member(uuid) to authenticated;
grant execute on function private.can_manage_org(uuid) to authenticated;
grant execute on function private.can_write_inventory(uuid) to authenticated;

create or replace function private.enforce_google_auth_only()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_provider text;
  v_providers jsonb;
begin
  v_provider := coalesce(new.raw_app_meta_data->>'provider','');
  v_providers := coalesce(new.raw_app_meta_data->'providers','[]'::jsonb);
  if v_provider <> 'google' or v_providers <> '["google"]'::jsonb then
    raise exception 'MedStock account access requires Google authentication only.';
  end if;
  return new;
end;
$function$;

drop trigger if exists medstock_google_auth_only on auth.users;
create trigger medstock_google_auth_only
before insert or update of raw_app_meta_data on auth.users
for each row execute function private.enforce_google_auth_only();

revoke all on function private.enforce_google_auth_only() from public, anon, authenticated;
