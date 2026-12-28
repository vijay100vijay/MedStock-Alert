-- Phase 1: organisation backup validation, alert action categories, immutable manager-only staff audit.
alter table public.organization_notification_actions
  add column if not exists action_category text;

alter table public.organization_notification_actions
  drop constraint if exists organization_notification_actions_action_category_check;

alter table public.organization_notification_actions
  add constraint organization_notification_actions_action_category_check
  check (
    (action_type = 'seen' and action_category is null)
    or
    (action_type = 'action_taken'
      and action_category in ('quarantined','removed_from_stock','returned_to_supplier','verified','other')
      and char_length(btrim(note)) between 3 and 500)
  ) not valid;

create or replace function private.validate_notification_backup_user()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if new.backup_user_id is not null
     and not exists (
       select 1
       from public.organization_members m
       where m.org_id = new.org_id
         and m.user_id = new.backup_user_id
         and m.is_active = true
     )
  then
    raise exception 'Backup person must be an active member of this organisation.';
  end if;
  return new;
end;
$$;

drop trigger if exists validate_notification_backup_user
  on public.organization_notification_settings;

create trigger validate_notification_backup_user
before insert or update of backup_user_id, org_id
on public.organization_notification_settings
for each row
execute function private.validate_notification_backup_user();

create or replace function private.record_organization_notification_action_impl(
  p_notification_id uuid,
  p_action_type text,
  p_note text,
  p_action_category text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_org_id uuid;
  v_target_user_id uuid;
  v_action_id uuid;
  v_type text := lower(trim(coalesce(p_action_type,'')));
  v_category text := lower(trim(coalesce(p_action_category,'')));
  v_note text := left(trim(coalesce(p_note,'')),500);
  v_actor_name text;
  v_created_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Sign in before updating a team alert.';
  end if;
  if v_type not in ('seen','action_taken') then
    raise exception 'Unsupported team alert action.';
  end if;
  if v_type = 'seen' then
    if v_category <> '' then
      raise exception 'A Seen acknowledgement does not need an action category.';
    end if;
    v_category := null;
  else
    if v_category not in ('quarantined','removed_from_stock','returned_to_supplier','verified','other') then
      raise exception 'Select a valid action category.';
    end if;
    if char_length(v_note) < 3 then
      raise exception 'Enter a short explanation of at least 3 characters.';
    end if;
  end if;

  select n.org_id, n.user_id
    into v_org_id, v_target_user_id
  from public.organization_notifications n
  where n.id = p_notification_id
  for update;

  if v_org_id is null
     or (v_target_user_id is not null and v_target_user_id <> auth.uid())
     or not private.is_org_member(v_org_id) then
    raise exception 'Team alert not found or access denied.';
  end if;

  select nullif(trim(p.full_name),'') into v_actor_name
  from public.user_profiles p
  where p.user_id = auth.uid();

  v_actor_name := coalesce(
    v_actor_name,
    nullif(split_part(coalesce(auth.jwt()->>'email',''), '@', 1),''),
    'Team member'
  );

  insert into public.organization_notification_actions(
    org_id, notification_id, actor_user_id, actor_name,
    action_type, action_category, note
  )
  values(
    v_org_id, p_notification_id, auth.uid(), left(v_actor_name,120),
    v_type, v_category, v_note
  )
  returning id, created_at into v_action_id, v_created_at;

  update public.organization_notifications
  set read_at = coalesce(read_at, v_created_at)
  where id = p_notification_id;

  return jsonb_build_object(
    'ok', true,
    'action_id', v_action_id,
    'notification_id', p_notification_id,
    'action_type', v_type,
    'action_category', v_category,
    'created_at', v_created_at,
    'actor_name', left(v_actor_name,120)
  );
end;
$$;

create or replace function public.record_organization_notification_action(
  p_notification_id uuid,
  p_action_type text,
  p_note text default ''
)
returns jsonb
language sql
set search_path to ''
as $$
  select private.record_organization_notification_action_impl(
    p_notification_id, p_action_type, p_note, null
  );
$$;

create or replace function public.record_organization_notification_action(
  p_notification_id uuid,
  p_action_type text,
  p_note text,
  p_action_category text
)
returns jsonb
language sql
set search_path to ''
as $$
  select private.record_organization_notification_action_impl(
    p_notification_id, p_action_type, p_note, p_action_category
  );
$$;

revoke all on function private.record_organization_notification_action_impl(uuid,text,text,text) from public, anon;
grant execute on function private.record_organization_notification_action_impl(uuid,text,text,text) to authenticated;
grant execute on function public.record_organization_notification_action(uuid,text,text) to authenticated;
grant execute on function public.record_organization_notification_action(uuid,text,text,text) to authenticated;

drop policy if exists organization_member_audit_read_self_or_manager
  on public.organization_member_audit;
create policy organization_member_audit_read_managers
  on public.organization_member_audit
  for select
  to authenticated
  using (private.can_manage_org(org_id));

revoke insert, update, delete, truncate, references, trigger
  on public.organization_member_audit from anon, authenticated;
