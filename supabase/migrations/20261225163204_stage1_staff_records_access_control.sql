
alter table public.organization_members
  add column if not exists staff_id text,
  add column if not exists staff_name text,
  add column if not exists staff_phone text,
  add column if not exists shift text,
  add column if not exists is_active boolean not null default true,
  add column if not exists on_leave boolean not null default false,
  add column if not exists deactivated_at timestamptz,
  add column if not exists deactivated_by uuid references auth.users(id) on delete set null,
  add column if not exists updated_at timestamptz not null default now();

update public.organization_members m
set staff_name = coalesce(nullif(btrim(m.staff_name), ''), nullif(btrim(p.full_name), '')),
    staff_phone = coalesce(nullif(btrim(m.staff_phone), ''), nullif(btrim(p.phone), ''))
from public.user_profiles p
where p.user_id = m.user_id
  and (m.staff_name is null or btrim(m.staff_name) = '' or m.staff_phone is null or btrim(m.staff_phone) = '');

create unique index if not exists organization_members_org_staff_id_uidx
  on public.organization_members (org_id, lower(staff_id))
  where staff_id is not null and btrim(staff_id) <> '';

create index if not exists organization_members_org_active_role_idx
  on public.organization_members (org_id, is_active, role);

create table if not exists public.organization_member_audit (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  subject_user_id uuid references auth.users(id) on delete set null,
  subject_name text not null,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_name text not null,
  event_type text not null check (event_type in (
    'staff_profile_updated','role_changed','staff_deactivated',
    'staff_reactivated','leave_started','leave_ended'
  )),
  before_data jsonb not null default '{}'::jsonb,
  after_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default clock_timestamp()
);

create index if not exists organization_member_audit_org_time_idx
  on public.organization_member_audit (org_id, created_at desc);
create index if not exists organization_member_audit_subject_time_idx
  on public.organization_member_audit (org_id, subject_user_id, created_at desc);

alter table public.organization_member_audit enable row level security;
revoke all on public.organization_member_audit from public, anon, authenticated;
grant select on public.organization_member_audit to authenticated;

drop policy if exists organization_member_audit_read_self_or_manager on public.organization_member_audit;
create policy organization_member_audit_read_self_or_manager
  on public.organization_member_audit
  for select to authenticated
  using (
    private.is_org_member(org_id)
    and (
      subject_user_id = (select auth.uid())
      or private.can_manage_org(org_id)
    )
  );

create or replace function private.is_org_member(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select private.is_google_authenticated()
     and exists (
       select 1
       from public.organization_members m
       where m.org_id = p_org_id
         and m.user_id = (select auth.uid())
         and m.is_active = true
     );
$function$;

create or replace function private.can_manage_org(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select private.is_google_authenticated()
     and exists (
       select 1
       from public.organization_members m
       where m.org_id = p_org_id
         and m.user_id = (select auth.uid())
         and m.is_active = true
         and m.role in ('owner','admin')
     );
$function$;

create or replace function private.can_write_inventory(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select private.is_google_authenticated()
     and exists (
       select 1
       from public.organization_members m
       where m.org_id = p_org_id
         and m.user_id = (select auth.uid())
         and m.is_active = true
         and m.role in ('owner','admin','pharmacist','inventory_manager')
     );
$function$;

drop policy if exists member_read_memberships on public.organization_members;
create policy member_read_memberships
  on public.organization_members
  for select to authenticated
  using (
    private.is_google_authenticated()
    and (
      (user_id = (select auth.uid()) and is_active = true)
      or private.can_manage_org(org_id)
    )
  );

create or replace function private.snapshot_array_removes_records(
  p_old jsonb,
  p_new jsonb,
  p_section text
)
returns boolean
language sql
immutable
set search_path to ''
as $function$
  select exists (
    select 1
    from jsonb_array_elements(
      case when jsonb_typeof(p_old -> p_section) = 'array'
        then p_old -> p_section else '[]'::jsonb end
    ) as old_item(value)
    where coalesce(nullif(old_item.value ->> 'id',''), nullif(old_item.value ->> 'batchId','')) is not null
      and not exists (
        select 1
        from jsonb_array_elements(
          case when jsonb_typeof(p_new -> p_section) = 'array'
            then p_new -> p_section else '[]'::jsonb end
        ) as new_item(value)
        where coalesce(nullif(new_item.value ->> 'id',''), nullif(new_item.value ->> 'batchId',''))
          = coalesce(nullif(old_item.value ->> 'id',''), nullif(old_item.value ->> 'batchId',''))
      )
  );
$function$;

revoke all on function private.snapshot_array_removes_records(jsonb,jsonb,text) from public, anon, authenticated;

create or replace function private.save_inventory_snapshot_impl(
  p_org_id uuid,
  p_payload jsonb,
  p_expected_version bigint default 0
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_current bigint;
  v_new bigint;
  v_updated timestamptz;
  v_existing jsonb;
  v_section text;
begin
  if auth.uid() is null or not private.can_write_inventory(p_org_id) then
    raise exception 'You do not have permission to update this organisation inventory.';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Inventory payload must be a JSON object.';
  end if;
  if octet_length(p_payload::text) > 8000000 then
    raise exception 'Inventory snapshot exceeds the 8 MB limit. Export older history before syncing.';
  end if;

  select s.version, s.payload
    into v_current, v_existing
  from public.inventory_snapshots s
  where s.org_id = p_org_id
  for update;

  if not found then
    if coalesce(p_expected_version,0) <> 0 then
      return jsonb_build_object('ok',false,'conflict',true,'current_version',0);
    end if;
    insert into public.inventory_snapshots(org_id,payload,version,updated_by,updated_at)
    values(p_org_id,p_payload,1,auth.uid(),clock_timestamp())
    returning version,updated_at into v_new,v_updated;
  else
    if v_current <> coalesce(p_expected_version,0) then
      return jsonb_build_object('ok',false,'conflict',true,'current_version',v_current);
    end if;

    if not private.can_manage_org(p_org_id) then
      if coalesce(v_existing -> 'settings' ->> 'orgName','') is distinct from
         coalesce(p_payload -> 'settings' ->> 'orgName','')
         or coalesce(v_existing -> 'settings' ->> 'lowStockDefault','10') is distinct from
            coalesce(p_payload -> 'settings' ->> 'lowStockDefault','10') then
        raise exception 'Only an organisation Admin can change shared organisation settings.';
      end if;

      foreach v_section in array array['products','batches','movements','discarded','alerts','equipment'] loop
        if private.snapshot_array_removes_records(v_existing,p_payload,v_section) then
          raise exception 'Only an organisation Admin can delete or restore inventory/history records.';
        end if;
      end loop;

      if exists (
        select 1
        from jsonb_array_elements(
          case when jsonb_typeof(v_existing -> 'batches') = 'array'
            then v_existing -> 'batches' else '[]'::jsonb end
        ) old_batch(value)
        join jsonb_array_elements(
          case when jsonb_typeof(p_payload -> 'batches') = 'array'
            then p_payload -> 'batches' else '[]'::jsonb end
        ) new_batch(value)
          on new_batch.value ->> 'id' = old_batch.value ->> 'id'
        where lower(coalesce(old_batch.value ->> 'status','active')) <> 'inactive'
          and lower(coalesce(new_batch.value ->> 'status','active')) = 'inactive'
      ) then
        raise exception 'Only an organisation Admin can archive or delete a batch.';
      end if;
    end if;

    update public.inventory_snapshots
    set payload = p_payload,
        version = v_current + 1,
        updated_by = auth.uid(),
        updated_at = clock_timestamp()
    where org_id = p_org_id
    returning version,updated_at into v_new,v_updated;
  end if;

  return jsonb_build_object('ok',true,'version',v_new,'updated_at',v_updated);
exception
  when unique_violation then
    select s.version into v_current
    from public.inventory_snapshots s
    where s.org_id = p_org_id;
    return jsonb_build_object('ok',false,'conflict',true,'current_version',coalesce(v_current,0));
end;
$function$;

create or replace function private.list_organization_staff_impl(p_org_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_result jsonb;
begin
  if auth.uid() is null or not private.can_manage_org(p_org_id) then
    raise exception 'Only an active organisation Admin can view staff records.';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'user_id',m.user_id,
        'email',u.email,
        'staff_name',coalesce(nullif(btrim(m.staff_name),''),nullif(btrim(p.full_name),''),nullif(split_part(coalesce(u.email,''),'@',1),''),'Staff member'),
        'staff_phone',coalesce(nullif(btrim(m.staff_phone),''),p.phone,''),
        'staff_id',coalesce(m.staff_id,''),
        'role',m.role,
        'shift',coalesce(m.shift,''),
        'is_active',m.is_active,
        'on_leave',m.on_leave,
        'joined_at',m.joined_at,
        'updated_at',m.updated_at,
        'deactivated_at',m.deactivated_at
      )
      order by m.is_active desc, lower(coalesce(nullif(m.staff_name,''),u.email,'')),m.joined_at
    ),
    '[]'::jsonb
  )
  into v_result
  from public.organization_members m
  left join auth.users u on u.id = m.user_id
  left join public.user_profiles p on p.user_id = m.user_id
  where m.org_id = p_org_id;

  return v_result;
end;
$function$;

create or replace function private.manage_organization_staff_impl(
  p_org_id uuid,
  p_user_id uuid,
  p_staff_name text,
  p_staff_phone text,
  p_staff_id text,
  p_role text,
  p_shift text,
  p_is_active boolean,
  p_on_leave boolean
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor_role text;
  v_target public.organization_members%rowtype;
  v_role text := lower(btrim(coalesce(p_role,'')));
  v_name text := left(btrim(coalesce(p_staff_name,'')),120);
  v_phone text := left(btrim(coalesce(p_staff_phone,'')),32);
  v_staff_id text := nullif(left(btrim(coalesce(p_staff_id,'')),50),'');
  v_shift text := nullif(left(btrim(coalesce(p_shift,'')),60),'');
  v_actor_name text;
  v_subject_name text;
  v_before jsonb;
  v_after jsonb;
  v_event text;
  v_active_admins integer;
begin
  if auth.uid() is null or not private.can_manage_org(p_org_id) then
    raise exception 'Only an active organisation Admin can manage staff.';
  end if;

  select m.role into v_actor_role
  from public.organization_members m
  where m.org_id = p_org_id
    and m.user_id = auth.uid()
    and m.is_active = true;

  select m.* into v_target
  from public.organization_members m
  where m.org_id = p_org_id
    and m.user_id = p_user_id
  for update;

  if not found then
    raise exception 'Staff member not found in this organisation.';
  end if;
  if v_target.role = 'owner' then
    raise exception 'The organisation owner cannot be changed from Staff Management.';
  end if;
  if v_target.role = 'admin' and v_actor_role <> 'owner' then
    raise exception 'Only the organisation owner can edit another Admin.';
  end if;
  if v_role not in ('admin','pharmacist','inventory_manager','staff') then
    raise exception 'Select Admin, Pharmacist or Staff.';
  end if;
  if v_role = 'inventory_manager' then
    v_role := 'pharmacist';
  end if;
  if v_role = 'admin' and v_actor_role <> 'owner' then
    raise exception 'Only the organisation owner can promote a member to Admin.';
  end if;
  if length(v_name) < 2 then
    raise exception 'Enter a staff name with at least 2 characters.';
  end if;
  if p_user_id = auth.uid() and coalesce(p_is_active,true) = false then
    raise exception 'You cannot deactivate your own active account.';
  end if;
  if coalesce(p_is_active,false) = false and v_target.role in ('owner','admin') then
    select count(*) into v_active_admins
    from public.organization_members m
    where m.org_id = p_org_id
      and m.is_active = true
      and m.role in ('owner','admin');
    if v_active_admins <= 1 then
      raise exception 'Keep at least one active organisation Admin.';
    end if;
  end if;

  select coalesce(nullif(btrim(p.full_name),''),nullif(split_part(coalesce(u.email,''),'@',1),''),'Staff member')
    into v_actor_name
  from auth.users u
  left join public.user_profiles p on p.user_id = u.id
  where u.id = auth.uid();

  select coalesce(nullif(btrim(v_target.staff_name),''),nullif(btrim(p.full_name),''),nullif(split_part(coalesce(u.email,''),'@',1),''),'Staff member')
    into v_subject_name
  from auth.users u
  left join public.user_profiles p on p.user_id = u.id
  where u.id = p_user_id;

  v_before := jsonb_build_object(
    'staff_name',v_target.staff_name,
    'staff_phone',v_target.staff_phone,
    'staff_id',v_target.staff_id,
    'role',v_target.role,
    'shift',v_target.shift,
    'is_active',v_target.is_active,
    'on_leave',v_target.on_leave
  );

  update public.organization_members
  set staff_name = v_name,
      staff_phone = nullif(btrim(v_phone),''),
      staff_id = v_staff_id,
      role = v_role,
      shift = v_shift,
      is_active = coalesce(p_is_active,true),
      on_leave = coalesce(p_on_leave,false) and coalesce(p_is_active,true),
      deactivated_at = case when coalesce(p_is_active,true) = false
        then coalesce(deactivated_at,clock_timestamp()) else null end,
      deactivated_by = case when coalesce(p_is_active,true) = false
        then coalesce(deactivated_by,auth.uid()) else null end,
      updated_at = clock_timestamp()
  where org_id = p_org_id and user_id = p_user_id
  returning jsonb_build_object(
    'staff_name',staff_name,
    'staff_phone',coalesce(staff_phone,''),
    'staff_id',coalesce(staff_id,''),
    'role',role,
    'shift',coalesce(shift,''),
    'is_active',is_active,
    'on_leave',on_leave
  ) into v_after;

  if v_before -> 'role' is distinct from v_after -> 'role' then
    v_event := 'role_changed';
  elsif v_before -> 'is_active' is distinct from v_after -> 'is_active' then
    v_event := case when (v_after ->> 'is_active')::boolean then 'staff_reactivated' else 'staff_deactivated' end;
  elsif v_before -> 'on_leave' is distinct from v_after -> 'on_leave' then
    v_event := case when (v_after ->> 'on_leave')::boolean then 'leave_started' else 'leave_ended' end;
  else
    v_event := 'staff_profile_updated';
  end if;

  if v_before is distinct from v_after then
    insert into public.organization_member_audit(
      org_id,subject_user_id,subject_name,actor_user_id,actor_name,event_type,before_data,after_data
    ) values (
      p_org_id,p_user_id,left(v_subject_name,120),auth.uid(),left(coalesce(v_actor_name,'Admin'),120),
      v_event,v_before,v_after
    );
  end if;

  return jsonb_build_object('ok',true,'member',v_after,'event_type',v_event);
end;
$function$;

create or replace function private.restore_organization_inventory_snapshot_impl(
  p_org_id uuid,
  p_payload jsonb,
  p_expected_version bigint default 0
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if auth.uid() is null or not private.can_manage_org(p_org_id) then
    raise exception 'Only an active organisation Admin can restore organisation inventory.';
  end if;
  return private.save_inventory_snapshot_impl(p_org_id,p_payload,p_expected_version);
end;
$function$;

create or replace function private.delete_organization_inventory_snapshot_impl(
  p_org_id uuid,
  p_expected_version bigint default 0
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_current bigint;
begin
  if auth.uid() is null or not private.can_manage_org(p_org_id) then
    raise exception 'Only an active organisation Admin can delete organisation inventory.';
  end if;

  select s.version into v_current
  from public.inventory_snapshots s
  where s.org_id = p_org_id
  for update;

  if not found then
    return jsonb_build_object('ok',true,'deleted',true,'current_version',0);
  end if;
  if v_current <> coalesce(p_expected_version,0) then
    return jsonb_build_object('ok',false,'conflict',true,'current_version',v_current);
  end if;

  delete from public.inventory_snapshots
  where org_id = p_org_id and version = v_current;

  return jsonb_build_object('ok',true,'deleted',true,'current_version',v_current);
end;
$function$;

create or replace function public.list_organization_staff(p_org_id uuid)
returns jsonb
language sql
set search_path to ''
as $function$
  select private.list_organization_staff_impl(p_org_id);
$function$;

create or replace function public.manage_organization_staff(
  p_org_id uuid,
  p_user_id uuid,
  p_staff_name text,
  p_staff_phone text,
  p_staff_id text,
  p_role text,
  p_shift text,
  p_is_active boolean,
  p_on_leave boolean
)
returns jsonb
language sql
set search_path to ''
as $function$
  select private.manage_organization_staff_impl(
    p_org_id,p_user_id,p_staff_name,p_staff_phone,p_staff_id,p_role,p_shift,p_is_active,p_on_leave
  );
$function$;

create or replace function public.restore_organization_inventory_snapshot(
  p_org_id uuid,
  p_payload jsonb,
  p_expected_version bigint default 0
)
returns jsonb
language sql
set search_path to ''
as $function$
  select private.restore_organization_inventory_snapshot_impl(p_org_id,p_payload,p_expected_version);
$function$;

create or replace function public.delete_organization_inventory_snapshot(
  p_org_id uuid,
  p_expected_version bigint default 0
)
returns jsonb
language sql
set search_path to ''
as $function$
  select private.delete_organization_inventory_snapshot_impl(p_org_id,p_expected_version);
$function$;

grant usage on schema private to authenticated;

revoke all on function private.list_organization_staff_impl(uuid) from public, anon;
revoke all on function private.manage_organization_staff_impl(uuid,uuid,text,text,text,text,text,boolean,boolean) from public, anon;
revoke all on function private.restore_organization_inventory_snapshot_impl(uuid,jsonb,bigint) from public, anon;
revoke all on function private.delete_organization_inventory_snapshot_impl(uuid,bigint) from public, anon;

grant execute on function private.list_organization_staff_impl(uuid) to authenticated;
grant execute on function private.manage_organization_staff_impl(uuid,uuid,text,text,text,text,text,boolean,boolean) to authenticated;
grant execute on function private.restore_organization_inventory_snapshot_impl(uuid,jsonb,bigint) to authenticated;
grant execute on function private.delete_organization_inventory_snapshot_impl(uuid,bigint) to authenticated;

revoke all on function public.list_organization_staff(uuid) from public, anon;
revoke all on function public.manage_organization_staff(uuid,uuid,text,text,text,text,text,boolean,boolean) from public, anon;
revoke all on function public.restore_organization_inventory_snapshot(uuid,jsonb,bigint) from public, anon;
revoke all on function public.delete_organization_inventory_snapshot(uuid,bigint) from public, anon;

grant execute on function public.list_organization_staff(uuid) to authenticated;
grant execute on function public.manage_organization_staff(uuid,uuid,text,text,text,text,text,boolean,boolean) to authenticated;
grant execute on function public.restore_organization_inventory_snapshot(uuid,jsonb,bigint) to authenticated;
grant execute on function public.delete_organization_inventory_snapshot(uuid,bigint) to authenticated;
