
-- Secure, idempotent cloud-team expiry alerts and auditable acknowledgements.
create unique index if not exists organization_notifications_batch_stage_date_uq
  on public.organization_notifications(org_id, batch_id, stage, scheduled_for)
  where batch_id is not null and stage is not null and scheduled_for is not null;

create index if not exists organization_notifications_org_created_idx
  on public.organization_notifications(org_id, created_at desc);

create index if not exists trusted_device_sessions_user_id_idx
  on public.trusted_device_sessions(user_id);

create table if not exists public.organization_notification_actions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  notification_id uuid not null references public.organization_notifications(id) on delete cascade,
  actor_user_id uuid not null references auth.users(id) on delete cascade,
  action_type text not null check (action_type in ('seen','action_taken')),
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);

create index if not exists organization_notification_actions_notification_idx
  on public.organization_notification_actions(notification_id, created_at desc);

create index if not exists organization_notification_actions_org_created_idx
  on public.organization_notification_actions(org_id, created_at desc);

alter table public.organization_notification_actions enable row level security;
revoke all on table public.organization_notification_actions from public, anon, authenticated;
grant select on table public.organization_notification_actions to authenticated;

drop policy if exists member_mark_org_notifications_read on public.organization_notifications;
drop policy if exists member_read_notification_actions on public.organization_notification_actions;
create policy member_read_notification_actions
  on public.organization_notification_actions
  for select to authenticated
  using (private.is_org_member(org_id));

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

  insert into public.organization_notification_actions(
    org_id,notification_id,actor_user_id,action_type,note
  )
  values(v_org_id,p_notification_id,auth.uid(),v_type,v_note)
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

create or replace function public.record_organization_notification_action(
  p_notification_id uuid,
  p_action_type text,
  p_note text default ''
)
returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select private.record_organization_notification_action_impl(
    p_notification_id,p_action_type,p_note
  );
$function$;

revoke all on function public.record_organization_notification_action(uuid,text,text) from public, anon;
grant execute on function public.record_organization_notification_action(uuid,text,text) to authenticated;

-- The scheduler helper already verifies this value through the server-only Vault RPC.
do $block$
begin
  if not exists (select 1 from vault.secrets where name='medstock_cron_secret') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32),'hex'),
      'medstock_cron_secret',
      'Private authentication secret for the MedStock in-app expiry alert worker'
    );
  end if;

  if not exists (select 1 from cron.job where jobname='medstock-alert-scheduler') then
    perform cron.schedule(
      'medstock-alert-scheduler',
      '* * * * *',
      'select private.invoke_medstock_scheduler();'
    );
  end if;
end;
$block$;
