create table if not exists public.trusted_device_sessions (
  session_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  device_label text not null default 'Unknown device',
  approved_at timestamptz,
  revoked_at timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create table if not exists public.device_approval_requests (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique,
  device_label text not null,
  status text not null default 'pending' check (status in ('pending','approved','denied','expired')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '20 minutes'),
  decided_at timestamptz
);
create unique index if not exists device_approval_one_pending_per_session
  on public.device_approval_requests(session_id) where status='pending';
create index if not exists device_approval_user_created_idx
  on public.device_approval_requests(user_id,created_at desc);
alter table public.trusted_device_sessions enable row level security;
alter table public.device_approval_requests enable row level security;
revoke all on public.trusted_device_sessions from anon, authenticated;
revoke all on public.device_approval_requests from anon, authenticated;

-- Preserve already-authenticated sessions when this security feature is first enabled.
insert into public.trusted_device_sessions(session_id,user_id,device_label,approved_at)
select s.id,s.user_id,'Previously signed-in device',now()
from auth.sessions s
join auth.users u on u.id=s.user_id
where u.email_confirmed_at is not null
  and coalesce(u.raw_app_meta_data->>'provider','') in ('google','email')
on conflict(session_id) do nothing;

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

create or replace function private.is_google_authenticated()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select
    coalesce(auth.jwt()->'app_metadata'->>'provider' in ('google','email'), false)
    and exists (
      select 1 from auth.users u
      where u.id = (select auth.uid())
        and u.email_confirmed_at is not null
    )
    and private.is_device_session_approved();
$function$;

revoke all on function private.is_device_session_approved() from public, anon, authenticated;
grant execute on function private.is_device_session_approved() to authenticated;
revoke all on function private.is_google_authenticated() from public, anon, authenticated;
grant execute on function private.is_google_authenticated() to authenticated;
