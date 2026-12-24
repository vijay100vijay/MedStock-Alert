-- Enforce one live MedStock session per auth user while allowing linked Google and email/password credentials.
create table if not exists public.medstock_active_sessions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  session_id uuid not null unique,
  device_label text not null default 'Unknown device',
  last_seen_at timestamptz not null default clock_timestamp(),
  lease_expires_at timestamptz not null
);
alter table public.medstock_active_sessions enable row level security;
revoke all on table public.medstock_active_sessions from anon, authenticated;
grant all on table public.medstock_active_sessions to service_role;

create or replace function public.claim_medstock_active_session(p_user_id uuid,p_session_id uuid,p_device_label text,p_lease_seconds integer default 300)
returns boolean language plpgsql security definer set search_path = ''
as $function$
declare
  v_claimed boolean;
  v_now timestamptz := clock_timestamp();
  v_lease integer := greatest(60, least(coalesce(p_lease_seconds, 300), 600));
begin
  if p_user_id is null or p_session_id is null then
    raise exception 'A valid user and session are required.';
  end if;
  insert into public.medstock_active_sessions(user_id,session_id,device_label,last_seen_at,lease_expires_at)
  values(p_user_id,p_session_id,left(coalesce(nullif(trim(p_device_label),''),'Unknown device'),100),v_now,v_now+make_interval(secs=>v_lease))
  on conflict(user_id) do update
    set session_id=excluded.session_id,
        device_label=excluded.device_label,
        last_seen_at=excluded.last_seen_at,
        lease_expires_at=excluded.lease_expires_at
    where public.medstock_active_sessions.session_id=excluded.session_id
       or public.medstock_active_sessions.lease_expires_at<=v_now
  returning true into v_claimed;
  return coalesce(v_claimed,false);
end;
$function$;
revoke all on function public.claim_medstock_active_session(uuid,uuid,text,integer) from public,anon,authenticated;
grant execute on function public.claim_medstock_active_session(uuid,uuid,text,integer) to service_role;

create or replace function public.release_medstock_active_session(p_user_id uuid,p_session_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $function$
declare v_released boolean;
begin
  delete from public.medstock_active_sessions where user_id=p_user_id and session_id=p_session_id returning true into v_released;
  return coalesce(v_released,false);
end;
$function$;
revoke all on function public.release_medstock_active_session(uuid,uuid) from public,anon,authenticated;
grant execute on function public.release_medstock_active_session(uuid,uuid) to service_role;

-- Preserve the most recently used trusted session for each account during rollout.
insert into public.medstock_active_sessions(user_id,session_id,device_label,last_seen_at,lease_expires_at)
select distinct on (d.user_id) d.user_id,d.session_id,d.device_label,clock_timestamp(),clock_timestamp()+interval '5 minutes'
from public.trusted_device_sessions d
where d.approved_at is not null and d.revoked_at is null
order by d.user_id,d.last_seen_at desc nulls last,d.approved_at desc
on conflict(user_id) do nothing;

create or replace function private.is_device_session_approved()
returns boolean language sql stable security definer set search_path = ''
as $function$
  select exists (
    select 1
    from public.trusted_device_sessions d
    join public.medstock_active_sessions s
      on s.user_id=d.user_id and s.session_id=d.session_id and s.lease_expires_at>clock_timestamp()
    where d.user_id=(select auth.uid())
      and d.session_id=case
        when coalesce(auth.jwt()->>'session_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then (auth.jwt()->>'session_id')::uuid else null end
      and d.approved_at is not null and d.revoked_at is null
  );
$function$;

-- Allow a Google account to add an email/password credential without creating a second identity.
create or replace function private.enforce_google_auth_only()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare
  v_provider text;
  v_providers jsonb;
begin
  v_provider:=coalesce(new.raw_app_meta_data->>'provider','');
  v_providers:=coalesce(new.raw_app_meta_data->'providers','[]'::jsonb);
  if v_provider not in ('google','email')
     or jsonb_typeof(v_providers)<>'array'
     or jsonb_array_length(v_providers)=0
     or not (v_providers @> jsonb_build_array(v_provider)) then
    raise exception 'MedStock account access requires a verified Google or email account.';
  end if;
  if exists (
    select 1 from jsonb_array_elements_text(
      case when jsonb_typeof(v_providers)='array' then v_providers else '[]'::jsonb end
    ) as provider(value)
    where provider.value not in ('google','email')
  ) then
    raise exception 'MedStock only supports Google and email/password sign-in.';
  end if;
  return new;
end;
$function$;
