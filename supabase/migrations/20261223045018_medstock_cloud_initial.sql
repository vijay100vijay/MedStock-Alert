-- MedStock Alert initial cloud schema.
create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 120),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.organization_members (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'staff' check (role in ('owner','admin','pharmacist','inventory_manager','staff')),
  joined_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index if not exists organization_members_user_idx on public.organization_members(user_id);

create table if not exists public.inventory_snapshots (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  version bigint not null default 0,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint inventory_snapshot_size check (octet_length(payload::text) <= 8000000)
);

create table if not exists public.organization_invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin','pharmacist','inventory_manager','staff')),
  invite_code_hash text not null unique,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  used_at timestamptz,
  used_by uuid references auth.users(id)
);
create index if not exists organization_invites_org_idx on public.organization_invites(org_id);

create table if not exists public.organization_notification_settings (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  email_recipients text[] not null default '{}',
  whatsapp_recipients text[] not null default '{}',
  email_expiry_enabled boolean not null default false,
  whatsapp_expiry_enabled boolean not null default false,
  whatsapp_daily_enabled boolean not null default false,
  daily_report_time time not null default '18:00',
  timezone text not null default 'Asia/Kolkata',
  whatsapp_opt_in_confirmed boolean not null default false,
  expiry_template_name text not null default 'medstock_expiry_alert',
  expiry_template_language text not null default 'en_US',
  daily_template_name text not null default 'medstock_daily_report_document',
  daily_template_language text not null default 'en_US',
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.organization_notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  batch_id text,
  stage text,
  scheduled_for date,
  title text not null,
  message text not null,
  channel text not null default 'in-app',
  delivery_status text not null default 'created',
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (org_id, batch_id, stage, scheduled_for)
);
create index if not exists org_notifications_feed_idx on public.organization_notifications(org_id, created_at desc);

create table if not exists public.notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  dedupe_key text not null unique,
  channel text not null check (channel in ('email','whatsapp')),
  recipient text not null,
  batch_id text,
  stage text,
  delivery_date date not null,
  status text not null default 'processing' check (status in ('processing','sent','failed')),
  attempts integer not null default 1,
  provider_message_id text,
  error_text text,
  attempted_at timestamptz not null default now(),
  delivered_at timestamptz
);
create index if not exists notification_deliveries_org_date_idx on public.notification_deliveries(org_id, delivery_date desc);

create or replace function private.is_org_member(p_org_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.organization_members m where m.org_id = p_org_id and m.user_id = (select auth.uid()));
$$;

create or replace function private.can_write_inventory(p_org_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.organization_members m where m.org_id = p_org_id and m.user_id = (select auth.uid()) and m.role in ('owner','admin','pharmacist','inventory_manager'));
$$;

create or replace function private.can_manage_org(p_org_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.organization_members m where m.org_id = p_org_id and m.user_id = (select auth.uid()) and m.role in ('owner','admin'));
$$;

revoke all on function private.is_org_member(uuid) from public;
revoke all on function private.can_write_inventory(uuid) from public;
revoke all on function private.can_manage_org(uuid) from public;
grant execute on function private.is_org_member(uuid) to authenticated;
grant execute on function private.can_write_inventory(uuid) to authenticated;
grant execute on function private.can_manage_org(uuid) to authenticated;

create or replace function public.create_organisation(p_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_org_id uuid; v_name text;
begin
  if auth.uid() is null then raise exception 'You must be signed in.'; end if;
  v_name := nullif(trim(p_name),'');
  if v_name is null or length(v_name) < 2 or length(v_name) > 120 then raise exception 'Organisation name must contain 2 to 120 characters.'; end if;
  insert into public.organizations(name,created_by) values (v_name,auth.uid()) returning id into v_org_id;
  insert into public.organization_members(org_id,user_id,role) values (v_org_id,auth.uid(),'owner');
  return jsonb_build_object('org_id',v_org_id,'name',v_name,'role','owner');
end;
$$;

create or replace function public.create_organisation_invite(p_org_id uuid,p_email text,p_role text default 'staff')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_code text; v_email text; v_role text;
begin
  if auth.uid() is null or not private.can_manage_org(p_org_id) then raise exception 'Only an organisation owner or admin can invite employees.'; end if;
  v_email := lower(trim(coalesce(p_email,'')));
  v_role := lower(trim(coalesce(p_role,'staff')));
  if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'Enter a valid employee email.'; end if;
  if v_role not in ('admin','pharmacist','inventory_manager','staff') then raise exception 'Invalid invitation role.'; end if;
  if v_role='admin' and not exists(select 1 from public.organization_members m where m.org_id=p_org_id and m.user_id=auth.uid() and m.role='owner') then raise exception 'Only the owner can invite another admin.'; end if;
  v_code := encode(extensions.gen_random_bytes(24),'hex');
  insert into public.organization_invites(org_id,email,role,invite_code_hash,created_by)
  values (p_org_id,v_email,v_role,encode(extensions.digest(v_code,'sha256'),'hex'),auth.uid());
  return jsonb_build_object('invite_code',v_code,'email',v_email,'role',v_role,'expires_at',now()+interval '7 days');
end;
$$;

create or replace function public.accept_organisation_invite(p_invite_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_invite public.organization_invites%rowtype; v_email text; v_name text;
begin
  if auth.uid() is null then raise exception 'You must sign in before accepting an invitation.'; end if;
  v_email := lower(coalesce(auth.jwt()->>'email',''));
  select * into v_invite from public.organization_invites i
    where i.invite_code_hash=encode(extensions.digest(trim(coalesce(p_invite_code,'')),'sha256'),'hex')
      and i.used_at is null and i.expires_at>now() and lower(i.email)=v_email
    for update;
  if not found then raise exception 'Invitation is invalid, expired, already used, or belongs to another email address.'; end if;
  insert into public.organization_members(org_id,user_id,role) values (v_invite.org_id,auth.uid(),v_invite.role)
    on conflict(org_id,user_id) do update set role=excluded.role;
  update public.organization_invites set used_at=now(),used_by=auth.uid() where id=v_invite.id;
  select name into v_name from public.organizations where id=v_invite.org_id;
  return jsonb_build_object('org_id',v_invite.org_id,'name',v_name,'role',v_invite.role);
end;
$$;

create or replace function public.save_inventory_snapshot(p_org_id uuid,p_payload jsonb,p_expected_version bigint default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_current bigint; v_new bigint; v_updated timestamptz;
begin
  if auth.uid() is null or not private.can_write_inventory(p_org_id) then raise exception 'You do not have permission to update this organisation inventory.'; end if;
  if p_payload is null or jsonb_typeof(p_payload)<>'object' then raise exception 'Inventory payload must be a JSON object.'; end if;
  if octet_length(p_payload::text)>8000000 then raise exception 'Inventory snapshot exceeds the 8 MB limit. Export older history before syncing.'; end if;
  select version into v_current from public.inventory_snapshots where org_id=p_org_id for update;
  if not found then
    if coalesce(p_expected_version,0)<>0 then return jsonb_build_object('ok',false,'conflict',true,'current_version',0); end if;
    insert into public.inventory_snapshots(org_id,payload,version,updated_by,updated_at)
      values(p_org_id,p_payload,1,auth.uid(),now()) returning version,updated_at into v_new,v_updated;
  else
    if v_current<>coalesce(p_expected_version,0) then return jsonb_build_object('ok',false,'conflict',true,'current_version',v_current); end if;
    update public.inventory_snapshots set payload=p_payload,version=v_current+1,updated_by=auth.uid(),updated_at=now()
      where org_id=p_org_id returning version,updated_at into v_new,v_updated;
  end if;
  return jsonb_build_object('ok',true,'version',v_new,'updated_at',v_updated);
exception when unique_violation then
  select version into v_current from public.inventory_snapshots where org_id=p_org_id;
  return jsonb_build_object('ok',false,'conflict',true,'current_version',coalesce(v_current,0));
end;
$$;

revoke all on function public.create_organisation(text) from public;
revoke all on function public.create_organisation_invite(uuid,text,text) from public;
revoke all on function public.accept_organisation_invite(text) from public;
revoke all on function public.save_inventory_snapshot(uuid,jsonb,bigint) from public;
grant execute on function public.create_organisation(text) to authenticated;
grant execute on function public.create_organisation_invite(uuid,text,text) to authenticated;
grant execute on function public.accept_organisation_invite(text) to authenticated;
grant execute on function public.save_inventory_snapshot(uuid,jsonb,bigint) to authenticated;

alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.inventory_snapshots enable row level security;
alter table public.organization_invites enable row level security;
alter table public.organization_notification_settings enable row level security;
alter table public.organization_notifications enable row level security;
alter table public.notification_deliveries enable row level security;

revoke all on public.organizations,public.organization_members,public.inventory_snapshots,public.organization_invites,public.organization_notification_settings,public.organization_notifications,public.notification_deliveries from anon,authenticated;
grant select on public.organizations to authenticated;
grant select on public.organization_members to authenticated;
grant select on public.inventory_snapshots to authenticated;
grant select,insert,update,delete on public.organization_notification_settings to authenticated;
grant select on public.organization_notifications to authenticated;
revoke update on public.organization_notifications from authenticated;
grant update (read_at) on public.organization_notifications to authenticated;
grant select on public.notification_deliveries to authenticated;

drop policy if exists org_member_read on public.organizations;
create policy org_member_read on public.organizations for select to authenticated using (private.is_org_member(id));
drop policy if exists org_manager_update on public.organizations;
create policy org_manager_update on public.organizations for update to authenticated using (private.can_manage_org(id)) with check (private.can_manage_org(id));

drop policy if exists member_read_memberships on public.organization_members;
create policy member_read_memberships on public.organization_members for select to authenticated using (user_id=(select auth.uid()) or private.can_manage_org(org_id));

drop policy if exists member_read_snapshot on public.inventory_snapshots;
create policy member_read_snapshot on public.inventory_snapshots for select to authenticated using (private.is_org_member(org_id));

drop policy if exists manager_notification_settings_all on public.organization_notification_settings;
create policy manager_notification_settings_all on public.organization_notification_settings for all to authenticated using (private.can_manage_org(org_id)) with check (private.can_manage_org(org_id));

drop policy if exists member_read_org_notifications on public.organization_notifications;
create policy member_read_org_notifications on public.organization_notifications for select to authenticated using (private.is_org_member(org_id) and (user_id is null or user_id=(select auth.uid())));
drop policy if exists member_mark_org_notifications_read on public.organization_notifications;
create policy member_mark_org_notifications_read on public.organization_notifications for update to authenticated using (private.is_org_member(org_id) and (user_id is null or user_id=(select auth.uid()))) with check (private.is_org_member(org_id) and (user_id is null or user_id=(select auth.uid())));

drop policy if exists manager_read_delivery_history on public.notification_deliveries;
create policy manager_read_delivery_history on public.notification_deliveries for select to authenticated using (private.can_manage_org(org_id));

comment on table public.inventory_snapshots is 'One versioned JSONB inventory snapshot per organisation; tenant isolation enforced by RLS and save_inventory_snapshot RPC.';
comment on table public.notification_deliveries is 'Idempotency ledger for cloud expiry and daily report delivery attempts.';
comment on table public.organization_notifications is 'In-app cloud notifications visible only to organisation members.';
