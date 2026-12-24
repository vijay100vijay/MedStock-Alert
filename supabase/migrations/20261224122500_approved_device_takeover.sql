-- Transfer a one-device account session only after the Edge Function consumes its approval token.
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

  -- The caller is the service-role Edge Function after one-time token validation.
  -- Only this approved action can replace the account's current session claim.
  insert into public.medstock_active_sessions(
    user_id, session_id, device_label, last_seen_at, lease_expires_at
  ) values (
    p_user_id, p_session_id, v_label, v_now, v_now + interval '5 minutes'
  )
  on conflict (user_id) do update
    set session_id = excluded.session_id,
        device_label = excluded.device_label,
        last_seen_at = excluded.last_seen_at,
        lease_expires_at = excluded.lease_expires_at;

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
