
-- Keep the original full unique key and existing feed index; remove the redundant copies.
drop index if exists public.organization_notifications_batch_stage_date_uq;
drop index if exists public.organization_notifications_org_created_idx;

create index if not exists organization_notification_actions_actor_idx
  on public.organization_notification_actions(actor_user_id);

alter table public.organization_notification_actions
  add column if not exists actor_name text not null default 'Team member';

alter table public.organization_notification_settings
  add column if not exists backup_user_id uuid references auth.users(id) on delete set null,
  add column if not exists escalation_after_minutes integer not null default 30
    check (escalation_after_minutes between 5 and 1440);

create or replace function private.record_organization_notification_action_impl(
  p_notification_id uuid,
  p_action_type text,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_org_id uuid;
  v_action_id uuid;
  v_type text := lower(trim(coalesce(p_action_type,'')));
  v_note text := left(trim(coalesce(p_note,'')),500);
  v_actor_name text;
begin
  if auth.uid() is null then
    raise exception 'Sign in before updating a team alert.';
  end if;
  if v_type not in ('seen','action_taken') then
    raise exception 'Unsupported team alert action.';
  end if;
  if v_type='action_taken' and v_note='' then
    raise exception 'Enter a short note describing the action taken.';
  end if;

  select n.org_id into v_org_id
  from public.organization_notifications n
  where n.id=p_notification_id
  for update;

  if v_org_id is null or not private.is_org_member(v_org_id) then
    raise exception 'Team alert not found or access denied.';
  end if;

  select nullif(trim(p.full_name),'') into v_actor_name
  from public.user_profiles p
  where p.user_id=auth.uid();

  v_actor_name := coalesce(
    v_actor_name,
    nullif(split_part(coalesce(auth.jwt()->>'email',''), '@', 1),''),
    'Team member'
  );

  insert into public.organization_notification_actions(
    org_id,notification_id,actor_user_id,actor_name,action_type,note
  )
  values(v_org_id,p_notification_id,auth.uid(),left(v_actor_name,120),v_type,v_note)
  returning id into v_action_id;

  update public.organization_notifications
  set read_at=coalesce(read_at,clock_timestamp())
  where id=p_notification_id;

  return jsonb_build_object(
    'ok',true,
    'action_id',v_action_id,
    'notification_id',p_notification_id,
    'action_type',v_type,
    'created_at',clock_timestamp()
  );
end;
$function$;

revoke all on function private.record_organization_notification_action_impl(uuid,text,text) from public, anon, authenticated;
grant execute on function private.record_organization_notification_action_impl(uuid,text,text) to authenticated;
