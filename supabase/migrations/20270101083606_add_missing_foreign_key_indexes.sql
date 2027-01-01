-- Add supporting indexes for foreign keys flagged by the Supabase database linter.
-- These indexes support user deletion/cleanup and ownership lookups as the tables grow.
create index if not exists device_approval_requests_user_id_idx
  on public.device_approval_requests (user_id);

create index if not exists medstock_groups_created_by_idx
  on public.medstock_groups (created_by);

create index if not exists organization_members_deactivated_by_idx
  on public.organization_members (deactivated_by);

create index if not exists organizations_created_by_idx
  on public.organizations (created_by);

create index if not exists trusted_device_sessions_user_id_idx
  on public.trusted_device_sessions (user_id);
