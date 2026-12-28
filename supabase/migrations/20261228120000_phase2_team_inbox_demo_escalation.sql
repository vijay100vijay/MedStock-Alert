-- Phase 2: Owner-only DEMO alerts and one shared expiry alert per batch/reminder date.
-- Existing cron job medstock-alert-scheduler already invokes the deployed worker every minute.

create unique index if not exists organization_notifications_one_shared_alert_per_batch_date
  on public.organization_notifications (org_id, batch_id, scheduled_for)
  where user_id is null
    and batch_id is not null
    and channel = 'in-app';

create or replace function public.create_organization_demo_alert(p_org_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_actor uuid := auth.uid();
  v_notification_id uuid;
begin
  if v_actor is null then
    raise exception 'Sign in before sending a DEMO alert.';
  end if;

  if p_org_id is null or not exists (
    select 1
    from public.organization_members m
    where m.org_id = p_org_id
      and m.user_id = v_actor
      and m.role = 'owner'
      and m.is_active = true
  ) then
    raise exception 'Only an active organisation Owner can send a DEMO alert.';
  end if;

  insert into public.organization_notifications (
    org_id, user_id, batch_id, stage, scheduled_for,
    title, message, channel, delivery_status
  )
  values (
    p_org_id,
    null,
    null,
    'demo',
    (now() at time zone 'Asia/Kolkata')::date,
    'DEMO ALERT — No stock changes',
    'This is a DEMO team alert. It does not add, remove, reserve, quarantine, or otherwise change inventory quantities. No medicine action is required.',
    'in-app',
    'demo'
  )
  returning id into v_notification_id;

  return jsonb_build_object(
    'ok', true,
    'notification_id', v_notification_id,
    'stage', 'demo',
    'stock_changed', false
  );
end;
$$;

revoke all on function public.create_organization_demo_alert(uuid) from public, anon;
grant execute on function public.create_organization_demo_alert(uuid) to authenticated;
