create table if not exists public.medstock_crash_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  app_version varchar(16) not null check (app_version ~ '^[0-9]{1,3}[.][0-9]{1,3}[.][0-9]{1,3}([+-][A-Za-z0-9.-]+)?$'),
  platform text not null check (platform in ('android','ios','web','unknown')),
  os_major smallint check (os_major between 1 and 99),
  event_type text not null check (event_type in ('window_error','unhandled_rejection','native_bridge_error','manual_test')),
  error_code text not null check (error_code in ('js_runtime_error','promise_rejection','native_bridge_error','manual_test')),
  app_screen text not null check (app_screen in ('dashboard','inventory','movements','discarded','alerts','notifications','equipment','reports','settings','unknown')),
  created_at timestamptz not null default now()
);
create index if not exists medstock_crash_reports_user_created_idx
  on public.medstock_crash_reports (user_id, created_at desc);
create index if not exists medstock_crash_reports_created_idx
  on public.medstock_crash_reports (created_at);
alter table public.medstock_crash_reports enable row level security;
revoke all on table public.medstock_crash_reports from anon, authenticated;
grant select, insert, delete on table public.medstock_crash_reports to service_role;
