revoke all on function private.record_organization_notification_action_impl(uuid,text,text)
  from public, anon, authenticated;

alter table public.organization_notification_actions
  validate constraint organization_notification_actions_action_category_check;
