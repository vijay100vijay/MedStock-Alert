
create index if not exists organizations_created_by_idx on public.organizations(created_by);
create index if not exists inventory_snapshots_updated_by_idx on public.inventory_snapshots(updated_by);
create index if not exists organization_invites_created_by_idx on public.organization_invites(created_by);
create index if not exists organization_invites_used_by_idx on public.organization_invites(used_by);
create index if not exists organization_notification_settings_updated_by_idx on public.organization_notification_settings(updated_by);
create index if not exists organization_notifications_user_id_idx on public.organization_notifications(user_id);
