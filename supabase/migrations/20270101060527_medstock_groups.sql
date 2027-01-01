-- MedStock Groups: opt-in membership and private per-member stock snapshots.
-- All reads/writes are performed by the authenticated medstock-groups Edge Function.
create table if not exists public.medstock_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) >= 2 and char_length(btrim(name)) <= 80),
  created_by uuid not null references auth.users(id) on delete cascade,
  invite_code_hash text not null unique check (invite_code_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.medstock_group_members (
  group_id uuid not null references public.medstock_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null default 'Member' check (char_length(display_name) between 1 and 80),
  role text not null default 'member' check (role in ('admin','member')),
  status text not null default 'pending' check (status in ('pending','accepted','declined')),
  can_share_data boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (group_id,user_id)
);

create table if not exists public.medstock_group_data (
  group_id uuid not null,
  user_id uuid not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  updated_at timestamptz not null default now(),
  primary key (group_id,user_id),
  constraint medstock_group_data_member_fk
    foreign key (group_id,user_id)
    references public.medstock_group_members(group_id,user_id)
    on delete cascade
);

create table if not exists public.medstock_group_join_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  attempted_at timestamptz not null default now()
);

alter table public.medstock_groups enable row level security;
alter table public.medstock_group_members enable row level security;
alter table public.medstock_group_data enable row level security;
alter table public.medstock_group_join_attempts enable row level security;

revoke all on table public.medstock_groups from anon, authenticated;
revoke all on table public.medstock_group_members from anon, authenticated;
revoke all on table public.medstock_group_data from anon, authenticated;
revoke all on table public.medstock_group_join_attempts from anon, authenticated;

grant all on table public.medstock_groups to service_role;
grant all on table public.medstock_group_members to service_role;
grant all on table public.medstock_group_data to service_role;
grant all on table public.medstock_group_join_attempts to service_role;
grant usage, select on sequence public.medstock_group_join_attempts_id_seq to service_role;

comment on table public.medstock_groups is 'MedStock test Groups. All operations are mediated by the authenticated medstock-groups Edge Function.';
comment on table public.medstock_group_members is 'Group membership requests and admin-controlled full-record sharing consent.';
comment on table public.medstock_group_data is 'Private per-member business-record snapshot. No direct API-role access.';
comment on table public.medstock_group_join_attempts is 'Server-side rate limit records for invitation-code attempts.';
