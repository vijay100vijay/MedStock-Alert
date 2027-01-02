begin;

create table if not exists public.medstock_backup_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  timezone_name text not null default 'UTC',
  latest_storage_backend text not null default 'supabase',
  latest_storage_path text,
  latest_sha256 text not null,
  latest_byte_size bigint not null,
  latest_uploaded_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint medstock_backup_preferences_timezone_length check (length(timezone_name) between 1 and 64),
  constraint medstock_backup_preferences_backend_check check (latest_storage_backend in ('supabase','r2')),
  constraint medstock_backup_preferences_sha256_check check (latest_sha256 ~ '^[0-9a-f]{64}$'),
  constraint medstock_backup_preferences_size_check check (latest_byte_size > 0 and latest_byte_size <= 52428800)
);

create or replace function public.medstock_validate_backup_timezone()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if not exists (select 1 from pg_timezone_names where name = new.timezone_name) then
    raise exception 'Invalid IANA time zone for cloud backup';
  end if;
  new.latest_uploaded_at := now();
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists medstock_backup_preferences_validate on public.medstock_backup_preferences;
create trigger medstock_backup_preferences_validate
before insert or update on public.medstock_backup_preferences
for each row execute function public.medstock_validate_backup_timezone();

alter table public.medstock_backup_preferences enable row level security;
revoke all on public.medstock_backup_preferences from anon;
grant select, insert, update on public.medstock_backup_preferences to authenticated;
drop policy if exists medstock_backup_preferences_select_own on public.medstock_backup_preferences;
create policy medstock_backup_preferences_select_own
  on public.medstock_backup_preferences for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists medstock_backup_preferences_insert_own on public.medstock_backup_preferences;
create policy medstock_backup_preferences_insert_own
  on public.medstock_backup_preferences for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists medstock_backup_preferences_update_own on public.medstock_backup_preferences;
create policy medstock_backup_preferences_update_own
  on public.medstock_backup_preferences for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create table if not exists public.medstock_backup_cron_guard (
  singleton boolean primary key default true check (singleton),
  token_sha256 text not null check (token_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
alter table public.medstock_backup_cron_guard enable row level security;
revoke all on public.medstock_backup_cron_guard from anon, authenticated;
grant select, insert, update, delete on public.medstock_backup_cron_guard to service_role;

grant all on public.medstock_backup_preferences to service_role;

commit;
