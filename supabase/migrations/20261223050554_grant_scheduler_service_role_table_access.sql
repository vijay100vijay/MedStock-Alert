
grant usage on schema public to service_role;
grant select, insert, update, delete on table
  public.organizations,
  public.organization_notification_settings,
  public.inventory_snapshots,
  public.notification_deliveries,
  public.organization_notifications
to service_role;
