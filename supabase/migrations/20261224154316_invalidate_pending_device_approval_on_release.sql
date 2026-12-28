-- Signing out a device must invalidate any pending email approval for that exact auth session.
-- Keep the approval invalidation and active-session release in one database transaction.
create or replace function public.release_medstock_active_session(
  p_user_id uuid,
  p_session_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_released boolean;
  v_now timestamptz := clock_timestamp();
begin
  if p_user_id is null or p_session_id is null then
    raise exception 'A valid user and session are required.';
  end if;

  update public.device_approval_requests
     set status = 'expired',
         decided_at = v_now
   where user_id = p_user_id
     and session_id = p_session_id
     and status = 'pending';

  delete from public.medstock_active_sessions
   where user_id = p_user_id
     and session_id = p_session_id
  returning true into v_released;

  return coalesce(v_released, false);
end;
$function$;

revoke all on function public.release_medstock_active_session(uuid, uuid) from public, anon, authenticated;
grant execute on function public.release_medstock_active_session(uuid, uuid) to service_role;
