-- Preserve existing approved-device access until a replacement device is explicitly approved.
-- The active-session lease is used to arbitrate sign-ins, while this helper remains backwards compatible
-- with already-installed clients that do not yet renew leases.
create or replace function private.is_device_session_approved()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.trusted_device_sessions d
    where d.user_id = (select auth.uid())
      and d.session_id = case
        when coalesce(auth.jwt()->>'session_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then (auth.jwt()->>'session_id')::uuid
        else null
      end
      and d.approved_at is not null
      and d.revoked_at is null
  );
$function$;

-- Promote the newly approved device and retire every older trusted session atomically.
create or replace function public.activate_medstock_device_session(
  p_user_id uuid,
  p_session_id uuid,
  p_device_label text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_now timestamptz := clock_timestamp();
  v_label text := left(coalesce(nullif(trim(p_device_label), ''), 'Unknown device'), 100);
begin
  if p_user_id is null or p_session_id is null then
    raise exception 'A valid user and session are required.';
  end if;

  -- The approval link is valid only for the device that currently owns the sign-in claim.
  -- Renew its lease here in case the user approved the email while the app was in the background.
  update public.medstock_active_sessions
     set last_seen_at = v_now,
         lease_expires_at = v_now + interval '5 minutes',
         device_label = v_label
   where user_id = p_user_id
     and session_id = p_session_id;
  if not found then
    return false;
  end if;

  update public.trusted_device_sessions
     set revoked_at = v_now
   where user_id = p_user_id
     and session_id <> p_session_id
     and revoked_at is null;

  insert into public.trusted_device_sessions(
    session_id, user_id, device_label, approved_at, revoked_at, last_seen_at
  ) values (
    p_session_id, p_user_id, v_label, v_now, null, v_now
  )
  on conflict (session_id) do update
    set user_id = excluded.user_id,
        device_label = excluded.device_label,
        approved_at = excluded.approved_at,
        revoked_at = null,
        last_seen_at = excluded.last_seen_at;

  return true;
end;
$function$;

revoke all on function public.activate_medstock_device_session(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.activate_medstock_device_session(uuid, uuid, text) to service_role;
